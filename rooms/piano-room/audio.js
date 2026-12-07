/* =========================================================
   Piano room – Audio (Web Audio API, sample based)
   Each piano note is samples/<midi note>.wav (notes 41–81).
   "Piano FF" by jobro (freesound.org), licence CC BY 3.0.
   Needs game.js (gain constants).
   ========================================================= */

const SAMPLE_DIR = 'samples/';
const SUSTAIN = 0.5;     // seconds a note keeps ringing after its length
const FADE = 0.3;        // seconds of the falling gain that ends it
const TAIL = 1.5;        // seconds added after a clip that does not loop, for the last notes to ring

let audioCtx = null;

// One shared AudioContext (browsers only let it play after a user gesture)
function getCtx() {
  audioCtx = audioCtx || new AudioContext();
  return audioCtx;
}

// Each sample is fetched and decoded only once
const sampleCache = new Map();

function loadSample(m) {
  if (!sampleCache.has(m)) {
    const promise = fetch(SAMPLE_DIR + m + '.wav').then(async res => {
      if (!res.ok) throw new Error(m + '.wav: HTTP ' + res.status);
      return getCtx().decodeAudioData(await res.arrayBuffer());
    });
    promise.catch(() => sampleCache.delete(m));      // allow a retry
    sampleCache.set(m, promise);
  }
  return sampleCache.get(m);
}

// Play one piano note (MIDI number), right now
async function playNote(m) {
  const ctx = getCtx();
  ctx.resume();                      // inside the click, before any await
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = await loadSample(m);
  gain.gain.value = NORMAL;
  src.connect(gain).connect(ctx.destination);
  src.start();
}

// Render a clip as a buffer. game: only game.bpm is used. By default the secret track.
// loop = true: a seamless loop (tails wrap around), exactly 8 beats long like the drummer's groove.
// loop = false: the tails of the last notes are added after the end.
async function getGrooveBuffer(game, clip = game.clip, loop = true) {
  const notes = [...new Set(clip.events.flatMap(e => e.notes))];
  // sounds.get(m) is the decoded sample of the note m
  const sounds = new Map(await Promise.all(notes.map(async m => [m, await loadSample(m)])));
  const sampleRate = getCtx().sampleRate;                       // decoded samples already use this rate
  const stepLen = Math.round(60 / game.bpm / 4 * sampleRate);   // a step is a sixteenth note
  const total = stepLen * Math.round(clip.length * 4);          // the clip, in samples
  const size = loop ? total : total + Math.round(TAIL * sampleRate);
  const out = getCtx().createBuffer(1, size, sampleRate);
  const master = out.getChannelData(0);

  // Mix: add every note of every event into the output
  for (const { notes, onset, length, gain } of clip.events) {
    const start = Math.round(onset * 4) * stepLen;
    const hold = Math.round(length * 4) * stepLen + Math.round(SUSTAIN * sampleRate);   // the key goes up here
    const fade = Math.round(FADE * sampleRate);
    for (const m of notes) {
      const sound = sounds.get(m).getChannelData(0);
      const n = Math.min(sound.length, hold + fade);
      for (let i = 0; i < n; i++) {
        const envelope = i < hold ? 1 : 1 - (i - hold) / fade;       // a falling gain, from 1 to 0
        // "% size" makes the tail of the last notes wrap to the start: a seamless loop
        master[(start + i) % size] += gain / Math.sqrt(notes.length) * envelope * sound[i];
      }
    }
  }

  // Turn down only if the mix would clip
  let peak = 0;
  for (const x of master) peak = Math.max(peak, Math.abs(x));
  if (peak > 0.9) {
    for (let i = 0; i < size; i++) master[i] *= 0.9 / peak;
  }
  return out;
}

window.getCtx = getCtx;
window.loadSample = loadSample;
window.playNote = playNote;
window.getGrooveBuffer = getGrooveBuffer;
