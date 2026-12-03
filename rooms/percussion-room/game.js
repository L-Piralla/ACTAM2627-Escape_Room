/* =========================================================
   Percussion room – secret drumkit, groove and variants
   Kit     = kick, snare, closed_hat (always) + 3 random extras
   Groove  = 2 bars: one of GROOVES for the base 3, plus the extras
   Variant = one version of each piece's sample, picked at random
   Patterns are 16 steps per bar: "." rest, "x" hit, "X" accent.
   ========================================================= */

const BASE = ['kick', 'snare', 'closed_hat'];   // always in the kit
const EXTRAS = ['open_hat', 'tom_high', 'tom_low', 'ride', 'crash'];    // 3 of these are added
const ALL_PARTS = [...BASE, ...EXTRAS];

// versions of every sample: "original" is samples/<part>.wav,
// the others are samples/variants/<part>_<variant>.wav
const VARIANTS = ['original', 'pitch_down', 'pitch_up', 'short', 'long', 'dark'];

const SILENCE = '................';
const H4  = 'x...x...x...x...';   // quarter-note
const H8  = 'x.x.x.x.x.x.x.x.';   // straight eighth-note
const H16 = 'XxxxXxxxXxxxXxxx';   // sixteenth-note, accent on the beat

// name: [bpm, kick, snare, closed_hat]
const GROOVES = {
  'rock':            [100, 'x.......x.......', '....x.......x...', H8],
  'rock-pickup':     [100, 'x.......x.x.....', '....x.......x...', H8],
  'disco':           [120, 'x...x...x...x...', '....x.......x...', '..x...x...x...x.'],
  'boom-bap':        [90,  'x.....x.x.......', '....x.......x...', H8],
  'funk-16th':       [100, 'x..x..x...x.....', '....X.......X...', H16],
  'half-time':       [70,  'x.....x.........', '........x.......', H8],
  'reggae':          [75,  '........x.......', '........x.......', H8],
  'motown':          [110, 'x.......x.x.....', '....x.......x...', H4],
  'breakbeat':       [120, 'x.x.......xx....', '....x..x.x..x...', H8],
  'punk':            [140, 'x...x...x...x...', '..x...x...x...x.', H8],
  'funk-ghost':      [95,  'x.....x..x.x....', '....x.......x..x', H16],
  'techno':          [128, 'x...x...x...x...', '........x.......', '..x...x...x...x.'],
  'trap':            [140, 'x.......x.....x.', '........x.......', 'xxxxxxxxxxxxxxxx'],
  'ballad':          [70,  'x.......x.x.....', '....x.......x...', H4],
  'syncopated-rock': [105, 'x..x..x...x.....', '....x.......x...', H8],
  'lofi':            [85,  'x.....x.x.......', '....x.......x..x', 'x.x.x.x.x.x.x.xx'],
  'dance':           [115, 'x..x..x...x..x..', '....x.......x...', H8],
  'tresillo':        [100, 'x..x..x...x.x...', '....x.......x...', H8],
  'slow-rock':       [65,  'x.....x.x.......', '........x.......', H4],
  'offbeat-hats':    [110, 'x.......x.......', '....x.......x...', '..x...x...x...x.'],
};

// possible patterns for the extra pieces (the toms make a fill at the end)
const EXTRA_PATTERNS = {
  open_hat: ['..............X.', '......x.......x.', '..x...x...x...x.'],
  tom_high: ['............xx..', '............x...'],
  tom_low:  ['..............xx', '..............x.'],
  ride:     [H4, H8],
  crash:    ['X...............'],
};

const ACCENT = 1.0, NORMAL = 0.6;   // intensity values to add accents

// random element of a list
const pick = list => list[Math.floor(Math.random() * list.length)];

// remove from a pattern the hits that fall where `other` also plays
const without = (pattern, other) => [...pattern].map((c, i) => other[i] === '.' ? c : '.').join('');

// pick the secret kit, groove and variants
function newGame() {
  const extras = [...EXTRAS].sort(() => Math.random() - 0.5).slice(0, 3);
  const kit = ALL_PARTS.filter(part => BASE.includes(part) || extras.includes(part));   // fixed order
  const name = pick(Object.keys(GROOVES));
  const [bpm, kick, snare, hat] = GROOVES[name];

  // every piece has two bars: [first, second]
  const bars = {
    kick: [kick, kick],
    snare: [snare, snare],
    closed_hat: [hat, hat],
  };

  // the ride replaces the closed hat in the second bar
  if (kit.includes('ride')) {
    bars.ride = [SILENCE, pick(EXTRA_PATTERNS.ride)];
    bars.closed_hat[1] = SILENCE;
  }

  // the open hat replaces the closed hat on the steps where it plays
  if (kit.includes('open_hat')) {
    const open = pick(EXTRA_PATTERNS.open_hat);
    bars.open_hat = [open, kit.includes('ride') ? SILENCE : open];
    bars.closed_hat = bars.closed_hat.map((bar, i) => without(bar, bars.open_hat[i]));
    // the closed hat must still be heard
    if (bars.closed_hat[0] === SILENCE) bars.closed_hat[0] = H4;
  }

  // the crash is on the very first step
  if (kit.includes('crash')) {
    bars.crash = [EXTRA_PATTERNS.crash[0], SILENCE];
    bars.closed_hat[0] = without(bars.closed_hat[0], EXTRA_PATTERNS.crash[0]);
  }

  // tom fill: the hats and the ride stop to leave room for it
  const toms = kit.filter(part => part.startsWith('tom_'));
  for (const tom of toms) bars[tom] = [SILENCE, pick(EXTRA_PATTERNS[tom])];
  if (toms.length) {
    for (const part of ['closed_hat', 'open_hat', 'ride']) {
      if (bars[part]) bars[part][1] = without(bars[part][1], '............xxxx');
    }
  }

  // join the bars and choose a variant for every piece
  const tracks = {};
  const variants = {};
  for (const part of kit) {
    tracks[part] = bars[part].join('');
    variants[part] = pick(VARIANTS);
  }
  return { kit, bpm, tracks, variants };
}

// game 1: compare the ticked pieces with the secret kit
function checkKit(game, parts) {
  const right = parts.filter(part => game.kit.includes(part)).length;
  const wrong = parts.length - right;
  const missing = game.kit.length - right;
  return { ok: wrong === 0 && missing === 0, right, wrong, missing };
}

// game 2: compare the chosen variant of each piece with the secret one
function checkVariants(game, choices) {
  const result = {};   // {part: true / false}
  for (const part of game.kit) result[part] = choices[part] === game.variants[part];
  const right = game.kit.filter(part => result[part]).length;
  return { ok: right === game.kit.length, right, result };
}

// game 3: count the wrong steps of each piece (accents don't count)
// grid: {part: [true, false, ...]}
function checkGroove(game, grid) {
  const errors = {};
  for (const part of game.kit) {
    errors[part] = grid[part].filter((on, i) => on !== (game.tracks[part][i] !== '.')).length;
  }
  return { ok: game.kit.every(part => errors[part] === 0), errors };
}

// game 3: turn the player's grid into patterns, to play it
// (accents are copied from the target, so a correct grid sounds the same)
function gridToTracks(game, grid) {
  const tracks = {};
  for (const part of game.kit) {
    tracks[part] = grid[part].map((on, i) => {
      if (!on) return '.';
      return game.tracks[part][i] === 'X' ? 'X' : 'x';
    }).join('');
  }
  return tracks;
}
