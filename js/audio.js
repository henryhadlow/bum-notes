// Sound: the audio graph, sample playback and effects.
// Choir: which word each key sings, and which recording to use for it.
// Your own voices come from booth.js; the Choir asks it first.

import { SILLIES } from './sillies.js';

export const LOW = 36; // C2
export const HIGH = 72; // C5

export const slug = (word) => word.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Bring any note into the 37 keys the instrument has.
export function fold(note) {
  while (note < LOW) note += 12;
  while (note > HIGH) note -= 12;
  return note;
}

export const PARAMS = {
  volume: { label: 'Loud', emoji: '🔊', initial: 0.8 },
  echo: { label: 'Echo', emoji: '⛰️', initial: 0 },
  cave: { label: 'Cave', emoji: '🦇', initial: 0 },
  helium: { label: 'Helium', emoji: '🎈', initial: 0.5 },
  wobble: { label: 'Wobble', emoji: '🍮', initial: 0 },
};

export class Sound {
  constructor() {
    this.ctx = null; // made on the first click, as browsers require
    this.values = Object.fromEntries(Object.entries(PARAMS).map(([k, p]) => [k, p.initial]));
    this.bendSemis = 0;
    this.sounding = new Map(); // choke id -> { src, amp }
    this.cache = new Map(); // url -> Promise<AudioBuffer|null>
    this.padSounds = []; // the recording for each pad, once loaded
    this.ownPads = []; // sound files you have dropped on pads
    this.started = new Promise((resolve) => { this.begin = resolve; });
  }

  build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    this.master.connect(limiter).connect(ctx.destination);

    this.bus = ctx.createGain();
    this.bus.connect(this.master);

    // Echo: a delay that feeds back through a filter, so repeats get duller.
    this.echoSend = ctx.createGain();
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.3;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.5;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 2600;
    this.bus.connect(this.echoSend).connect(delay);
    delay.connect(dull).connect(feedback).connect(delay);
    delay.connect(this.master);

