#!/usr/bin/env python3
"""Render the sung words in words.json to voices/<word>-<note>.wav.

Each word is spoken by a Piper text-to-speech voice, then re-synthesised with
the WORLD vocoder so that every voiced frame sits on the pitch of its key.
The result is a word sung on one note.

    pip install -r tools/requirements.txt
    python tools/make_voices.py                  # everything
    python tools/make_voices.py --only bum nose  # just these words
    python tools/make_voices.py --judge          # slower: pick the clearest take

Each word is rendered on its own key, and again on the "anchors" notes, which
is what lets any key sing any word in the One word and Shuffle modes.

Voice models are downloaded on first use into tools/models/ (not committed).
The voices themselves are chosen in words.json.
"""

import argparse
import json
import re
import sys
import urllib.request
import warnings
from pathlib import Path

warnings.filterwarnings('ignore')

import numpy as np
import pyworld as pw
import soundfile as sf
from piper import PiperVoice, SynthesisConfig

ROOT = Path(__file__).resolve().parent.parent
MODELS = Path(__file__).resolve().parent / 'models'
HUB = 'https://huggingface.co/rhasspy/piper-voices/resolve/main'
FRAME_MS = 5.0


def midi_hz(note):
    return 440.0 * 2 ** ((note - 69) / 12)


def slug(word):
    return re.sub(r'[^a-z0-9]+', '-', word.lower()).strip('-')


_loaded = {}


def load_voice(model):
    """model is a Piper voice name such as en_GB-alan-medium."""
    if model in _loaded:
        return _loaded[model]
    MODELS.mkdir(exist_ok=True)
    lang, name, quality = model.split('-')
    for ext in ('.onnx', '.onnx.json'):
        path = MODELS / (model + ext)
        if not path.exists():
            url = f'{HUB}/{lang[:2]}/{lang}/{name}/{quality}/{model}{ext}'
            print(f'downloading {url}', file=sys.stderr)
            urllib.request.urlretrieve(url, path)
    _loaded[model] = PiperVoice.load(MODELS / (model + '.onnx'))
    return _loaded[model]


def speak(model, text, length_scale=1.0):
    voice = load_voice(model)
    # Low noise scales give a steadier, less expressive reading, which suits
    # a word that is about to have its melody replaced anyway.
    cfg = SynthesisConfig(length_scale=length_scale, noise_scale=0.3, noise_w_scale=0.5)
    chunks = list(voice.synthesize(text, syn_config=cfg))
    audio = np.concatenate([c.audio_int16_array for c in chunks]).astype(np.float64) / 32768
    return audio, chunks[0].sample_rate


def trim(x, fs, lead_ms=4, tail_ms=40, floor_db=-42):
    """Cut silence so the word starts the moment the key goes down."""
    win = max(1, int(fs * 0.004))
    env = np.sqrt(np.convolve(x * x, np.ones(win) / win, mode='same'))
    loud = np.nonzero(env > env.max() * 10 ** (floor_db / 20))[0]
    a = max(0, loud[0] - int(fs * lead_ms / 1000))
    b = min(len(x), loud[-1] + int(fs * tail_ms / 1000))
    return x[a:b]


def tidy_voicing(f0):
    """Close short unvoiced gaps inside a vowel and drop voiced specks."""
    voiced = f0 > 0
    n = len(voiced)

    def runs(mask):
        out, i = [], 0
        while i < n:
            if mask[i]:
                j = i
                while j < n and mask[j]:
                    j += 1
                out.append((i, j))
                i = j
            else:
                i += 1
        return out

    for a, b in runs(~voiced):
        if a > 0 and b < n and (b - a) * FRAME_MS <= 25:
            voiced[a:b] = True
    for a, b in runs(voiced):
        if (b - a) * FRAME_MS < 20:
            voiced[a:b] = False
    return voiced


