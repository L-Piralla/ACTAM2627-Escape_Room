/* =========================================================
   Piano room – secret track, practice material and checks
   Track   = one of TRACKS, picked at random at every visit: 4 chords of 2 beats = 8 beats = 2 bars of 4/4
   Game 1  = 3 practice pieces + the track   (which block is the left / the right hand?)
   Game 2  = 4 melodies of growing difficulty (duple or triple? major or minor?); the last one is the track
   Game 3  = 5 chords of growing difficulty + 1 chord of the track
   Game 4  = free: the player writes the track, nothing to check
   A note is a MIDI number (60 = C4, 69 = A4 = 440 Hz). A clip is a list of events in beats.
   ========================================================= */

// The track lasts TRACK_BEATS beats at BPM. It MUST last as long as the drummer's groove
// (2 bars of 16 steps), because the two are played together: BPM must be the drummer's tempo.
const BPM = 100;
const TRACK_BEATS = 8;

const ACCENT = 1.0, NORMAL = 0.6;   // gains: the melody (right hand) is louder than the chords (left hand)

// random element of a list / shuffled copy of a list
const pick = list => list[Math.floor(Math.random() * list.length)];
const shuffle = list => [...list].sort(() => Math.random() - 0.5);

/* ---------- Notes ---------- */
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const nm   = m => NOTE[m % 12];                           // note name (the pitch class)
const nmo  = m => nm(m) + (Math.floor(m / 12) - 1);       // note name + octave
const freq = m => 440 * 2 ** ((m - 69) / 12);             // frequency in Hz

/* ---------- Chords ---------- */
// Triad types: [name, intervals in semitones from the root]
const Q = { M: ['major', [0, 4, 7]], m: ['minor', [0, 3, 7]], d: ['diminished', [0, 3, 6]],
            A: ['augmented', [0, 4, 8]], S: ['sus4', [0, 5, 7]] };
const TRI = ['0,4,7', '0,3,7', '0,3,6', '0,4,8'];   // triads that the wrong notes of game 3 must never form

const place = m => ((m - 65) % 12 + 12) % 12 + 65;   // brings a note into the range 65–76 (the right hand)

/* ---------- Clips (lesson 7): events with an onset in beats ---------- */
// event: some notes, from an onset for a length (in beats), at a gain
const ev = (notes, onset, length, gain) => ({ notes: [].concat(notes), onset, length, gain });
// clip: a list of events and a length in beats (where the next clip starts)
const clip = (events, length) => ({ events, length });
const hit  = (notes, length, gain = NORMAL) => clip([ev(notes, 0, length, gain)], length);   // one chord or one note
const rest = length => clip([], length);
// then (a >> b): b starts when a ends
const then = (a, b) => clip([...a.events, ...b.events.map(e => ({ ...e, onset: e.onset + a.length }))], a.length + b.length);
// together (a | b): the events of both
const together = (a, b) => clip([...a.events, ...b.events], Math.max(a.length, b.length));
// a list [[note, onset, length], ...] as a clip
const part = (list, gain) => clip(list.map(([m, s, d]) => ev(m, s, d, gain)), Math.max(...list.map(([, s, d]) => s + d)));
// one bar of 2 beats: a chord (or null) in the left hand, 2 melody notes (or null) in the right hand
const barOf = (l, a, b) => together(l ? hit(l, 2) : rest(2),
                                    then(a == null ? rest(1) : hit(a, 1, ACCENT), b == null ? rest(1) : hit(b, 1, ACCENT)));

/* ---------- The track: made at random at every visit ---------- */
// chord(root, type, left hand notes, 1st melody note, 2nd melody note)
const chord = (r, q, l, a, b) => ({ r, q, l, a, b });

