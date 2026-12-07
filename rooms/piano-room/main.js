/* =========================================================
   Piano room – game logic (the page, the 4 games, the players)

   The room has four games, each unlocking the next:
     1. Hands   – which block is the left hand, which the right hand?
     2. Melodies – is the meter duple or triple? is the key major or minor?
     3. Chords  – pick the three notes of the chord you hear
     4. Track   – write the target track on the piano (no right or wrong)

   Other files:
     game.js   the secret track, the practice material and the checks
     audio.js  sample loading, playing and rendering of a clip
   ========================================================= */

/* =========================================================
   1. Config and shared state
   ========================================================= */

const LV = ['easy', 'medium', 'hard', 'reference track'];

const WELL = ['Correct! Bass supports, melody sings.',
              'Well done! Structure and melody, split.',
              'Impressive! Even with the hands crossed.',
              'Perfect! Hands found in the reference track.'];

// The "play" triangle drawn inside every listen button
const PLAY_ICON = '<svg viewBox="0 0 20 20"><path d="M4 2L18 10L4 18Z"/></svg>';

// Hook to move on to the next room
window.onRoomComplete = function () { alert('Room complete!'); };

// The secret track and the material of the games for this visit
const game = newGame();

// What the player has done so far
let g1Done = false;                  // game 1 solved
let g2Done = false;                  // game 2 solved
let g3Done = false;                  // game 3 solved
let g4Done = false;                  // game 4 closed with OK (= the room is solved)
let r1, r2, r3;                      // the round in progress in games 1, 2 and 3
const mine = { L: [[], [], [], []], R: [[null, null], [null, null], [null, null], [null, null]] };   // game 4: the player's notes
let cell = { h: 'L', b: 0, i: 0 };   // game 4: the selected box (hand, bar, note)

/* =========================================================
   2. Small DOM helpers
   ========================================================= */

const $  = id  => document.getElementById(id);
const $$ = sel => [...document.querySelectorAll(sel)];

// Write a message in the status line of a section: 'player', 1, 2, 3 or 4.
// bad = true shows it as an error / wrong answer; no message clears the line.
function setStatus(section, msg = '', bad = false) {
  const el = $('status-' + section);
  el.textContent = msg;
  el.className = bad ? 'status bad' : 'status';
}

// Handler for a failed audio call, to use as: somePromise.catch(audioError(2))
const audioError = section => e => setStatus(section, 'Audio error: ' + e.message, true);

// Shake a box to signal a wrong answer
function shake(el) {
  el.classList.remove('shake');
  void el.offsetWidth;               // forces a reflow, so the animation restarts
  el.classList.add('shake');
}

// Make the next game usable
const unlock = id => $(id).classList.remove('locked');

// Show the "room solved" screen
const winRoom = () => $('win').classList.add('show');

/* =========================================================
   3. Audio helpers shared by the players
   ========================================================= */

// Create/resume the context inside the click, before any await, so the browser still
// counts it as a user gesture.
async function ensureCtx() {
  const ctx = getCtx();
  await ctx.resume();
  return ctx;
}

// A source that plays a rendered track, following the "Loop" checkbox
function createGrooveSource(ctx, buffer) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = $('g-loop').checked;
  src.connect(ctx.destination);
  return src;
}

/* =========================================================
   4. Target track player (top of the page)
   ========================================================= */

let targetBuffer = null;             // the rendered target track (made on first play)
let targetSrc = null;                // the playing source, null when paused / stopped
let targetStarting = false;          // true while the first play is still loading
let targetStartedAt = 0;             // context time at which position 0 of the track was/would be played
let targetOffset = 0;                // where to resume from after a pause (seconds)

function updatePlayer() {
  $('g-play').disabled  = !!targetSrc;
  $('g-pause').disabled = !targetSrc;
}

async function groovePlay() {
  if (targetSrc || targetStarting) return;
  targetStarting = true;
  stopMine();                        // never play the target and my version together
  stopSnippet();
  try {
    const ctx = await ensureCtx();
    targetBuffer = targetBuffer || await getGrooveBuffer(game);

    const src = createGrooveSource(ctx, targetBuffer);
    src.onended = () => {            // only fires on its own when not looping
      if (targetSrc === src) { targetSrc = null; targetOffset = 0; updatePlayer(); }
    };
    src.start(0, targetOffset);
    targetStartedAt = ctx.currentTime - targetOffset;
    targetSrc = src;
    setStatus('player');
  } catch (e) {
    setStatus('player', `Can't load samples (${e.message}). Open the page through a local server.`, true);
  } finally {
    targetStarting = false;
    updatePlayer();
  }
}