    // Cave: reverb from a burst of decaying noise.
    this.caveSend = ctx.createGain();
    const cave = ctx.createConvolver();
    const seconds = 2.8;
    const impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
      }
    }
    cave.buffer = impulse;
    this.bus.connect(this.caveSend).connect(cave).connect(this.master);

    // Pitch offset shared by every voice: helium and bend, plus the wobble.
    this.cents = ctx.createConstantSource();
    this.cents.offset.value = 0;
    this.cents.start();
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 6.5;
    this.wobbleDepth = ctx.createGain();
    this.wobbleDepth.gain.value = 0;
    lfo.connect(this.wobbleDepth);
    lfo.start();

    for (const name of Object.keys(PARAMS)) this.set(name, this.values[name]);
  }

  // Browsers keep audio silent until a click or key press, so this is called
  // from every one of those. The first call builds everything.
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.build();
      this.begin();
    }
    if (this.ctx.state !== 'running') return this.ctx.resume().catch(() => {});
    return Promise.resolve();
  }

  set(name, value) {
    value = Math.max(0, Math.min(1, value));
    this.values[name] = value;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (name === 'volume') this.master.gain.setTargetAtTime(value * value * 1.6, now, 0.02);
    else if (name === 'echo') this.echoSend.gain.setTargetAtTime(value * 0.9, now, 0.02);
    else if (name === 'cave') this.caveSend.gain.setTargetAtTime(value * 1.4, now, 0.02);
    else if (name === 'wobble') this.wobbleDepth.gain.setTargetAtTime(value * 220, now, 0.02);
    else if (name === 'helium') this.updatePitch();
  }

  bend(semitones) {
    this.bendSemis = semitones;
    this.updatePitch();
  }

  // Helium is an octave either way, with a flat spot in the middle so the
  // slider is easy to put back to normal.
  heliumSemis() {
    const x = (this.values.helium - 0.5) * 2;
    const dead = 0.08;
    if (Math.abs(x) < dead) return 0;
    return Math.sign(x) * ((Math.abs(x) - dead) / (1 - dead)) * 12;
  }

  updatePitch() {
    if (!this.ctx) return;
    const cents = (this.heliumSemis() + this.bendSemis) * 100;
    this.cents.offset.setTargetAtTime(cents, this.ctx.currentTime, 0.015);
  }

  load(url) {
    if (!this.cache.has(url)) {
      this.cache.set(url, fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url}: ${r.status}`))))
        .then(async (bytes) => { await this.started; return this.ctx.decodeAudioData(bytes); })
        .catch((err) => { console.warn(err); return null; }));
    }
    return this.cache.get(url);
  }

  // Play a buffer. A new sound with the same `choke` id cuts the old one off,
  // so repeating a key restarts its word instead of piling up.
  play(buffer, { rate = 1, level = 1, choke = null } = {}) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const live = !!src.detune;
    if (live) {
      this.cents.connect(src.detune);
      this.wobbleDepth.connect(src.detune);
    } else {
      src.playbackRate.value = rate * 2 ** ((this.heliumSemis() + this.bendSemis) / 12);
    }
    const amp = ctx.createGain();
    amp.gain.value = level;
    src.connect(amp).connect(this.bus);

    if (choke !== null) {
      const old = this.sounding.get(choke);
      if (old) {
        old.amp.gain.cancelScheduledValues(now);
        old.amp.gain.setTargetAtTime(0, now, 0.015);
        old.src.stop(now + 0.1);
      }
      this.sounding.set(choke, { src, amp });
    }
    src.onended = () => {
      if (live) {
        this.cents.disconnect(src.detune);
        this.wobbleDepth.disconnect(src.detune);
      }
      amp.disconnect();
      if (choke !== null && this.sounding.get(choke)?.src === src) this.sounding.delete(choke);
    };
    src.start(now);
  }

  // Fetch the pad recordings. Until one arrives (or if it never does) its
  // pad plays the made-up version from sillies.js instead.
  loadPads(base = 'sounds/') {
    return Promise.all(SILLIES.map((silly, i) => this.load(`${base}${silly.id}.wav`).then((buffer) => {
      this.padSounds[i] = buffer;
    })));
  }

  silly(index, level = 1) {
    const silly = SILLIES[index];
    if (!silly || !this.ctx) return;
    const buffer = this.ownPads[index] || this.padSounds[index];
    if (buffer) return this.play(buffer, { level: 0.7 * level, choke: `pad:${index}` });
    const out = this.ctx.createGain();
    out.gain.value = 0.9 * level;
    out.connect(this.bus);
    const dur = silly.play(this.ctx, out, this.ctx.currentTime + 0.005);
    setTimeout(() => out.disconnect(), (dur + 0.5) * 1000);
  }

  // A plain note to sing along to. Returns a function that stops it. It
  // skips the echo and the cave, so nothing is left ringing afterwards.
  tone(note) {
    const ctx = this.ctx;
    if (!ctx) return () => {};
    const now = ctx.currentTime;
    const hz = 440 * 2 ** ((note - 69) / 12);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, now);
    amp.gain.linearRampToValueAtTime(0.2, now + 0.03);
    amp.connect(this.master);
    const oscs = [[hz, 'triangle', 1], [hz * 2, 'sine', 0.3]].map(([f, type, gain]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(g).connect(amp);
      osc.start(now);
      return osc;
    });
    return () => {
      const t = ctx.currentTime;
      amp.gain.cancelScheduledValues(t);
      amp.gain.setTargetAtTime(0, t, 0.015);
      oscs.forEach((osc) => osc.stop(t + 0.12));
      setTimeout(() => amp.disconnect(), 300);
    };
  }

  // ---- recording your own sound ------------------------------------------

  // Records until `stop()` is called or `maxSeconds` pass. Resolves to a
  // trimmed, loudened AudioBuffer.
  async record(maxSeconds = 2.5) {
    await this.unlock();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.start();
    const timer = setTimeout(() => recorder.state === 'recording' && recorder.stop(), maxSeconds * 1000);
    const result = done.then(async () => {
      clearTimeout(timer);
      stream.getTracks().forEach((track) => track.stop());
      const bytes = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
      return this.tidy(await this.ctx.decodeAudioData(bytes));
    });
    return { stop: () => recorder.state === 'recording' && recorder.stop(), result };
  }

  // Cut the silence off both ends and bring the level up.
  tidy(buffer) {
    const data = buffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    if (peak < 0.01) return null; // nothing but silence
    const floor = peak * 0.08;
    let a = 0;
    let b = data.length - 1;
    while (a < b && Math.abs(data[a]) < floor) a++;
    while (b > a && Math.abs(data[b]) < floor) b--;
    a = Math.max(0, a - Math.floor(buffer.sampleRate * 0.01));
    b = Math.min(data.length, b + Math.floor(buffer.sampleRate * 0.08));
    const out = this.ctx.createBuffer(1, b - a, buffer.sampleRate);
    const dst = out.getChannelData(0);
    const fade = Math.floor(buffer.sampleRate * 0.02);
    for (let i = 0; i < dst.length; i++) {
      const edge = Math.min(1, i / 60, (dst.length - i) / fade);
      dst[i] = (data[a + i] / peak) * 0.9 * edge;
    }
    return out;
  }
}

export const MODES = {
  parts: 'Body parts',
  one: 'One word',
  shuffle: 'Shuffle',
  mine: 'My sound',
};

export class Choir {
  constructor(config, sound, base = 'voices/') {
    this.sound = sound;
    this.base = base;
    this.keys = config.keys;
    this.anchors = config.anchors;
    this.byNote = new Map(this.keys.map((k) => [k.note, k]));
    this.byWord = new Map(this.keys.map((k) => [k.word, k]));
    this.voices = Object.entries(config.voices).map(([id, v]) => ({ id, ...v }));
    this.mode = 'parts';
    this.oneWord = 'bum';
    this.order = null; // shuffle: note -> key
    this.mine = null; // a recorded AudioBuffer
    this.mineRoot = 54;
    this.family = null; // your own voices, from the recording booth
  }

  voiceOf(note) {
    return this.voices.find((v) => note >= v.from && note <= v.to);
  }

  url(key, note) {
    return `${this.base}${slug(key.word)}-${note}.wav`;
  }

  // The word a key sings in the current mode.
  wordAt(note) {
    if (this.mode === 'one') return this.byWord.get(this.oneWord);
    if (this.mode === 'shuffle' && this.order) return this.order.get(note);
    return this.byNote.get(note);
  }

  // The recording of `key` made nearest to `note`, and how far to shift it.
  nearest(key, note) {
    let from = key.note;
    for (const a of this.anchors) if (Math.abs(a - note) < Math.abs(from - note)) from = a;
    return { url: this.url(key, from), rate: 2 ** ((note - from) / 12) };
  }

  preload() {
    return Promise.all(this.keys.map((k) => this.sound.load(this.url(k, k.note))));
  }

  // Fetch the extra recordings a mode needs, so keys answer straight away.
  prepare() {
    const words = this.mode === 'one' ? [this.byWord.get(this.oneWord)]
      : this.mode === 'shuffle' ? this.keys : [];
    return Promise.all(words.flatMap((k) => this.anchors.map((a) => this.sound.load(this.url(k, a)))));
  }

  setMode(mode, word) {
    this.mode = mode;
    if (word) this.oneWord = word;
    if (mode === 'shuffle') this.shuffle();
    return this.prepare();
  }

  shuffle() {
    const pool = [...this.keys];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    this.order = new Map(this.keys.map((k, i) => [k.note, pool[i]]));
  }

  // Sing whatever belongs on this key. Returns what was sung, for the display.
  // Notes that share a `choke` id cut each other off: by default that is just
  // the same key played again, but a song played for you uses one id for
  // everything, so each word makes way for the next.
  async sing(note, velocity = 0.8, choke = note) {
    const level = 0.45 + 0.75 * velocity;
    if (this.mode === 'mine' && this.mine) {
      this.sound.play(this.mine, { rate: 2 ** ((note - this.mineRoot) / 12), level, choke });
      return { word: 'my sound', emoji: '🎤' };
    }
    const key = this.wordAt(note);
    const ours = this.family?.buffer(key.word, note);
    if (ours) {
      this.sound.play(ours, { level, choke });
      return key;
    }
    let { url, rate } = this.nearest(key, note);
    let buffer = await this.sound.load(url);
    if (!buffer) {
      // Fall back to the word's own key, shifted all the way.
      buffer = await this.sound.load(this.url(key, key.note));
      rate = 2 ** ((note - key.note) / 12);
    }
    if (buffer) this.sound.play(buffer, { rate, level, choke });
    return key;
  }
}
