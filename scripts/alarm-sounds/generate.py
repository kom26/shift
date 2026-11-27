"""アラームの内蔵音を合成して書き出す。

python generate.py で、アプリ用の .caf を ios/Shift/Resources/AlarmSounds/ に、
試聴ページ用の .wav を scripts/alarm-sounds/out/ に書き出す。
Python の標準ライブラリだけで動く。音はすべて合成なので、著作権の心配がない。
"""
import math
import os
import random
import struct
import sys
import wave

SAMPLE_RATE = 22050
SECONDS = 30
FRAMES = SAMPLE_RATE * SECONDS
PEAK = 0.89  # 割れないよう、いちばん大きいところをこの大きさにそろえる


def blank():
    return [0.0] * FRAMES


def add_tone(buf, start, dur, freq, partials=((1.0, 1.0),), decay=None, attack=0.005, gain=1.0):
    """buf の start 秒から dur 秒、freq の音を足す。partials は (倍音の倍率, 大きさ)。decay は減衰の時定数(秒)"""
    s0 = int(start * SAMPLE_RATE)
    n = int(dur * SAMPLE_RATE)
    rel = min(0.01, dur / 4)
    for k in range(n):
        i = s0 + k
        if i >= FRAMES:
            break
        t = k / SAMPLE_RATE
        env = min(1.0, t / attack) if attack > 0 else 1.0
        if decay:
            env *= math.exp(-t / decay)
        tail = dur - t
        if tail < rel:
            env *= tail / rel
        v = 0.0
        for mul, amp in partials:
            v += amp * math.sin(2 * math.pi * freq * mul * t)
        buf[i] += gain * env * v


def add_sweep(buf, start, dur, f0, f1, gain=1.0):
    """f0 から f1 へ、高さが動く短い音(鳥の声)を足す"""
    s0 = int(start * SAMPLE_RATE)
    n = int(dur * SAMPLE_RATE)
    phase = 0.0
    for k in range(n):
        i = s0 + k
        if i >= FRAMES:
            break
        x = k / n
        f = f0 + (f1 - f0) * x
        phase += 2 * math.pi * f / SAMPLE_RATE
        env = math.sin(math.pi * x) ** 2
        buf[i] += gain * env * math.sin(phase)


def normalize(buf):
    peak = max(abs(v) for v in buf)
    if peak == 0:
        return buf
    return [v * PEAK / peak for v in buf]


def beep():
    """ピピピッ、ピピピッ。定番の電子音"""
    buf = blank()
    t = 0.0
    while t < SECONDS:
        for j in range(3):
            add_tone(buf, t + j * 0.15, 0.08, 2000, ((1.0, 1.0), (3.0, 0.25)))
        t += 1.0
    return buf


BELL_PARTIALS = ((1.0, 1.0), (2.76, 0.5), (5.4, 0.25), (8.93, 0.12))


def bell():
    """澄んだチャイムが、ゆっくり繰り返す"""
    buf = blank()
    t = 0.0
    while t < SECONDS:
        add_tone(buf, t, 2.0, 880, BELL_PARTIALS, decay=0.7)
        add_tone(buf, t + 0.5, 2.0, 660, BELL_PARTIALS, decay=0.7, gain=0.8)
        t += 2.0
    return buf


def marimba():
    """木琴のような、ポロンとした短いメロディ"""
    buf = blank()
    melody = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25]
    t = 0.0
    while t < SECONDS:
        for j, f in enumerate(melody):
            add_tone(buf, t + j * 0.18, 0.6, f, ((1.0, 1.0), (4.0, 0.3), (10.0, 0.08)), decay=0.18)
        t += 1.8
    return buf


def bird():
    """チチッ、チュンチュン。小鳥が鳴く感じ(合成なので、鳥っぽい電子音)"""
    buf = blank()
    rnd = random.Random(7)  # 毎回同じ音になるよう、乱数の種を決める
    t = 0.2
    while t < SECONDS - 0.5:
        if rnd.random() < 0.6:
            # チチチッ: 上がる短い声を 2〜4 回
            for _ in range(rnd.randint(2, 4)):
                f0 = rnd.uniform(2800, 3400)
                add_sweep(buf, t, 0.06, f0, f0 + rnd.uniform(1000, 1600))
                t += rnd.uniform(0.08, 0.12)
        else:
            # チュン: 下がる少し長い声
            f0 = rnd.uniform(4000, 4500)
            add_sweep(buf, t, 0.11, f0, f0 - rnd.uniform(1200, 1700), gain=0.9)
            t += 0.16
        t += rnd.uniform(0.25, 0.9)
    return buf


def rise():
    """小さな音から始まって、少しずつ大きくなる(最初の 20 秒で大きくなりきる)"""
    buf = blank()
    t = 0.0
    while t < SECONDS:
        add_tone(buf, t, 0.3, 660, ((1.0, 1.0), (2.0, 0.2)))
        add_tone(buf, t + 0.35, 0.3, 880, ((1.0, 1.0), (2.0, 0.2)))
        t += 1.1
    ramp_end = 20 * SAMPLE_RATE
    for i in range(FRAMES):
        buf[i] *= 0.08 + 0.92 * min(1.0, i / ramp_end)
    return buf


def strong():
    """高めの音を速く連打する、いちばんうるさい音"""
    buf = blank()
    t = 0.0
    while t < SECONDS:
        for j in range(8):
            add_tone(buf, t + j * 0.1, 0.05, 2600, ((1.0, 1.0), (3.0, 0.33), (5.0, 0.2)), attack=0.002)
        t += 0.9
    return buf


def vibrate():
    """無音。AlarmKit に無音の選択肢がないので、これを鳴らして振動だけにする"""
    return blank()


SOUNDS = {
    "beep": beep,
    "bell": bell,
    "marimba": marimba,
    "bird": bird,
    "rise": rise,
    "strong": strong,
    "vibrate": vibrate,
}


def pcm16(samples):
    return struct.pack("<%dh" % len(samples), *(int(round(max(-1.0, min(1.0, v)) * 32767)) for v in samples))


def write_caf(path, samples):
    """CAF(16bit リトルエンディアンのリニア PCM、モノラル)で書く"""
    audio = pcm16(samples)
    lpcm = struct.unpack(">I", b"lpcm")[0]
    little_endian = 2  # kCAFLinearPCMFormatFlagIsLittleEndian
    desc = struct.pack(">dIIIIII", float(SAMPLE_RATE), lpcm, little_endian, 2, 1, 1, 16)
    with open(path, "wb") as f:
        f.write(struct.pack(">4sHH", b"caff", 1, 0))
        f.write(struct.pack(">4sq", b"desc", len(desc)))
        f.write(desc)
        f.write(struct.pack(">4sq", b"data", len(audio) + 4))
        f.write(struct.pack(">I", 0))  # edit count
        f.write(audio)


def write_wav(path, samples):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(pcm16(samples))


def main(caf_dir, wav_dir):
    os.makedirs(caf_dir, exist_ok=True)
    os.makedirs(wav_dir, exist_ok=True)
    for name, make in SOUNDS.items():
        samples = normalize(make())
        write_caf(os.path.join(caf_dir, name + ".caf"), samples)
        write_wav(os.path.join(wav_dir, name + ".wav"), samples)
        print("wrote", name)


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.normpath(os.path.join(here, "..", ".."))
    caf = os.path.join(root, "ios", "Shift", "Resources", "AlarmSounds")
    wav = os.path.join(here, "out")
    if len(sys.argv) == 3:
        caf, wav = sys.argv[1], sys.argv[2]
    main(caf, wav)