def stretch_vowel(f0v, sp, ap, factor):
    """Lengthen the middle of the longest voiced run by `factor`."""
    if factor <= 1.001:
        return f0v, sp, ap
    n = len(f0v)
    best, i = (0, 0), 0
    while i < n:
        if f0v[i]:
            j = i
            while j < n and f0v[j]:
                j += 1
            if j - i > best[1] - best[0]:
                best = (i, j)
            i = j
        else:
            i += 1
    a, b = best
    if b - a < 8:
        return f0v, sp, ap
    q = (b - a) // 4
    a, b = a + q, b - q  # leave the consonant transitions alone
    mid = np.linspace(a, b - 1, int(round((b - a) * factor)))
    idx = np.concatenate([np.arange(a), np.round(mid).astype(int), np.arange(b, n)])
    return f0v[idx], sp[idx], ap[idx]


def warp_formants(sp, ratio):
    """Scale the spectral envelope along frequency: below 1 is a bigger throat."""
    if abs(ratio - 1) < 1e-3:
        return sp
    bins = sp.shape[1]
    src = np.arange(bins) / ratio
    lo = np.clip(np.floor(src).astype(int), 0, bins - 1)
    hi = np.clip(lo + 1, 0, bins - 1)
    w = np.clip(src - lo, 0, 1)
    out = sp[:, lo] * (1 - w) + sp[:, hi] * w
    out[:, src > bins - 1] = sp[:, -1:]
    return np.ascontiguousarray(out)


def sing(x, fs, note, formant=1.0, stretch=1.0, vibrato_cents=14):
    f0, t = pw.harvest(x, fs, f0_floor=60.0, f0_ceil=600.0, frame_period=FRAME_MS)
    sp = pw.cheaptrick(x, f0, t, fs)
    ap = pw.d4c(x, f0, t, fs)
    voiced = tidy_voicing(f0)
    voiced, sp, ap = stretch_vowel(voiced, sp, ap, stretch)
    sp = warp_formants(sp, formant)

    # One fixed pitch, with a little vibrato that fades in on held vowels.
    target = np.zeros(len(voiced))
    run = 0
    for i, v in enumerate(voiced):
        run = run + 1 if v else 0
        if v:
            held = run * FRAME_MS / 1000
            depth = vibrato_cents * min(1.0, max(0.0, (held - 0.16) / 0.2))
            cents = depth * np.sin(2 * np.pi * 5.6 * held)
            target[i] = midi_hz(note) * 2 ** (cents / 1200)
    y = pw.synthesize(target, sp, ap, fs, FRAME_MS)
    return y


def finish(y, fs, rms_db=-19.0):
    y = trim(y, fs)
    y = y - np.mean(y)
    active = y[np.abs(y) > np.abs(y).max() * 0.05]
    y = y * (10 ** (rms_db / 20) / (np.sqrt(np.mean(active ** 2)) + 1e-9))
    y = np.tanh(y * 1.2) / 1.2 if np.abs(y).max() > 0.8 else y  # soft limit
    y = y / max(1.0, np.abs(y).max() / 0.97)
    fade_in, fade_out = int(fs * 0.002), int(fs * 0.03)
    y[:fade_in] *= np.linspace(0, 1, fade_in)
    y[-fade_out:] *= np.linspace(1, 0, fade_out)
    return y


# Ways of asking for the same word. Text-to-speech is hit and miss on single
# words, so with --judge each of these is tried and the clearest one kept.
TAKES = [('{}.', 1.0), ('{}!', 1.0), ('{}.', 1.2), ('{},', 1.0), ('{}!', 1.2)]

_spoken = {}


def spoken(word, model, take):
    """The trimmed, spoken word. Cached, since one reading serves many notes."""
    form, length = TAKES[take]
    id_ = (word, model, take)
    if id_ not in _spoken:
        x, fs = speak(model, form.format(word[0].upper() + word[1:]), length)
        _spoken[id_] = (trim(x, fs, lead_ms=20, tail_ms=60), fs)
    return _spoken[id_]


def render(word, note, voice_cfg, take=0, model=None):
    x, fs = spoken(word, model or voice_cfg['models'][0], take)
    y = sing(x, fs, note, formant=voice_cfg.get('formant', 1.0), stretch=voice_cfg.get('stretch', 1.0))
    return finish(y, fs), fs


# ---- optional: let a speech recogniser pick the clearest take ---------------

_whisper = None


