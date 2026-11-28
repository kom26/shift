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
# AlarmKit は音を最後まで流すと、頭からくり返して鳴らす(実機で確かめた)。
# メロディや流れのない音は、この長さ(秒)の 1 回りだけにして、ファイルを小さくする。ここにない音は 30 秒
LOOP_SECONDS = {
    "beep": 2.0,
    "bell": 8.0,
    "bird": 8.0,
    "strong": 1.8,
    "buzzer": 2.8,
    "latin": 4.0,
    "taiko": 8.3,
    "vibrate": 2.0,
}
# 終わりからはみ出す余韻の分。くり返す音は、はみ出した分を頭に重ねて、つなぎ目で切れないようにする
TAIL_SECONDS = 3
_length = float(SECONDS)


def length():
    """いま作っている音の長さ(秒)"""
    return _length


def frames_of(name):
    """その音のサンプル数"""
    return int(round(LOOP_SECONDS.get(name, SECONDS) * SAMPLE_RATE))
PEAK = 0.89  # 割れないよう、いちばん大きいところをこの大きさにそろえる


def blank():
    return [0.0] * (int(round(length() * SAMPLE_RATE)) + TAIL_SECONDS * SAMPLE_RATE)


def add_tone(buf, start, dur, freq, partials=((1.0, 1.0),), decay=None, attack=0.005, gain=1.0):
    """buf の start 秒から dur 秒、freq の音を足す。partials は (倍音の倍率, 大きさ)。decay は減衰の時定数(秒)"""
    s0 = int(start * SAMPLE_RATE)
    n = int(dur * SAMPLE_RATE)
    rel = min(0.01, dur / 4)
    for k in range(n):
        i = s0 + k
        if i >= len(buf):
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
        if i >= len(buf):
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
    while t < length():
        for j in range(3):
            add_tone(buf, t + j * 0.15, 0.08, 2000, ((1.0, 1.0), (3.0, 0.25)))
        t += 1.0
    return buf


# ベルの金属の響き(倍音が整数倍にならない)
METAL_PARTIALS = ((1.0, 1.0), (2.76, 0.32), (5.4, 0.12), (8.93, 0.04))


def bell():
    """風鈴のように、高めの澄んだ音(ド レ ミ ソ ラ)が、チリン、チリリンと不規則に鳴る。
    同じ 2 音を短い間隔でくり返すと緊急地震速報のように聞こえるので、音も間隔もばらす"""
    buf = blank()
    rnd = random.Random(11)
    notes = [1046.5, 1174.66, 1318.51, 1567.98, 1760.0]
    t = 0.1
    while t < length() - 0.2:
        add_tone(buf, t, 2.2, rnd.choice(notes), METAL_PARTIALS, decay=0.9, attack=0.002, gain=rnd.uniform(0.55, 1.0))
        t += rnd.choice([0.12, 0.18, 0.25, 0.6, 0.9, 1.4])
    return buf


# 木琴の板の響き: 基音と、その 3 倍・約 6 倍の音(カラッと明るく、硬い音)
XYLO_PARTIALS = ((1.0, 1.0), (3.0, 0.42), (6.27, 0.12))


def marimba():
    """木琴で、明るい朝向きのオリジナルのメロディ(ド・ミ・ソ・ミ ファ・ラ・ソー …)を 4 小節。
    伸ばす音は細かく叩いて(トレモロ)鳴らし、小節の頭に低い伴奏を入れる"""
    buf = blank()
    rnd = random.Random(4)
    C4, F4, G4 = 261.63, 349.23, 392.0
    C5, D5, E5, F5, G5, A5, B5, C6 = 523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5
    e = 0.25  # 8 分音符(1 分に 120 拍)
    # (高さ, 長さ(8 分音符いくつ))
    melody = [
        (C5, 1), (E5, 1), (G5, 1), (E5, 1), (F5, 1), (A5, 1), (G5, 2),
        (E5, 1), (G5, 1), (C6, 1), (G5, 1), (A5, 1), (F5, 1), (E5, 2),
        (D5, 1), (F5, 1), (A5, 1), (F5, 1), (G5, 1), (B5, 1), (C6, 2),
        (G5, 1), (E5, 1), (D5, 1), (E5, 1), (C5, 4),
    ]
    bass = [C4, F4, C4, F4, F4, G4, G4, C4]  # 半小節ごと

    def hit(at, f, gain=1.0):
        add_tone(buf, at, 0.7, f, XYLO_PARTIALS, decay=0.2, attack=0.002, gain=gain)
        add_drum(buf, at, f * 2, f * 2, 0.02, 0.004, 0.8, rnd, gain=0.12 * gain)  # バチが当たる「コッ」

    t = 0.0
    while t < length():
        at = t
        for f, n in melody:
            if n == 1:
                hit(at, f)
            else:
                # 伸ばす音は細かく叩く(だんだん弱く)
                r = 0.0
                while r < n * e - 0.04:
                    hit(at + r, f, 1.0 if r == 0 else 0.55 - 0.2 * r / (n * e))
                    r += 0.07
            at += n * e
        for j, f in enumerate(bass):
            hit(t + j * 4 * e, f, 0.5)
        t += 8 * 4 * e + 0.75  # 4 小節 + 少し休む
    return buf


