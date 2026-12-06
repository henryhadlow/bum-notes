// The pad sounds. Each one is built from oscillators and noise when the pad is
// hit, so there are no sound files to load.
//
// Every function takes (ctx, out, t): an audio context, the node to play into,
// and the start time. It returns roughly how long the sound lasts, in seconds.

let noiseBuffer = null;

function noise(ctx) {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  return src;
}

function gain(ctx, value = 0) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

function filter(ctx, type, freq, q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

function osc(ctx, type, freq) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  return o;
}

function drive(ctx, amount) {
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  shaper.curve = curve;
  return shaper;
}

// Attack, hold, release on a gain. Leaves the gain at zero afterwards.
function shape(param, t, attack, hold, release, peak = 1) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setValueAtTime(peak, t + attack + hold);
  param.exponentialRampToValueAtTime(0.0008, t + attack + hold + release);
  param.setValueAtTime(0, t + attack + hold + release + 0.005);
}

// A struck sound: instant attack, exponential decay.
function ping(param, t, decay, peak = 1) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + 0.002);
  param.exponentialRampToValueAtTime(0.0008, t + decay);
  param.setValueAtTime(0, t + decay + 0.005);
}

function run(node, t, dur) {
  node.start(t);
  node.stop(t + dur + 0.05);
}

function chain(...nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
}

// ---- the sounds -----------------------------------------------------------

