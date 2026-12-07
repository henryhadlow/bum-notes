// Signal processing for the recording booth: finding the note somebody sang,
// moving a recording to another note, and reading and writing WAV files.
// Nothing here touches the browser, so Node can test it.

export const noteHz = (note) => 440 * 2 ** ((note - 69) / 12);
export const hzNote = (hz) => 69 + 12 * Math.log2(hz / 440);

// ---- tidying a take -----------------------------------------------------------

// Cut the silence off both ends, fade the edges and bring the level up.
// Returns null if there is nothing but silence.
export function trim(x, rate, { quiet = 0.07, lead = 0.02, tail = 0.09, gap = 0.3 } = {}) {
  const hop = Math.round(rate * 0.01);
  const frames = Math.floor(x.length / hop);
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  if (peak < 0.01 || frames < 5) return null;

  const loud = new Float32Array(frames);
  let top = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) sum += x[i] * x[i];
    loud[f] = Math.sqrt(sum / hop);
    top = Math.max(top, loud[f]);
  }
  // Start from the loudest moment and spread out both ways until there is a
  // real silence (`gap` seconds of it). A pause inside "belly button" is
  // kept; the clunk of the key coming up, well before the word, is not.
  const reach = Math.round(gap * 100);
  let a = loud.indexOf(top);
  let b = a;
  for (let f = a - 1; f >= 0 && a - f <= reach; f--) if (loud[f] >= top * quiet) a = f;
  for (let f = b + 1; f < frames && f - b <= reach; f++) if (loud[f] >= top * quiet) b = f;
  const from = Math.max(0, a * hop - Math.round(rate * lead));
  const to = Math.min(x.length, (b + 1) * hop + Math.round(rate * tail));

  const out = new Float32Array(to - from);
  const fadeIn = Math.round(rate * 0.004);
  const fadeOut = Math.round(rate * 0.03);
  for (let i = 0; i < out.length; i++) {
    const edge = Math.min(1, i / fadeIn, (out.length - i) / fadeOut);
    out[i] = (x[from + i] / peak) * 0.9 * edge;
  }
  return out;
}

// Set how loud a take is: `loud` is the level of its loudest third of a
// second, which is roughly how loud it seems. Never so much that it clips.
export function level(x, rate, loud = 0.11) {
  const span = Math.min(x.length, Math.round(rate * 0.3));
  let sum = 0;
  let most = 0;
  let peak = 0;
  for (let i = 0; i < x.length; i++) {
    sum += x[i] * x[i];
    if (i >= span) sum -= x[i - span] * x[i - span];
    most = Math.max(most, sum);
    peak = Math.max(peak, Math.abs(x[i]));
  }
  if (!peak) return x;
  const gain = Math.min(0.95 / peak, loud / Math.sqrt(most / span));
  return x.map((v) => v * gain);
}

// ---- what note is that? ---------------------------------------------------------

