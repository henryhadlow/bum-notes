import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { Choir, fold, slug, LOW, HIGH } from '../js/audio.js';
import { SILLIES } from '../js/sillies.js';

const config = JSON.parse(readFileSync(new URL('../words.json', import.meta.url)));
const choir = new Choir(config, { load: async () => null, play() {} });
const noteOf = (word) => choir.byWord.get(word)?.note;

test('every key from C2 to C5 has one body part of its own', () => {
  assert.deepEqual(config.keys.map((k) => k.note), Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i));
  assert.equal(new Set(config.keys.map((k) => k.word)).size, config.keys.length);
  for (const key of config.keys) assert.ok(key.emoji, `${key.word} has a picture`);
});

test('every key has a robot voice', () => {
  for (const key of config.keys) assert.ok(choir.voiceOf(key.note), `note ${key.note}`);
});

test('the song words sit on the notes of the tune', () => {
  // Head, Shoulders, Knees and Toes in C: G, A, F sharp, E. "Hand" is the F between.
  assert.deepEqual(['head', 'shoulders', 'knees', 'hand', 'toes'].map(noteOf), [55, 57, 54, 53, 52]);
  // Eyes, ears, mouth and nose go C, E, up to A and back to G in the top octave.
  assert.deepEqual(['eyes', 'ears', 'mouth', 'nose'].map(noteOf), [60, 64, 69, 67]);
  // Jingle Bells in C on the bottom octave: E is bum, G is willy.
  assert.deepEqual(['finger', 'cheek', 'bum', 'thumb', 'willy'].map(noteOf), [36, 38, 40, 41, 43]);
  assert.equal(noteOf('forehead'), 72);
});

test('songs only use words that are on the keyboard', () => {
  for (const song of config.songs) {
    for (const [word, beats] of song.lines.flat()) {
      assert.ok(choir.byWord.has(word), `${song.id}: ${word}`);
      assert.ok(beats > 0);
    }
  }
});

test('Jingle Bums is Jingle Bells', () => {
  const jingle = config.songs.find((s) => s.id === 'jingle');
  const tune = jingle.lines.flat().map(([word]) => 'CDEFGAB'[[0, 2, 4, 5, 7, 9, 11].indexOf(noteOf(word) % 12)]).join('');
  assert.equal(tune, 'EEEEEEEGCDE' + 'FFFFFEEEE' + 'EDDEDG' + 'EEEEEEEGCDE' + 'FFFFFEEEE' + 'GGFDC');
});

test('the other songs are the tunes they say they are', () => {
  const tune = (id) => config.songs.find((s) => s.id === id).lines.flat().map(([word]) => noteOf(word));
  const G = 43, A = 45, B = 47, c = 48, d = 50, e = 52, f = 53, g = 55, a = 57; // capitals are the bottom octave
  assert.deepEqual(tune('wish'), [G, c, c, d, c, B, A, A, A, d, d, e, d, c, B, G, G, e, e, f, e, d, c, A, G, G, A, d, B, c]);
  assert.deepEqual(tune('buns'), [40, 38, 36, 40, 38, 36, 36, 36, 36, 36, 38, 38, 38, 38, 40, 38, 36]);
  assert.deepEqual(tune('ode').slice(0, 15), [40, 40, 41, 43, 43, 41, 40, 38, 36, 36, 38, 40, 40, 38, 38]);
  assert.deepEqual(tune('frere'), [c, d, e, c, c, d, e, c, e, f, g, e, f, g, g, a, g, f, e, c, g, a, g, f, e, c, c, G, c, c, G, c]);
  assert.deepEqual(tune('birthday'), [G, G, A, G, c, B, G, G, A, G, d, c, G, G, g, e, c, B, A, f, f, e, c, d, c]);
});

test('every song has a name, a picture and a speed', () => {
  assert.equal(new Set(config.songs.map((s) => s.id)).size, config.songs.length);
  for (const song of config.songs) {
    assert.ok(song.title && song.emoji && song.note, song.id);
    assert.ok(song.bpm >= 60 && song.bpm <= 200, song.id);
  }
});

test('notes outside the keyboard fold back onto it', () => {
  assert.equal(fold(24), 36);
  assert.equal(fold(84), 72);
  assert.equal(fold(73), 61);
  assert.equal(fold(60), 60);
});

test('any key can sing any word from a recording at most a few notes away', () => {
  for (const key of config.keys) {
    for (let note = LOW; note <= HIGH; note++) {
      const { rate } = choir.nearest(key, note);
      assert.ok(Math.abs(12 * Math.log2(rate)) <= 5.001, `${key.word} on ${note}`);
    }
    assert.equal(choir.nearest(key, key.note).rate, 1);
  }
});

test('one word mode and shuffle', () => {
  choir.setMode('one', 'bum');
  assert.equal(choir.wordAt(72).word, 'bum');
  choir.setMode('shuffle');
  const words = config.keys.map((k) => choir.wordAt(k.note).word);
  assert.equal(new Set(words).size, config.keys.length);
  choir.setMode('parts');
  assert.equal(choir.wordAt(40).word, 'bum');
});

test('every recording the app can ask for is in voices/', () => {
  const missing = [];
  for (const key of config.keys) {
    for (const note of new Set([key.note, ...config.anchors])) {
      const file = `voices/${slug(key.word)}-${note}.wav`;
      if (!existsSync(new URL(`../${file}`, import.meta.url))) missing.push(file);
    }
  }
  assert.deepEqual(missing, []);
});

test('sixteen pads, each with a name and a picture', () => {
  assert.equal(SILLIES.length, 16);
  assert.equal(new Set(SILLIES.map((s) => s.id)).size, 16);
  for (const s of SILLIES) assert.ok(s.name && s.emoji && typeof s.play === 'function');
});

test('every pad has a real recording, and a line saying whose it is', () => {
  const credits = readFileSync(new URL('../sounds/CREDITS.md', import.meta.url), 'utf8');
  for (const s of SILLIES) {
    assert.ok(existsSync(new URL(`../sounds/${s.id}.wav`, import.meta.url)), `sounds/${s.id}.wav`);
    assert.ok(credits.includes(`\`${s.id}.wav\``), `credit for ${s.id}`);
  }
});

test('a key sings our own take when there is one', async () => {
  const played = [];
  const sound = { load: async () => 'robot', play: (buffer) => played.push(buffer) };
  const ours = new Choir(config, sound);
  ours.family = { buffer: (word, note) => (word === 'bum' ? `our ${word} on ${note}` : null) };
  await ours.sing(40);
  await ours.sing(43);
  ours.setMode('one', 'bum');
  await ours.sing(72);
  assert.deepEqual(played, ['our bum on 40', 'robot', 'our bum on 72']);
});

test('the voices file that ships with the page is one the booth can read', () => {
  const file = JSON.parse(readFileSync(new URL('../recordings.json', import.meta.url)));
  assert.ok(Array.isArray(file.takes));
  for (const take of file.takes) assert.ok(noteOf(take.word) && take.rate && take.wav, take.word);
});
