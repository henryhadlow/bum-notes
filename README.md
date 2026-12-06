# Head, Shoulders, Knees & Keys

A keyboard where every key sings a different body part, on its own note. It
runs in the browser and is played from a USB MIDI keyboard (it was made for an
Arturia MiniLab 37), the computer keyboard, the mouse or a touch screen.

Play the right keys and you get *Head, Shoulders, Knees and Toes*. Play Jingle
Bells at the bottom of the keyboard and you get something else.

## Run it

There is nothing to build or install.

```bash
python3 -m http.server 8080
```

Then open <http://localhost:8080> in Chrome or Edge and press **Start the
show**. (Opening `index.html` straight from disk does not work: browsers will
not load the scripts or sounds from `file://`.)

To put it on the web, turn on GitHub Pages for this repository: Settings,
Pages, deploy from the `main` branch, root folder. A MIDI keyboard needs
`https://` or `localhost`, and a browser with Web MIDI (Chrome, Edge, Firefox;
not Safari).

```bash
npm test
```

checks the word layout, the songs and that every sound file is present (Node
20 or later, no dependencies).

## The keys

37 keys, C2 to C5, one body part each. Three singers share them: the Giant has
the bottom octave, the Dad the middle, the Mum the top.

| | C | C♯ | D | D♯ | E | F | F♯ | G | G♯ | A | A♯ | B |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Giant** (C2) | armpit | guts | cheek | spleen | **bum** | thumb | tonsils | **willy** | skeleton | elbow | funny bone | belly button |
| **Dad** (C3) | tummy | kneecap | feet | ankle | **toes** | hand | **knees** | **head** | knuckle | **shoulders** | eyebrow | finger |
| **Mum** (C4) | **eyes** | eyeball | tongue | earlobe | **ears** | nostril | wobbly tooth | **mouth** | moustache | pinky | brain | teeth |

The top key, C5, is **nose**.

### Why they are where they are

*Head, Shoulders, Knees and Toes* is sung to the tune of "There Is a Tavern in
the Town". In C it starts G, A–G, F♯–G, E: *head, shoul-ders, knees and, toes*.
So head is on G, shoulders on A, knees on F♯ and toes on E, all in the middle
octave. The tune keeps going back to G for "-ders" and "and", and one key can
only sing one word, so the F between knees and toes sings **hand**, which is
near enough to "and". That makes *knees, hand, toes* three keys in a row,
walking down.

*Eyes and ears and mouth and nose* climbs a C major chord in the top octave: C,
E, G and the top C.

The bottom octave is laid out for Jingle Bells in C, which is almost all E:
*bum bum bum, bum bum bum, bum willy armpit cheek bum*.

## Song book

Pick a song, then **Show me** to hear it or **My turn** to have the next key
light up yellow and wait for you.

| Song | Keys | What comes out |
|---|---|---|
| Head, Shoulders, Knees and Toes | middle and top octaves | Head, shoulders, knees, hand, toes, knees, hand, toes… |
| Jingle Bums | the five lowest white keys | Bum bum bum, bum bum bum, bum willy armpit cheek bum… |
| Twinkle Twinkle Little Bum | the six lowest white keys | Armpit armpit willy willy elbow elbow willy… |

Songs live in `words.json` as lists of `[word, beats]`.

## Silly pads

Sixteen sounds, made from scratch in the browser each time (no sound files):

| Pads 1–8 | Pads 9–16 |
|---|---|
| Air horn, bike bell, clown horn, whoopee cushion, boing, slide whistle, sad trombone, ba-dum tss | Nee-naw, cuckoo, pop, pew pew, ta-da, quack, wheee… splat, robot |

## Box of tricks

- **Every key says…** Pick one word and every key sings it at its own pitch.
  Any tune you know, in bum.
- **Shuffle** moves all the words to different keys.
- **Record** takes up to two and a half seconds from the microphone and
  spreads it across the keyboard: low keys play it slow and deep, high keys
  fast and squeaky.
- **Knobs**: Loud, Echo, Cave, Helium (left of the middle is a slowed-down
  giant, right is a chipmunk; double-click to reset) and Wobble.
- **Find it!** hides the words and asks for a body part. Keep pressing keys
  until you find it. After six wrong guesses the right key lights up.
- **Hide the words** on its own, for showing off.

## Using the MiniLab 37

Plug it in, open the page, press **Start the show** and allow MIDI when the
browser asks. This is what the page expects:

| On the keyboard | Does |
|---|---|
| Keys, C2 to C5 (MIDI notes 36 to 72) | Sing |
| Pads (notes 36 to 51 on channel 10) | Silly pads 1–16; the second eight are the second pad bank |
| Pitch strip | Bends every voice up or down |
| Mod strip (CC 1) | Wobble |
| Knobs 1, 2, 3 (CC 74, 71, 76) | Echo, Cave, Helium |
| Fader 1 (CC 82) | Loud |

Those numbers are the factory settings of the MiniLab 3, which the 37 is
reported to share. **They have not been tried on the real keyboard.** If
something is off, open **Setting up** at the bottom of the page:

- *Wrong words, or keys that repeat*: press **Find my lowest key**, then the
  lowest key on the keyboard. Notes outside C2 to C5 are folded back onto the
  nearest octave, so every key always sings something.
- *A knob or pad does nothing*: press **Teach**, click a slider or pad on the
  page, then move the knob or hit the pad. It is remembered in the browser.
- *Pads sing body parts instead*: the pads are sending on the same channel as
  the keys. Teach each pad as above.

## No keyboard

| Keys | Does |
|---|---|
| A W S E D F T G Y H U J K O L P ; ' | An octave and a half of keys, starting at C |
| Z, X | Move that octave down, up |
| 1 to 8 | Pads 1–8. With Shift, pads 9–16 |
| Esc | Stop the song or game |

## Changing the words

`words.json` holds the word on each key, the three singers and the songs. The
sung words in `voices/` are made from it by `tools/make_voices.py`:

```bash
pip install -r tools/requirements.txt
```

```bash
python tools/make_voices.py --only "wobbly tooth" bum
```

```bash
python tools/make_voices.py --judge
```

Each word is spoken by a [Piper](https://github.com/OHF-Voice/piper1-gpl)
text-to-speech voice, then rebuilt with the WORLD vocoder with its pitch fixed
to the note of the key, plus a little vibrato. That is all "singing" means
here. With `--judge` the script tries several readings of each word, plays
each to a speech recogniser (Whisper) and keeps the one it understands best.
The committed files were made that way. It is slow: about an hour for
everything.

Every word is rendered on its own key and again on four more notes (the
`anchors` in `words.json`). Those extra recordings are what let any key sing
any word in the *Every key says* and *Shuffle* modes without sounding too much
like a chipmunk.

## Code

| File | Contents |
|---|---|
| `words.json` | The word on each key, the singers, the songs |
| `voices/` | The sung words, as `<word>-<note>.wav` |
| `js/audio.js` | Sample playback and effects; which word each key sings |
| `js/sillies.js` | The sixteen pad sounds |
| `js/midi.js` | Web MIDI in, and Teach |
| `js/main.js` | The page: keyboard, stage, song book, games |
| `tools/make_voices.py` | Renders `voices/` from `words.json` |

`window.hskk` in the browser console gives you the lot.

## Voices

The voices are Piper models from
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices): `alan`
(the Giant and the Dad), and `cori`, with `alba` and `jenny_dioco` standing in
for a few words (the Mum). Each has its own licence, listed on its model card
there. `alan` is marked "not licensed for commercial use", so this is a toy
for the family, not something to sell.