// The pitch of `x` every hundredth of a second, in Hz, with 0 wherever there
// is no note to be heard (silence, breath, consonants). `at(k)` is the sample
// the k-th reading is centred on.
export function trackPitch(x, rate, { low = 55, high = 800 } = {}) {
  // Work at about 12 kHz: plenty for a voice, and several times quicker.
  const step = Math.max(1, Math.floor(rate / 12000));
  const r = rate / step;
  const y = new Float32Array(Math.floor(x.length / step));
  for (let i = 0; i < y.length; i++) {
    let sum = 0;
    for (let j = 0; j < step; j++) sum += x[i * step + j];
    y[i] = sum / step;
  }

  const size = Math.round(r * 0.05);
  const hop = Math.round(r * 0.01);
  const minLag = Math.floor(r / high);
  const maxLag = Math.min(Math.ceil(r / low), size - 2);
  const count = Math.max(0, Math.floor((y.length - size) / hop) + 1);
  const energy = new Float32Array(count);
  let loudest = 0;
  for (let k = 0; k < count; k++) {
    for (let i = k * hop; i < k * hop + size; i++) energy[k] += y[i] * y[i];
    loudest = Math.max(loudest, energy[k]);
  }

  const f0 = new Float32Array(count);
  const nsdf = new Float32Array(maxLag + 2);
  for (let k = 0; k < count; k++) {
    if (energy[k] < loudest * 0.02) continue; // too quiet to trust
    const at = k * hop;
    // How alike the sound is to itself shifted along by each lag (McLeod's
    // normalised square difference): 1 means identical.
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let cross = 0;
      let power = 0;
      for (let i = at; i < at + size - lag; i++) {
        cross += y[i] * y[i + lag];
        power += y[i] * y[i] + y[i + lag] * y[i + lag];
      }
      nsdf[lag] = power > 0 ? (2 * cross) / power : 0;
    }
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (nsdf[lag] > nsdf[lag - 1] && nsdf[lag] >= nsdf[lag + 1]) best = Math.max(best, nsdf[lag]);
    }
    if (best < 0.6) continue; // noise, breath or a consonant
    // The first peak nearly as tall as the tallest: later ones are the same
    // note counted two or three periods at a time.
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (nsdf[lag] > nsdf[lag - 1] && nsdf[lag] >= nsdf[lag + 1] && nsdf[lag] >= best * 0.9) {
        const [p, q, s] = [nsdf[lag - 1], nsdf[lag], nsdf[lag + 1]];
        f0[k] = r / (lag + (0.5 * (p - s)) / (p - 2 * q + s || 1));
        break;
      }
    }
  }

  // Tidy up: pull readings an octave out back into line, bridge one- and
  // two-reading holes, and throw away blips too short to be a note.
  const middle = median(Array.from(f0).filter((f) => f > 0).map(hzNote));
  for (let k = 0; k < count; k++) {
    if (!f0[k]) continue;
    const off = hzNote(f0[k]) - middle;
    if (off > 9) f0[k] /= 2;
    else if (off < -9) f0[k] *= 2;
  }
  for (let k = 1; k < count - 1; k++) {
    if (f0[k] || !f0[k - 1]) continue;
    const next = f0[k + 1] ? k + 1 : (k + 2 < count && f0[k + 2] ? k + 2 : 0);
    if (!next) continue;
    for (let i = k; i < next; i++) f0[i] = f0[k - 1] + ((f0[next] - f0[k - 1]) * (i - k + 1)) / (next - k + 1);
  }
  for (let k = 0; k < count;) {
    if (!f0[k]) { k++; continue; }
    let end = k;
    while (end < count && f0[end]) end++;
    if (end - k < 3) f0.fill(0, k, end);
    k = end;
  }

  const first = (size / 2) * step;
  const gap = hop * step;
  return {
    f0,
    at: (k) => first + k * gap,
    // The reading nearest to sample `i`.
    near: (i) => f0[Math.max(0, Math.min(count - 1, Math.round((i - first) / gap)))] || 0,
  };
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// The note somebody sang or said, as a MIDI note number with a fraction
// (60.5 is halfway between middle C and C sharp), or null if no note can be
// heard. It is the middle one of all the readings across the take, so a word
// that swoops about still gets one sensible answer.
export function detectPitch(x, rate) {
  return median(Array.from(trackPitch(x, rate).f0).filter((f) => f > 0).map(hzNote));
}

// ---- singing a take on another note ----------------------------------------------