// The tracks, written by hand: name: [mode, 4 chords]. One is picked at random at every visit.
// Mode: 'M' = major, 'm' = minor. Each chord: chord(root, type, left hand, 1st melody note, 2nd melody note).
// The left hand is always below E4 (64) and the right hand from F4 (65) up.
const TRACKS = {
  'pop-axis'      : ['M', [chord(0, 'M', [48, 52, 55], 69, 72),
                          chord(9, 'm', [45, 48, 52], 68, 69),
                          chord(5, 'M', [53, 57, 60], 76, 77),
                          chord(7, 'M', [55, 59, 62], 76, 79)]],
  'sunny'         : ['M', [chord(7, 'M', [55, 59, 62], 67, 71),
                          chord(2, 'M', [50, 54, 57], 72, 69),
                          chord(4, 'm', [52, 55, 59], 75, 76),
                          chord(0, 'M', [48, 52, 55], 71, 67)]],
  'jazz-turn'     : ['M', [chord(4, 'm', [52, 55, 59], 74, 71),
                          chord(9, 'M', [45, 49, 52], 71, 73),
                          chord(2, 'M', [50, 54, 57], 72, 74),
                          chord(11, 'm', [47, 50, 54], 69, 71)]],
  'augmented'     : ['M', [chord(9, 'M', [45, 49, 52], 66, 69),
                          chord(9, 'A', [45, 49, 53], 68, 65),
                          chord(2, 'M', [50, 54, 57], 76, 78),
                          chord(2, 'm', [50, 53, 57], 72, 69)]],
  'sus-lift'      : ['M', [chord(10, 'S', [46, 51, 53], 68, 70),
                          chord(10, 'M', [46, 50, 53], 72, 70),
                          chord(3, 'M', [51, 55, 58], 73, 70),
                          chord(5, 'M', [53, 57, 60], 75, 77)]],
  'epic-minor'    : ['m', [chord(9, 'm', [45, 48, 52], 69, 72),
                          chord(5, 'M', [53, 57, 60], 65, 69),
                          chord(0, 'M', [48, 52, 55], 74, 76),
                          chord(7, 'M', [55, 59, 62], 76, 71)]],
  'classic-minor' : ['m', [chord(2, 'm', [50, 53, 57], 72, 69),
                          chord(7, 'm', [55, 58, 62], 66, 67),
                          chord(9, 'M', [45, 49, 52], 66, 69),
                          chord(2, 'm', [50, 53, 57], 72, 69)]],
  'andalusian'    : ['m', [chord(4, 'm', [52, 55, 59], 75, 71),
                          chord(2, 'M', [50, 54, 57], 72, 74),
                          chord(0, 'M', [48, 52, 55], 72, 67),
                          chord(11, 'M', [47, 51, 54], 71, 75)]],
  'half-dim'      : ['m', [chord(7, 'm', [55, 58, 62], 67, 70),
                          chord(9, 'd', [45, 48, 51], 66, 69),
                          chord(2, 'M', [50, 54, 57], 71, 66),
                          chord(7, 'm', [55, 58, 62], 65, 70)]],
  'dark-rise'     : ['m', [chord(0, 'm', [48, 51, 55], 70, 72),
                          chord(3, 'M', [51, 55, 58], 75, 79),
                          chord(8, 'M', [56, 60, 63], 68, 72),
                          chord(7, 'M', [55, 59, 62], 76, 71)]]
};

/* ---------- Game 1: three practice pieces ---------- */
// [note, onset in beats, length in beats], one list for each hand
const PIECES = [
  { bpm: 120,    // easy: the left hand walks under the melody
    L: [[48, 0, 1], [55, 1, 1], [52, 2, 1], [55, 3, 1], [43, 4, 1], [50, 5, 1], [47, 6, 1], [50, 7, 1]],
    R: [[72, 0, 1], [76, 1, 1], [79, 2, 1], [76, 3, 1], [74, 4, 1], [71, 5, 1], [74, 6, 2]] },
  { bpm: 133,    // medium: syncopated bass with octave jumps
    L: [[45, 0, .75], [57, .75, .25], [52, 1, .5], [57, 1.5, .5], [41, 2, .75], [53, 2.75, .25], [48, 3, .5], [53, 3.5, .5], [48, 4, .75], [60, 4.75, .25], [55, 5, .5], [60, 5.5, .5], [43, 6, .75], [55, 6.75, .25], [50, 7, .5], [55, 7.5, .5]],
    R: [[76, 0, 1], [72, 1, 1], [69, 2, 1], [72, 3, 1], [76, 4, 1], [79, 5, 1], [74, 6, 1], [71, 7, 1]] },
  { bpm: 133,    // hard: the bass line goes over the melody (notes higher than the right hand)
    L: [[48, 0, .5], [55, .5, .5], [72, 1, .5], [76, 1.5, .5], [43, 2, .5], [50, 2.5, .5], [74, 3, .5], [79, 3.5, .5], [45, 4, .5], [52, 4.5, .5], [72, 5, .5], [76, 5.5, .5], [41, 6, .5], [48, 6.5, .5], [69, 7, .5], [77, 7.5, .5]],
    R: [[64, 0, .5], [67, .5, .5], [65, 1, .5], [64, 1.5, .5], [62, 2, .5], [59, 2.5, .5], [62, 3, .5], [67, 3.5, .5], [64, 4, .75], [60, 4.75, .25], [62, 5, .5], [64, 5.5, .5], [65, 6, .5], [64, 6.5, .5], [62, 7, .5], [60, 7.5, .5]] }
];