// Stop the target track, remembering where it was so "play" can resume from there
function groovePause() {
  if (!targetSrc) return;
  const src = targetSrc;
  targetSrc = null;
  src.onended = null;                // otherwise it would reset the offset
  targetOffset = (getCtx().currentTime - targetStartedAt) % targetBuffer.duration;
  src.stop();
  updatePlayer();
}

/* =========================================================
   5. Short clips (games 1, 2, 3 and 4): a block, a chord, a bar...
   One clip at a time: a new one stops the one that is playing.
   ========================================================= */

let snipSrc = null;                  // the playing source, or null
let snipRequest = 0;                 // bumped on every stop: a render finishing late is dropped

function stopSnippet() {
  snipRequest++;
  if (snipSrc) {
    snipSrc.onended = null;
    snipSrc.stop();
    snipSrc = null;
  }
}

// piece: only piece.bpm is used. section: the status line for the errors
async function playClip(piece, clip, section) {
  stopSnippet();
  stopMine();
  groovePause();
  const request = snipRequest;       // to notice if a stop happens while rendering
  try {
    const ctx = await ensureCtx();
    const buffer = await getGrooveBuffer(piece, clip, false);
    if (request !== snipRequest || targetSrc || targetStarting) return;   // no longer wanted

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.onended = () => { if (snipSrc === src) snipSrc = null; };
    src.start();
    snipSrc = src;
  } catch (e) {
    audioError(section)(e);
  }
}

/* =========================================================
   6. "My version" player (game 4)
   One button plays the track the player is writing. Only one track
   plays at a time, and any change is heard at once (refreshMine).
   ========================================================= */

// For each button: the status line for its errors, and what it plays
const MINE = {
  // game 4: the notes written by the player
  'g4-mine': { section: 4, render: () => getGrooveBuffer(game, mineToClip(mine)) },
};

let mineSrc = null;                  // the playing source, or null
let mineButton = null;               // id of the button whose track is playing (or loading)
let mineStartedAt = 0;               // like targetStartedAt
let mineRequest = 0;                 // bumped on every stop: a render finishing late is dropped

function updateMineButtons() {
  for (const id in MINE) {
    $(id).textContent = mineButton === id ? '■ Stop mine' : '▶ Play mine';
  }
}

function stopMine() {
  mineRequest++;
  if (mineSrc) {
    mineSrc.onended = null;
    mineSrc.stop();
    mineSrc = null;
  }
  mineButton = null;
  updateMineButtons();
}

// offset: seconds into the loop to start from
async function playMine(id, offset = 0) {
  stopMine();
  stopSnippet();
  groovePause();
  mineButton = id;
  updateMineButtons();
  const request = mineRequest;       // to notice if a stop happens while rendering
  try {
    const ctx = await ensureCtx();
    const buffer = await MINE[id].render();
    if (request !== mineRequest || targetSrc || targetStarting) return;   // no longer wanted

    offset %= buffer.duration;
    const src = createGrooveSource(ctx, buffer);
    src.onended = () => { if (mineSrc === src) stopMine(); };
    src.start(0, offset);
    mineStartedAt = ctx.currentTime - offset;
    mineSrc = src;
  } catch (e) {
    stopMine();
    audioError(MINE[id].section)(e);
  }
}

// After a change: if my version is playing, render it again and carry on from the same point
function refreshMine() {
  if (!mineButton) return;
  playMine(mineButton, mineSrc ? getCtx().currentTime - mineStartedAt : 0);
}

const toggleMine = id => mineButton === id ? stopMine() : playMine(id);

/* =========================================================
   7. Game 1: left hand and right hand
   ========================================================= */

function buildHandsGame() {
  startHands(0);
}