function airHorn(ctx, out, t) {
  const dur = 0.95;
  const amp = gain(ctx);
  shape(amp.gain, t, 0.02, dur - 0.14, 0.12, 0.5);
  const mix = gain(ctx, 1);
  chain(mix, drive(ctx, 3), filter(ctx, 'bandpass', 1300, 0.7), amp, out);
  // Three horns that do not agree, starting flat and sagging at the end.
  for (const f of [311, 370, 466, 469]) {
    const o = osc(ctx, 'sawtooth', f);
    o.frequency.setValueAtTime(f * 0.94, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    o.frequency.setValueAtTime(f, t + dur - 0.12);
    o.frequency.exponentialRampToValueAtTime(f * 0.9, t + dur);
    chain(o, gain(ctx, 0.3), mix);
    run(o, t, dur);
  }
  return dur;
}

function strike(ctx, out, t, decay, level) {
  for (const [f, d, a] of [[2093, 1, 0.5], [3340, 0.7, 0.3], [5510, 0.35, 0.22], [7400, 0.2, 0.12]]) {
    const o = osc(ctx, 'sine', f);
    const g = gain(ctx);
    ping(g.gain, t, decay * d, level * a);
    o.connect(g).connect(out);
    run(o, t, decay * d);
  }
}

function bikeBell(ctx, out, t) {
  // "Dring dring": two bursts of quick strikes, the last one left to ring.
  let when = t;
  for (let ring = 0; ring < 2; ring++) {
    for (let i = 0; i < 5; i++) strike(ctx, out, when + i * 0.042, i === 4 ? 0.7 : 0.09, 0.5);
    when += 0.42;
  }
  return 1.3;
}

function honk(ctx, out, t) {
  [0, 0.27].forEach((offset, i) => {
    const start = t + offset;
    const dur = i ? 0.3 : 0.17;
    const f = i ? 262 : 277;
    const amp = gain(ctx);
    shape(amp.gain, start, 0.012, dur - 0.06, 0.05, 0.55);
    const mix = gain(ctx, 0.5);
    chain(mix, filter(ctx, 'bandpass', 900, 2.2), drive(ctx, 2), amp, out);
    for (const type of ['sawtooth', 'square']) {
      const o = osc(ctx, type, f);
      o.frequency.setValueAtTime(f * 1.06, start);
      o.frequency.exponentialRampToValueAtTime(f, start + 0.04);
      o.frequency.exponentialRampToValueAtTime(f * 0.93, start + dur);
      o.connect(mix);
      run(o, start, dur);
    }
  });
  return 0.65;
}

function whoopee(ctx, out, t) {
  const dur = 0.85 + Math.random() * 0.5;
  const o = osc(ctx, 'sawtooth', 120);
  // A buzz that wanders downhill in jerks.
  let f = 125 + Math.random() * 40;
  for (let x = 0; x < dur; x += 0.03) {
    f *= 0.975 + (Math.random() - 0.5) * 0.12;
    o.frequency.setValueAtTime(Math.max(45, f), t + x);
  }
  const amp = gain(ctx);
  shape(amp.gain, t, 0.015, dur - 0.1, 0.08, 0.45);
  // It sputters out at the end.
  const sputter = gain(ctx, 1);
  const flap = osc(ctx, 'square', 17);
  const flapDepth = gain(ctx, 0);
  flapDepth.gain.setValueAtTime(0, t);
  flapDepth.gain.setValueAtTime(0, t + dur * 0.6);
  flapDepth.gain.linearRampToValueAtTime(0.5, t + dur);
  flap.connect(flapDepth).connect(sputter.gain);
  run(flap, t, dur);
  const hiss = noise(ctx);
  const hissGain = gain(ctx, 0.12);
  hiss.connect(hissGain);
  const mouth = filter(ctx, 'bandpass', 420, 0.9);
  o.connect(mouth);
  hissGain.connect(mouth);
  chain(mouth, drive(ctx, 4), filter(ctx, 'lowpass', 2200), sputter, amp, out);
  run(o, t, dur);
  run(hiss, t, dur);
  return dur;
}

function boing(ctx, out, t) {
  const dur = 1.1;
  const o = osc(ctx, 'triangle', 170);
  o.frequency.setValueAtTime(170, t);
  o.frequency.exponentialRampToValueAtTime(330, t + dur);
  const wobble = osc(ctx, 'sine', 15);
  wobble.frequency.setValueAtTime(19, t);
  wobble.frequency.linearRampToValueAtTime(9, t + dur);
  const depth = gain(ctx);
  depth.gain.setValueAtTime(110, t);
  depth.gain.exponentialRampToValueAtTime(4, t + dur);
  wobble.connect(depth).connect(o.frequency);
  const amp = gain(ctx);
  ping(amp.gain, t, dur, 0.7);
  chain(o, drive(ctx, 2), filter(ctx, 'lowpass', 2600), amp, out);
  run(o, t, dur);
  run(wobble, t, dur);
  return dur;
}

function whistleVoice(ctx, out, t, dur, level = 0.4) {
  const o = osc(ctx, 'sine', 600);
  const second = osc(ctx, 'sine', 1200);
  const secondGain = gain(ctx, 0.12);
  const vib = osc(ctx, 'sine', 6.5);
  const vibDepth = gain(ctx, 9);
  vib.connect(vibDepth);
  vibDepth.connect(o.frequency);
  const amp = gain(ctx);
  shape(amp.gain, t, 0.03, dur - 0.11, 0.08, level);
  o.connect(amp);
  second.connect(secondGain).connect(amp);
  amp.connect(out);
  for (const n of [o, second, vib]) run(n, t, dur);
  return {
    // Glide both partials together.
    glide(points) {
      points.forEach(([at, f], i) => {
        for (const [node, mult] of [[o, 1], [second, 2]]) {
          if (i === 0) node.frequency.setValueAtTime(f * mult, t + at);
          else node.frequency.exponentialRampToValueAtTime(f * mult, t + at);
        }
      });
    },
    vibDepth,
  };
}

function slideWhistle(ctx, out, t) {
  const dur = 1.0;
  whistleVoice(ctx, out, t, dur).glide([[0, 480], [0.45, 1900], [dur, 420]]);
  return dur;
}

function sadTrombone(ctx, out, t) {
  const notes = [[293.7, 0.36], [277.2, 0.36], [261.6, 0.36], [246.9, 1.25]];
  let when = t;
  notes.forEach(([f, dur], i) => {
    const last = i === notes.length - 1;
    const o = osc(ctx, 'sawtooth', f);
    o.frequency.setValueAtTime(f * 0.97, when);
    o.frequency.linearRampToValueAtTime(f, when + 0.05);
    if (last) {
      o.frequency.setValueAtTime(f, when + 0.5);
      o.frequency.linearRampToValueAtTime(f * 0.93, when + dur);
      const vib = osc(ctx, 'sine', 5.5);
      const depth = gain(ctx, 0);
      depth.gain.setValueAtTime(0, when + 0.2);
      depth.gain.linearRampToValueAtTime(7, when + dur);
      vib.connect(depth).connect(o.frequency);
      run(vib, when, dur);
    }
    const wah = filter(ctx, 'lowpass', 500, 5);
    wah.frequency.setValueAtTime(380, when);
    wah.frequency.exponentialRampToValueAtTime(1700, when + 0.09);
    wah.frequency.exponentialRampToValueAtTime(last ? 420 : 600, when + dur * 0.95);
    const amp = gain(ctx);
    shape(amp.gain, when, 0.03, dur - 0.13, 0.09, 0.42);
    chain(o, wah, amp, out);
    run(o, when, dur);
    when += dur;
  });
  return when - t;
}

function drum(ctx, out, t, from, to, decay, level) {
  const o = osc(ctx, 'sine', from);
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + decay * 0.7);
  const amp = gain(ctx);
  ping(amp.gain, t, decay, level);
  o.connect(amp).connect(out);
  run(o, t, decay);
  const snap = noise(ctx);
  const snapAmp = gain(ctx);
  ping(snapAmp.gain, t, 0.05, level * 0.35);
  chain(snap, filter(ctx, 'bandpass', 2200, 0.8), snapAmp, out);
  run(snap, t, 0.06);
}

