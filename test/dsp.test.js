// The recording booth's sums: finding the note in a recording, singing it on
// another note, trimming, and WAV files. The sung words in voices/ make good
// test recordings, because the note each was made on is in its file name.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  analyse, carry, detectPitch, trim, level, shift, encodeWav, decodeWav, toBase64, fromBase64, noteHz,
} from '../js/dsp.js';

const voice = (name) => decodeWav(readFileSync(new URL(`../voices/${name}.wav`, import.meta.url)));
const near = (got, want, by, what) => assert.ok(got !== null && Math.abs(got - want) <= by, `${what}: wanted ${want}, got ${got}`);

function buzz(note, seconds, rate = 44100) {
  // A buzzy tone, a bit like a voice with no words.
  const x = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < x.length; i++) {
    for (let h = 1; h <= 6; h++) x[i] += Math.sin((2 * Math.PI * noteHz(note) * h * i) / rate) / (h * 4);
  }
  return x;
}

test('finds the note of a plain tone', () => {
  for (const note of [38, 45, 57, 64, 72]) near(detectPitch(buzz(note, 0.6), 44100), note, 0.05, `note ${note}`);
});

test('hears no note in silence or hiss', () => {
  assert.equal(detectPitch(new Float32Array(20000), 44100), null);
  let seed = 1;
  const hiss = Float32Array.from({ length: 20000 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.5);
  assert.equal(detectPitch(hiss, 44100), null);
});

test('finds the note of sung words, low and high', () => {
  for (const [name, note] of [['finger-36', 36], ['bum-40', 40], ['willy-43', 43], ['head-55', 55], ['mouth-69', 69], ['forehead-72', 72]]) {
    const { samples, rate } = voice(name);
    near(detectPitch(samples, rate), note, 0.25, name);
  }
});

test('sings a word on another key: in tune and the same length', () => {
  const { samples, rate } = voice('head-55');
  const analysis = analyse(samples, rate);
  for (const note of [43, 50, 55, 59, 64, 67]) {
    const sung = carry(samples, rate, analysis, note);
    assert.equal(sung.length, samples.length, `length on ${note}`);
    near(detectPitch(sung, rate), note, 0.3, `head on ${note}`);
  }
});

test('a child on the bottom key, a grown-up on the top one', () => {
  const high = voice('forehead-72');
  near(detectPitch(carry(high.samples, high.rate, analyse(high.samples, high.rate), 48), high.rate), 48, 0.3, 'two octaves down');
  const low = voice('bum-40');
  near(detectPitch(carry(low.samples, low.rate, analyse(low.samples, low.rate), 64), low.rate), 64, 0.3, 'two octaves up');
});

test('leaves a take with no note alone', () => {
  const thud = Float32Array.from({ length: 8000 }, (_, i) => Math.exp(-i / 300) * (i % 7 < 3 ? 0.5 : -0.5) * Math.sin(i * i));
  const analysis = analyse(thud, 44100);
  assert.equal(analysis.pitch, null);
  assert.equal(carry(thud, 44100, analysis, 60), thud);
});

test('speeding up changes note and length together', () => {
  const x = buzz(57, 0.5);
  const up = shift(x, 44100, 2);
  near(detectPitch(up, 44100), 59, 0.1, 'two semitones up');
  assert.ok(up.length < x.length);
});

test('trims the silence, and a clunk before the word', () => {
  const rate = 44100;
  const x = new Float32Array(rate * 3);
  x.set(buzz(60, 0.02).map((v) => v * 0.8), Math.round(0.2 * rate)); // key clunk
  x.set(buzz(60, 0.5), Math.round(1.2 * rate)); // the word
  const out = trim(x, rate);
  const seconds = out.length / rate;
  assert.ok(seconds > 0.5 && seconds < 0.7, `kept ${seconds} s`);
  assert.equal(trim(new Float32Array(rate), rate), null);
});

test('keeps a pause inside a word', () => {
  const rate = 44100;
  const x = new Float32Array(rate * 2);
  x.set(buzz(60, 0.25), Math.round(0.5 * rate)); // bel-ly
  x.set(buzz(60, 0.25), Math.round(0.9 * rate)); // but-ton
  const seconds = trim(x, rate).length / rate;
  assert.ok(seconds > 0.65 && seconds < 0.85, `kept ${seconds} s`);
});

test('levels a take without clipping it', () => {
  const quiet = buzz(60, 0.5).map((v) => v * 0.05);
  const out = level(quiet, 44100, 0.11);
  const rms = Math.sqrt(out.slice(4410, 17640).reduce((sum, v) => sum + v * v, 0) / 13230);
  assert.ok(Math.abs(rms - 0.11) < 0.01, `rms ${rms}`);
  const spike = new Float32Array(44100);
  spike[100] = 0.2;
  assert.ok(Math.max(...level(spike, 44100)) <= 0.951);
});

test('WAV files and base64 survive the round trip', () => {
  const x = buzz(60, 0.1, 22050);
  const back = decodeWav(fromBase64(toBase64(encodeWav(x, 22050))));
  assert.equal(back.rate, 22050);
  assert.equal(back.samples.length, x.length);
  for (let i = 0; i < x.length; i += 97) assert.ok(Math.abs(back.samples[i] - x[i]) < 1 / 16000);
  assert.throws(() => decodeWav(new Uint8Array(64)), /Not a WAV/);
});
