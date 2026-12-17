// Bum Notes. The page: keyboard, stage, pads, recording booth, song book,
// tricks, and the wiring between them and the MIDI keyboard.

import { Sound, Choir, PARAMS, LOW, HIGH, fold } from './audio.js';
import { Midi, targetLabel } from './midi.js';
import { SILLIES } from './sillies.js';
import { Shelf, Family, Booth, FILE_NAME } from './booth.js';
import { level } from './dsp.js';

const $ = (sel) => document.querySelector(sel);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const config = await fetch('words.json').then((r) => r.json());
const sound = new Sound();
const choir = new Choir(config, sound);
choir.preload();
sound.loadPads();
const shelf = new Shelf();
const family = new Family(sound, choir, shelf);
choir.family = family;

const BLACK = new Set([1, 3, 6, 8, 10]);
const keyEls = new Map(); // note -> button

// Every C is one colour, every D another, and so on up the rainbow. The black
// keys are all "sharp".
const TONES = { 0: 'c', 2: 'd', 4: 'e', 5: 'f', 7: 'g', 9: 'a', 11: 'b' };
const toneOf = (note) => TONES[note % 12] ?? 'sharp';

// ---- stage ----------------------------------------------------------------

const stage = $('#stage');
const big = $('#big');
big.classList.add('idle');

function restart(node, className) {
  node.classList.remove(className);
  void node.offsetWidth; // lets the animation run again
  node.classList.add(className);
}

function showBig(emoji, word, tone) {
  $('#bigEmoji').textContent = emoji;
  $('#bigWord').textContent = word;
  big.classList.remove('idle');
  stage.dataset.tone = tone;
  restart(big, 'pop');
}

function floatUp(text, x) {
  const layer = $('#floaters');
  if (layer.childElementCount > 40) return;
  const node = el('span', 'floater', text);
  node.style.left = `${x}px`;
  node.style.setProperty('--tilt', `${Math.round(Math.random() * 24 - 12)}deg`);
  node.addEventListener('animationend', () => node.remove());
  layer.append(node);
}

function confetti(pieces = '🎉⭐🍑🦶👃🤷🎈') {
  const layer = $('#floaters');
  const set = [...pieces];
  for (let i = 0; i < 36; i++) {
    const node = el('span', 'confetti', set[i % set.length]);
    node.style.left = `${Math.random() * 100}%`;
    node.style.animationDuration = `${1.2 + Math.random() * 1.4}s`;
    node.style.animationDelay = `${Math.random() * 0.4}s`;
    node.addEventListener('animationend', () => node.remove());
    layer.append(node);
  }
}

function banner(text) {
  const node = $('#banner');
  node.hidden = !text;
  node.textContent = text || '';
}

// ---- keyboard ---------------------------------------------------------------

const TYPING = ['a', 'w', 's', 'e', 'd', 'f', 't', 'g', 'y', 'h', 'u', 'j', 'k', 'o', 'l', 'p', ';', "'"];
let typingBase = 48;

function buildKeyboard() {
  const board = $('#keyboard');
  let whites = 0;
  for (const key of config.keys) {
    const black = BLACK.has(key.note % 12);
    const node = el('button', `key ${black ? 'black' : 'white'}`);
    node.type = 'button';
    node.dataset.note = key.note;
    node.dataset.tone = toneOf(key.note);
    node.append(el('span', 'label'), el('span', 'typed'));
    if (black) node.style.left = `calc(${whites} * var(--white) - var(--black) / 2)`;
    else whites++;
    board.append(node);
    keyEls.set(key.note, node);
  }

  // Press, and slide from key to key with the button or finger held.
  const pointers = new Map(); // pointer id -> note
  const noteAt = (e) => {
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.key');
    return hit ? +hit.dataset.note : null;
  };
  const move = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const note = noteAt(e);
    const old = pointers.get(e.pointerId);
    if (note === old) return;
    if (old !== null) noteOff(old);
    pointers.set(e.pointerId, note);
    if (note !== null) noteOn(note, 0.8);
  };
  const lift = (e) => {
    const old = pointers.get(e.pointerId);
    if (old !== null && old !== undefined) noteOff(old);
    pointers.delete(e.pointerId);
  };
  board.addEventListener('pointerdown', (e) => {
    const note = noteAt(e);
    if (note === null) return;
    e.preventDefault();
    board.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, note);
    noteOn(note, 0.8);
  });
  board.addEventListener('pointermove', move);
  board.addEventListener('pointerup', lift);
  board.addEventListener('pointercancel', lift);
  // Space or Enter on a focused key, for anyone using Tab to get around.
  board.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && e.target.dataset.note) {
      e.preventDefault();
      noteOn(+e.target.dataset.note, 0.8);
      setTimeout(() => noteOff(+e.target.dataset.note), 200);
    }
  });
}