def bird():
    """チチッ、チュンチュン。小鳥が鳴く感じ(合成なので、鳥っぽい電子音)"""
    buf = blank()
    rnd = random.Random(7)  # 毎回同じ音になるよう、乱数の種を決める
    t = 0.2
    while t < length() - 0.5:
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


FLUTE_PARTIALS = ((1.0, 1.0), (2.0, 0.25), (3.0, 0.08))


def add_shaker(buf, start, dur, rnd, gain=1.0):
    """シェイカーのような「シャッ」(短い雑音)"""
    s0 = int(start * SAMPLE_RATE)
    n = int(dur * SAMPLE_RATE)
    for k in range(n):
        i = s0 + k
        if i >= len(buf):
            break
        t = k / SAMPLE_RATE
        env = min(1.0, t / 0.004) * math.exp(-t / (dur / 3))
        buf[i] += gain * env * rnd.uniform(-1, 1)


def rise():
    """夜明け。夜明け前の静かな和音と星のきらめきから始まり、笛のようなメロディが上っていき、
    朝焼けで弾むように盛り上がって、日の出で明るく上りきる(オリジナルのメロディ)。音量も 22 秒かけて大きくする"""
    buf = blank()
    rnd = random.Random(21)
    # 和音(始まり, 長さ, 音): C → Am → F → G → G → C
    pads = [
        (0.0, 7.7, (130.81, 196.0, 261.63)),
        (7.5, 7.7, (110.0, 220.0, 261.63, 329.63)),
        (15.0, 3.95, (174.61, 261.63, 349.23)),
        (18.75, 3.95, (196.0, 246.94, 293.66)),
        (22.5, 3.95, (196.0, 246.94, 293.66)),
        (26.25, 3.75, (130.81, 261.63, 329.63, 392.0)),
    ]
    for at, dur, chord in pads:
        for f in chord:
            add_tone(buf, at, dur, f, ((1.0, 1.0), (2.0, 0.15)), attack=1.2 if at < 15 else 0.4, gain=0.18)
    # 1. 夜明け前: 消えていく星のような、高いきらめき
    for at, f in [(1.5, 1318.51), (3.0, 1567.98), (4.5, 1174.66), (6.0, 1046.5), (7.0, 1318.51)]:
        add_tone(buf, at, 2.0, f, METAL_PARTIALS, decay=0.8, attack=0.003, gain=0.35)
    G4, A4, B4, C5, D5, E5, G5, A5, B5, C6, D6, E6 = (
        392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.51)
    F4 = 349.23
    # (始まり, 長さ, 高さ, 下に重ねるハモリの高さ or None)
    melody = [
        # 2. 空が白む: 低めから、ゆっくり上っていく
        (8.0, 0.6, G4, None), (8.6, 0.6, A4, None), (9.2, 1.3, C5, None), (10.6, 0.6, D5, None), (11.2, 1.7, E5, None),
        (13.0, 0.5, D5, None), (13.5, 0.5, C5, None), (14.0, 1.1, A4, None),
        # 3. 朝焼け: 弾むリズムで「問いかけ」(ファの和音)と「答え」(ソの和音)
        (15.0, 0.3, C5, None), (15.3, 0.3, D5, None), (15.6, 0.6, E5, C5), (16.2, 0.3, G5, None), (16.5, 0.3, E5, None),
        (16.8, 0.9, G5, E5), (17.7, 0.3, A5, None), (18.0, 0.3, G5, None), (18.3, 0.45, E5, None),
        (18.75, 0.3, D5, None), (19.05, 0.3, E5, None), (19.35, 0.6, G5, D5), (19.95, 0.3, A5, None), (20.25, 0.3, B5, None),
        (20.55, 0.6, C6, G5), (21.15, 0.3, B5, None), (21.45, 0.3, A5, None), (21.75, 0.75, G5, D5),
        # 4. 日の出: いちばん高く、明るく上りきって、ドの和音に着地する
        (22.6, 0.6, C6, None), (23.2, 0.6, A5, None), (23.8, 0.6, G5, None), (24.4, 0.6, A5, None), (25.0, 1.2, C6, G5),
        (26.25, 0.6, D6, None), (26.85, 3.05, E6, C6),
    ]
    for at, dur, f, harm in melody:
        add_tone(buf, at, dur + 0.15, f, FLUTE_PARTIALS, attack=0.04 if at >= 15 else 0.06)
        if harm:
            add_tone(buf, at, dur + 0.15, harm, FLUTE_PARTIALS, attack=0.05, gain=0.4)
    # 弾むような伴奏(和音に合わせて動く。朝焼けと日の出は 8 分音符)
    arps = [
        (15.0, 18.75, (F4, A4, C5, A4)),
        (18.75, 22.5, (G4, B4, D5, B4)),
        (22.5, 26.25, (587.33, 783.99, 987.77, 1174.66)),
        (26.25, 30.0, (659.25, 783.99, 1046.5, 1318.51)),
    ]
    for a0, a1, notes in arps:
        t = a0
        k = 0
        while t < a1 - 0.01:
            add_tone(buf, t, 0.5, notes[k % 4], XYLO_PARTIALS, decay=0.16, attack=0.002, gain=0.32 if k % 2 == 0 else 0.22)
            t += 0.25
            k += 1
    # リズム: シェイカー(8 分音符、裏を強く)と、小さな太鼓(1 拍ごと)。日の出に向けて強く
    t = 15.0
    k = 0
    while t < length() - 0.05:
        lift = 0.6 + 0.4 * min(1.0, (t - 15.0) / 7.5)
        add_shaker(buf, t, 0.08, rnd, gain=(0.12 if k % 2 else 0.06) * lift)
        if k % 2 == 0:
            add_drum(buf, t, 120, 60, 0.3, 0.12, 0.15, rnd, gain=0.35 * lift)
        t += 0.25
        k += 1
    ramp_end = 22 * SAMPLE_RATE
    for i in range(len(buf)):
        buf[i] *= 0.15 + 0.85 * min(1.0, i / ramp_end)
    return buf