// l = 0, 1, 2: the practice pieces; 3: the target track
function startHands(l) {
  const order = shuffle(['L', 'R']);
  r1 = { l, order, lab: { [order[0]]: 'A', [order[1]]: 'B' }, placed: { L: null, R: null }, sel: null, solved: false };
  $('g1-submit').textContent = 'Check';
  setStatus(1, l < 3 ? `Level ${l + 1} (${LV[l]}): listen, then give each block to a hand.`
                     : 'Last one: the reference track. Listen, then give each block to a hand.');
  drawHands();
}

function drawHands() {
  const { l, order, lab, placed, solved } = r1, piece = game.pieces[l];
  const pool = order.filter(k => placed.L !== k && placed.R !== k);
  const blk = k => `<div class="blk${r1.sel === k ? ' sel' : ''}" draggable="${!solved}" data-k="${k}">
                      <span>Block ${lab[k]}</span>
                      <button class="play" type="button" data-p="${k}" aria-label="Play block ${lab[k]}">${PLAY_ICON}</button>
                    </div>`;
  $('hands-area').innerHTML = `
    <p class="round">Piece ${l + 1} of ${game.pieces.length}</p>
    <div class="listen"><span>${l < 3 ? 'Full piece' : 'Reference track'}</span>
      <button class="play" type="button" id="pf" aria-label="Play full piece">${PLAY_ICON}</button></div>
    <div class="pool">${pool.map(blk).join('') || '<em class="help">All blocks placed.</em>'}</div>
    <div class="zones">${['L', 'R'].map(z => `<div class="zone" data-z="${z}"><b>${z === 'L' ? 'Left hand' : 'Right hand'}</b>${placed[z] ? blk(placed[z]) : '<em class="help">drop a block here</em>'}</div>`).join('')}</div>
    <p class="help">Tap a placed block to remove it.</p>`;

  $$('#hands-area [data-p]').forEach(b => b.onclick = e => {
    e.stopPropagation();             // do not select the block
    playClip(piece, piece[b.dataset.p === 'L' ? 'left' : 'right'], 1);
  });
  $('pf').onclick = () => playClip(piece, together(piece.left, piece.right), 1);

  $$('#hands-area .blk').forEach(b => {
    const k = b.dataset.k;
    b.onclick = () => {
      if (solved) return;
      if (placed.L === k) placed.L = null; else if (placed.R === k) placed.R = null; else r1.sel = r1.sel === k ? null : k;
      drawHands();
    };
    b.ondragstart = e => { e.dataTransfer.setData('text', k); r1.sel = null; };
  });
  $$('#hands-area .zone').forEach(z => {
    const put = k => {
      if (solved || !k) return;
      if (placed.L === k) placed.L = null; if (placed.R === k) placed.R = null;
      placed[z.dataset.z] = k; r1.sel = null; drawHands();
    };
    z.onclick = () => put(r1.sel);
    z.ondragover = e => e.preventDefault();
    z.ondrop = e => { e.preventDefault(); put(e.dataTransfer.getData('text')); };
  });
}

function submitHands() {
  if (g1Done) return;
  if (r1.solved) return startHands(r1.l + 1);          // the button said "Next piece"
  if (!r1.placed.L || !r1.placed.R) return setStatus(1, 'Place both blocks, one per hand.', true);

  if (!checkHands(r1.placed)) {
    r1.placed = { L: null, R: null }; r1.sel = null;
    drawHands();
    shake($('game1'));
    return setStatus(1, 'Wrong. Listen again and retry!', true);
  }

  r1.solved = true;
  drawHands();
  if (r1.l < game.pieces.length - 1) {
    $('g1-submit').textContent = 'Next piece';
    return setStatus(1, WELL[r1.l]);
  }

  // solved: freeze this game and open the next one
  g1Done = true;
  setStatus(1, WELL[r1.l] + ' Next game unlocked.');
  $('g1-submit').disabled = true;
  unlock('game2');
  buildRhythmGame();
}

/* =========================================================
   8. Game 2: melodies (meter and mode)
   ========================================================= */

function buildRhythmGame() {
  startRhythm(0);
}

// l = 0 to 2: practice melodies, from the easiest to the hardest; 3: the target track
function startRhythm(l) {
  r2 = { l, meter: null, mode: null, solved: false };
  $('g2-submit').textContent = 'Confirm';
  setStatus(2, l < 3 ? `Melody ${l + 1}: listen, then pick meter and key.`
                     : 'Reference track (played twice): listen, then pick meter and key.');
  drawRhythm();
}