function cymbal(ctx, out, t, decay, level) {
  const n = noise(ctx);
  const amp = gain(ctx);
  ping(amp.gain, t, decay, level);
  chain(n, filter(ctx, 'highpass', 5200, 0.7), amp, out);
  run(n, t, decay);
}

function baDumTss(ctx, out, t) {
  drum(ctx, out, t, 230, 150, 0.2, 0.6);
  drum(ctx, out, t + 0.17, 170, 105, 0.24, 0.6);
  drum(ctx, out, t + 0.47, 200, 120, 0.15, 0.45);
  cymbal(ctx, out, t + 0.47, 1.1, 0.4);
  return 1.6;
}

function neeNaw(ctx, out, t) {
  const step = 0.42;
  const dur = step * 4;
  const o = osc(ctx, 'square', 700);
  for (let i = 0; i < 4; i++) o.frequency.setValueAtTime(i % 2 ? 525 : 700, t + i * step);
  const amp = gain(ctx);
  shape(amp.gain, t, 0.02, dur - 0.1, 0.07, 0.42);
  chain(o, filter(ctx, 'lowpass', 2400), filter(ctx, 'peaking', 1100, 1), amp, out);
  run(o, t, dur);
  return dur;
}

function cuckoo(ctx, out, t) {
  [[659.3, 0, 0.2], [523.3, 0.3, 0.38]].forEach(([f, offset, dur]) => {
    const start = t + offset;
    const amp = gain(ctx);
    shape(amp.gain, start, 0.035, dur - 0.1, 0.09, 0.5);
    amp.connect(out);
    for (const [mult, level] of [[1, 1], [2, 0.18], [3, 0.05]]) {
      const o = osc(ctx, 'sine', f * mult);
      const g = gain(ctx, level);
      o.connect(g).connect(amp);
      run(o, start, dur);
    }
    const breath = noise(ctx);
    const breathAmp = gain(ctx, 0.05);
    chain(breath, filter(ctx, 'bandpass', f * 2, 3), breathAmp, amp);
    run(breath, start, dur);
  });
  return 0.75;
}

function pop(ctx, out, t) {
  const o = osc(ctx, 'sine', 300);
  o.frequency.setValueAtTime(260, t);
  o.frequency.exponentialRampToValueAtTime(1150, t + 0.035);
  const amp = gain(ctx);
  ping(amp.gain, t, 0.11, 0.6);
  o.connect(amp).connect(out);
  run(o, t, 0.12);
  const click = noise(ctx);
  const clickAmp = gain(ctx);
  ping(clickAmp.gain, t, 0.015, 0.25);
  chain(click, filter(ctx, 'highpass', 1500), clickAmp, out);
  run(click, t, 0.02);
  return 0.15;
}

function pewPew(ctx, out, t) {
  [0, 0.21].forEach((offset) => {
    const start = t + offset;
    const o = osc(ctx, 'sawtooth', 2000);
    o.frequency.setValueAtTime(2300, start);
    o.frequency.exponentialRampToValueAtTime(170, start + 0.19);
    const amp = gain(ctx);
    ping(amp.gain, start, 0.2, 0.55);
    chain(o, filter(ctx, 'lowpass', 5000), amp, out);
    run(o, start, 0.2);
  });
  return 0.45;
}

function brassChord(ctx, out, t, freqs, dur, level) {
  const amp = gain(ctx);
  shape(amp.gain, t, 0.025, dur - 0.12, 0.1, level);
  const tone = filter(ctx, 'lowpass', 900, 1.5);
  tone.frequency.setValueAtTime(700, t);
  tone.frequency.exponentialRampToValueAtTime(3200, t + 0.06);
  tone.connect(amp).connect(out);
  for (const f of freqs) {
    for (const cents of [-6, 6]) {
      const o = osc(ctx, 'sawtooth', f);
      o.detune.value = cents;
      const g = gain(ctx, 0.5 / freqs.length);
      o.connect(g).connect(tone);
      run(o, t, dur);
    }
  }
}

