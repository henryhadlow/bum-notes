#!/usr/bin/env python3
"""Fetch the pad sounds and tidy them up.

Every sound is a real recording that its maker gave to the public domain
(Creative Commons 0) on freesound.org. This script downloads Freesound's
preview of each one, cuts the silence off the ends, evens out the loudness
and writes sounds/<pad>.wav, plus sounds/CREDITS.md saying where each came
from.

    python tools/make_sounds.py            # all sixteen
    python tools/make_sounds.py boing pop  # just these

To swap a sound, find one you like on freesound.org (filter by licence:
Creative Commons 0), and put its number, its maker's name and the maker's
number (both are in the address of the preview file) in SOUNDS below.

Needs ffmpeg on the path, and numpy, scipy and soundfile.
"""
import argparse
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfiltfilt

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'sounds'
CACHE = Path(__file__).resolve().parent / 'downloads'
RATE = 44100
AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36'


def src(sound, user, user_id, title, gain=1.0, tempo=1.0):
    return {'id': sound, 'user': user, 'user_id': user_id, 'title': title, 'gain': gain, 'tempo': tempo}


# pad id -> the recordings it is made of, in order, and how to cut them.
#   keep:   longest it may run, in seconds (faded out at the end)
#   head:   how loud (as a share of its loudest) it must get before it counts
#           as started; raise it to cut a quiet lead-in so the pad answers at once
#   repeat: play it this many times
#   gain (on a recording): how loud it is next to the others it is joined to
#   tempo (on a recording): 1.5 plays it half as fast again, at the same pitch
#   gap:    seconds between repeats, or between one recording and the next
#           (negative overlaps them)
SOUNDS = {
    'airhorn': {'parts': [src(414208, 'jacksonacademyashmore', 6938106, 'Airhorn')]},
    'bell': {'parts': [src(188032, 'AntumDeluge', 3403708, 'Rotating Bicycle Bell')]},
    'honk': {'parts': [src(608085, 'FunWithSound', 6456158, 'Horn 1 (Too-doo Clown).mp3')]},
    'whoopee': {'parts': [src(94989, 'deleted_user_1391979', 1391979, 'Bad Chili Fart.wav')], 'head': 0.2},
    'boing': {'parts': [src(161122, 'reelworldstudio', 2750714, 'Cartoon Boing.wav')]},
    'whistle': {'parts': [src(497092, 'v0idation', 942821, 'FX swanee whistle up.wav')]},
    'trombone': {'parts': [src(175409, 'kirbydx', 1326576, 'wah wah sad trombone.wav', tempo=1.5)]},
    'badum': {'parts': [src(713649, 'Vein_Adams', 14535773, 'Musical, Percussion, Drums, Ba-Dum-Tss')]},
    'neenaw': {'parts': [src(465700, 'Breviceps', 9159316, 'German fire engine')], 'keep': 3.2},
    'cuckoo': {'parts': [src(517781, 'SamuelGremaud', 8031303, 'CUCKOO - 2')]},
    'pop': {'parts': [src(392624, 'KenRT', 5440319, 'Champagne Cork')]},
    'pew': {'parts': [src(413057, 'LilMati', 6142149, 'Retro, Laser Shot 01.wav')], 'repeat': 2, 'gap': -0.12},
    'tada': {'parts': [src(397355, 'plasterbrain', 4284968, 'Tada Fanfare A')]},
    'quack': {'parts': [src(719114, 'OwennewO', 11244040, 'Duck Quacking Loudly Three Times')]},
    'splat': {'parts': [src(395443, 'plasterbrain', 4284968, 'Cartoon Fall', gain=0.4, tempo=1.5),
                        src(398283, 'FlashTrauma', 2351866, 'Explosion')], 'gap': -0.05, 'keep': 3.6},
    'robot': {'parts': [src(342260, 'mooncubedesign', 5426702, 'Robot Voice: Does Not Compute')]},
}


def page(part):
    return f"https://freesound.org/people/{part['user']}/sounds/{part['id']}/"


def fetch(part):
    """Download Freesound's high-quality preview and return it as samples."""
    CACHE.mkdir(exist_ok=True)
    path = CACHE / f"{part['id']}.mp3"
    if not path.exists() or path.stat().st_size < 2000:
        url = f"https://cdn.freesound.org/previews/{part['id'] // 1000}/{part['id']}_{part['user_id']}-hq.mp3"
        subprocess.run(['curl', '-sfL', '-A', AGENT, '-o', str(path), url], check=True)
        time.sleep(0.3)
    faster = ['-filter:a', f"atempo={part['tempo']}"] if part.get('tempo', 1.0) != 1.0 else []
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), *faster, '-ac', '1', '-ar', str(RATE),
                          '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    # Take out rumble and hum from below anything these sounds need.
    return sosfiltfilt(butter(2, 40, 'highpass', fs=RATE, output='sos'), x)