function labelKeys() {
  for (const [note, node] of keyEls) {
    const sung = choir.mode === 'mine' ? { word: '🎤' } : choir.wordAt(note);
    node.querySelector('.label').textContent = sung.word;
    node.setAttribute('aria-label', sung.word);
    node.classList.toggle('ours', choir.mode !== 'mine' && family.on && family.has(sung.word));
    const letter = TYPING[note - typingBase];
    node.querySelector('.typed').textContent = letter ? letter.toUpperCase() : '';
  }
}

// ---- playing ----------------------------------------------------------------

const pressedAt = new Map();

async function noteOn(raw, velocity = 0.8, fromDemo = false) {
  sound.unlock();
  const note = fold(raw);
  const node = keyEls.get(note);
  node.classList.add('down');
  pressedAt.set(note, performance.now());
  // In the recording booth a key plays its note for you to sing, not its word.
  if (booth.isOpen) return booth.hold(choir.byNote.get(note));
  const sung = await choir.sing(note, velocity, fromDemo ? 'demo' : note);

  showBig(sung.emoji, sung.word, toneOf(note));
  const box = node.getBoundingClientRect();
  floatUp(`${sung.emoji} ${sung.word}`, box.left + box.width / 2 - stage.getBoundingClientRect().left);

  if (!fromDemo) {
    guide.heard(note);
    game.heard(note);
  }
}

function noteOff(raw) {
  const note = fold(raw);
  // Keep the key lit long enough to see, even for the quickest tap.
  const wait = Math.max(0, 110 - (performance.now() - (pressedAt.get(note) ?? 0)));
  setTimeout(() => keyEls.get(note).classList.remove('down'), wait);
  if (booth.isOpen) booth.release(choir.byNote.get(note));
}

// ---- pads -------------------------------------------------------------------

const padEls = [];

function buildPads() {
  const grid = $('#pads');
  SILLIES.forEach((silly, i) => {
    const node = el('button', 'pad');
    node.type = 'button';
    node.dataset.learn = `pad:${i}`;
    node.append(el('span', 'pad-emoji', silly.emoji), el('span', 'pad-name', silly.name));
    node.addEventListener('pointerdown', (e) => {
      if (document.body.classList.contains('learning')) return;
      e.preventDefault();
      hitPad(i, 1);
    });
    node.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) hitPad(i, 1);
    });
    // Drop a sound file on a pad to make it yours.
    node.addEventListener('dragover', (e) => { e.preventDefault(); node.classList.add('drop'); });
    node.addEventListener('dragleave', () => node.classList.remove('drop'));
    node.addEventListener('drop', (e) => {
      e.preventDefault();
      node.classList.remove('drop');
      if (e.dataTransfer.files[0]) ownPad(i, e.dataTransfer.files[0]);
    });
    grid.append(node);
    padEls.push(node);
  });
  // A file dropped anywhere else should not replace the page.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
  $('#padsBack').addEventListener('click', async () => {
    for (const [key] of await shelf.all('pad:')) await shelf.remove(key);
    sound.ownPads = [];
    padEls.forEach((node) => { node.classList.remove('own'); node.removeAttribute('title'); });
  });
}

function setOwnPad(i, { samples, rate, name }) {
  const buffer = sound.ctx.createBuffer(1, samples.length, rate);
  buffer.getChannelData(0).set(samples);
  sound.ownPads[i] = buffer;
  padEls[i].classList.add('own');
  padEls[i].title = name;
}

// Put a sound file of your own on pad `i`, and remember it.
async function ownPad(i, file) {
  await sound.unlock();
  let audio;
  try {
    audio = await sound.ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    return showBig('🤷', 'Not a sound file', 'pad');
  }
  // One channel, twelve seconds at most, about as loud as the other pads.
  const length = Math.min(audio.length, audio.sampleRate * 12);
  const mixed = new Float32Array(length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);
    for (let n = 0; n < length; n++) mixed[n] += data[n] / audio.numberOfChannels;
  }
  const own = { samples: level(mixed, audio.sampleRate, 0.26), rate: audio.sampleRate, name: file.name };
  setOwnPad(i, own);
  await shelf.put(`pad:${SILLIES[i].id}`, own);
  hitPad(i, 1);
}

