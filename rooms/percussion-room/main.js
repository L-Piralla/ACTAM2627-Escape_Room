/* =========================================================
   Percussion room – game logic (the page, the 3 games, the players)

   The room has three games, each unlocking the next:
     1. Kit     – tick the pieces that make up the secret drum kit
     2. Variant – for each piece, choose the right version of its sound
     3. Groove  – rebuild the drum pattern on a step grid

   Other files:
     game.js   the secret kit / groove / variants and the checks
     audio.js  sample loading, playing and rendering of a groove
   ========================================================= */

/* =========================================================
   1. Config and shared state
   ========================================================= */

// Names shown to the player
const PART_LABELS = {
  kick:       'Kick',
  snare:      'Snare',
  closed_hat: 'Closed hi-hat',
  open_hat:   'Open hi-hat',
  tom_high:   'Tom (high)',
  tom_low:    'Tom (low)',
  ride:       'Ride',
  crash:      'Crash',
};

const VARIANT_LABELS = {
  original:   'Original',
  pitch_down: 'Lower pitch',
  pitch_up:   'Higher pitch',
  short:      'Shorter',
  long:       'Longer',
  dark:       'Darker',
};

const STEPS_PER_BAR = 16;

// The "play" triangle drawn inside every listen button
const PLAY_ICON = '<svg viewBox="0 0 20 20"><path d="M4 2L18 10L4 18Z"/></svg>';

// Hook to move on to the next room
window.onRoomComplete = function () { alert('Room complete!'); };

// The secret kit, groove and variants for this visit
const game = newGame();

// What the player has done so far
let g1Done = false;                  // game 1 solved
let g2Done = false;                  // game 2 solved
let g3Done = false;                  // game 3 solved (= the room is solved)
const choices = {};                  // game 2: {part: variant} chosen by the player
const grid = {};                     // game 3:  {part: [true / false for every step]}

/* =========================================================
   2. Small DOM helpers
   ========================================================= */

const $  = id  => document.getElementById(id);
const $$ = sel => [...document.querySelectorAll(sel)];

// Write a message in the status line of a section: 'player', 1, 2 or 3.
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
   3. Audio helpers shared by the two groove players
   ========================================================= */

// Create/resume the context inside the click, before any await, so the browser still
// counts it as a user gesture.
async function ensureCtx() {
  const ctx = getCtx();
  await ctx.resume();
  return ctx;
}

// A source that plays a rendered groove, following the "Loop" checkbox
function createGrooveSource(ctx, buffer) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = $('g-loop').checked;
  src.connect(ctx.destination);
  return src;
}

/* =========================================================
   4. Target groove player (top of the page)
   ========================================================= */

let targetBuffer = null;             // the rendered target groove (made on first play)
let targetSrc = null;                // the playing source, null when paused / stopped
let targetStarting = false;          // true while the first play is still loading
let targetStartedAt = 0;             // context time at which position 0 of the groove was/would be played
let targetOffset = 0;                // where to resume from after a pause (seconds)

function updatePlayer() {
  $('g-play').disabled  = !!targetSrc;
  $('g-pause').disabled = !targetSrc;
}

async function groovePlay() {
  if (targetSrc || targetStarting) return;
  targetStarting = true;
  stopMine();                        // never play the target and my groove together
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
    setStatus('player', `Could not load the samples (${e.message}). Open the page through a local web server.`, true);
  } finally {
    targetStarting = false;
    updatePlayer();
  }
}

// Stop the target groove, remembering where it was so "play" can resume from there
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
   5. "My groove" player (games 2 and 3)
   One button per game plays the groove the player is building. Only one
   groove plays at a time, and any change is heard at once (refreshMine).
   ========================================================= */

// For each button: the status line for its errors, and what it plays
const MINE = {
  // game 2: the target pattern with the chosen versions (original if not chosen yet)
  'g2-mine': { section: 2, render: () => getGrooveBuffer(game, { ...choices }) },
  // game 3: the player's pattern with the right sounds
  'g3-mine': { section: 3, render: () => getGrooveBuffer({ ...game, tracks: gridToTracks(game, grid) }) },
};

let mineSrc = null;                  // the playing source, or null
let mineButton = null;               // id of the button whose groove is playing (or loading)
let mineStartedAt = 0;               // like targetStartedAt
let mineRequest = 0;                 // bumped on every stop: a render finishing late is dropped