def trim(x, head=0.03, tail=0.012):
    """Cut the quiet off both ends, keeping a hair of lead-in and the ring-out."""
    level = np.abs(x)
    peak = level.max()
    loud = np.where(level > head * peak)[0]
    ring = np.where(level > tail * peak)[0]
    a = max(0, loud[0] - int(0.004 * RATE))
    b = min(len(x), ring[-1] + int(0.04 * RATE))
    return x[a:b]


def fade(x, start=0.003, end=0.03):
    x = x.copy()
    a, b = int(start * RATE), min(int(end * RATE), len(x) // 2)
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b) ** 2
    return x


def join(pieces, gap):
    """Lay the pieces end to end, `gap` seconds apart (negative overlaps)."""
    step = int(gap * RATE)
    total = sum(len(p) for p in pieces) + max(0, step) * (len(pieces) - 1)
    out = np.zeros(total)
    at = 0
    for p in pieces:
        at = max(0, at)
        out[at:at + len(p)] += p
        at += len(p) + step
    return out[:max(1, at - step)]


def loudness(x):
    """RMS of the loudest 300 ms: roughly how loud it seems."""
    n = min(len(x), int(0.3 * RATE))
    power = np.convolve(x ** 2, np.ones(n) / n, mode='valid')
    return float(np.sqrt(power.max()))


def level(x, peak=0.9, loud=0.26, quiet=0.17, squash=2.5):
    """Even the sounds out: none louder than `loud`, and ones that are mostly
    one sharp spike brought up towards `quiet` by rounding the spike off."""
    x = x * min(peak / np.abs(x).max(), loud / loudness(x))
    lift = min(squash, quiet / loudness(x))
    if lift > 1.05:
        knee = 0.5
        y = x * lift
        over = np.abs(y) > knee
        y[over] = np.sign(y[over]) * (knee + (peak - knee) * np.tanh((np.abs(y[over]) - knee) / (peak - knee)))
        x = y
    return x


def make(name):
    recipe = SOUNDS[name]
    pieces = [fade(trim(fetch(part), head=recipe.get('head', 0.03)), end=0.02) for part in recipe['parts']]
    pieces = [p / np.abs(p).max() * part.get('gain', 1.0) for p, part in zip(pieces, recipe['parts'])]
    pieces = pieces * recipe.get('repeat', 1)
    x = join(pieces, recipe.get('gap', 0.0)) if len(pieces) > 1 else pieces[0]
    if 'keep' in recipe and len(x) > recipe['keep'] * RATE:
        x = fade(x[:int(recipe['keep'] * RATE)], end=0.35)
    x = level(fade(x))
    OUT.mkdir(exist_ok=True)
    sf.write(OUT / f'{name}.wav', x, RATE, subtype='PCM_16')
    return len(x) / RATE, float(np.abs(x).max()), loudness(x)


def credits():
    lines = [
        '# Where the pad sounds came from',
        '',
        'Every sound here is a real recording that its maker released into the',
        'public domain ([Creative Commons 0](https://creativecommons.org/publicdomain/zero/1.0/))',
        'on [Freesound](https://freesound.org). They ask for nothing, not even a',
        'mention, but thank you all the same.',
        '',
        '| Pad | Recording | By |',
        '|---|---|---|',
    ]
    for name, recipe in SOUNDS.items():
        for part in recipe['parts']:
            lines.append(f"| `{name}.wav` | [{part['title']}]({page(part)}) | {part['user']} |")
    lines += [
        '',
        'The files were trimmed and levelled by `tools/make_sounds.py`. Two are',
        'put together: `pew.wav` is one laser shot played twice, and `splat.wav`',
        'is the falling whistle followed by the explosion. The whistle and the',
        'sad trombone are played half as fast again as they were recorded.',
        '',
    ]
    (OUT / 'CREDITS.md').write_text('\n'.join(lines))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('names', nargs='*', help='which pads to make (default: all)')
    args = parser.parse_args()
    for name in args.names or SOUNDS:
        if name not in SOUNDS:
            sys.exit(f'No such pad: {name}. Choose from {", ".join(SOUNDS)}')
        seconds, peak, loud = make(name)
        print(f'{name:<9} {seconds:4.2f}s  peak {peak:.2f}  loudness {loud:.2f}')
    credits()


if __name__ == '__main__':
    main()
