// The recording booth: your own voices on the keys.
//
// Shelf:  keeps things in the browser between visits.
// Family: the takes you have recorded, and each one sung on any key.
// Booth:  the microphone. Hold a key to hear its note, let go, sing.

import { analyse, carry, shift, trim, level, encodeWav, decodeWav, toBase64, fromBase64 } from './dsp.js';

// ---- keeping things between visits -----------------------------------------------

// A little cupboard in the browser (IndexedDB). If the browser will not give
// us one, things are kept until the page is closed instead.
export class Shelf {
  constructor(name = 'hskk') {
    this.spare = new Map();
    this.db = new Promise((resolve) => {
      try {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('things');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async run(mode, work) {
    const db = await this.db;
    if (!db) return undefined;
    return new Promise((resolve) => {
      try {
        const request = work(db.transaction('things', mode).objectStore('things'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  }

  async put(key, value) {
    this.spare.set(key, value);
    await this.run('readwrite', (store) => store.put(value, key));
  }

  async remove(key) {
    this.spare.delete(key);
    await this.run('readwrite', (store) => store.delete(key));
  }

  // Everything whose key starts with `prefix`, as [key, value] pairs.
  async all(prefix) {
    const keys = await this.run('readonly', (store) => store.getAllKeys());
    const values = await this.run('readonly', (store) => store.getAll());
    const pairs = keys && values ? keys.map((k, i) => [k, values[i]]) : [...this.spare];
    return pairs.filter(([k]) => String(k).startsWith(prefix));
  }
}

// ---- the takes ---------------------------------------------------------------------

export const FILE_NAME = 'recordings.json';

export class Family {
  constructor(sound, choir, shelf) {
    this.sound = sound;
    this.choir = choir;
    this.shelf = shelf;
    this.on = true;
    this.takes = new Map(); // word -> { samples, rate, analysis?, bundled? }
    this.under = new Map(); // takes that came with the page, hidden by yours
    this.cache = new Map(); // "word:note" -> AudioBuffer
  }

  has(word) {
    return this.takes.has(word);
  }

  get count() {
    return this.takes.size;
  }

  // Load the takes that came with the page (recordings.json), then the ones
  // made in this browser, which win.
  async restore(url = FILE_NAME) {
    try {
      const response = await fetch(url);
      if (response.ok) this.read(await response.json(), true);
    } catch {
      // No file, or not a good one: carry on without.
    }
    for (const [key, take] of await this.shelf.all('word:')) {
      const word = key.slice(5);
      if (this.choir.byWord.has(word) && take?.samples?.length) this.set(word, take);
    }
    return this.count;
  }

  set(word, take) {
    if (take.bundled) this.under.set(word, take);
    this.takes.set(word, take);
    for (const id of [...this.cache.keys()]) if (id.startsWith(`${word}:`)) this.cache.delete(id);
  }

  // Tidy a fresh recording and keep it as the take for `word`. Returns the
  // take, or null if there was nothing to hear.
  async keep(word, raw, rate) {
    const trimmed = trim(raw, rate);
    if (!trimmed) return null;
    const take = { samples: level(trimmed, rate), rate };
    this.set(word, take);
    await this.shelf.put(`word:${word}`, { samples: take.samples, rate });
    return take;
  }

  async remove(word) {
    this.takes.delete(word);
    await this.shelf.remove(`word:${word}`);
    for (const id of [...this.cache.keys()]) if (id.startsWith(`${word}:`)) this.cache.delete(id);
    if (this.under.has(word)) this.set(word, this.under.get(word));
  }

  async clear() {
    for (const word of [...this.takes.keys()]) await this.remove(word);
  }

  // The note a take was sung on, or null if it has no note (a raspberry, say).
  pitch(word) {
    const take = this.takes.get(word);
    if (!take) return null;
    take.analysis ??= analyse(take.samples, take.rate);
    return take.analysis.pitch;
  }

  // The take for `word`, sung on `note`. Null if there is no take, or our
  // voices are switched off.
  buffer(word, note) {
    const take = this.takes.get(word);
    if (!this.on || !take || !this.sound.ctx) return null;
    const id = `${word}:${note}`;
    if (!this.cache.has(id)) {
      const home = this.choir.byWord.get(word)?.note ?? note;
      const samples = this.pitch(word) === null
        ? shift(take.samples, take.rate, note - home) // no note to move, so just speed it up or down
        : carry(take.samples, take.rate, take.analysis, note);
      const buffer = this.sound.ctx.createBuffer(1, samples.length, take.rate);
      buffer.getChannelData(0).set(samples);
      this.cache.set(id, buffer);
    }
    return this.cache.get(id);
  }

  // Get takes ready for these words on these notes a few at a time, so the
  // first press of each key does not have to wait.
  warm(words, notes) {
    const jobs = words.filter((w) => this.has(w)).flatMap((w) => (notes ?? [this.choir.byWord.get(w).note]).map((n) => [w, n]));
    const next = () => {
      const job = jobs.shift();
      if (!job) return;
      this.buffer(...job);
      setTimeout(next, 0);
    };
    this.sound.started.then(next);
  }

  // ---- files ----

  // Everything recorded, as the text of one file.
  write() {
    return JSON.stringify({
      what: 'Voices for Head, Shoulders, Knees & Keys',
      version: 1,
      takes: [...this.takes].map(([word, take]) => ({
        word,
        rate: take.rate,
        wav: toBase64(encodeWav(take.samples, take.rate)),
      })),
    });
  }

  // Take in a file made by write(). Returns how many words it had for us.
  read(file, bundled = false) {
    if (!file || !Array.isArray(file.takes)) throw new Error('That is not a voices file');
    let count = 0;
    for (const entry of file.takes) {
      if (!this.choir.byWord.has(entry.word)) continue;
      const { samples, rate } = decodeWav(fromBase64(entry.wav));
      const take = { samples, rate, bundled };
      this.set(entry.word, take);
      if (!bundled) this.shelf.put(`word:${entry.word}`, { samples, rate });
      count++;
    }
    return count;
  }
}

// ---- the microphone -----------------------------------------------------------------

// How it goes: hold(note) plays the note to sing; release(note) starts
// listening; when the singing stops (or after three seconds) the take is
// tidied, kept and played back. `show` is told about every change:
//   { state: 'closed' | 'ready' | 'note' | 'listening' | 'singing' | 'saving', key, result }
// where result is 'saved', 'silent' or 'failed' after a take.
export class Booth {
  constructor(sound, family, show) {
    this.sound = sound;
    this.family = family;
    this.show = show;
    this.isOpen = false;
    this.state = 'closed';
    this.level = 0; // how loud the microphone is right now, 0 to 1
    this.key = null;
    this.take = null;
    this.stopTone = null;
    this.recent = [];
  }

  tell(state, extra = {}) {
    this.state = state;
    this.show({ state, key: this.key, ...extra });
  }

  async open() {
    if (this.isOpen) return;
    await this.sound.unlock();
    // Leave the voice alone: the browser's clean-up is meant for calls and
    // makes singing warble.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const ctx = this.sound.ctx;
    this.source = ctx.createMediaStreamSource(this.stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.source.connect(this.analyser);
    this.window = new Float32Array(this.analyser.fftSize);
    this.recent = [];
    this.timer = setInterval(() => this.listen(), 25);
    this.isOpen = true;
    this.key = null;
    this.tell('ready');
  }

  close() {
    if (!this.isOpen) return;
    this.drop();
    this.stopTone?.();
    this.stopTone = null;
    clearInterval(this.timer);
    this.source.disconnect();
    this.stream.getTracks().forEach((track) => track.stop());
    this.isOpen = false;
    this.level = 0;
    this.key = null;
    this.tell('closed');
  }

  // A key has gone down: play its note for as long as it is held.
  hold(key) {
    this.drop();
    this.stopTone?.();
    this.key = key;
    // Nobody can sing the bottom octave, so play those notes an octave up.
    this.stopTone = this.sound.tone(key.note < 48 ? key.note + 12 : key.note);
    this.tell('note');
  }

  // The key has come up: stop the note, wait a moment for it to die away,
  // then start recording.
  release(key) {
    if (this.state !== 'note' || key.note !== this.key?.note) return;
    this.stopTone?.();
    this.stopTone = null;
    const take = { key, chunks: [], loud: 0, heard: 0, lastLoud: 0, begun: 0 };
    this.take = take;
    this.tell('listening');
    setTimeout(() => {
      if (this.take !== take) return;
      try {
        take.recorder = new MediaRecorder(this.stream);
      } catch {
        this.take = null;
        return this.tell('ready', { result: 'failed' });
      }
      take.recorder.ondataavailable = (e) => take.chunks.push(e.data);
      take.recorder.onstop = () => this.finish(take);
      take.recorder.start();
      take.begun = performance.now();
    }, 140);
  }

  // Give up on the take in progress, if there is one.
  drop() {
    const take = this.take;
    this.take = null;
    if (take?.recorder?.state === 'recording') {
      take.dropped = true;
      take.recorder.stop();
    }
  }

  // Runs forty times a second while the booth is open: measures the
  // microphone, and decides when a take has started and finished.
  listen() {
    this.analyser.getFloatTimeDomainData(this.window);
    let sum = 0;
    for (const v of this.window) sum += v * v;
    const rms = Math.sqrt(sum / this.window.length);
    this.level = Math.min(1, rms * 5);

    // "Loud" means well above the quietest the room has been lately.
    this.recent.push(rms);
    if (this.recent.length > 120) this.recent.shift();
    const hush = Math.min(...this.recent);
    const loud = Math.max(0.006, hush * 4);

    const take = this.take;
    if (!take?.begun) return;
    const now = performance.now();
    if (rms > (take.heard ? loud * 0.6 : loud)) {
      take.loud++;
      take.lastLoud = now;
      if (!take.heard && take.loud >= 2) {
        take.heard = now;
        this.tell('singing');
      }
    } else if (!take.heard) {
      take.loud = 0;
    }
    const gaveUp = !take.heard && now - take.begun > 4000;
    const done = take.heard && (now - take.lastLoud > 550 || now - take.heard > 3000);
    if (gaveUp || done) {
      take.silent = gaveUp;
      this.take = null;
      this.tell('saving');
      take.recorder.stop();
    }
  }

  async finish(take) {
    if (take.dropped) return;
    if (take.silent) return this.tell('ready', { result: 'silent' });
    let kept = null;
    try {
      const bytes = await new Blob(take.chunks, { type: take.recorder.mimeType }).arrayBuffer();
      const audio = await this.sound.ctx.decodeAudioData(bytes);
      kept = await this.family.keep(take.key.word, audio.getChannelData(0), audio.sampleRate);
    } catch (err) {
      console.warn(err);
      return this.tell('ready', { result: 'failed' });
    }
    if (!kept) return this.tell('ready', { result: 'silent' });
    // Play it back on its key, in our voices even if they are switched off.
    const wasOn = this.family.on;
    this.family.on = true;
    const buffer = this.family.buffer(take.key.word, take.key.note);
    this.family.on = wasOn;
    if (buffer) this.sound.play(buffer, { choke: 'booth' });
    this.tell('ready', { result: 'saved' });
  }
}
