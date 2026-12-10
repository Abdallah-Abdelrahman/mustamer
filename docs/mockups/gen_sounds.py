"""Q42/Q41 sound samples for Mustamer: 6 notification sounds (S1-S6) + 2 badge celebration sounds (C1-C2).
Synthesized (numpy), so no licensing issues. Writes MP3 into mockups/sounds/ (WAVs are temp; re-run for iOS .wav/.caf export)."""
import pathlib, subprocess, wave
import numpy as np

OUT = pathlib.Path(__file__).parent / 'sounds'; OUT.mkdir(exist_ok=True)
FFMPEG = '/root/.hermes/tools/ffmpeg-9.0.1-linux-x64/bin/ffmpeg'
SR = 44100


def t_(dur):
    return np.arange(int(SR * dur)) / SR


def bell(f, dur, partials=((1, 1, 1),), decay=2.0, attack=0.004):
    """partials: (ratio, amp, decay multiplier)."""
    t = t_(dur)
    y = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * decay * d) for r, a, d in partials)
    env = np.minimum(1, t / attack)
    return y * env


def place(track, sig, at):
    i = int(at * SR)
    track[i:i + len(sig)] += sig[:len(track) - i]
    return track


def norm(y, db):
    y = y - np.mean(y)
    fade = np.minimum(1, (len(y) - np.arange(len(y))) / (0.05 * SR))
    y = y * fade
    return y / np.max(np.abs(y)) * 10 ** (db / 20)


def save(name, y):
    y16 = (np.clip(y, -1, 1) * 32767).astype(np.int16)
    st = np.repeat(y16[:, None], 2, axis=1)
    w = OUT / f'{name}.wav'
    with wave.open(str(w), 'wb') as f:
        f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes(st.tobytes())
    subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', str(w), '-codec:a', 'libmp3lame', '-b:a', '160k', str(OUT / f'{name}.mp3')], check=True)
    w.unlink()


def note(n):  # MIDI -> Hz
    return 440 * 2 ** ((n - 69) / 12)


BELL = ((1, 1, 1), (2.0, .5, 1.6), (3.01, .25, 2.4), (4.2, .12, 3.5))
MARIMBA = ((1, 1, 1), (3.93, .35, 3), (9.2, .08, 6))
BOWL = ((1, 1, 1), (2.76, .55, 1.3), (5.4, .25, 2), (8.9, .1, 3))
GLASS = ((1, 1, 1), (2.32, .4, 1.5), (4.25, .2, 2.2))

# S1 soft chime: two gentle notes
y = np.zeros(int(SR * 2.4)); place(y, bell(note(88), 2, BELL, 2.2), 0); place(y, bell(note(83), 2, BELL, 2.2), .28)
save('s1-soft-chime', norm(y, -7))
# S2 marimba: quick rising three notes
y = np.zeros(int(SR * 1.6))
for k, n in enumerate([72, 76, 79]): place(y, bell(note(n), 1.2, MARIMBA, 5), k * .14)
save('s2-marimba', norm(y, -6))
# S3 singing bowl: one low, long, calm
save('s3-singing-bowl', norm(bell(220, 4.5, BOWL, .9, attack=.01), -7))
# S4 wood knock: two soft knocks
def knock():
    t = t_(.18); n = np.random.default_rng(1).standard_normal(len(t))
    tone = np.sin(2 * np.pi * 620 * t) + .5 * np.sin(2 * np.pi * 1340 * t)
    return (tone + .25 * n) * np.exp(-t * 38)
y = np.zeros(int(SR * .8)); place(y, knock(), 0); place(y, knock() * .8, .22)
save('s4-wood-knock', norm(y, -6))
# S5 bright rise (Highlight candidate): G5 B5 D6 G6 bells
y = np.zeros(int(SR * 2.6))
for k, n in enumerate([79, 83, 86, 91]): place(y, bell(note(n), 2, BELL, 2.0) * (0.8 + .07 * k), k * .16)
save('s5-bright-rise', norm(y, -5))
# S6 glass ping: single clear high ping, short
save('s6-glass-ping', norm(bell(note(93), 1.6, GLASS, 3.0), -7))

# C1 fanfare: brassy arpeggio C-E-G-C then held major chord (lowpassed saw), a bit louder
def brass(f, dur):
    t = t_(dur)
    y = sum(np.sin(2 * np.pi * f * h * t) / h ** 1.3 for h in range(1, 9))
    env = np.minimum(1, t / .03) * np.exp(-t * .6)
    vib = 1 + .003 * np.sin(2 * np.pi * 5.5 * t)
    return y * env * vib
y = np.zeros(int(SR * 2.8))
for k, n in enumerate([60, 64, 67]): place(y, brass(note(n), .22), k * .13)
for n in [60, 64, 67, 72]: place(y, brass(note(n), 2.2) * .6, .42)
for k in range(10): place(y, bell(note(96 + (k * 5) % 12), .5, GLASS, 6) * .25, .42 + k * .05)
save('c1-fanfare', norm(y, -2))
# C2 sparkle burst: fast rising bell run + shimmer + final chord
y = np.zeros(int(SR * 2.8))
run = [72, 76, 79, 84, 88, 91, 96]
for k, n in enumerate(run): place(y, bell(note(n), 1.4, BELL, 3.0) * .7, k * .06)
for n in [72, 76, 79, 84]: place(y, bell(note(n), 2.3, BELL, 1.4) * .55, .5)
rng = np.random.default_rng(7)
for k in range(18): place(y, bell(note(rng.integers(96, 108)), .35, GLASS, 8) * .18, .5 + rng.random() * 1.2)
save('c2-sparkle-burst', norm(y, -2))
print('ok', sorted(p.name for p in OUT.glob('*.mp3')))