async function restoreOwnPads() {
  const saved = await shelf.all('pad:');
  if (!saved.length) return;
  await sound.started;
  for (const [key, own] of saved) {
    const i = padIndex(key.slice(4));
    if (i >= 0 && own?.samples?.length) setOwnPad(i, own);
  }
}

function hitPad(i, velocity = 1) {
  const silly = SILLIES[i];
  if (!silly) return;
  sound.unlock();
  sound.silly(i, 0.5 + 0.5 * velocity);
  showBig(silly.emoji, silly.name, 'pad');
  padEls[i].classList.add('hit');
  setTimeout(() => padEls[i].classList.remove('hit'), 140);
}

const padIndex = (id) => SILLIES.findIndex((s) => s.id === id);

// ---- song book --------------------------------------------------------------

const guide = {
  song: null,
  steps: [],
  pos: 0,
  state: 'idle', // idle | demo | turn
  medley: false, // the Demo button: song after song until it is pressed again
  timer: null,

  build() {
    const tabs = $('#songTabs');
    for (const song of config.songs) {
      const tab = el('button', 'button small', `${song.emoji} ${song.title}`);
      tab.type = 'button';
      tab.dataset.song = song.id;
      tab.addEventListener('click', () => this.choose(song));
      tabs.append(tab);
    }
    $('#demoBtn').addEventListener('click', () => (this.medley ? this.stop() : this.start('demo', true)));
    $('#showBtn').addEventListener('click', () => this.start('demo'));
    $('#turnBtn').addEventListener('click', () => this.start('turn'));
    $('#stopBtn').addEventListener('click', () => this.stop());
    this.choose(config.songs[0]);
  },

  choose(song) {
    this.stop();
    this.song = song;
    for (const tab of $('#songTabs').children) tab.classList.toggle('active', tab.dataset.song === song.id);
    $('#songNote').textContent = song.note;
    const lyrics = $('#lyrics');
    lyrics.replaceChildren();
    this.steps = [];
    for (const line of song.lines) {
      const row = el('div', 'line');
      for (const [word, beats] of line) {
        const key = choir.byWord.get(word);
        const chip = el('span', `chip${beats >= 2 ? ' long' : ''}`, word);
        chip.dataset.tone = toneOf(key.note);
        row.append(chip);
        this.steps.push({ word, beats, note: key.note, chip });
      }
      lyrics.append(row);
    }
  },

  mark() {
    this.steps.forEach((s, i) => {
      s.chip.classList.toggle('done', this.state !== 'idle' && i < this.pos);
      s.chip.classList.toggle('now', this.state !== 'idle' && i === this.pos);
    });
    for (const node of keyEls.values()) node.classList.remove('next');
    const step = this.steps[this.pos];
    if (this.state === 'turn' && step) keyEls.get(step.note).classList.add('next');
  },

  start(state, medley = false) {
    this.stop();
    game.stop();
    booth.close();
    sound.unlock();
    this.state = state;
    this.medley = medley;
    this.pos = 0;
    $('#stopBtn').hidden = false;
    $('#demoBtn').classList.toggle('on', medley);
    $('#demoBtn').setAttribute('aria-pressed', medley);
    $('#showBtn').classList.toggle('active', state === 'demo' && !medley);
    $('#turnBtn').classList.toggle('active', state === 'turn');
    banner(state === 'turn' ? 'Your turn! Press the flashing key' : `${this.song.emoji} ${this.song.title}`);
    this.mark();
    if (state === 'demo') this.demo(performance.now() + 250);
  },

  // Play the song by itself. `due` is when the current step should sound;
  // timing each step from the last one's due time stops the beat drifting.
  demo(due) {
    this.timer = setTimeout(() => {
      const step = this.steps[this.pos];
      if (!step) return this.finish();
      const length = step.beats * 60000 / this.song.bpm;
      this.mark();
      noteOn(step.note, 0.85, true);
      setTimeout(() => noteOff(step.note), Math.min(length * 0.8, 400));
      this.pos++;
      this.demo(due + length);
    }, Math.max(0, due - performance.now()));
  },

  heard(note) {
    if (this.state !== 'turn') return;
    if (note !== this.steps[this.pos].note) return;
    this.pos++;
    if (this.pos >= this.steps.length) this.finish(true);
    else this.mark();
  },

  finish(cheer = false) {
    const wasTurn = this.state === 'turn';
    if (this.medley) {
      // Let the last word ring, then on to the next song in the book.
      const next = config.songs[(config.songs.indexOf(this.song) + 1) % config.songs.length];
      this.timer = setTimeout(() => {
        this.choose(next);
        this.start('demo', true);
      }, 1100);
      return;
    }
    this.stop();
    if (cheer || wasTurn) {
      banner('You did it! 🎉');
      confetti();
      setTimeout(() => sound.silly(padIndex('tada')), 500);
      setTimeout(() => banner(''), 3000);
    }
  },

  stop() {
    clearTimeout(this.timer);
    this.state = 'idle';
    this.medley = false;
    this.pos = 0;
    $('#stopBtn').hidden = true;
    $('#demoBtn').classList.remove('on');
    $('#demoBtn').setAttribute('aria-pressed', false);
    $('#showBtn').classList.remove('active');
    $('#turnBtn').classList.remove('active');
    if (!game.on) banner('');
    this.mark();
  },
};