/* ---------- Game 2: four melodies ---------- */
// Three practice melodies (about 10 seconds each); the 4th is the track itself, played twice.
// beats: 3 = triple (waltz: bass, chord, chord), 4 = duple (march: bass, chord, bass, chord)
// bars: [bass note, chord type] for each bar. tune: [note, onset in beats, length in beats]
const MELODIES = [
  { bpm: 108, beats: 3, mode: 'M',      // easy: C major waltz
    bars: [[48, 'M'], [48, 'M'], [53, 'M'], [48, 'M'], [43, 'M'], [48, 'M']],
    tune: [[67, 0, 1], [72, 1, 1], [76, 2, 1], [79, 3, 2], [76, 5, 1], [77, 6, 1], [72, 7, 1], [69, 8, 1],
           [72, 9, 1], [76, 10, 1], [72, 11, 1], [74, 12, 1], [71, 13, 1], [67, 14, 1], [72, 15, 3]],
    w: 'Strong beat every 3 (ONE-two-three): triple meter, a waltz. C, F and G major chords sound bright: major key.' },
  { bpm: 100, beats: 4, mode: 'm',      // medium: A minor, duple
    bars: [[45, 'm'], [50, 'm'], [52, 'M'], [45, 'm']],
    tune: [[76, 0, 1.5], [74, 1.5, .5], [72, 2, 1], [69, 3, 1], [77, 4, 1], [74, 5, 1], [69, 6, .5], [72, 6.5, .5], [74, 7, 1],
           [76, 8, 1], [80, 9, 1], [76, 10, 1], [71, 11, 1], [72, 12, 1], [69, 13, 3]],
    w: 'Strong beat every 2 (bass on 1 and 3): duple meter, 4/4. A and D minor sound dark, and the G# in the E chord leads home: minor key.' },
  { bpm: 108, beats: 3, mode: 'm',      // hard: A minor waltz that sounds major (III and VI degrees)
    bars: [[45, 'm'], [48, 'M'], [41, 'M'], [48, 'M'], [52, 'M'], [45, 'm']],
    tune: [[69, 0, 1], [72, 1, 1], [76, 2, 1], [79, 3, 1], [76, 4, .5], [72, 4.5, .5], [76, 5, 1], [77, 6, 1], [72, 7, 1], [69, 8, 1],
           [72, 9, 1], [76, 10, .5], [79, 10.5, .5], [76, 11, 1], [80, 12, 1], [76, 13, 1], [71, 14, 1], [69, 15, 3]],
    w: 'Triple meter (3/4). The C and F major chords fool the ear, but the melody starts and ends on A, and E major (with G#) leads home: minor key.' }
];

// one bar of the left hand: the bass note on the strong beats, the chord above it on the others
const barLeft = (beats, root, q) => {
  const triad = Q[q][1].map(i => root + 12 + i);
  const beat = k => (beats === 3 ? k === 0 : k % 2 === 0) ? hit(root, 1, ACCENT) : hit(triad, 1, NORMAL);
  return [...Array(beats).keys()].map(beat).reduce(then);
};

/* ---------- Game 3: chords ---------- */
// the chord types of the practice rounds, from the easiest to the hardest to hear
const LADDER2 = ['M', 'm', 'S', 'd', 'A'];

