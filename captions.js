/**
 * captions.js: the most recent words of a voice conversation, shown above an orb.js form.
 * Not a history. One thing is on screen at a time, and it leaves when it is no longer the latest.
 *
 *   import { createCaptions } from './captions.js';
 *   const captions = createCaptions(textEl, { palette: 'tide', form: orbEl });
 *
 *   captions.setState('listening');                      // the same states as the orb
 *   captions.user('set a time or');                      // every partial transcript, whole text each time
 *   captions.user('Set a timer.', { final: true });      // corrections replace only the words that changed
 *   captions.agent('One timer, ');                       // the reply so far, as it streams in
 *   captions.agent('One timer, set.', { final: true });
 *   captions.agent(text, { spoken: 11 });                // exact sync, if your voice engine reports characters spoken
 *   captions.set({ palette: 'ember', onLight: true });
 *   captions.destroy();
 *
 * `palette` takes whatever orb.js takes: a name, four hex colors, or an object with one per state.
 * Give the container a height. Words sit at its bottom edge, so the form below never moves.
 */
import { PALETTES } from './orb.js';

const CSS = `
.cap{position:relative;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;text-align:center}
.cap-line{position:relative;z-index:1;margin:0;max-width:27em;transition:opacity .6s}
.cap-line.is-agent{text-wrap:balance}
.cap-line.is-set{text-wrap:pretty}
.cap-line.is-past{font-size:.8em;opacity:.7;margin-bottom:.5em}
.cap-w,.cap-ink{display:inline-block}
.cap-ink{color:var(--cap-agent);transition:color .7s,opacity .5s}
.is-user .cap-ink{color:var(--cap-user)}
.cap-off{visibility:hidden}
.cap-maybe{opacity:.62}
.is-held .cap-ink{animation:cap-think 2.4s ease-in-out infinite;animation-delay:calc(var(--i)*.13s)}
@keyframes cap-think{0%,55%,100%{opacity:1}25%{opacity:.55}}
.cap-dot{display:inline-block;width:.36em;height:.36em;margin:0 .1em .12em .2em;border-radius:50%;background:var(--cap-user-new);animation:cap-dot 1.5s ease-in-out infinite;transition:background .7s}
.cap-dot:first-child{margin-left:.1em}
@keyframes cap-dot{0%,100%{opacity:.35;transform:scale(.75)}50%{opacity:1;transform:scale(1.1)}}
.cap-ghost{position:absolute;white-space:pre;pointer-events:none}
.cap-motes{position:absolute;pointer-events:none}
.cap-live{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media (prefers-reduced-motion:reduce){.is-held .cap-ink,.cap-dot{animation:none}}`;