// Everything `retune` needs to know about a take, worked out once: its pitch
// from moment to moment, the one note it is nearest, and a mark on every
// single buzz of the voice.
//
// A voice is a string of buzzes from the throat, each one ringing through the
// mouth. How often they come is the note; how each one rings is what makes
// it an "ee" or an "oo", and makes it your voice. So to change the note
// without changing the voice, cut the take into its separate buzzes and lay
// them back down closer together or further apart (this is called PSOLA).
export function analyse(x, rate) {
  const track = trackPitch(x, rate);
  const pitch = median(Array.from(track.f0).filter((f) => f > 0).map(hzNote));
  const marks = [];
  const loose = Math.round(rate * 0.005); // spacing where there is no note

  // Runs of samples where a note is sounding.
  const runs = [];
  for (let k = 0; k < track.f0.length; k++) {
    if (!track.f0[k]) continue;
    const from = Math.max(0, Math.round(track.at(k) - (track.at(1) - track.at(0)) / 2));
    const to = Math.min(x.length, Math.round(track.at(k) + (track.at(1) - track.at(0)) / 2));
    const last = runs[runs.length - 1];
    if (last && from <= last.to) last.to = to;
    else runs.push({ from, to });
  }

  const fill = (from, to) => {
    // Evenly spaced marks strictly between two places.
    const n = Math.max(1, Math.round((to - from) / loose));
    for (let i = 1; i < n; i++) marks.push({ at: Math.round(from + ((to - from) * i) / n), voiced: false });
  };

  let done = 0;
  marks.push({ at: 0, voiced: false });
  for (const run of runs) {
    // Each buzz shows up as a spike. Which way up depends on the microphone.
    let hi = 0;
    let lo = 0;
    for (let i = run.from; i < run.to; i++) { hi = Math.max(hi, x[i]); lo = Math.min(lo, x[i]); }
    const sign = hi >= -lo ? 1 : -1;
    let seed = run.from;
    for (let i = run.from; i < run.to; i++) if (sign * x[i] > sign * x[seed]) seed = i;

    // From the biggest spike, step a period at a time each way, settling on
    // the tallest spike near where the next one ought to be.
    const found = [seed];
    for (const way of [1, -1]) {
      let m = seed;
      for (;;) {
        const period = rate / (track.near(m) || track.near(seed));
        const centre = m + way * period;
        const reach = period * 0.18;
        if (centre < run.from || centre >= run.to) break;
        let best = -1;
        let bestScore = -Infinity;
        for (let i = Math.max(0, Math.ceil(centre - reach)); i <= Math.min(x.length - 1, Math.floor(centre + reach)); i++) {
          const score = sign * x[i] * (1 - (0.5 * Math.abs(i - centre)) / reach);
          if (score > bestScore) { bestScore = score; best = i; }
        }
        if (best < 0 || best === m) break;
        found.push(best);
        m = best;
      }
    }
    found.sort((a, b) => a - b);
    if (found[0] <= done) continue;
    fill(done, found[0]);
    for (const at of found) marks.push({ at, voiced: true });
    done = found[found.length - 1];
  }
  fill(done, x.length - 1);
  marks.push({ at: x.length - 1, voiced: false });
  return { pitch, track, marks };
}

// Sing a take on `note`, keeping its length and the sound of the voice.
// `keep` is how much of the take's own rise and fall survives: 0 is one dead
// level note, 1 is exactly as it was said, only higher or lower.
export function retune(x, rate, analysis, note, keep = 0.35) {
  const { marks, track, pitch } = analysis;
  if (pitch === null) return x;
  const out = new Float32Array(x.length);

  // Lay the buzz around mark `j` down centred on `centre`.
  const lay = (j, centre, gain) => {
    const at = marks[j].at;
    const left = j > 0 ? at - marks[j - 1].at : marks[1].at - at;
    const right = j + 1 < marks.length ? marks[j + 1].at - at : left;
    for (let i = -left + 1; i < right; i++) {
      const src = at + i;
      const dst = centre + i;
      if (dst < 0 || dst >= out.length) continue;
      const fade = i < 0 ? 0.5 + 0.5 * Math.cos((Math.PI * i) / left) : 0.5 + 0.5 * Math.cos((Math.PI * i) / right);
      out[dst] += x[src] * fade * gain;
    }
    return (left + right) / 2;
  };

  let j = 0;
  let t = 0;
  while (t < x.length) {
    while (j + 1 < marks.length && Math.abs(marks[j + 1].at - t) <= Math.abs(marks[j].at - t)) j++;
    if (!marks[j].voiced) {
      // No note here: copy it across just as it is.
      lay(j, marks[j].at, 1);
      if (j + 1 >= marks.length) break;
      j++;
      t = marks[j].at;
      continue;
    }
    const was = hzNote(track.near(marks[j].at) || noteHz(pitch));
    const swing = Math.max(-1.5, Math.min(1.5, keep * (was - pitch)));
    const period = rate / noteHz(note + swing);
    const left = marks[j].at - marks[Math.max(0, j - 1)].at;
    const right = marks[Math.min(marks.length - 1, j + 1)].at - marks[j].at;
    const old = (left + right) / 2 || period;
    // Closer together means more of them piled up, so turn each down a bit.
    lay(j, Math.round(t), Math.sqrt(period / old));
    t += period;
  }
  return out;
}