// a random chord of the given type, for the warm-up
function warmChord(q) {
  const r = 57 + Math.floor(Math.random() * 8), [name, intervals] = Q[q];
  return { s: false, q, t: name + ' triad', n: nm(r) + ' ' + name, c: intervals.map(i => r + i) };
}

// how many of the 3-note subsets of 5 notes are triads (of the types in TRI and of type q)
function countTriads(notes, q) {
  let n = 0;
  const pcs = notes.map(m => m % 12), types = [...TRI, Q[q][1].join()];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++) {
    const s = [pcs[i], pcs[j], pcs[k]];
    if (s.some(r => types.includes(s.map(x => (x - r + 12) % 12).sort((a, b) => a - b).join()))) n++;
  }
  return n;
}

// the 5 notes to choose from: the 3 of the chord + 2 that never form another triad
function options(c, q) {
  for (const [lo, hi] of [[Math.max(41, Math.min(...c) - 3), Math.min(81, Math.max(...c) + 3)], [41, 81]]) {
    const cand = [], good = [];
    for (let m = lo; m <= hi; m++) if (!c.some(x => x % 12 === m % 12)) cand.push(m);
    cand.forEach((a, i) => cand.slice(i + 1).forEach(b => {
      const o = [...c, a, b].sort((x, y) => x - y);
      if (a % 12 !== b % 12 && countTriads(o, q) === 1) good.push(o);
    }));
    if (good.length) return pick(good);
  }
  return [...c, c[0] + 12, c[1] + 12].sort((x, y) => x - y);
}

// pick the secret track and the material of the four games
function newGame() {
  const name = pick(Object.keys(TRACKS));
  const [mode, track] = TRACKS[name];
  const left  = track.map(c => hit(c.l, 2)).reduce(then);
  const right = track.flatMap(c => [hit(c.a, 1, ACCENT), hit(c.b, 1, ACCENT)]).reduce(then);
  const trackClip = together(left, right);

  const pieces = PIECES.map(p => ({ bpm: p.bpm, left: part(p.L, NORMAL), right: part(p.R, ACCENT) }));
  pieces.push({ bpm: BPM, left, right });

  // game 2: the three practice melodies, then the track played twice (always duple: 4/4)
  const melodies = MELODIES.map(m => ({
    bpm: m.bpm, meter: m.beats === 3 ? 'ter' : 'bin', mode: m.mode, w: m.w,
    clip: together(m.bars.map(([root, q]) => barLeft(m.beats, root, q)).reduce(then), part(m.tune, ACCENT))
  }));
  melodies.push({ bpm: BPM, meter: 'bin', mode, clip: then(trackClip, trackClip),
                  w: `Two bars of 4/4, a chord every 2 beats: duple meter. The key is ${mode === 'M' ? 'major' : 'minor'}.` });

  // game 3: chord types from the easiest to the hardest to hear, then one chord of the track
  const k = Math.floor(Math.random() * track.length);
  const chords = [...LADDER2.map(warmChord),
                  { s: true, k: k + 1, q: track[k].q, n: nm(track[k].r) + ' ' + Q[track[k].q][0], c: track[k].l }];
  chords.forEach(item => item.o = options(item.c, item.q));

  return { bpm: BPM, name, track, mode, left, right, clip: trackClip, pieces, melodies, chords };
}

/* ---------- Checks ---------- */
// game 1: the left block must be in the left hand and the right block in the right hand
const checkHands = placed => placed.L === 'L' && placed.R === 'R';

// game 2: the meter ('bin' = duple or 'ter' = triple) and the mode ('M' or 'm') must both be right
const checkMelody = (item, meter, mode) => meter === item.meter && mode === item.mode;

// game 3: the three chosen notes must be the notes of the chord
const checkChord = (item, notes) => [...notes].sort((a, b) => a - b).join() === item.c.join();

// game 4: turn the player's notes into a clip, to play it. mine = {L: [[notes] x 4 bars], R: [[note | null, note | null] x 4 bars]}
function mineToClip(mine) {
  return [0, 1, 2, 3].map(b => barOf(mine.L[b].length ? [...mine.L[b]].sort((x, y) => x - y) : null, mine.R[b][0], mine.R[b][1])).reduce(then);
}