/* ---------- color ---------- */
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = c => `rgb(${c.map(Math.round).join(' ')})`;
const glow = c => c.reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i] * ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
const contrast = (a, b) => { const [x, y] = [glow(a), glow(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** nudges a color toward white or black until it can be read */
function readable(c, onLight, least) {
  const ground = onLight ? [243, 241, 236] : [11, 12, 15], end = onLight ? [0, 0, 0] : [255, 255, 255];
  for (let i = 0; i < 24 && contrast(c, ground) < least; i++) c = mix(c, end, 0.1);
  return c;
}

/* ---------- words ---------- */
const split = text => text.trim().split(/\s+/).filter(Boolean);
const plain = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const STOP = /[.?!…]["”’)]*$/, PAUSE = /[,;:—]$/;
const lengthOf = words => words.reduce((n, w) => n + w.length + 1, -1);
/**
 * Where the phrase that starts at `from` ends, and whether that is settled. Whole sentences stay together,
 * short ones share the screen, and a long one is split evenly, so no phrase is left as a single stray word.
 */
function phraseEnd(words, from, most, complete) {
  let end = words.findIndex((w, i) => i >= from && STOP.test(w)) + 1;
  if (!end && complete) end = words.length;
  const length = lengthOf(words.slice(from, end || words.length));
  if (length > most * 1.2) {
    const parts = Math.max(2, Math.ceil(length / most)), goal = end ? length / parts : most * 0.8;
    let best = from + 1, least = Infinity;
    for (let i = from + 1; i < (end || words.length); i++) {
      const off = Math.abs(lengthOf(words.slice(from, i)) - goal) - (PAUSE.test(words[i - 1]) ? most * 0.22 : 0);
      if (off < least) { least = off; best = i; }
    }
    return [best, true];
  }
  if (!end) return [words.length, false];
  for (;;) { // room for the next sentence as well?
    let more = words.findIndex((w, i) => i >= end && STOP.test(w)) + 1;
    if (!more && complete) more = words.length;
    if (more <= end || lengthOf(words.slice(from, more)) > most) return [end, true];
    end = more;
  }
}
/** Roughly how long a voice takes over a word, in ms. */
const spokenFor = w => 95 + 52 * plain(w).length + (STOP.test(w) ? 420 : PAUSE.test(w) ? 200 : 0);

export function createCaptions(container, options = {}) {
  const opt = {
    palette: 'tide', onLight: false,
    form: null,      // the orb's element, so your words know where to sink
    chars: 78,       // most characters on screen at once, about two lines
    pace: 1,         // how fast the reply is shown, when `spoken` isn't given
    hold: 2.6,       // seconds your words stay readable, however fast the answer comes
    linger: 5,       // seconds the last words stay once everything is quiet
    onWord: null,    // called with each word of the reply as it appears
    live: false,     // true to read captions out to screen readers
    ...options,
  };
  if (!document.getElementById('cap-css')) document.head.append(Object.assign(document.createElement('style'), { id: 'cap-css', textContent: CSS }));
  const root = document.createElement('div'), canvas = document.createElement('canvas'), live = document.createElement('p');
  root.className = 'cap'; canvas.className = 'cap-motes'; live.className = 'cap-live';
  live.setAttribute('aria-live', opt.live ? 'polite' : 'off');
  root.append(live, canvas); container.append(root);

  const calm = matchMedia('(prefers-reduced-motion: reduce)'), timers = new Set();
  let state = 'idle', turns = [], held = false, motes = [], raf = 0, tones = {};

  const wait = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };
  const drop = id => { clearTimeout(id); timers.delete(id); };
  const latest = who => turns.findLast(t => t.who === who && !t.gone);

  function paint() {
    let p = opt.palette;
    if (p && typeof p === 'object' && !Array.isArray(p)) p = p[state] ?? p.idle;
    const [deep, cool, warm, pale] = (Array.isArray(p) ? p : PALETTES[p] ?? PALETTES.tide).map(rgb), l = opt.onLight;
    const base = l ? deep : mix(pale, [255, 255, 255], 0.35);
    tones = {
      user: readable(mix(base, cool, l ? 0.3 : 0.45), l, 7), agent: readable(mix(base, warm, l ? 0.2 : 0.2), l, 7),
      'user-new': readable(cool, l, 4.5), 'agent-new': readable(warm, l, 4.5),
    };
    for (const [k, c] of Object.entries(tones)) root.style.setProperty('--cap-' + k, css(c));
  }

  /* ---------- lines and words on the page ---------- */
  function addTurn(who) {
    const el = document.createElement('p'), dot = document.createElement('span');
    el.className = `cap-line is-${who}`; dot.className = 'cap-dot';
    if (who === 'user') el.append(dot);
    root.insertBefore(el, canvas);
    const turn = { who, el, dot, words: [], from: 0, to: 0, settled: false, text: '', final: false, finalAt: 0, at: 0, timer: 0, gone: false };
    turns.push(turn);
    return turn;
  }
  function addWord(turn, text, i) {
    const el = document.createElement('span'), ink = document.createElement('span'), gap = document.createTextNode(' ');
    el.className = 'cap-w'; ink.className = 'cap-ink cap-off'; ink.textContent = text; ink.style.setProperty('--i', i - turn.from);
    el.append(ink);
    const next = turn.words.slice(i).find(w => w?.el?.isConnected)?.el ?? (turn.who === 'user' && turn.dot.isConnected ? turn.dot : null);
    turn.el.insertBefore(el, next); turn.el.insertBefore(gap, next);
    return { text, el, ink, gap, shown: false };
  }
  /** A word condenses out of the light below it, in the form's color, then settles. */
  function show(turn, word) {
    word.shown = true; word.ink.classList.remove('cap-off');
    if (calm.matches) return void word.ink.animate([{ opacity: 0 }, {}], 250);
    const fresh = css(tones[turn.who + '-new']), shine = opt.onLight ? 'none' : `0 0 .9em ${fresh}`;
    word.ink.animate([
      { opacity: 0, filter: 'blur(7px)', transform: 'translateY(.8em)', color: fresh, textShadow: shine },
      { opacity: 1, filter: 'blur(0px)', transform: 'none', color: fresh, textShadow: shine, offset: 0.34 },
      { filter: 'blur(0px)', textShadow: opt.onLight ? 'none' : `0 0 .9em transparent` },
    ], { duration: 1150, easing: 'cubic-bezier(.2,.7,.3,1)' });
  }
  /** Makes a change, then glides words from where they were to where they are now. */
  function glide(change) {
    const seen = turns.flatMap(t => t.gone ? [] : t.words).filter(w => w.el?.isConnected && w.shown).map(w => [w, w.el.getBoundingClientRect()]);
    change();
    if (calm.matches) return;
    for (const [w, a] of seen) {
      if (!w.el.isConnected) continue;
      w.move?.cancel();
      const b = w.el.getBoundingClientRect(), k = a.height / b.height;
      const x = a.left + a.width / 2 - b.left - b.width / 2, y = a.top + a.height / 2 - b.top - b.height / 2;
      // A word that wraps to another line fades in there. Flying across would tangle with the others.
      if (Math.abs(x) > b.height * 2.5 && Math.abs(y) > b.height * 0.5) w.move = w.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320 });
      else if (Math.abs(x) + Math.abs(y) > 0.5 || Math.abs(k - 1) > 0.01)
        w.move = w.el.animate([{ transform: `translate(${x}px,${y}px) scale(${k})` }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(.25,.7,.25,1)' });
    }
  }
  /** Words turn to motes: 'in' sinks into the form, 'up' evaporates. */
  function release(words, way) {
    const box = root.getBoundingClientRect(), middle = box.left + box.width / 2;
    const here = words.filter(w => w.el?.isConnected).map(w => {
      const { font, color, opacity } = getComputedStyle(w.ink);
      return { w, r: w.ink.getBoundingClientRect(), look: { font, color }, seen: opacity * getComputedStyle(w.el.parentNode).opacity };
    });
    for (const { w, r, look, seen } of here) {
      if (w.shown) {
        const ghost = document.createElement('span');
        const late = way === 'in' ? Math.abs(r.left + r.width / 2 - middle) / box.width * 420 : Math.random() * 140;
        ghost.className = 'cap-ghost'; ghost.textContent = w.text;
        Object.assign(ghost.style, { font: look.font, color: look.color, left: r.left - box.left + 'px', top: r.top - box.top + 'px' });
        root.append(ghost);
        const fade = ghost.animate([{ opacity: seen }, { opacity: 0, transform: calm.matches ? 'none' : `translateY(${way === 'in' ? '.25em' : '-.35em'})` }],
          { duration: 300, delay: late, fill: 'both', easing: 'ease-in' });
        fade.onfinish = fade.oncancel = () => ghost.remove();
        if (!calm.matches) scatter(w.text, r, look, seen, late, way);
      }
      w.el.remove(); w.gap.remove();
    }
  }
  function dismiss(turn, way) {
    if (!turn || turn.gone) return;
    drop(turn.timer); turn.gone = true;
    glide(() => { release(turn.words, way); turn.el.remove(); });
    turns = turns.filter(t => t !== turn);
  }
  /** Dismisses later, but never while someone is pointing at the words to read them. */
  function dismissIn(turn, seconds, way) {
    if (!turn) return;
    drop(turn.timer);
    turn.timer = wait(seconds * 1000, () => (held ? dismissIn(turn, 0.6, way) : dismiss(turn, way)));
  }

  /* ---------- motes ---------- */
  const stamp = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  function scatter(text, r, look, alpha, late, way) {
    const w = Math.ceil(r.width) + 4, h = Math.ceil(r.height), box = canvasBox(), now = performance.now() + late;
    stamp.canvas.width = w; stamp.canvas.height = h;
    stamp.font = look.font; stamp.textBaseline = 'middle'; stamp.fillText(text, 0, h / 2);
    const px = stamp.getImageData(0, 0, w, h).data, form = opt.form?.getBoundingClientRect();
    const tx = form ? form.left + form.width / 2 : r.left, ty = form ? form.top + form.height * 0.46 : r.bottom + 140, wide = form ? form.width : 200;
    for (let y = 0; y < h; y += 2) for (let x = y % 4 / 2; x < w; x += 2) {
      if (px[(y * w + x) * 4 + 3] < 110) continue;
      const sx = r.left + x, sy = r.top + y, a = Math.random(), b = Math.random();
      motes.push({
        x: sx - box.left, y: sy - box.top, color: look.color, alpha: alpha * (way === 'in' && latest('agent') ? 0.65 : 1), way, a, b, born: now + a * 160,
        life: way === 'in' ? 900 + b * 650 : 700 + b * 700, size: 0.9 + a * 0.9,
        tx: tx - box.left + (sx - tx) * 0.42 + (b - 0.5) * wide * 0.16, ty: ty - box.top + (a - 0.5) * 50,
      });
    }
    if (!raf) raf = requestAnimationFrame(drift);
  }
  /** The mote layer reaches from above the words down to the middle of the form. */
  function canvasBox() {
    const box = root.getBoundingClientRect(), form = opt.form?.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    const left = -Math.min(40, Math.max(0, box.left)), right = Math.min(40, Math.max(0, document.documentElement.clientWidth - box.right));
    const top = -50, width = box.width - left + right, height = (form ? form.top + form.height * 0.6 - box.top : box.height + 200) + 50;
    if (canvas.width !== Math.round(width * d) || canvas.height !== Math.round(height * d)) {
      canvas.width = Math.round(width * d); canvas.height = Math.round(height * d);
      Object.assign(canvas.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
    }
    return { left: box.left + left, top: box.top + top, d };
  }
  function drift(now) {
    const g = canvas.getContext('2d'), d = Math.min(devicePixelRatio || 1, 2);
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = opt.onLight ? 'source-over' : 'lighter';
    motes = motes.filter(m => now < m.born + m.life);
    let ink = '';
    for (const m of motes) {
      const p = (now - m.born) / m.life;
      if (p < 0) continue;
      const turn = m.a * 6.28;
      let x, y, fade;
      if (m.way === 'in') {
        const e = p * p * (1.6 - 0.6 * p);
        x = m.x + (m.tx - m.x) * e + Math.sin(turn + p * 5) * 13 * p * (1 - p) * 2; y = m.y + (m.ty - m.y) * e + Math.cos(turn + p * 4) * 7 * p;
        fade = Math.min(1, p * 9) * Math.min(1, (1 - p) * 2.4);
      } else {
        x = m.x + Math.sin(turn + p * 3.5) * 12 * p + (m.b - 0.5) * 16 * p; y = m.y - (14 + 30 * m.b) * p;
        fade = Math.min(1, p * 9) * (1 - p) ** 1.6;
      }
      if (ink !== m.color) g.fillStyle = ink = m.color;
      g.globalAlpha = fade * m.alpha * 0.85;
      g.fillRect(x, y, m.size, m.size);
    }
    raf = motes.length ? requestAnimationFrame(drift) : 0;
  }

  /* ---------- the reply, a phrase at a time ---------- */
  /** Lays a phrase out whole but unseen, so words appear in place and nothing shifts while you read. */
  function layOut(turn) {
    const said = turn.words.map(w => w.text);
    if (turn.settled && turn.at >= turn.to) { release(turn.words.slice(turn.from, turn.to), 'up'); turn.from = turn.to; turn.settled = false; }
    if (!turn.settled) {
      const [end, settled] = phraseEnd(said, turn.from, opt.chars, turn.final);
      turn.to = Math.max(end, turn.at + 1); turn.settled = settled;
    }
    const { from, to } = turn;
    glide(() => {
      for (let i = to; i < said.length; i++) if (turn.words[i].el) { turn.words[i].el.remove(); turn.words[i].gap.remove(); turn.words[i] = { text: said[i] }; }
      for (let i = from; i < to; i++) if (!turn.words[i].el) turn.words[i] = addWord(turn, said[i], i);
    });
    if (opt.live && turn.told !== from) { turn.told = from; live.textContent = turn.words.slice(from, to).map(w => w.text).join(' '); }
  }
  function reveal(turn) {
    if (turn.gone || turn.at >= turn.words.length) return false;
    layOut(turn);
    const word = turn.words[turn.at++];
    show(turn, word); opt.onWord?.(word.text);
    return word;
  }
  function pace(turn) {
    if (turn.pacing) return;
    const word = reveal(turn);
    if (word) turn.pacing = wait(spokenFor(word.text) / opt.pace, () => { turn.pacing = 0; pace(turn); });
    else if (state !== 'speaking') dismissIn(turn, opt.linger, 'up');
  }

  const captions = {
    get state() { return state; },
    /** True while there is more of the reply to show. */
    get busy() { const t = latest('agent'); return !!t && (t.at < t.words.length || !!t.pacing); },

    /** Your speech: the whole transcript so far. Call it for every partial result. */
    user(text, { final = false } = {}) {
      let turn = latest('user');
      if (!turn || turn.final) { dismiss(turn, 'in'); turn = addTurn('user'); }
      const next = split(text), had = turn.words;
      glide(() => {
        turn.text = text;
        // A long sentence keeps its last three lines or so. The start sinks in to make room.
        let from = Math.min(turn.from, Math.max(0, next.length - 1));
        if (lengthOf(next.slice(from)) > opt.chars * 2) while (lengthOf(next.slice(from)) > opt.chars * 1.3) from++;
        if (from > turn.from) release(had.slice(turn.from, from), 'in');
        turn.from = from;
        const words = [];
        next.forEach((w, i) => {
          const old = had[i], same = old && plain(old.text) === plain(w);
          if (same) { if (old.ink && old.text !== w) old.ink.textContent = w; old.text = w; words[i] = old; }
        });
        // Only what changed is replaced, so a correction is easy to notice.
        had.forEach((w, i) => { if (words[i] !== w && w.el?.isConnected) { w.el.remove(); w.gap.remove(); } });
        turn.words = words; words.length = next.length;
        next.forEach((w, i) => {
          if (words[i]) return;
          if (i < from) { words[i] = { text: w }; return; }
          words[i] = addWord(turn, w, i); show(turn, words[i]);
        });
        words.forEach((w, i) => w.ink?.classList.toggle('cap-maybe', !final && i >= next.length - 2)); // may still be corrected
        if (final) { turn.dot.remove(); turn.el.classList.add('is-set'); }
      });
      if (final) {
        turn.final = true; turn.finalAt = performance.now();
        if (!next.length) dismiss(turn, 'in');
        else if (opt.live) live.textContent = text;
        if (state === 'thinking') turn.el.classList.add('is-held');
      }
      return captions;
    },

    /** The reply: the whole text so far. Shown at a speaking pace, or up to `spoken` characters if you know. */
    agent(text, { final = false, spoken = null } = {}) {
      let turn = latest('agent');
      if (!turn || (turn.final && !text.startsWith(turn.text))) { dismiss(turn, 'up'); turn = null; glide(() => { turn = addTurn('agent'); }); }
      const all = split(text);
      if (!final && !/\s$/.test(text)) all.pop(); // the last word may be half a token
      for (let i = turn.words.length; i < all.length; i++) turn.words.push({ text: all[i] });
      turn.text = text; turn.final ||= final; drop(turn.timer);
      if (spoken == null) pace(turn);
      else for (let n = split(text.slice(0, spoken)).length; turn.at < Math.min(n, turn.words.length);) reveal(turn);
      return captions;
    },

    setState(next) {
      if (next === state) return captions;
      state = next;
      const you = latest('user'), reply = latest('agent');
      if (next !== 'thinking') you?.el.classList.remove('is-held');
      if (next === 'listening') {
        // Talking over the agent drops whatever it had left to say. What leaves goes in the colors it had.
        if (reply) { drop(reply.pacing); reply.words.length = Math.min(reply.words.length, Math.max(reply.at, reply.from)); dismiss(reply, 'up'); }
        if (you?.final) dismiss(you, 'in');
        paint();
        if (!you || you.final) glide(() => addTurn('user'));
        return captions;
      }
      paint();
      if (you && !you.final) captions.user(you.text, { final: true });
      const yours = latest('user');
      if (next === 'thinking') yours?.el.classList.add('is-held');
      if (next === 'speaking' && yours) {
        glide(() => yours.el.classList.add('is-past'));
        dismissIn(yours, Math.max(0.5, opt.hold - (performance.now() - yours.finalAt) / 1000), 'in');
      }
      if (next === 'idle') { dismissIn(yours, opt.linger, 'in'); if (reply && !captions.busy) dismissIn(reply, opt.linger, 'up'); }
      if (next === 'muted') captions.clear();
      return captions;
    },

    set(changes) { Object.assign(opt, changes); live.setAttribute('aria-live', opt.live ? 'polite' : 'off'); paint(); return captions; },
    clear() { for (const t of [...turns]) { drop(t.pacing); dismiss(t, t.who === 'user' ? 'in' : 'up'); } return captions; },
    destroy() { timers.forEach(clearTimeout); cancelAnimationFrame(raf); root.remove(); },
  };
  const over = e => { held = e.type === 'pointerover' && !!e.target.closest?.('.cap-line'); };
  root.addEventListener('pointerover', over); root.addEventListener('pointerleave', over);
  paint();
  return captions;
}