// ---- find it! ---------------------------------------------------------------

const game = {
  on: false,
  target: null, // note
  misses: 0,
  score: 0,
  wasHidden: false,

  start() {
    guide.stop();
    booth.close();
    if (choir.mode === 'one' || choir.mode === 'mine') setMode('parts');
    this.on = true;
    this.score = 0;
    this.wasHidden = document.body.classList.contains('hide-words');
    document.body.classList.add('hide-words');
    $('#findBtn').classList.add('active');
    $('#findBtn').textContent = '■ Stop the game';
    this.next();
  },

  next() {
    if (!this.on) return;
    for (const node of keyEls.values()) node.classList.remove('found', 'next');
    let note;
    do note = LOW + Math.floor(Math.random() * (HIGH - LOW + 1)); while (note === this.target);
    this.target = note;
    this.misses = 0;
    const word = choir.wordAt(note).word;
    banner(`Find the ${word.toUpperCase()}!${this.score ? `  ⭐ ${this.score}` : ''}`);
  },

  heard(note) {
    if (!this.on || this.waiting) return;
    if (note === this.target) {
      this.score++;
      keyEls.get(note).classList.add('found');
      banner(`Yes! That's the ${choir.wordAt(note).word.toUpperCase()}!  ⭐ ${this.score}`);
      confetti('⭐🎉');
      this.waiting = true;
      setTimeout(() => sound.silly(padIndex('tada'), 0.7), 450);
      setTimeout(() => { this.waiting = false; this.next(); }, 2200);
    } else if (++this.misses === 6) {
      keyEls.get(this.target).classList.add('next'); // a nudge after a few goes
    }
  },

  stop() {
    if (!this.on) return;
    this.on = false;
    this.waiting = false;
    for (const node of keyEls.values()) node.classList.remove('found', 'next');
    document.body.classList.toggle('hide-words', this.wasHidden);
    $('#findBtn').classList.remove('active');
    $('#findBtn').textContent = '🔍 Find it!';
    banner('');
  },
};

// ---- tricks -----------------------------------------------------------------

const MODE_HELP = {
  parts: 'Every key has its own body part.',
  one: 'Every key sings the same word. Now play any tune you like.',
  shuffle: 'The words have moved! Press Shuffle again to move them again.',
  mine: 'Every key plays your recording: low keys slow and deep, high keys fast and squeaky.',
};

async function setMode(mode) {
  if (mode === 'mine' && !choir.mine) return;
  const loading = choir.setMode(mode, $('#oneWord').value);
  for (const button of document.querySelectorAll('.mode')) button.classList.toggle('active', button.dataset.mode === mode);
  $('#modeHelp').textContent = MODE_HELP[mode];
  labelKeys();
  // Have our own voices ready on the keys this mode puts them on.
  if (mode === 'one') family.warm([choir.oneWord], config.keys.map((k) => k.note));
  else if (mode === 'shuffle') for (const [note, key] of choir.order) family.warm([key.word], [note]);
  await loading;
}