function updateMineButtons() {
  for (const id in MINE) {
    $(id).textContent = mineButton === id ? '■ Stop my groove' : '▶ Play my groove';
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

// After a change: if my groove is playing, render it again and carry on from the same point
function refreshMine() {
  if (!mineButton) return;
  playMine(mineButton, mineSrc ? getCtx().currentTime - mineStartedAt : 0);
}

const toggleMine = id => mineButton === id ? stopMine() : playMine(id);

/* =========================================================
   6. Game 1: which pieces are in the kit?
   ========================================================= */

function buildKitGame() {
  // one card per piece: a listen button and a checkbox
  $('cands').innerHTML = Object.entries(PART_LABELS).map(([part, label]) =>
    `<div class="cand" id="c-${part}">
       <button class="play" type="button" aria-label="Listen to ${label}" data-part="${part}">
         ${PLAY_ICON}</button>
       <label><input type="checkbox" value="${part}"> ${label}</label>
     </div>`).join('');

  $$('.cand .play').forEach(b => b.onclick = () =>
    playPart(b.dataset.part).catch(audioError(1)));

  $$('.cand input').forEach(cb => cb.onchange = () => {
    $('c-' + cb.value).classList.toggle('picked', cb.checked);
    setStatus(1);                    // the old result no longer applies
  });
}

function submitKit() {
  if (g1Done) return;
  const parts = $$('.cand input:checked').map(cb => cb.value);
  if (!parts.length) return setStatus(1, 'Tick at least one piece.', true);

  const r = checkKit(game, parts);
  if (!r.ok) {
    shake($('game1'));
    return setStatus(1, `Not quite: ${r.right} right, ${r.wrong} wrong, ${r.missing} missing. Listen again.`, true);
  }

  // solved: freeze this game and open the next one
  g1Done = true;
  setStatus(1, 'That is the kit! The next game is unlocked.');
  $('g1-submit').disabled = true;
  $$('.cand input').forEach(cb => cb.disabled = true);
  unlock('game2');
  buildVariantGame();
}

/* =========================================================
   7. Game 2: which version of each piece?
   ========================================================= */

function buildVariantGame() {
  // one row per piece of the kit, one listen button + radio per version
  $('variant-area').innerHTML = game.kit.map(part =>
    `<fieldset class="variant-row">
       <legend>${PART_LABELS[part]} <span class="mark" id="mark-${part}"></span></legend>
       ${VARIANTS.map(v =>
         `<div class="variant">
            <button class="play" type="button" data-part="${part}" data-variant="${v}"
                    aria-label="Listen to ${PART_LABELS[part]}, ${VARIANT_LABELS[v]}">
              ${PLAY_ICON}</button>
            <label><input type="radio" name="v-${part}" value="${v}" data-part="${part}"> ${VARIANT_LABELS[v]}</label>
          </div>`).join('')}
     </fieldset>`).join('');

  $$('#variant-area .play').forEach(b => b.onclick = () =>
    playPart(b.dataset.part, b.dataset.variant).catch(audioError(2)));

  $$('#variant-area input').forEach(radio => radio.onchange = () => {
    choices[radio.dataset.part] = radio.value;
    $('mark-' + radio.dataset.part).textContent = '';   // the old ✔/✘ no longer applies
    setStatus(2);
    refreshMine();                                      // hear the new sound at once
  });
}

function submitVariants() {
  if (g2Done) return;
  if (game.kit.some(part => !choices[part])) {
    return setStatus(2, 'Choose a version for every piece first.', true);
  }

  // mark every piece with ✔ or ✘
  const r = checkVariants(game, choices);
  for (const [part, isRight] of Object.entries(r.result)) {
    const mark = $('mark-' + part);
    mark.textContent = isRight ? '✔' : '✘';
    mark.className = 'mark ' + (isRight ? 'right' : 'wrong');
  }

  if (!r.ok) {
    shake($('game2'));
    return setStatus(2, `${r.right} of ${game.kit.length} pieces are right. Keep listening.`, true);
  }

  // solved: freeze this game and open the next one
  g2Done = true;
  stopMine();
  setStatus(2, 'That is the target kit! The next game is unlocked.');
  $('g2-submit').disabled = true;
  $$('#variant-area input').forEach(i => i.disabled = true);
  unlock('game3');
  buildGrooveGame();
}

/* =========================================================
   8. Game 3: rebuild the groove
   ========================================================= */

function buildGrooveGame() {
  const steps = game.tracks.kick.length;
  game.kit.forEach(part => grid[part] = Array(steps).fill(false));

  // one block per bar, one row per piece, one button per step
  $('groove-area').innerHTML =
    `<p class="tempo">Tempo: ${game.bpm} bpm</p>` +
    Array.from({ length: steps / STEPS_PER_BAR }, (_, bar) =>
      `<div class="bar">
         <h3>Bar ${bar + 1}</h3>
         ${game.kit.map(part =>
           `<div class="seq-row">
              <span class="seq-name">${PART_LABELS[part]}</span>
              ${Array.from({ length: STEPS_PER_BAR }, (_, i) =>
                `<button type="button" class="step${i % 4 === 0 ? ' beat' : ''}" aria-pressed="false"
                         data-part="${part}" data-step="${bar * STEPS_PER_BAR + i}"
                         aria-label="${PART_LABELS[part]}, bar ${bar + 1}, step ${i + 1}"></button>`).join('')}
            </div>`).join('')}
       </div>`).join('') +
    `<div class="errors" id="errors"></div>`;

  $$('#groove-area .step').forEach(b => b.onclick = () => {
    const { part, step } = b.dataset;
    grid[part][step] = !grid[part][step];
    b.setAttribute('aria-pressed', grid[part][step]);
    gridChanged();
    // preview the sound just placed (not while my groove is playing)
    if (grid[part][step] && !mineButton) {
      playPart(part, game.variants[part]).catch(audioError(3));
    }
  });
}

// Call after every edit of the grid
function gridChanged() {
  $('errors').textContent = '';      // the old result no longer applies
  setStatus(3);
  refreshMine();
}

// Redraw all the step buttons from the grid (after "copy" or "clear")
function showGrid() {
  $$('#groove-area .step').forEach(b =>
    b.setAttribute('aria-pressed', grid[b.dataset.part][b.dataset.step]));
}

// Repeat bar 1 in every following bar
function copyFirstBar() {
  if (g3Done) return;
  for (const row of Object.values(grid)) {
    row.forEach((_, i) => { if (i >= STEPS_PER_BAR) row[i] = row[i % STEPS_PER_BAR]; });
  }
  showGrid();
  gridChanged();
}

function clearGrid() {
  if (g3Done) return;
  for (const row of Object.values(grid)) row.fill(false);
  showGrid();
  gridChanged();
}

function submitGroove() {
  if (g3Done) return;

  // per piece: ✔ or the number of wrong steps
  const r = checkGroove(game, grid);
  $('errors').innerHTML = game.kit.map(part => r.errors[part]
    ? `<span class="wrong">✘ ${PART_LABELS[part]}: ${r.errors[part]} wrong step${r.errors[part] > 1 ? 's' : ''}</span>`
    : `<span class="right">✔ ${PART_LABELS[part]}</span>`).join('');

  if (!r.ok) {
    shake($('game3'));
    return setStatus(3, 'Not the same groove yet: compare it with the target and keep editing.', true);
  }

  // solved: stop the music, freeze the game and show the win screen
  g3Done = true;
  stopMine();
  groovePause();
  setStatus(3, 'You rebuilt the groove!');
  $$('#game3 button').forEach(b => b.disabled = true);
  winRoom();
}

/* =========================================================
   9. Events and start
   ========================================================= */

// target player
$('g-play').onclick  = groovePlay;
$('g-pause').onclick = groovePause;
$('g-loop').onchange = () => {       // apply the "Loop" checkbox to what is already playing
  if (targetSrc) targetSrc.loop = $('g-loop').checked;
  if (mineSrc)   mineSrc.loop   = $('g-loop').checked;
};

// games
$('g1-submit').onclick = submitKit;
$('g2-submit').onclick = submitVariants;
$('g2-mine').onclick   = () => toggleMine('g2-mine');
$('g3-submit').onclick = submitGroove;
$('g3-mine').onclick   = () => toggleMine('g3-mine');
$('g3-copy').onclick   = copyFirstBar;
$('g3-clear').onclick  = clearGrid;

// win screen
$('next').onclick = () => {
  $('win').classList.remove('show');
  window.onRoomComplete();
};

// games 2 and 3 are built when they are unlocked; game 1 is available from the start
buildKitGame();
updatePlayer();
