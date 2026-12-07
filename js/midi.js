// Web MIDI in: keys, pads, knobs and the two touch strips.
//
// Out of the box this expects what small Arturia controllers send from their
// factory preset: keys on channel 1, pads as notes 36 upward on channel 10,
// the mod strip on CC 1. Anything else can be taught with learn().

import { PARAMS, LOW } from './audio.js';
import { SILLIES } from './sillies.js';

const STORE = 'hskk.midi.v1';
const PAD_CHANNEL = 10;
const PAD_BASE = 36;
export const BEND_RANGE = 7; // semitones each way

// Control keys are "cc:<number>" or "note:<channel>:<number>".
// Targets are a PARAMS name or "pad:<index>".
function defaults() {
  const map = {
    'cc:1': 'wobble',
    'cc:7': 'volume',
    // Knobs 1 to 3 and fader 1 on the MiniLab 3 factory preset.
    'cc:74': 'echo',
    'cc:71': 'cave',
    'cc:76': 'helium',
    'cc:82': 'volume',
  };
  SILLIES.forEach((_, i) => { map[`note:${PAD_CHANNEL}:${PAD_BASE + i}`] = `pad:${i}`; });
  return map;
}

export function targetLabel(target) {
  const pad = /^pad:(\d+)$/.exec(target);
  if (pad) return SILLIES[+pad[1]].name;
  return PARAMS[target]?.label ?? target;
}

export class Midi {
  constructor(handlers) {
    this.on = handlers; // { note, pad, param, bend, change, activity }
    this.access = null;
    this.map = defaults();
    this.shift = 0; // octaves added to incoming keys
    this.learning = null;
    this.findingLowest = false;
    this.held = new Set();
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (saved?.map) this.map = saved.map;
      if (Number.isInteger(saved?.shift)) this.shift = saved.shift;
    } catch { /* no storage: use the defaults */ }
  }

  get supported() {
    return 'requestMIDIAccess' in navigator;
  }

  save() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ map: this.map, shift: this.shift }));
    } catch { /* fine without it */ }
  }

  // Call from a click. Resolves to an error message, or null.
  async connect() {
    if (!this.supported) return 'This browser cannot talk to MIDI keyboards. Chrome, Edge and Firefox on a computer can. Until then, click the keys or type.';
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (err) {
      return window.top !== window
        ? 'MIDI is blocked inside this preview. Open the page at its own address to use the keyboard.'
        : `The browser said no to MIDI (${err.name}). Allow it in the site settings (the icon left of the address), then press Connect.`;
    }
    this.access.onstatechange = () => this.bind();
    this.bind();
    return null;
  }

  bind() {
    for (const input of this.access.inputs.values()) input.onmidimessage = (e) => this.receive(e.data);
    this.on.change();
  }

  inputs() {
    if (!this.access) return [];
    return [...this.access.inputs.values()].filter((p) => p.state === 'connected').map((p) => p.name);
  }

  setShift(octaves) {
    this.shift = Math.max(-3, Math.min(3, octaves));
    this.save();
    this.on.change();
  }

  // The next key pressed is taken to be the keyboard's lowest, and the octave
  // shift is set so that it lands on the bottom key here.
  findLowest(on = true) {
    this.findingLowest = on;
    this.on.change();
  }

  reset() {
    this.map = defaults();
    this.shift = 0;
    this.learning = null;
    this.findingLowest = false;
    this.save();
    this.on.change();
  }

  // The next knob (for a setting) or pad (for a sound) gets tied to `target`.
  learn(target) {
    this.learning = target;
    this.on.change();
  }

  assign(control) {
    for (const [k, t] of Object.entries(this.map)) if (t === this.learning) delete this.map[k];
    this.map[control] = this.learning;
    this.learning = null;
    this.save();
    this.on.change();
  }

  controlFor(target) {
    return Object.keys(this.map).find((k) => this.map[k] === target) ?? null;
  }

  receive(data) {
    const [status, d1, d2 = 0] = data;
    const kind = status & 0xf0;
    const ch = (status & 0x0f) + 1;
    if (kind === 0x90 && d2 > 0) this.noteOn(ch, d1, d2 / 127);
    else if (kind === 0x80 || kind === 0x90) this.noteOff(ch, d1);
    else if (kind === 0xb0) this.cc(d1, d2 / 127);
    else if (kind === 0xe0) this.on.bend((((d2 << 7) | d1) - 8192) / 8192 * BEND_RANGE);
    else return;
    this.on.activity();
  }

  cc(number, value) {
    const control = `cc:${number}`;
    const wantsKnob = this.learning && !this.learning.startsWith('pad:');
    if (wantsKnob) return this.assign(control);
    const target = this.map[control];
    if (target && !target.startsWith('pad:')) this.on.param(target, value);
  }

  noteOn(ch, number, velocity) {
    const control = `note:${ch}:${number}`;
    if (this.learning?.startsWith('pad:')) return this.assign(control);
    const target = this.map[control];
    if (target?.startsWith('pad:')) return this.on.pad(+target.slice(4), velocity);
    if (ch === PAD_CHANNEL) return; // a pad with no sound on it
    if (this.findingLowest) {
      this.findingLowest = false;
      this.setShift(Math.round((LOW - number) / 12));
    }
    const note = number + this.shift * 12;
    this.held.add(`${ch}:${number}`);
    this.on.note(note, velocity, true);
  }

  noteOff(ch, number) {
    if (!this.held.delete(`${ch}:${number}`)) return;
    this.on.note(number + this.shift * 12, 0, false);
  }
}