let recording = null;

async function toggleRecord() {
  const button = $('#recordBtn');
  if (recording) return recording.stop();
  await sound.unlock();
  try {
    recording = await sound.record(2.5);
  } catch (err) {
    $('#modeHelp').textContent = window.top !== window
      ? 'The microphone is blocked inside this preview. Open the page at its own address to record.'
      : `No microphone (${err.name}). Allow it in the browser's site settings and try again.`;
    return;
  }
  button.classList.add('recording');
  button.textContent = '⏹ Stop';
  $('#modeHelp').textContent = 'Recording… make a noise! It stops by itself after two and a half seconds.';
  const buffer = await recording.result.catch(() => null);
  recording = null;
  button.classList.remove('recording');
  button.textContent = '⏺ Record';
  if (!buffer) {
    $('#modeHelp').textContent = 'That came out silent. Try again, a bit louder.';
    return;
  }
  choir.mine = buffer;
  document.querySelector('.mode[data-mode="mine"]').disabled = false;
  await setMode('mine');
  sound.play(buffer); // play it back once so you know it worked
}

const sliderEls = {};

function buildTricks() {
  const select = $('#oneWord');
  for (const key of [...config.keys].sort((a, b) => a.word.localeCompare(b.word))) {
    select.append(new Option(key.word, key.word, false, key.word === 'bum'));
  }
  select.addEventListener('change', () => setMode('one'));
  for (const button of document.querySelectorAll('.mode')) {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  }
  $('#recordBtn').addEventListener('click', toggleRecord);

  const sliders = $('#sliders');
  for (const [name, param] of Object.entries(PARAMS)) {
    const row = el('label', 'slider');
    row.dataset.learn = name;
    const input = el('input');
    input.type = 'range';
    input.min = 0;
    input.max = 1;
    input.step = 0.005;
    input.value = param.initial;
    input.addEventListener('input', () => sound.set(name, +input.value));
    input.addEventListener('dblclick', () => setParam(name, param.initial));
    row.append(el('span', '', `${param.emoji} ${param.label}`), input);
    sliders.append(row);
    sliderEls[name] = input;
  }

  $('#findBtn').addEventListener('click', () => (game.on ? game.stop() : game.start()));
  $('#hideWords').addEventListener('change', (e) => {
    game.wasHidden = e.target.checked;
    document.body.classList.toggle('hide-words', e.target.checked || game.on);
  });
}

function setParam(name, value) {
  sound.set(name, value);
  if (sliderEls[name]) sliderEls[name].value = sound.values[name];
}

// ---- recording booth ----------------------------------------------------------

const BOOTH_SAYS = {
  saved: (word) => `✅ ${word.toUpperCase()} is on its key. Same key to do it again, or hold another.`,
  silent: () => "Didn't hear anything. Hold the key and have another go.",
  failed: () => "That one didn't work. Hold the key and have another go.",
};

const booth = new Booth(sound, family, ({ state, key, result }) => {
  const panel = $('#booth');
  const open = state !== 'closed';
  document.body.classList.toggle('booth-open', open);
  panel.classList.toggle('listening', state === 'listening' || state === 'singing');
  $('#boothLive').hidden = !open;
  $('#boothBtn').classList.toggle('active', open);
  $('#boothBtn').textContent = open ? '⏹ Close the booth' : '🎙️ Open the booth';
  $('#boothRub').hidden = !(key && family.has(key.word) && !family.takes.get(key.word).bundled);
  if (key) $('#boothRub').textContent = `Rub out ${key.word}`;

  const word = key?.word ?? '';
  let says = 'Hold any key.';
  if (state === 'note') says = `🎵 ${word.toUpperCase()}: this is its note. Let go and sing!`;
  else if (state === 'listening') says = `🔴 Sing “${word}” now!`;
  else if (state === 'singing') says = '🔴 Got you…';
  else if (state === 'saving') says = '…';
  else if (result) says = BOOTH_SAYS[result](word);
  $('#boothStatus').textContent = says;

  if (state === 'note') showBig(key.emoji, `Sing: ${word}`, toneOf(key.note));
  if (result === 'saved') {
    showBig(key.emoji, word, toneOf(key.note));
    refreshBooth();
  }
  if (open) meter();
});

let metering = false;