def strong():
    """高めの音を速く連打する、いちばんうるさい音"""
    buf = blank()
    t = 0.0
    while t < length():
        for j in range(8):
            add_tone(buf, t + j * 0.1, 0.05, 2600, ((1.0, 1.0), (3.0, 0.33), (5.0, 0.2)), attack=0.002)
        t += 0.9
    return buf


# ブザーの音: 奇数倍音だけを重ねた、四角い波に近い音(耳ざわりな「ビーッ」)。
# サンプルレート 22,050Hz の半分を超えないよう、倍音は 21 倍(約 9.2kHz)まで
BUZZ_PARTIALS = tuple((n, 1.0 / n) for n in range(1, 22, 2))


def buzzer():
    """警告音のような大きいブザー。高さを少しずらした 2 つのブザーを重ねて、1 秒に 10 回「ビビビビ」と刻む。
    1.2 秒鳴らして 0.2 秒止めるのを、始めから同じリズムでくり返す"""
    buf = blank()

    def burst(start, length):
        k = 0
        while k * 0.1 < length:
            at = start + k * 0.1
            add_tone(buf, at, 0.065, 440.0, BUZZ_PARTIALS, attack=0.002)
            add_tone(buf, at, 0.065, 466.0, BUZZ_PARTIALS, attack=0.002, gain=0.8)
            k += 1

    t = 0.0
    while t < length():
        burst(t, 1.2)
        t += 1.4
    return buf