function taDa(ctx, out, t) {
  brassChord(ctx, out, t, [196, 246.9, 293.7, 392], 0.16, 0.6);
  brassChord(ctx, out, t + 0.2, [261.6, 329.6, 392, 523.3], 1.0, 0.7);
  cymbal(ctx, out, t + 0.2, 1.0, 0.25);
  return 1.25;
}

function quack(ctx, out, t) {
  [0, 0.24].forEach((offset) => {
    const start = t + offset;
    const dur = 0.17;
    const o = osc(ctx, 'sawtooth', 400);
    o.frequency.setValueAtTime(430, start);
    o.frequency.exponentialRampToValueAtTime(310, start + dur);
    const rasp = osc(ctx, 'square', 55);
    const raspDepth = gain(ctx, 0.35);
    const rough = gain(ctx, 0.65);
    rasp.connect(raspDepth).connect(rough.gain);
    const amp = gain(ctx);
    shape(amp.gain, start, 0.01, dur - 0.06, 0.05, 0.9);
    o.connect(rough);
    for (const [f, q] of [[1150, 5], [2500, 6]]) chain(rough, filter(ctx, 'bandpass', f, q), amp);
    amp.connect(out);
    run(o, start, dur);
    run(rasp, start, dur);
  });
  return 0.45;
}

function wheeSplat(ctx, out, t) {
  const fall = 1.15;
  const voice = whistleVoice(ctx, out, t, fall, 0.35);
  voice.glide([[0, 2100], [fall, 330]]);
  voice.vibDepth.gain.setValueAtTime(4, t);
  voice.vibDepth.gain.linearRampToValueAtTime(30, t + fall);
  const hit = t + fall;
  const splat = noise(ctx);
  const splatAmp = gain(ctx);
  ping(splatAmp.gain, hit, 0.35, 0.5);
  const wet = filter(ctx, 'lowpass', 2500, 1);
  wet.frequency.setValueAtTime(3000, hit);
  wet.frequency.exponentialRampToValueAtTime(250, hit + 0.3);
  chain(splat, wet, splatAmp, out);
  run(splat, hit, 0.36);
  drum(ctx, out, hit, 110, 45, 0.3, 0.5);
  return fall + 0.4;
}

function robot(ctx, out, t) {
  let when = t;
  for (let i = 0; i < 9; i++) {
    const dur = 0.05 + Math.random() * 0.07;
    const f = 350 * 2 ** (Math.random() * 3);
    const o = osc(ctx, Math.random() < 0.5 ? 'square' : 'sine', f);
    if (Math.random() < 0.4) o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 2 : 0.5), when + dur);
    const amp = gain(ctx);
    shape(amp.gain, when, 0.004, dur - 0.012, 0.008, 0.4);
    chain(o, filter(ctx, 'lowpass', 4500), amp, out);
    run(o, when, dur);
    when += dur + 0.012;
  }
  return when - t;
}

export const SILLIES = [
  { id: 'airhorn', name: 'Air horn', emoji: '📯', play: airHorn },
  { id: 'bell', name: 'Bike bell', emoji: '🔔', play: bikeBell },
  { id: 'honk', name: 'Clown horn', emoji: '🤡', play: honk },
  { id: 'whoopee', name: 'Whoopee cushion', emoji: '💨', play: whoopee },
  { id: 'boing', name: 'Boing', emoji: '🌀', play: boing },
  { id: 'whistle', name: 'Slide whistle', emoji: '🎢', play: slideWhistle },
  { id: 'trombone', name: 'Sad trombone', emoji: '🎺', play: sadTrombone },
  { id: 'badum', name: 'Ba-dum tss', emoji: '🥁', play: baDumTss },
  { id: 'neenaw', name: 'Nee-naw', emoji: '🚓', play: neeNaw },
  { id: 'cuckoo', name: 'Cuckoo', emoji: '🐦', play: cuckoo },
  { id: 'pop', name: 'Pop', emoji: '🍾', play: pop },
  { id: 'pew', name: 'Pew pew', emoji: '🛸', play: pewPew },
  { id: 'tada', name: 'Ta-da!', emoji: '🎉', play: taDa },
  { id: 'quack', name: 'Quack', emoji: '🦆', play: quack },
  { id: 'splat', name: 'Wheee… splat', emoji: '💣', play: wheeSplat },
  { id: 'robot', name: 'Robot', emoji: '🤖', play: robot },
];
