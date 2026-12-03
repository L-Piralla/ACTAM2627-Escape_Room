/* =========================================================
   Percussion room – build samples/<part>.wav from the
   multi-microphone pack in audio/ (needs ffmpeg).
   Run:  node rooms/percussion-room/tools/build-samples.js
   Also writes samples/variants/<part>_<variant>.wav.
   Edit MIXES to change the balance, then run it again.
   ========================================================= */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOM = path.join(__dirname, '..');
const PACK = path.join(ROOM, '../../audio/Free Drum Samples by DrumThrash');
const RATE = 48000;

// hit: which drum of the pack. mics: gain per microphone (1 = as recorded).
// peak: final level of the file. max: longest allowed length in seconds.
// eq (optional): ffmpeg audio filter applied to the mix and so to its variants.
const room = { Overs: 0.7, Natural: 0.3 };
const MIXES = {
  kick:       { hit: 'KickA-Hard',  peak: 0.90, max: 1.5, mics: { KickIn: 1, KickOut: 0.8, ...room } },
  snare:      { hit: 'SnareA-Hard', peak: 0.80, max: 1.5, mics: { SnareTop: 1, SnareBot: 0.5, ...room } },
  closed_hat: { hit: 'Hat-Closed',  peak: 0.35, max: 0.8, mics: { Hat: 0.8, ...room } },
  open_hat:   { hit: 'Hat-OpenMed', peak: 0.40, max: 1.2, mics: { Hat: 0.8, ...room } },
  tom_high:   { hit: 'Tom1',        peak: 0.75, max: 2.0, mics: { T1: 1, ...room } },
  tom_low:    { hit: 'Tom4',        peak: 0.75, max: 2.5, mics: { T2: 1, ...room },
                eq: 'highpass=f=80' },            // tames the head's hum around 55 Hz
  ride:       { hit: 'Ride',        peak: 0.40, max: 3.0, mics: { ...room } },
  crash:      { hit: 'CrashA',      peak: 0.60, max: 4.0, mics: { ...room } },
};

const file = (hit, take, mic) =>
  path.join(PACK, `DT-${mic}`, `${hit}-${String(take).padStart(3, '0')}-${mic}.wav`);