function drawRhythm() {
  const item = game.melodies[r2.l];
  // one choice button: key = 'meter' or 'mode', value = what it means
  const choice = (key, value, label) =>
    `<button class="key nk${r2[key] === value ? ' sel' : ''}" type="button" data-k="${key}" data-v="${value}" ${r2.solved ? 'disabled' : ''}>${label}</button>`;
  $('rhythm-area').innerHTML = `
    <p class="round">Melody ${r2.l + 1} of ${game.melodies.length}</p>
    <div class="listen"><span>The pianist's melody</span>
      <button class="play" type="button" id="g2-hear" aria-label="Play melody">${PLAY_ICON}</button></div>
    <p class="help">The meter is…</p>
    <div class="notes">${choice('meter', 'bin', 'Duple')}${choice('meter', 'ter', 'Triple')}</div>
    <p class="help">The key is…</p>
    <div class="notes">${choice('mode', 'M', 'Major')}${choice('mode', 'm', 'Minor')}</div>`;

  $('g2-hear').onclick = () => playClip(item, item.clip, 2);
  $$('#rhythm-area .nk').forEach(b => b.onclick = () => {
    r2[b.dataset.k] = b.dataset.v;                     // r2.meter or r2.mode
    drawRhythm();
  });
}

function submitRhythm() {
  if (g2Done) return;
  if (r2.solved) return startRhythm(r2.l + 1);         // the button said "Next melody"
  if (!r2.meter || !r2.mode) return setStatus(2, 'Pick both meter and key.', true);

  const item = game.melodies[r2.l];
  if (!checkMelody(item, r2.meter, r2.mode)) {
    shake($('game2'));
    return setStatus(2, 'Wrong. Listen again: strong beat every 2 or 3? Bright or dark?', true);
  }

  r2.solved = true;
  drawRhythm();
  if (r2.l < game.melodies.length - 1) {
    $('g2-submit').textContent = 'Next melody';
    return setStatus(2, `Correct! ${item.w}`);
  }

  // solved: freeze this game and open the next one
  g2Done = true;
  setStatus(2, `Correct! ${item.w} Next game unlocked.`);
  $('g2-submit').disabled = true;
  unlock('game3');
  buildChordGame();
}

/* =========================================================
   9. Game 3: chords
   ========================================================= */

function buildChordGame() {
  startChord(0);
}

// l = 0 to 4: practice chords, from the easiest to the hardest; 5: a chord of the target track
function startChord(l) {
  const item = game.chords[l];
  r3 = { l, sel: [], solved: false };
  $('g3-submit').textContent = 'Confirm';
  setStatus(3, item.s ? `Reference track, chord ${item.k}: listen and pick the three notes.`
                      : `Chord ${l + 1}: ${item.t}. Listen and pick the three notes.`);
  drawChord();
}

function drawChord() {
  const item = game.chords[r3.l];
  $('chord-area').innerHTML = `
    <p class="round">Chord ${r3.l + 1} of ${game.chords.length}</p>
    <div class="listen"><span>The pianist's chord</span>
      <button class="play" type="button" id="g3-hear" aria-label="Replay chord">${PLAY_ICON}</button></div>
    <div class="notes">${item.o.map(m => `<button class="key nk${r3.sel.includes(m) ? ' sel' : ''}" type="button" data-m="${m}" ${r3.solved ? 'disabled' : ''}>${nm(m)}</button>`).join('')}</div>
    <div class="count">Notes picked: ${r3.sel.length}/3</div>`;

  $('g3-hear').onclick = () => playClip(game, hit(item.c, 3), 3);
  $$('#chord-area .nk').forEach(b => b.onclick = () => {
    const m = +b.dataset.m;
    playNote(m).catch(audioError(3));                  // hear the note
    if (r3.sel.includes(m)) r3.sel = r3.sel.filter(x => x !== m);
    else if (r3.sel.length < 3) r3.sel = [...r3.sel, m];
    drawChord();
  });
}

