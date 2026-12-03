/* =========================================================
   Percussion room – Audio (Web Audio API, sample based)
   Each piece has samples/<part>.wav plus its alternative versions
   in samples/variants/. Needs game.js (gain constants).
   ========================================================= */

const SAMPLE_DIR = 'samples/';

let audioCtx = null;

// One shared AudioContext (browsers only let it play after a user gesture)
function getCtx() {
  audioCtx = audioCtx || new AudioContext();
  return audioCtx;
}

// Path of a piece in one of its variants (without extension)
const sampleName = (part, variant = 'original') =>
  variant === 'original' ? part : 'variants/' + part + '_' + variant;

// Each sample is fetched and decoded only once
const sampleCache = new Map();

function loadSample(part, variant) {
  const name = sampleName(part, variant);
  if (!sampleCache.has(name)) {
    const promise = fetch(SAMPLE_DIR + name + '.wav').then(async res => {
      if (!res.ok) throw new Error(name + '.wav: HTTP ' + res.status);
      return getCtx().decodeAudioData(await res.arrayBuffer());
    });
    promise.catch(() => sampleCache.delete(name));   // allow a retry
    sampleCache.set(name, promise);
  }
  return sampleCache.get(name);
}

// Play one drum piece, in the given variant
async function playPart(part, variant) {
  const ctx = getCtx();
  ctx.resume();                      // inside the click, before any await
  const src = ctx.createBufferSource();
  src.buffer = await loadSample(part, variant);
  src.connect(ctx.destination);
  src.start();
}

// Render the groove as a seamless loop (tails wrap around).
// variants: {part: variant}; by default the secret ones, i.e. the target groove.
async function getGrooveBuffer(game, variants = game.variants) {
  const parts = Object.keys(game.tracks);
  // sounds[p] is the decoded sample of parts[p]
  const sounds = await Promise.all(parts.map(part => loadSample(part, variants[part])));
  const steps = game.tracks.kick.length;
  const sampleRate = getCtx().sampleRate;           // decoded samples already use this rate
  const stepLen = Math.round(60 / game.bpm / 4 * sampleRate);   // a step is a sixteenth note
  const total = stepLen * steps;
  const channels = Math.max(...sounds.map(s => s.numberOfChannels));
  const out = getCtx().createBuffer(channels, total, sampleRate);

  // Mix: add every hit of every piece into the output, channel by channel
  let peak = 0;
  for (let ch = 0; ch < channels; ch++) {
    const master = out.getChannelData(ch);
    parts.forEach((part, p) => {
      const sound = sounds[p].getChannelData(Math.min(ch, sounds[p].numberOfChannels - 1));
      [...game.tracks[part]].forEach((hit, step) => {
        if (hit === '.') return;
        const gain = hit === 'X' ? ACCENT : NORMAL;
        // "% total" makes the tail of the last hits wrap to the start: a seamless loop
        for (let i = 0; i < sound.length; i++) {
          master[(step * stepLen + i) % total] += gain * sound[i];
        }
      });
    });
    for (const x of master) peak = Math.max(peak, Math.abs(x));
  }

  // Turn down only if the mix would clip
  if (peak > 0.9) {
    for (let ch = 0; ch < channels; ch++) {
      const data = out.getChannelData(ch);
      for (let i = 0; i < total; i++) data[i] *= 0.9 / peak;
    }
  }
  return out;
}

window.getCtx = getCtx;
window.loadSample = loadSample;
window.playPart = playPart;
window.getGrooveBuffer = getGrooveBuffer;