// Interleaved stereo floats
function read(name) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', name, '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-'],
    { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

const peakOf = data => data.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

// The take with the median loudness on the overheads (avoids odd ones out)
function medianTake(hit) {
  const takes = [];
  for (let n = 1; fs.existsSync(file(hit, n, 'Overs')); n++) {
    takes.push({ n, power: read(file(hit, n, 'Overs')).reduce((s, x) => s + x * x, 0) });
  }
  if (!takes.length) throw new Error('no takes found for ' + hit);
  takes.sort((a, b) => a.power - b.power);
  return takes[Math.floor(takes.length / 2)].n;
}

function mixDown({ hit, mics }, take) {
  const overs = read(file(hit, take, 'Overs'));
  const out = new Float32Array(overs.length);
  const onset = overs.findIndex(x => Math.abs(x) > 0.1 * peakOf(overs)) & ~1;

  for (const [mic, gain] of Object.entries(mics)) {
    const data = mic === 'Overs' ? overs : read(file(hit, take, mic));
    // flip a mic that is out of phase with the overheads during the attack (first 50 ms)
    let dot = 0;
    for (let i = onset; i < onset + RATE * 0.1 && i < data.length; i++) dot += data[i] * overs[i];
    const sign = dot < 0 ? -1 : 1;
    for (let i = 0; i < out.length && i < data.length; i++) out[i] += sign * gain * data[i];
  }
  return out;
}

// Cut the silence before and after, fade the end, set the peak level
// exact (optional): force this length in seconds instead of cutting at the silence
function finish(data, peak, max, exact) {
  const top = peakOf(data);
  const first = data.findIndex(x => Math.abs(x) > top * 0.01);
  const start = Math.max(0, (first >> 1) - RATE * 0.001);           // in frames
  let last = data.length - 1;
  while (last > 0 && Math.abs(data[last]) < top * 0.002) last--;
  const frames = exact ? Math.round(exact * RATE)
    : Math.floor(Math.min((last >> 1) - start, max * RATE));
  const fade = Math.floor(Math.max(0.05 * RATE, frames * 0.3));

  const out = data.slice(start * 2, (start + frames) * 2);
  const gain = peak / peakOf(out);
  for (let f = 0; f < frames; f++) {
    const env = Math.min(1, f / 24, ((frames - 1 - f) / fade) ** 2);
    out[2 * f] *= gain * env;
    out[2 * f + 1] *= gain * env;
  }
  return out;
}

// 16-bit stereo WAV
function writeWav(name, data) {
  const buf = Buffer.alloc(44 + data.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + data.length * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(data.length * 2, 40);
  data.forEach((x, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
  fs.writeFileSync(name, buf);
}

/* ---------- Alternative versions: one property changed at a time ----------
   They are exaggerated on purpose: recognising them matters more than realism. */
// part: [pitch_down, pitch_up] in semitones. Low drums go further up than down:
// their pitch is hard to hear, and much lower would vanish on small speakers.
const SEMITONES = {
  kick:     [-8, 16],  snare:      [-9, 9],  closed_hat: [-9, 9],
  open_hat: [-9, 9],   tom_high:   [-9, 10], tom_low:    [-7, 14],
  ride:     [-9, 9],   crash:      [-9, 9],
};

// Two low-pass stages for a steeper cut
const lowpass = f => `lowpass=f=${f},lowpass=f=${f}`;

const DARK = {                                // part: filter of the dark version
  kick:       lowpass(90),
  snare:      lowpass(700),
  closed_hat: lowpass(3000),
  open_hat:   lowpass(2500),
  tom_high:   lowpass(300),
  tom_low:    lowpass(110),
  ride:       lowpass(1800),
  crash:      lowpass(1200),
};

// Run an ffmpeg audio filter on interleaved stereo floats
function filter(data, af) {
  const format = ['-f', 'f32le', '-ar', String(RATE), '-ac', '2'];
  const raw = execFileSync('ffmpeg', ['-v', 'error', ...format, '-i', '-', '-af', af, ...format, '-'],
    { input: Buffer.from(data.buffer, data.byteOffset, data.byteLength), maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

// Multiply by a gain that changes over time (t in seconds from the attack)
function shape(data, gainAt) {
  const onset = data.findIndex(x => Math.abs(x) > 0.1 * peakOf(data)) >> 1;
  return data.map((x, i) => x * gainAt(Math.max(0, (i >> 1) - onset) / RATE));
}

// Change the pitch and keep the duration, so the two are never confused
const repitch = (data, semitones) =>
  filter(data, `rubberband=pitch=${2 ** (semitones / 12)}:transients=crisp`);

// Seconds until the sound has dropped 30 dB below its loudest 10 ms
function decayTime(data) {
  const win = RATE / 100 * 2, levels = [];
  for (let i = 0; i + win <= data.length; i += win) {
    levels.push(Math.hypot(...data.subarray(i, i + win)));
  }
  const floor = Math.max(...levels) * 0.0316;
  let last = levels.length - 1;
  while (last > 0 && levels[last] < floor) last--;
  return (last + 1) / 100;
}

// Keep the attack as it is and play what follows `times` slower
function stretchTail(data, times) {
  const onset = data.findIndex(x => Math.abs(x) > 0.1 * peakOf(data)) & ~1;
  const from = onset + RATE * 0.03 * 2;                 // end of the attack
  const fade = RATE * 0.01 * 2;                         // crossfade
  const tail = filter(data.slice(from), `rubberband=tempo=${1 / times}:transients=smooth`);
  const out = new Float32Array(from + tail.length);
  out.set(data.subarray(0, from + fade));
  for (let i = 0; i < tail.length; i++) {
    const mix = Math.min(1, i / fade);
    out[from + i] = (1 - mix) * out[from + i] + mix * tail[i];
  }
  return out;
}

// mixed: the full length mix; base: the finished original sample
function variants(part, mixed, base, { peak, max }) {
  const length = base.length / 2 / RATE;
  const decay = decayTime(base);
  return {
    pitch_down: finish(repitch(mixed, SEMITONES[part][0]), peak, max, length),
    pitch_up:   finish(repitch(mixed, SEMITONES[part][1]), peak, max, length),
    short:      finish(shape(mixed, t => Math.exp(-t / (decay * 0.05))), peak, decay * 0.3),
    long:       finish(stretchTail(mixed, 3.5), peak, Math.min(6, max * 3)),
    dark:       finish(filter(mixed, DARK[part]), peak, max, length),
  };
}

const VARIANT_DIR = path.join(ROOM, 'samples', 'variants');
fs.mkdirSync(VARIANT_DIR, { recursive: true });

for (const [part, mix] of Object.entries(MIXES)) {
  const take = medianTake(mix.hit);
  let mixed = mixDown(mix, take);
  if (mix.eq) mixed = filter(mixed, mix.eq);
  const data = finish(mixed, mix.peak, mix.max);
  writeWav(path.join(ROOM, 'samples', part + '.wav'), data);
  const seconds = d => d.length / 2 / RATE;
  const made = Object.entries(variants(part, mixed, data, mix)).map(([name, alt]) => {
    writeWav(path.join(VARIANT_DIR, `${part}_${name}.wav`), alt);
    return `${name} ${seconds(alt).toFixed(2)}`;
  });
  console.log('   ' + made.join(', '));
  console.log(`${part.padEnd(11)} ${mix.hit} take ${take}  ${(data.length / 2 / RATE).toFixed(2)} s  [${Object.keys(mix.mics).join(' + ')}]`);
}