function submitChord() {
  if (g3Done) return;
  if (r3.solved) return startChord(r3.l + 1);          // the button said "Next chord"
  if (r3.sel.length < 3) return setStatus(3, 'Pick three notes.', true);

  const item = game.chords[r3.l];
  playClip(game, hit([...r3.sel].sort((a, b) => a - b), 3), 3);   // hear the three chosen notes together
  if (!checkChord(item, r3.sel)) {
    r3.sel = [];
    drawChord();
    shake($('game3'));
    return setStatus(3, 'Wrong chord. Listen again with ▶ and retry.', true);
  }

  r3.solved = true;
  drawChord();
  if (r3.l < game.chords.length - 1) {
    $('g3-submit').textContent = 'Next chord';
    return setStatus(3, `Correct! It was ${item.n}.`);
  }

  // solved: freeze this game and open the next one
  g3Done = true;
  setStatus(3, `Correct! It was ${item.n}. Next game unlocked.`);
  $('g3-submit').disabled = true;
  unlock('game4');
  buildTrackGame();
}

/* =========================================================
   10. Game 4: write the track
   4 bars, in any order. Each bar = one chord (left hand, up to 4 notes)
   + 2 melody notes (right hand). Nothing is checked.
   ========================================================= */

const notesOf = c => c.h === 'L' ? mine.L[c.b] : mine.R[c.b][c.i] == null ? [] : [mine.R[c.b][c.i]];
const anyNote = () => mine.L.some(a => a.length) || mine.R.some(r => r.some(m => m != null));

function buildTrackGame() {
  // piano from F2 (41) to G5 (79)
  let w = 0, keys = '';
  for (let m = 41; m <= 79; m++) {
    if ([0, 2, 4, 5, 7, 9, 11].includes(m % 12)) { keys += `<button class="pk wk" type="button" data-m="${m}"><span>${nmo(m)}</span></button>`; w++; }
    else keys += `<button class="pk bk" type="button" data-m="${m}" style="left:${w * 38 - 12}px" aria-label="${nmo(m)}"></button>`;
  }
  $('track-area').innerHTML = `
    <div class="listen-row">
      <button class="key" type="button" id="hl">▶ Original left hand</button>
      <button class="key" type="button" id="hr">▶ Original right hand</button>
    </div>
    <div class="score" id="score"></div>
    <div class="piano-wrap" id="pw"><div class="piano">${keys}</div></div>`;

  $('hl').onclick = () => playClip(game, game.left, 4);
  $('hr').onclick = () => playClip(game, game.right, 4);
  $$('#track-area .pk').forEach(b => b.onclick = () => pressKey(+b.dataset.m));
  showTrack();
  connectMidi();
}

// Redraw the four bars and the keys that are on
function showTrack() {
  $('score').innerHTML = [0, 1, 2, 3].map(b => {
    const box = (h, i, cls = '') => {
      const n = notesOf({ h, b, i }), on = cell.h === h && cell.b === b && cell.i === i;
      return `<button class="cell${cls}${n.length ? ' full' : ''}${on ? ' cur' : ''}" type="button" data-h="${h}" data-b="${b}" data-i="${i}">${n.length ? [...n].sort((x, y) => x - y).map(nmo).join(' ') : '?'}</button>`;
    };
    return `<div class="bar"><div class="bar-h"><b>Bar ${b + 1}</b><span>
        <button class="ghost" type="button" data-o="${b}" aria-label="Play original bar ${b + 1}">▶ orig.</button>
        <button class="ghost" type="button" data-m="${b}" aria-label="Play my bar ${b + 1}">▶ mine</button></span></div>
      <span class="hand">Right hand</span><div class="cells">${box('R', 0)}${box('R', 1)}</div>
      <span class="hand">Left hand</span><div class="cells">${box('L', 0, ' wide')}</div></div>`;
  }).join('');

  $$('#score .cell').forEach(c => c.onclick = () => selectCell({ h: c.dataset.h, b: +c.dataset.b, i: +c.dataset.i }));
  $$('#score [data-o]').forEach(c => c.onclick = () => {
    const x = game.track[+c.dataset.o];
    playClip(game, barOf(x.l, x.a, x.b), 4);
  });
  $$('#score [data-m]').forEach(c => c.onclick = () => {
    const b = +c.dataset.m, l = mine.L[b];
    playClip(game, barOf(l.length ? [...l].sort((x, y) => x - y) : null, mine.R[b][0], mine.R[b][1]), 4);
  });
  const on = notesOf(cell);
  $$('#track-area .pk').forEach(k => k.classList.toggle('on', on.includes(+k.dataset.m)));
}