def add_drum(buf, start, f0, f1, dur, decay, noise, rnd, gain=1.0):
    """高さが f0 から f1 へ下がる太鼓の音。noise は、叩いた瞬間の「カッ」という雑音の大きさ"""
    s0 = int(start * SAMPLE_RATE)
    n = int(dur * SAMPLE_RATE)
    phase = 0.0
    for k in range(n):
        i = s0 + k
        if i >= len(buf):
            break
        t = k / SAMPLE_RATE
        f = f1 + (f0 - f1) * math.exp(-t / 0.03)
        phase += 2 * math.pi * f / SAMPLE_RATE
        env = math.exp(-t / decay)
        click = noise * rnd.uniform(-1, 1) * math.exp(-t / 0.006)
        buf[i] += gain * (env * math.sin(phase) + click)


def latin():
    """ラテンの打楽器(ティンバレス・カウベル・クラベス)が、軽快なリズムで鳴る。1 分に 120 拍。メロディは入れない"""
    buf = blank()
    rnd = random.Random(5)
    beat = 0.5           # 1 拍(秒)
    step = beat / 4      # 16 分音符
    bar = beat * 4 * 2   # 2 小節で 1 回り
    cowbell = ((1.0, 1.0), (1.48, 0.6))
    # 2 小節(32 ステップ)のうち、どこで鳴らすか
    timbale_hi = [0, 3, 6, 10, 12, 16, 19, 22, 26, 28, 30]
    timbale_lo = [8, 14, 24, 31]
    bell_steps = [0, 4, 8, 12, 16, 20, 24, 28]
    clave_steps = [0, 6, 12, 20, 24]
    t = 0.0
    while t < length():
        for k in timbale_hi:
            add_drum(buf, t + k * step, 700, 520, 0.25, 0.09, 0.5, rnd)
        for k in timbale_lo:
            add_drum(buf, t + k * step, 480, 330, 0.35, 0.14, 0.4, rnd, gain=0.95)
        for k in bell_steps:
            add_tone(buf, t + k * step, 0.2, 560, cowbell, decay=0.06, attack=0.001, gain=0.55)
        for k in clave_steps:
            add_tone(buf, t + k * step, 0.08, 2500, ((1.0, 1.0),), decay=0.02, attack=0.001, gain=0.45)
        t += bar
    return buf


def add_voice(buf, start, dur, f_from, f_to, glide=0.25, gain=1.0):
    """人の声の「ア」に近い響きの音。f_from から f_to へ glide 秒ですくい上げ、ビブラートをかける。
    倍音の大きさを、「ア」の響きの山(800Hz と 1200Hz あたり)に合わせて決める"""
    s0 = int(start * SAMPLE_RATE)
    n = int(dur * SAMPLE_RATE)
    phase = 0.0
    for k in range(n):
        i = s0 + k
        if i >= len(buf):
            break
        t = k / SAMPLE_RATE
        x = min(1.0, t / glide) if glide > 0 else 1.0
        base = f_from + (f_to - f_from) * (1 - (1 - x) ** 2)
        vib = 1 + 0.012 * math.sin(2 * math.pi * 5.5 * t) * min(1.0, t / 0.4)
        f = base * vib
        phase += 2 * math.pi * f / SAMPLE_RATE
        env = min(1.0, t / 0.06) * min(1.0, (dur - t) / 0.12)
        v = 0.0
        h = 1
        while h * f < 5000:
            hf = h * f
            amp = math.exp(-((hf - 800) / 260) ** 2) + 0.6 * math.exp(-((hf - 1200) / 320) ** 2) + 0.12 / h
            v += amp * math.sin(h * phase)
            h += 1
        buf[i] += gain * env * v