// A take sung on `note`, whatever note it was recorded on. Up to `reach`
// semitones away (two octaves) it is still the same voice. Past that the
// rest of the way is done by speeding it up or slowing it down, which turns
// it into a chipmunk or a giant.
export function carry(x, rate, analysis, note, reach = 24) {
  if (analysis.pitch === null) return x;
  const far = note - analysis.pitch;
  const near = Math.max(-reach, Math.min(reach, far));
  const sung = retune(x, rate, analysis, analysis.pitch + near);
  return shift(sung, rate, far - near);
}

// ---- speeding up and slowing down --------------------------------------------------

// Play `x` faster or slower: `ratio` 2 is twice as fast, so an octave up and
// half as long.
export function resample(x, ratio) {
  const out = new Float32Array(Math.max(1, Math.floor(x.length / ratio)));
  const last = x.length - 1;
  for (let i = 0; i < out.length; i++) {
    const pos = i * ratio;
    const k = Math.floor(pos);
    const t = pos - k;
    const a = x[Math.max(0, k - 1)];
    const b = x[Math.min(last, k)];
    const c = x[Math.min(last, k + 1)];
    const d = x[Math.min(last, k + 2)];
    // Hermite curve through the four nearest samples.
    out[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  return out;
}

// Make `x` longer or shorter without changing its pitch: `factor` 2 is twice
// as long. Short overlapping slices are laid down closer together or further
// apart, each nudged to line up with the wave before it (WSOLA).
export function stretch(x, factor, rate) {
  const size = 2 * Math.round(rate * 0.02);
  const hop = size / 2;
  const reach = Math.round(rate * 0.012);
  const length = Math.round(x.length * factor);
  if (x.length < size * 2) return resample(x, 1 / factor); // too short to slice
  const out = new Float32Array(length + size);
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);

  const lastStart = x.length - size;
  let from = 0; // where the last slice came from
  for (let k = 0; k * hop < length; k++) {
    let at = Math.min(lastStart, Math.round((k * hop) / factor));
    if (k > 0) {
      // Find the slice near `at` most like what would have come next anyway.
      const natural = Math.min(lastStart, from + hop);
      let bestScore = -Infinity;
      let best = at;
      for (let c = Math.max(0, at - reach); c <= Math.min(lastStart, at + reach); c += 2) {
        let score = 0;
        for (let i = 0; i < size; i += 4) score += x[c + i] * x[natural + i];
        if (score > bestScore) { bestScore = score; best = c; }
      }
      at = best;
    }
    for (let i = 0; i < size; i++) out[k * hop + i] += x[at + i] * window[i];
    from = at;
  }
  // The first half-slice has nothing overlapping it, so undo its fade-in.
  for (let i = 0; i < hop; i++) out[i] = x[i];
  return out.subarray(0, length);
}

// Move a take up or down by `semitones`. The voice gets smaller or bigger
// with it (that is the fun), but the word keeps its length, within reason:
// past `most` times slower or faster it is allowed to drag or hurry.
export function shift(x, rate, semitones, most = 2) {
  if (Math.abs(semitones) < 0.05) return x;
  const ratio = 2 ** (semitones / 12);
  const moved = resample(x, ratio);
  if (Math.abs(semitones) <= 2) return moved; // near enough the same length
  const back = Math.min(most, Math.max(1 / most, ratio));
  return stretch(moved, back, rate);
}

// ---- WAV files --------------------------------------------------------------------

export function encodeWav(x, rate) {
  const bytes = new Uint8Array(44 + x.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF');
  view.setUint32(4, 36 + x.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), true);
  }
  return bytes;
}

// Reads 16-bit WAV files (the kind encodeWav writes). Stereo keeps the left.
export function decodeWav(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let rate = 0;
  let channels = 1;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === 'fmt ') {
      if (view.getUint16(at + 8, true) !== 1 || view.getUint16(at + 22, true) !== 16) throw new Error('Not a 16-bit WAV file');
      channels = view.getUint16(at + 10, true);
      rate = view.getUint32(at + 12, true);
    } else if (tag(at) === 'data') {
      const count = Math.floor(Math.min(size, bytes.length - at - 8) / (2 * channels));
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) samples[i] = view.getInt16(at + 8 + i * 2 * channels, true) / 32768;
      return { samples, rate };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('No sound in that WAV file');
}

export function toBase64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