def hear(y, fs):
    """What a speech recogniser makes of the audio, and how sure it is."""
    global _whisper
    from faster_whisper import WhisperModel
    from scipy.signal import resample_poly
    if _whisper is None:
        _whisper = WhisperModel('small.en', device='cpu', compute_type='int8')
    pad = np.zeros(4000, np.float32)
    y16 = np.concatenate([pad, resample_poly(y, 16000, fs).astype(np.float32), pad, pad])
    segs, _ = _whisper.transcribe(y16, language='en', beam_size=5, without_timestamps=True,
                                  condition_on_previous_text=False)
    segs = list(segs)
    text = re.sub(r'[^a-z ]', '', ' '.join(s.text for s in segs).lower()).strip()
    sure = float(np.mean([s.avg_logprob for s in segs])) if segs else -9.0
    return text, sure


def closeness(heard, word):
    """1 for the right word, less for near misses."""
    from difflib import SequenceMatcher
    h, w = heard.replace(' ', ''), word.replace(' ', '')
    if h in (w, w.rstrip('s'), w + 's'):
        return 1.0
    return 0.9 * SequenceMatcher(None, h, w).ratio()


def best_take(word, note, voice_cfg):
    """Render every take; keep the one the recogniser hears most clearly.

    The zone's first voice is tried in full before any of its stand-ins, and a
    stand-in has to be clearly better to be chosen, so a zone mostly keeps one
    singer.
    """
    best = None
    for rank, model in enumerate(voice_cfg['models']):
        for take in range(len(TAKES)):
            y, fs = render(word, note, voice_cfg, take, model)
            heard, sure = hear(y, fs)
            right = closeness(heard, word)
            score = right + 0.05 * max(-2.0, sure) - 0.15 * rank
            if best is None or score > best[0]:
                best = (score, y, fs, heard, f"{model.split('-')[1]}/{take}")
            if right == 1.0 and sure > -0.5:
                return best[1:]  # clear enough; stop looking
        if best[0] > 0.85:
            break  # the right word, if a little unsure: no need for a stand-in
    return best[1:]


def voice_for(note, config):
    for v in config['voices'].values():
        if v['from'] <= note <= v['to']:
            return v
    raise SystemExit(f'no voice covers note {note}')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--only', nargs='*', help='render only these words')
    ap.add_argument('--home', action='store_true', help="render each word on its own key only, not the extra notes")
    ap.add_argument('--judge', action='store_true',
                    help='try several readings of each word and keep the one a speech recogniser understands best (slow; needs faster-whisper)')
    ap.add_argument('--part', default='1/1', help='do one share of the work, such as 1/2, so several copies can run side by side')
    ap.add_argument('--out', default=str(ROOT / 'voices'))
    args = ap.parse_args()

    config = json.loads((ROOT / 'words.json').read_text())
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    report = []
    share, shares = (int(n) for n in args.part.split('/'))
    for i, key in enumerate(config['keys']):
        word = key['word']
        if (args.only and word not in args.only) or i % shares != share - 1:
            continue
        notes = [key['note']] if args.home else sorted({key['note'], *config['anchors']})
        for note in notes:
            # A key can name another voice for its own note, for a word its
            # octave's voice cannot say clearly ("voice" in words.json).
            own = key.get('voice') if note == key['note'] else None
            voice_cfg = config['voices'][own] if own else voice_for(note, config)
            if args.judge:
                y, fs, heard, take = best_take(word, note, voice_cfg)
                ok = closeness(heard, word) == 1.0
                report.append({'word': word, 'note': note, 'heard': heard, 'take': take, 'ok': ok})
                note_text = f"take {take}  heard: {heard!r}{'' if ok else '   <-- check'}"
            else:
                y, fs = render(word, note, voice_cfg)
                note_text = ''
            path = out / f'{slug(word)}-{note}.wav'
            sf.write(path, y, fs, subtype='PCM_16')
            print(f'{path.name:28s} {len(y) / fs:.2f}s  {note_text}', flush=True)
    if args.judge:
        print(f"\n{sum(r['ok'] for r in report)} of {len(report)} heard correctly")


if __name__ == '__main__':
    main()
