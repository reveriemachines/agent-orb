# Agent orb captions

An animated presence for a voice agent, with live captions above it. The form shows what the agent is doing (idle, listening, thinking, speaking, muted) and moves with the sound. The captions show only the most recent words, then dissolve.

**[Live demo](https://reveriemachines.github.io/agent-orb/)**

Plain JavaScript and WebGL2. No dependencies and no build step.

| File | What it is |
|---|---|
| `orb.js` | The animated forms and color sets |
| `captions.js` | The captions. Uses the color sets from `orb.js` |
| `index.html` | A demo with a simulated conversation and controls for everything |

## Run the demo

The files are ES modules, so they need a local server. Opening `index.html` straight from Finder won't work.

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Use it

```html
<div id="words" style="height:5.6em;font-size:21px"></div>
<div id="orb" style="width:420px;height:420px"></div>

<script type="module">
  import { createOrb } from './orb.js';
  import { createCaptions } from './captions.js';

  const look = { palette: 'tide', onLight: false };
  const orbEl = document.querySelector('#orb');
  const orb = createOrb(orbEl, { form: 'flock', ...look });
  const captions = createCaptions(document.querySelector('#words'), { ...look, form: orbEl });

  // one call moves both
  const setState = s => { orb.setState(s); captions.setState(s); };
  setState('idle');
</script>
```

Both containers need a size. The background is transparent.

### Sound

```js
orb.attach('mic', micStream);      // heard while listening
orb.attach('voice', ttsAudioEl);   // heard while speaking
orb.setLevel(0.4);                 // or push a level from 0 to 1 yourself, about 20 or more times a second
```

Browsers allow the microphone only on `https` pages and on `localhost`. Opening the page from another device over plain `http` will work, but without the mic.

### Text

Send the whole text so far each time, not just the new part.

```js
captions.user('set a time or');                        // every partial transcript
captions.user('Set a timer.', { final: true });        // corrections replace only the words that changed

captions.agent('One timer, ');                         // the reply as it streams in
captions.agent('One timer, set.', { final: true });
captions.agent(reply, { spoken: charactersSpoken });   // exact sync, if your voice engine reports progress
```

Without `spoken`, the reply appears at an estimated speaking pace, which can drift from the real voice on long answers.

## Forms

| Forms | Look |
|---|---|
| `flock` `drift` `duet` `orbit` | Tens of thousands of small dots. Each syllable crosses them as a wave |
| `ribbon` `bloom` `vortex` `stream` | Folded silk, petals, particles and threads, in 3D |
| `silk` `halo` `dust` | The first three: a glass ball, a ring and a particle cloud |
| `mixed` | A different form for each state, each turning into the next |

To choose the forms in a mix, pass an object. Any form from the first two rows works.

```js
form: { idle: 'bloom', listening: 'stream', thinking: 'vortex', speaking: 'ribbon' }
```

## Colors

`tide` `ember` `moss` `pearl` `dusk` `lagoon` `orchid` `citrus` `glacier` `velvet`

You can also pass four hex colors, a deep one and then three light ones, or a different set for each state:

```js
palette: ['#06303d', '#17dccb', '#ff6a55', '#ffe3ad']
palette: { idle: 'glacier', listening: 'lagoon', thinking: 'orchid', speaking: 'ember' }
```

Give the orb and the captions the same `palette` and `onLight` values.

## Options

Any of these can be changed later with `orb.set({ ... })` or `captions.set({ ... })`.

**`createOrb(element, options)`**

| Option | Default | |
|---|---|---|
| `form` | `'silk'` | See Forms |
| `palette` | `'tide'` | See Colors |
| `state` | `'idle'` | State to start in |
| `energy` | `1` | How strongly it reacts to sound |
| `speed` | `1` | Overall motion speed |
| `dotSize` | `1` | For `flock`, `drift`, `duet` and `orbit` |
| `onLight` | `false` | `true` on a light background |
| `maxFps` | `60` | Idle never goes above 30 |
| `maxPixelRatio` | `2` | Lower it to `1` to draw far fewer pixels |
| `stats` | `false` | Adds GPU time to `orb.stats` where the browser can measure it. Set it when creating the orb |

**`createCaptions(element, options)`**

| Option | Default | |
|---|---|---|
| `palette`, `onLight` | as above | |
| `form` | `null` | The orb's element, so your words know where to sink |
| `chars` | `78` | Most characters of a reply on screen at once, about two lines |
| `pace` | `1` | Speed of the reply when `spoken` isn't given |
| `hold` | `2.6` | Seconds your words stay readable, however fast the answer comes |
| `linger` | `5` | Seconds the last words stay once everything is quiet |
| `onWord` | `null` | Called with each word of the reply as it appears |
| `live` | `false` | `true` to announce captions to screen readers |

## Good to know

- **Listening shouldn't depend on this page.** Browsers pause animation in hidden tabs, so keep wake word detection in the backend and send the page states, levels and text.
- **It gives way when the GPU is busy.** If frames slip, for example while a local model is generating, it lowers its resolution and recovers later. Muted stops drawing completely.
- **Reduced motion is respected** in both files.
- **Font:** the demo uses Albert Sans from Google Fonts, so it needs a connection for that. `captions.js` uses whatever font the page uses.

## License

[MIT](LICENSE)