// Keep the microphone level bar moving while the booth is open.
function meter() {
  if (metering) return;
  metering = true;
  const draw = () => {
    $('#boothMeter').style.width = `${Math.round(Math.sqrt(booth.level) * 100)}%`;
    if (booth.isOpen) requestAnimationFrame(draw);
    else metering = false;
  };
  draw();
}

function refreshBooth() {
  const mine = [...family.takes.values()].filter((take) => !take.bundled).length;
  $('#boothCount').textContent = family.count
    ? `${family.count} of ${config.keys.length} words are in our voices`
    : 'No words recorded yet';
  $('#oursOn').disabled = !family.count;
  $('#boothSave').disabled = !family.count;
  $('#boothClear').disabled = !mine;
  labelKeys();
}

async function toggleBooth() {
  if (booth.isOpen) return booth.close();
  guide.stop();
  game.stop();
  if (choir.mode !== 'parts') await setMode('parts');
  $('#boothHelp').textContent = '';
  try {
    await booth.open();
  } catch (err) {
    $('#boothHelp').textContent = window.top !== window
      ? 'The microphone is blocked inside this preview. Open the page at its own address to record.'
      : `No microphone (${err.name}). Allow it in the browser's site settings and try again.`;
  }
}

function buildBooth() {
  $('#boothBtn').addEventListener('click', toggleBooth);
  $('#oursOn').addEventListener('change', (e) => {
    family.on = e.target.checked;
    labelKeys();
  });
  $('#boothRub').addEventListener('click', async () => {
    const key = booth.key;
    if (!key) return;
    await family.remove(key.word);
    $('#boothRub').hidden = true;
    $('#boothStatus').textContent = `${key.word.toUpperCase()} is rubbed out. Hold any key.`;
    refreshBooth();
  });
  $('#boothClear').addEventListener('click', async () => {
    if (!window.confirm('Rub out every word recorded in this browser?')) return;
    await family.clear();
    refreshBooth();
  });
  $('#boothSave').addEventListener('click', () => {
    const link = el('a');
    link.href = URL.createObjectURL(new Blob([family.write()], { type: 'application/json' }));
    link.download = FILE_NAME;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    $('#boothHelp').textContent = `Saved as ${FILE_NAME}. Load it on another computer with “Load a voices file”.`;
  });
  $('#boothLoad').addEventListener('click', () => $('#boothFile').click());
  $('#boothFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const count = family.read(JSON.parse(await file.text()));
      $('#boothHelp').textContent = `Loaded ${count} ${count === 1 ? 'word' : 'words'} from ${file.name}.`;
    } catch {
      $('#boothHelp').textContent = `${file.name} is not a voices file.`;
    }
    family.warm([...family.takes.keys()]);
    refreshBooth();
  });
  refreshBooth();
  family.restore().then(() => {
    family.warm([...family.takes.keys()]);
    refreshBooth();
  });
}

// ---- MIDI -------------------------------------------------------------------

let blink = null;

const midi = new Midi({
  note: (note, velocity, on) => (on ? noteOn(note, velocity) : noteOff(note)),
  pad: (i, velocity) => hitPad(i, velocity),
  param: (name, value) => setParam(name, value),
  bend: (semitones) => sound.bend(semitones),
  change: () => showMidi(),
  activity: () => {
    const dot = $('#midiDot');
    dot.classList.add('blink');
    clearTimeout(blink);
    blink = setTimeout(() => dot.classList.remove('blink'), 90);
  },
});

let midiTrouble = null; // why there is no keyboard, if the browser told us