def ethnic():
    """民族音楽のような、壮大で「アーイヤー」と歌い上げる雰囲気(メロディはオリジナル)。
    低いうなりをずっと敷き、太鼓の「ドン」で始めて、歌声っぽい音がラ・ド・レ・ミ・ソで歌う"""
    buf = blank()
    rnd = random.Random(3)
    # 低いうなり(ラ 110Hz)。馬頭琴や喉歌のように、倍音を多めに
    drone = tuple((h, 0.5 / h) for h in range(1, 13))
    add_tone(buf, 0.0, length(), 110.0, drone, attack=0.8, gain=0.22)
    A3, C4, D4, E4, G4, A4, C5 = 220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25
    # (始まり, 長さ, すくい上げる前の高さ, 高さ): 「アーーイ ヤー」、「ヤ ア ア」と返す
    phrase = [
        (0.15, 1.7, E4, A4), (1.95, 0.45, A4, C5), (2.45, 1.3, C5, A4),
        (4.0, 0.5, G4, G4), (4.5, 0.5, E4, E4), (5.0, 1.6, D4, E4),
    ]
    t = 0.0
    while t < length():
        # 太鼓: 始まりに大きく 2 つ、そのあと拍ごとに
        add_drum(buf, t, 150, 55, 0.9, 0.35, 0.35, rnd, gain=1.3)
        add_drum(buf, t + 0.55, 150, 55, 0.9, 0.35, 0.35, rnd, gain=1.0)
        for b in (2.0, 3.0, 4.0, 5.0, 6.0):
            add_drum(buf, t + b, 140, 60, 0.6, 0.22, 0.25, rnd, gain=0.6)
        for at, dur, f0, f1 in phrase:
            add_voice(buf, t + at, dur, f0 * 0.94 if f0 == f1 else f0, f1, glide=0.18 if f0 == f1 else 0.3)
        t += 7.5
    return buf


def taiko():
    """太鼓が主役の、にぎやかで強い音(大太鼓と、ふちの「カッ」)。お祭りの和太鼓のように、1 分に 150 拍で休まず叩く(リズムはオリジナル)。
    最初の 1.5 秒は大太鼓をだんだん強く連打して、いきなり騒がしく始める"""
    buf = blank()
    rnd = random.Random(9)

    def big(at, gain=1.0):  # 大太鼓「ドン」
        add_drum(buf, at, 190, 62, 0.7, 0.26, 0.55, rnd, gain=gain)

    def rim(at, gain=0.6):  # ふちを叩く「カッ」
        add_drum(buf, at, 1500, 1200, 0.05, 0.012, 1.2, rnd, gain=gain)

    # 始まりの連打(だんだん強く、だんだん速く)
    t = 0.0
    k = 0
    while t < 1.5:
        big(t, 0.45 + 0.55 * t / 1.5)
        t += 0.12 - 0.05 * t / 1.5
        k += 1
    big(1.5, 1.4)

    step = 60 / 150 / 2  # 8 分音符
    # 1 小節(8 ステップ)ごとの型。大太鼓・ふち。
    # 締め太鼓は、叩いたあと高さが急に下がって「ピョン」と聞こえるので入れない
    patterns = [
        ([0, 3, 4, 6], [2, 5, 7]),
        ([0, 2, 4, 5, 6], [1, 3, 7]),
        ([0, 3, 4], [1, 2, 6, 7]),
    ]
    t = 1.9
    bar = 0
    while t < length():
        if bar % 4 == 3:
            # 4 小節ごとに「ドドドドドン!」
            for j in range(10):
                big(t + j * step / 2, 0.7 + 0.03 * j)
            big(t + 5 * step, 1.4)
            rim(t + 6 * step, 0.8)
            rim(t + 7 * step, 0.8)
        else:
            bigs, rims = patterns[bar % 3]
            for j in bigs:
                big(t + j * step, 1.15 if j == 0 else 0.85)
            for j in rims:
                rim(t + j * step)
        t += 8 * step
        bar += 1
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
    "buzzer": buzzer,
    "latin": latin,
    "ethnic": ethnic,
    "taiko": taiko,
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


def finish(name, buf):
    """入れ物を、その音の長さにそろえる。くり返す音は、はみ出した余韻を頭に重ねる(くり返したときに切れ目が出ないように)"""
    n = frames_of(name)
    out = buf[:n]
    if name in LOOP_SECONDS:
        for i in range(n, len(buf)):
            out[i % n] += buf[i]
    return out


def make_sound(name):
    global _length
    _length = LOOP_SECONDS.get(name, float(SECONDS))
    return normalize(finish(name, SOUNDS[name]()))


def main(caf_dir, wav_dir):
    os.makedirs(caf_dir, exist_ok=True)
    os.makedirs(wav_dir, exist_ok=True)
    for name in SOUNDS:
        samples = make_sound(name)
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
