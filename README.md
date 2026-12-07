# Head, Shoulders, Knees & Keys

A keyboard where every key sings a different body part, on its own note. It
runs in the browser and is played from a USB MIDI keyboard (it was made for an
Arturia MiniLab 37), the computer keyboard, the mouse or a touch screen.

Play Jingle Bells at the bottom of the keyboard and you get *Jingle Bums*.
Play the right keys in the middle and you get *Head, Shoulders, Knees and
Toes*. The singers start out as robots; the [recording booth](#recording-booth)
swaps them for your own voices.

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

checks the word layout, the songs, that every sound file is present, and the
recording booth's sums (Node 20 or later, no dependencies).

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
| Jingle Bums | the five lowest white keys | Bum bum bum, bum bum bum, bum willy armpit cheek bum… |
| Twinkle Twinkle Little Bum | the six lowest white keys | Armpit armpit willy willy elbow elbow willy… |
| Head, Shoulders, Knees and Toes | middle and top octaves | Head, shoulders, knees, hand, toes, knees, hand, toes… |

Songs live in `words.json` as lists of `[word, beats]`.

*Head, Shoulders* is the odd one out. With one word to a key the tune cannot
go back up to G between "knees" and "toes" the way the real one does, so it
walks down F♯, F, E instead, which sounds a bit spooky. The other two are the
real tunes, note for note.

## Silly pads

Sixteen real recordings:

| Pads 1–8 | Pads 9–16 |
|---|---|
| Air horn, bike bell, clown horn, whoopee cushion, boing, slide whistle, sad trombone, ba-dum tss | Nee-naw, cuckoo, pop, pew pew, ta-da, quack, wheee… splat, robot |

Each one was given to the public domain (Creative Commons 0) by the person
who recorded it, on [Freesound](https://freesound.org).
[`sounds/CREDITS.md`](sounds/CREDITS.md) lists them. The pitch strip and the
Helium knob bend the pads as well as the voices.

**Your own sounds.** Drag a sound file (MP3, WAV, most things) from your
computer onto a pad on the page and that pad plays it from then on. It is
kept in your browser, not in this repository, so it is the place for sounds
you have a licence to use but not to hand out. *Put the pads back*, under
*Setting up*, undoes it.

To change the built-in sixteen, edit the list at the top of
`tools/make_sounds.py` and run it. It downloads each recording from
Freesound, trims it, evens out the loudness and rewrites the credits. It
needs `ffmpeg`.

```bash
python tools/make_sounds.py
```

If a recording is missing, its pad falls back to a version made from scratch
in the browser (`js/sillies.js`).

## Recording booth

The built-in singers are a computer reading the words out. The booth lets
your family be the singers instead.

1. Press **Open the booth** and allow the microphone.
2. **Hold a key.** You hear its note, and the stage shows its word.
3. **Let go and sing the word**, or just say it. It stops listening when you
   stop.
4. It plays back what it kept, now on that key's note. Hold the same key to
   do it again, or another key for the next word.

Keys that sing in one of your voices get a yellow dot. *Sing in our voices*
switches between yours and the robots.

You do not have to hit the note. The booth works out what note you sang and
moves the take onto the key's note without changing how long the word is or
whose voice it is. It works best within an octave or so, so low keys suit a
low voice and high keys a high one. Much further than that and you start to
turn into a giant or a chipmunk, which you may want. The same goes for *Every
key says*: one take of "bum" is sung on all 37 keys.

Takes are kept in the browser you recorded them in. To take them somewhere
else:

- **Save our voices to a file** downloads `recordings.json`. **Load a voices
  file** reads it in on another computer or in another browser.
- Or put that file in this folder in place of the empty `recordings.json`,
  and everyone who opens the page hears your voices. If the page is on the
  public web, so are the voices in that file.

The booth needs the page to be on `https://` or `localhost`, like MIDI does.

## Box of tricks

- **Every key says…** Pick one word and every key sings it at its own pitch.
  Any tune you know, in bum.
- **Shuffle** moves all the words to different keys.
- **Record** takes up to two and a half seconds of anything from the
  microphone and spreads it across the keyboard: low keys play it slow and
  deep, high keys fast and squeaky. (For words on their own keys, use the
  recording booth.)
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
| `sounds/` | The pad recordings, and who made them |
| `recordings.json` | Your own voices, if you put a saved file here |
| `js/audio.js` | Sample playback and effects; which word each key sings |
| `js/booth.js` | The recording booth: microphone, takes, saving and loading |
| `js/dsp.js` | Finding the note in a take and singing it on another |
| `js/sillies.js` | The pads, and a made-from-scratch stand-in for each sound |
| `js/midi.js` | Web MIDI in, and Teach |
| `js/main.js` | The page: keyboard, stage, song book, games |
| `tools/make_voices.py` | Renders `voices/` from `words.json` |
| `tools/make_sounds.py` | Fetches and tidies `sounds/` |

`window.hskk` in the browser console gives you the lot.

## Voices

The built-in voices are Piper models from
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices): `alan`
(the Giant and the Dad), and `cori`, with `alba` and `jenny_dioco` standing in
for a few words (the Mum). Each has its own licence, listed on its model card
there. `alan` is marked "not licensed for commercial use", so this is a toy
for the family, not something to sell.