// The corner of the page shows a small light and, once one is plugged in, the
// keyboard's name. Anything longer waits until the light is clicked.
function showMidi() {
  const names = midi.inputs();
  $('#midiDot').classList.toggle('on', names.length > 0);
  $('#midiBtn').classList.toggle('on', names.length > 0);
  $('#midiText').textContent = names.length ? names.join(', ') : 'MIDI';
  $('#midiSay').textContent = names.length
    ? `Playing from ${names.join(' and ')}. If the wrong words come out, see “Setting up” at the bottom of the page.`
    : midiTrouble
      || (midi.access
        ? 'No keyboard plugged in. Plug one in and it turns up here by itself.'
        : 'Not connected to a keyboard yet.');
  $('#midiConnect').hidden = !midi.supported || !!midi.access;
  $('#shiftValue').textContent = (midi.shift > 0 ? '+' : '') + midi.shift;
  $('#lowestBtn').classList.toggle('active', midi.findingLowest);
  $('#lowestBtn').textContent = midi.findingLowest ? 'Now press your lowest key' : 'Find my lowest key';

  const learning = document.body.classList.contains('learning');
  $('#learnBtn').classList.toggle('active', learning);
  $('#learnBtn').textContent = learning ? 'Done teaching' : 'Teach';
  for (const node of document.querySelectorAll('[data-learn]')) {
    node.classList.toggle('waiting', learning && midi.learning === node.dataset.learn);
  }
  if (!learning) $('#learnHelp').textContent = '';
  else if (midi.learning) {
    $('#learnHelp').textContent = `Now ${midi.learning.startsWith('pad:') ? 'hit a pad' : 'move a knob'} on your keyboard for ${targetLabel(midi.learning)}.`;
  } else if (lastTaught) {
    $('#learnHelp').textContent = `Got it: ${targetLabel(lastTaught)}. Click another, or press Done teaching.`;
  } else {
    $('#learnHelp').textContent = 'Click a slider or a pad on this page.';
  }
}

let lastTaught = null;

async function connectMidi() {
  midiTrouble = await midi.connect();
  showMidi();
}

function buildMidi() {
  const pill = $('#midiBtn');
  const pop = $('#midiPop');
  const open = (yes) => {
    pop.hidden = !yes;
    pill.setAttribute('aria-expanded', yes);
  };
  pill.addEventListener('click', () => open(pop.hidden));
  $('#midiConnect').addEventListener('click', connectMidi);
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !e.target.closest('.midi')) open(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') open(false);
  });
}

function buildSetup() {
  buildMidi();
  $('#lowestBtn').addEventListener('click', () => midi.findLowest(!midi.findingLowest));
  $('#shiftDown').addEventListener('click', () => midi.setShift(midi.shift - 1));
  $('#shiftUp').addEventListener('click', () => midi.setShift(midi.shift + 1));
  $('#resetBtn').addEventListener('click', () => { lastTaught = null; midi.reset(); });
  $('#learnBtn').addEventListener('click', () => {
    document.body.classList.toggle('learning');
    lastTaught = null;
    midi.learn(null);
  });
  // While teaching, a click on a slider or pad picks it instead of using it.
  document.addEventListener('click', (e) => {
    if (!document.body.classList.contains('learning')) return;
    const target = e.target.closest('[data-learn]');
    if (!target) return;
    e.preventDefault();
    lastTaught = target.dataset.learn;
    midi.learn(target.dataset.learn);
  }, true);
}

// ---- typing on the computer keyboard ------------------------------------------

const typed = new Map(); // key -> note

function buildTyping() {
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.matches('select, input[type="text"]')) return;
    const key = e.key.toLowerCase();
    if (key === 'escape') { guide.stop(); game.stop(); return; }
    if (key === 'z' || key === 'x') {
      typingBase = Math.max(LOW, Math.min(60, typingBase + (key === 'x' ? 12 : -12)));
      labelKeys();
      return;
    }
    const digit = /^Digit([1-8])$/.exec(e.code);
    if (digit) return hitPad(+digit[1] - 1 + (e.shiftKey ? 8 : 0), 1);
    const index = TYPING.indexOf(key);
    if (index < 0 || typingBase + index > HIGH) return;
    e.preventDefault();
    typed.set(key, typingBase + index);
    noteOn(typingBase + index, 0.8);
  });
  window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (!typed.has(key)) return;
    noteOff(typed.get(key));
    typed.delete(key);
  });
}

// ---- go ---------------------------------------------------------------------

buildKeyboard();
buildPads();
buildTricks();
buildBooth();
restoreOwnPads();
buildSetup();
buildTyping();
guide.build();
setMode('parts');
showMidi();

// The first screen: watch it play itself, or get straight on with it.
async function begin(withDemo) {
  $('#start').hidden = true;
  await sound.unlock();
  connectMidi(); // if it cannot, the light in the corner says why when clicked
  if (withDemo) guide.start('demo', true);
}

$('#startDemoBtn').addEventListener('click', () => begin(true));
$('#startBtn').addEventListener('click', () => begin(false));

// For poking around in the console.
window.hskk = { sound, choir, family, booth, shelf, midi, guide, game, noteOn, noteOff, hitPad };