function selectCell(c) {
  if (g4Done) return;
  cell = c;
  showTrack();
  setStatus(4, `Bar ${c.b + 1}, ${c.h === 'L' ? 'left hand: play the chord (up to 4 notes)' : `right hand, note ${c.i + 1}: play one note`}.`);
  $('pw').scrollLeft = $('pw').querySelector(`[data-m="${c.h === 'L' ? 45 : 67}"]`).offsetLeft - 10;   // show the right part of the piano
}

// A key of the piano, from the screen or from a MIDI keyboard
function pressKey(m) {
  if (!g3Done || g4Done) return;                       // game 4 is not open, or already closed
  playNote(m).catch(audioError(4));
  if (cell.h === 'L') {
    const notes = mine.L[cell.b];
    if (notes.includes(m)) mine.L[cell.b] = notes.filter(x => x !== m);
    else if (notes.length < 4) notes.push(m);
    else return setStatus(4, 'Max 4 notes: tap a note again to remove it.', true);
  } else {
    const row = mine.R[cell.b];
    row[cell.i] = row[cell.i] === m ? null : m;
  }
  setStatus(4, `${nmo(m)} = ${Math.round(freq(m))} Hz`);
  showTrack();
  refreshMine();                                       // hear the change at once
}

function clearCell() {
  if (g4Done) return;
  if (cell.h === 'L') mine.L[cell.b] = []; else mine.R[cell.b][cell.i] = null;
  showTrack();
  refreshMine();
}

// OK: no check. The target track is played once, then the room is open.
async function submitTrack() {
  if (g4Done) return;
  if (!anyNote()) return setStatus(4, 'Write at least one note first.', true);

  g4Done = true;
  stopMine();
  stopSnippet();
  groovePause();
  setStatus(4, 'Done! Listen to the original and compare. The final beat is coming!');
  $$('#game4 button').forEach(b => b.disabled = true);
  try {
    const ctx = await ensureCtx();
    targetBuffer = targetBuffer || await getGrooveBuffer(game);
    const src = ctx.createBufferSource();
    src.buffer = targetBuffer;
    src.connect(ctx.destination);
    src.onended = winRoom;                             // the music ends, the door opens
    src.start();
  } catch (e) {
    audioError(4)(e);
    winRoom();
  }
}

// A MIDI keyboard plays the keys of game 4 (lesson 13). A message is [status, note, velocity]:
// status 0x9n with velocity > 0 = note on. Not every browser has Web MIDI, and it is optional.
function connectMidi() {
  if (!navigator.requestMIDIAccess) return;
  navigator.requestMIDIAccess().then(access => {
    for (const input of access.inputs.values()) {
      input.onmidimessage = e => {
        const [status, note, velocity] = e.data;
        if (status >> 4 === 0x9 && velocity > 0 && note >= 41 && note <= 79) pressKey(note);
      };
    }
  }).catch(() => {});                                  // no permission: the piano on the screen still works
}

/* =========================================================
   11. Events and start
   ========================================================= */

// target player
$('g-play').onclick  = groovePlay;
$('g-pause').onclick = groovePause;
$('g-loop').onchange = () => {       // apply the "Loop" checkbox to what is already playing
  if (targetSrc) targetSrc.loop = $('g-loop').checked;
  if (mineSrc)   mineSrc.loop   = $('g-loop').checked;
};

// games
$('g1-submit').onclick = submitHands;
$('g2-submit').onclick = submitRhythm;
$('g3-submit').onclick = submitChord;
$('g4-submit').onclick = submitTrack;
$('g4-mine').onclick   = () => anyNote() ? toggleMine('g4-mine') : setStatus(4, 'Write some notes first!', true);
$('g4-clear').onclick  = clearCell;

// win screen
$('next').onclick = () => {
  $('win').classList.remove('show');
  window.onRoomComplete();
};

// games 2, 3 and 4 are built when they are unlocked; game 1 is available from the start
buildHandsGame();
updatePlayer();
updateMineButtons();
