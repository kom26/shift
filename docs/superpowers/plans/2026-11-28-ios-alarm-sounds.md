# アラーム音の選択 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** アラームで、内蔵の音 10 種と「バイブだけ」を選べるようにする(設定で全体の初期の音、アラームごとに個別の音)。試聴と「テストで鳴らす」も付ける。

**Architecture:** 音は Python の標準ライブラリだけで合成した 30 秒の `.caf` をアプリに同梱し、AlarmKit に `.named("<id>.caf")` で渡す。音の種類は `AlarmSound` enum 1 つにまとめ、アラームの記録(`AlarmEntry`)には個別の音といまセットしている音の id を文字で持つ。設定の音が変わったら、`AlarmService.refresh` が「設定と同じ」のアラームをセットし直す。

**Tech Stack:** Python 3.10(`wave`, `math`, `struct`, `random`, `unittest`)、Swift / SwiftUI、AlarmKit(iOS 26)、AVFoundation、Swift Testing

**設計書:** `docs/superpowers/specs/2026-11-28-ios-alarm-sounds-design.md`

## Global Constraints

- 音の id と表示名: `system`=iPhoneの標準の音 / `beep`=デジタル / `bell`=ドアチャイム / `marimba`=朝のメロディ / `bird`=さえずり / `rise`=夜明け / `strong`=スクランブル / `buzzer`=ブザー / `latin`=ラテン / `ethnic`=民族 / `taiko`=太鼓 / `vibrate`=バイブだけ
- 音のファイル: CAF、16bit リニア PCM(リトルエンディアン)、22,050Hz、モノラル、30 秒。置き場所 `ios/Shift/Resources/AlarmSounds/<id>.caf`(`system` 以外の 11 個)
- AlarmKit には拡張子つきの名前で渡す: `.named("bell.caf")`。ファイルが同梱されていなければ `.default`
- 設定のキー: `alarmSound`(アカウントで引き継ぐ。`SyncedPrefs.keys` に入れる)、`alarmPreviewVolume`(この端末だけ。初期値 0.3)
- テストで鳴らすのは 10 秒後。名前は「テスト(<表示名>)」。スヌーズなし。`alarmEntries` に入れない
- 文言(そのまま使う):
  - 「試聴の音量です。アラームはiPhoneの音量で鳴ります」
  - 「10秒後に鳴ります。画面を消して待つと、本番と同じように鳴ります」
  - 「iPhoneの設定で振動がオフになっていると、音も振動もなく鳴りません。「テストで鳴らす」で確かめてください」
  - 「実際の震え方はiPhoneのアラームと同じです」
  - 「試聴できません」(`system` の行)
- ビルドは従量課金。Swift のテストは GitHub Actions(`feat/ios-**` への push で動く)で確かめ、TestFlight のビルドはほかの変更とまとめて 1 回だけ
- このリポジトリのコメントと UI の文言は日本語。既存のコメントの書き方(「〜する」「〜のため」)に合わせる

---

## ファイルの分け方

| ファイル | 役割 |
|---|---|
| `scripts/alarm-sounds/generate.py`(新規) | 7 つの音を合成し、`.caf`(アプリ用)と `.wav`(試聴ページ用)を書き出す |
| `scripts/alarm-sounds/test_generate.py`(新規) | 書き出したファイルの形式・長さ・中身を確かめる |
| `ios/Shift/Resources/AlarmSounds/*.caf`(新規・生成物) | アプリに同梱する音 |
| `ios/Shift/Core/AlarmSound.swift`(新規) | 音の種類・表示名・ファイル名・設定の音の読み出し |
| `ios/Shift/Core/AlarmModels.swift`(変更) | `AlarmEntry` に `soundId` と `appliedSoundId` |
| `ios/Shift/Core/AlarmStore.swift`(変更) | 入れ直したときの記録の更新 |
| `ios/Shift/Core/AlarmService.swift`(変更) | 音を付けてセット・入れ直し・テストで鳴らす |
| `ios/Shift/Core/AlarmSoundPreview.swift`(新規) | 試聴の再生(音・バイブ)と止める処理 |
| `ios/Shift/Views/Sidebar/AlarmSoundPicker.swift`(新規) | 音の一覧(試聴・音量・注意・テストで鳴らす)と、設定の画面 |
| `ios/Shift/Views/Sidebar/AlarmEditSheet.swift`(変更) | アラームごとの「音」の行 |
| `ios/Shift/Views/Sidebar/SettingsView.swift`(変更) | 設定に「アラーム音」 |
| `ios/Shift/Core/SyncedPrefs.swift`(変更) | `alarmSound` を引き継ぐ |
| `ios/ShiftTests/AlarmSoundTests.swift`(新規) | `AlarmSound`・記録の読み込み・テストのアラームの片づけ |

`ios/project.yml` は `Shift` フォルダをまるごと入れているので、`Resources/AlarmSounds/` に置いた `.caf` は自動でアプリに入る(フォントと同じ)。変更は要らない。

---

### Task 1: 音を合成するスクリプト

**Files:**
- Create: `scripts/alarm-sounds/generate.py`
- Create: `scripts/alarm-sounds/test_generate.py`
- Create(生成物): `ios/Shift/Resources/AlarmSounds/{beep,bell,marimba,bird,rise,strong,buzzer,latin,ethnic,taiko,vibrate}.caf`
- `.gitignore` に `scripts/alarm-sounds/out/` を足す(試聴ページ用の `.wav` の置き場)

**Interfaces:**
- Produces: `generate.py` の `SOUNDS: dict[str, Callable[[], list[float]]]`、`write_caf(path, samples)`、`write_wav(path, samples)`、`main(caf_dir, wav_dir)`。定数 `SAMPLE_RATE = 22050`、`SECONDS = 30`
- Produces: アプリ用の `.caf` 7 つ(Task 3 以降が名前 `<id>.caf` で参照する)

- [ ] **Step 1: 失敗するテストを書く**

`scripts/alarm-sounds/test_generate.py`:

```python
"""generate.py が書き出す音のファイルを確かめる。python -m unittest で動かす"""
import os
import struct
import tempfile
import unittest
import wave

import generate

IDS = ["beep", "bell", "marimba", "bird", "rise", "strong", "vibrate"]
FRAMES = generate.SAMPLE_RATE * generate.SECONDS


def read_caf(path):
    """CAF を読んで (サンプルレート, 1 サンプルのビット数, チャンネル数, リトルエンディアンか, サンプルの列) を返す"""
    with open(path, "rb") as f:
        data = f.read()
    assert data[:4] == b"caff", "CAF のしるしがない"
    pos = 8
    desc = None
    samples = None
    while pos < len(data):
        kind, size = struct.unpack(">4sq", data[pos:pos + 12])
        body = data[pos + 12:pos + 12 + size]
        if kind == b"desc":
            rate, fmt, flags, bpp, fpp, ch, bits = struct.unpack(">dIIIIII", body)
            assert fmt == struct.unpack(">I", b"lpcm")[0]
            desc = (rate, bits, ch, bool(flags & 2))
        elif kind == b"data":
            pcm = body[4:]  # 先頭 4 バイトは edit count
            samples = struct.unpack("<%dh" % (len(pcm) // 2), pcm)
        pos += 12 + size
    return desc + (samples,)


class GenerateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.caf_dir = os.path.join(cls.tmp, "caf")
        cls.wav_dir = os.path.join(cls.tmp, "wav")
        generate.main(cls.caf_dir, cls.wav_dir)

    def test_all_sounds_exist(self):
        self.assertEqual(sorted(generate.SOUNDS), sorted(IDS))
        for i in IDS:
            self.assertTrue(os.path.exists(os.path.join(self.caf_dir, i + ".caf")), i)
            self.assertTrue(os.path.exists(os.path.join(self.wav_dir, i + ".wav")), i)

    def test_caf_format_and_length(self):
        for i in IDS:
            rate, bits, ch, little, samples = read_caf(os.path.join(self.caf_dir, i + ".caf"))
            self.assertEqual((rate, bits, ch, little), (22050.0, 16, 1, True), i)
            self.assertEqual(len(samples), FRAMES, i)

    def test_wav_format_and_length(self):
        for i in IDS:
            with wave.open(os.path.join(self.wav_dir, i + ".wav")) as w:
                self.assertEqual((w.getframerate(), w.getsampwidth(), w.getnchannels()), (22050, 2, 1), i)
                self.assertEqual(w.getnframes(), FRAMES, i)

    def test_vibrate_is_silent_and_others_are_loud(self):
        for i in IDS:
            samples = read_caf(os.path.join(self.caf_dir, i + ".caf"))[4]
            peak = max(abs(s) for s in samples)
            if i == "vibrate":
                self.assertEqual(peak, 0)
            else:
                self.assertGreater(peak, 20000, i)
                self.assertLessEqual(peak, 32767, i)

    def test_rise_gets_louder(self):
        samples = read_caf(os.path.join(self.caf_dir, "rise.caf"))[4]
        first = max(abs(s) for s in samples[:generate.SAMPLE_RATE * 3])
        last = max(abs(s) for s in samples[-generate.SAMPLE_RATE * 3:])
        self.assertLess(first * 3, last)


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: テストが失敗するのを確かめる**

Run: `cd scripts/alarm-sounds && python -m unittest -v`
Expected: FAIL(`ModuleNotFoundError: No module named 'generate'`)

- [ ] **Step 3: 合成スクリプトを書く**

`scripts/alarm-sounds/generate.py`:

```python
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
```

- [ ] **Step 4: テストが通るのを確かめる**

Run: `cd scripts/alarm-sounds && python -m unittest -v`
Expected: 5 tests, OK

- [ ] **Step 5: アプリ用のファイルを書き出す**

Run: `python scripts/alarm-sounds/generate.py`
Expected: `wrote beep` 〜 `wrote vibrate` の 7 行。`ios/Shift/Resources/AlarmSounds/` に `.caf` が 7 つ(1 つ約 1.3MB)、`scripts/alarm-sounds/out/` に `.wav` が 7 つ

- [ ] **Step 6: コミット**

`.gitignore` の末尾に `scripts/alarm-sounds/out/` を足してから:

```bash
git add .gitignore scripts/alarm-sounds/generate.py scripts/alarm-sounds/test_generate.py ios/Shift/Resources/AlarmSounds/
git commit -m "feat: アラームの内蔵音(6種+バイブだけ用の無音)を合成するスクリプトと、生成した音を足す"
```

---

### Task 2: 試聴ページで音を決める(ユーザーの確認待ち)

**Files:**
- 試聴ページ(アーティファクト)。リポジトリには何も足さない

**Interfaces:**
- Consumes: Task 1 の `scripts/alarm-sounds/out/*.wav`

- [ ] **Step 1: `.wav` を 6 つ(`vibrate` 以外)アーティファクトにアップロードし、音ごとに再生ボタン・説明・音量のシークバーのある試聴ページを作る**
- [ ] **Step 2: ユーザーに聞いてもらい、直したい音を集める**
- [ ] **Step 3: 直す音があれば `generate.py` の該当する関数(`beep` など)の数値を直し、Task 1 の Step 4〜5 をやり直して、ページを更新する。OK が出るまで繰り返す**
- [ ] **Step 4: OK が出たら、直した `generate.py` と `.caf` をコミット**

```bash
git add scripts/alarm-sounds/generate.py ios/Shift/Resources/AlarmSounds/
git commit -m "feat: 試聴を受けて、アラームの内蔵音を調整する"
```

(直す音がなければ Step 4 はとばす)

---

### Task 3: 音の種類 `AlarmSound` と、記録への音の追加

**Files:**
- Create: `ios/Shift/Core/AlarmSound.swift`
- Modify: `ios/Shift/Core/AlarmModels.swift`(`AlarmEntry`)
- Modify: `ios/Shift/Core/SyncedPrefs.swift`(`keys`)
- Test: `ios/ShiftTests/AlarmSoundTests.swift`

**Interfaces:**
- Produces:
  - `enum AlarmSound: String, CaseIterable, Identifiable { case system, beep, bell, marimba, bird, rise, strong, buzzer, latin, ethnic, taiko, vibrate }`
  - `AlarmSound.title: String`、`AlarmSound.fileName: String?`(`system` は nil、ほかは `"<rawValue>.caf"`)
  - `AlarmSound.settingKey = "alarmSound"`、`AlarmSound.previewVolumeKey = "alarmPreviewVolume"`
  - `static func current(_ defaults: UserDefaults = .standard) -> AlarmSound`
  - `static func resolve(_ entrySound: AlarmSound?, defaults: UserDefaults = .standard) -> AlarmSound`
  - `AlarmEntry.soundId: String?`、`AlarmEntry.appliedSoundId: String?`、`AlarmEntry.sound: AlarmSound?`(計算プロパティ)

- [ ] **Step 1: 失敗するテストを書く**

`ios/ShiftTests/AlarmSoundTests.swift`:

```swift
import Foundation
import Testing
@testable import Shift

struct AlarmSoundTests {
    private func defaults() -> UserDefaults {
        UserDefaults(suiteName: UUID().uuidString)!
    }

    @Test func fileNames() {
        #expect(AlarmSound.system.fileName == nil)
        #expect(AlarmSound.bell.fileName == "bell.caf")
        #expect(AlarmSound.vibrate.fileName == "vibrate.caf")
        #expect(AlarmSound.allCases.count == 12)
    }

    @Test func currentFallsBackToSystem() {
        let d = defaults()
        #expect(AlarmSound.current(d) == .system)
        d.set("bird", forKey: AlarmSound.settingKey)
        #expect(AlarmSound.current(d) == .bird)
        d.set("unknown", forKey: AlarmSound.settingKey)
        #expect(AlarmSound.current(d) == .system)
    }

    @Test func resolveUsesEntryThenSetting() {
        let d = defaults()
        d.set("bell", forKey: AlarmSound.settingKey)
        #expect(AlarmSound.resolve(nil, defaults: d) == .bell)
        #expect(AlarmSound.resolve(.strong, defaults: d) == .strong)
    }

    @Test func oldEntryWithoutSoundDecodes() throws {
        let json = #"{"id":"a","kind":"clock","minutes":390,"date":"2026-12-01","fireTime":2000000000}"#
        let e = try JSONDecoder().decode(AlarmEntry.self, from: Data(json.utf8))
        #expect(e.soundId == nil)
        #expect(e.sound == nil)
    }

    @Test func unknownSoundIdMeansSetting() throws {
        let json = #"{"id":"a","kind":"clock","minutes":390,"date":"2026-12-01","fireTime":2000000000,"soundId":"future"}"#
        let e = try JSONDecoder().decode(AlarmEntry.self, from: Data(json.utf8))
        #expect(e.sound == nil)
    }

    @Test func soundIsSyncedPref() {
        #expect(SyncedPrefs.keys.contains(AlarmSound.settingKey))
        #expect(!SyncedPrefs.keys.contains(AlarmSound.previewVolumeKey))
    }
}
```

- [ ] **Step 2: `AlarmSound.swift` を書く**

```swift
import Foundation

/// アラームで鳴らす音。system は iPhone の標準の音。vibrate は無音のファイルを鳴らして、振動だけにする
/// (AlarmKit に無音の選択肢がないため)。音は scripts/alarm-sounds/generate.py で合成して同梱している
enum AlarmSound: String, CaseIterable, Identifiable {
    case system, beep, bell, marimba, bird, rise, strong, buzzer, latin, ethnic, taiko, vibrate

    var id: String { rawValue }

    /// 設定の音(アプリ全体の初期の音)。アカウントで引き継ぐ
    static let settingKey = "alarmSound"
    /// 試聴の音量(0〜1)。端末ごとに感じ方が違うので、引き継がない
    static let previewVolumeKey = "alarmPreviewVolume"

    var title: String {
        switch self {
        case .system: return "iPhoneの標準の音"
        case .beep: return "デジタル"
        case .bell: return "ドアチャイム"
        case .marimba: return "朝のメロディ"
        case .bird: return "さえずり"
        case .rise: return "夜明け"
        case .strong: return "スクランブル"
        case .buzzer: return "ブザー"
        case .latin: return "ラテン"
        case .ethnic: return "民族"
        case .taiko: return "太鼓"
        case .vibrate: return "バイブだけ"
        }
    }

    /// 同梱したファイルの名前(拡張子つき。AlarmKit には拡張子まで渡す)。system は nil
    var fileName: String? { self == .system ? nil : rawValue + ".caf" }

    /// 設定の音。知らない値や未設定は、iPhone の標準の音
    static func current(_ defaults: UserDefaults = .standard) -> AlarmSound {
        defaults.string(forKey: settingKey).flatMap(AlarmSound.init(rawValue:)) ?? .system
    }

    /// アラームで実際に鳴らす音。アラームごとの音がなければ(設定と同じ)、設定の音
    static func resolve(_ entrySound: AlarmSound?, defaults: UserDefaults = .standard) -> AlarmSound {
        entrySound ?? current(defaults)
    }
}
```

- [ ] **Step 3: `AlarmEntry` に音の id を足す**

`ios/Shift/Core/AlarmModels.swift` の `AlarmEntry` の `title` の下に:

```swift
    /// アラームごとに選んだ音の id(AlarmSound の rawValue)。nil は「設定と同じ」(前からある記録もこれ)。
    /// 新しい版で増えた音を古い版が読んでも壊れないよう、enum ではなく文字で持つ
    var soundId: String? = nil
    /// いまセットしている音の id。設定の音が変わったら入れ直すために覚えておく
    var appliedSoundId: String? = nil

    /// アラームごとに選んだ音。知らない id は nil(設定と同じ)
    var sound: AlarmSound? { soundId.flatMap(AlarmSound.init(rawValue:)) }
```

- [ ] **Step 4: 設定の音を引き継ぐ**

`ios/Shift/Core/SyncedPrefs.swift` の `keys` の `"alarmSnoozeMinutes", "eventSecondTapEdits",` を `"alarmSnoozeMinutes", "alarmSound", "eventSecondTapEdits",` にする。

- [ ] **Step 5: コミット**

```bash
git add ios/Shift/Core/AlarmSound.swift ios/Shift/Core/AlarmModels.swift ios/Shift/Core/SyncedPrefs.swift ios/ShiftTests/AlarmSoundTests.swift
git commit -m "feat: アラームの音の種類(AlarmSound)と、アラームごとの音の記録を足す"
```

(Swift のテストは、Task 7 でまとめて GitHub Actions で確かめる)

---

### Task 4: 音を付けてセットし、設定が変わったら入れ直す

**Files:**
- Modify: `ios/Shift/Core/AlarmService.swift`
- Modify: `ios/Shift/Core/AlarmStore.swift`
- Modify: `ios/Shift/Views/Sidebar/AlarmEditSheet.swift`(`add` / `update` の呼び出しに引数を足すだけ。画面は Task 6)
- Test: `ios/ShiftTests/AlarmSoundTests.swift`

**Interfaces:**
- Consumes: Task 3 の `AlarmSound`、`AlarmEntry.soundId` / `appliedSoundId` / `sound`
- Produces:
  - `AlarmService.add(spec:on:basisEventId:snooze:sound:store:)` — `sound: AlarmSound?`(nil は設定と同じ)
  - `AlarmService.update(_:spec:basisEventId:snooze:sound:store:)` — 同上
  - `AlarmService.refresh(store:)` が、解決した音が `appliedSoundId` と違うアラームを入れ直す(Task 6 の設定画面が、音を変えたあとに呼ぶ)
  - `Store.updateAlarmScheduled(id:fireTime:title:appliedSoundId:)`

- [ ] **Step 1: 失敗するテストを書く(記録の更新)**

`ios/ShiftTests/AlarmSoundTests.swift` の末尾に足す:

```swift
@MainActor
struct AlarmSoundStoreTests {
    @Test func updateScheduledKeepsSoundChoice() {
        let name = UUID().uuidString
        let store = Store(fileURL: FileManager.default.temporaryDirectory.appending(path: "\(name).json"),
                          defaults: UserDefaults(suiteName: name)!)
        store.addAlarmEntry(AlarmEntry(id: "a", kind: .clock, minutes: 390, date: "2026-12-01",
                                       fireTime: 2_000_000_000, soundId: "bell", appliedSoundId: "bell"))
        store.updateAlarmScheduled(id: "a", fireTime: 2_000_000_060, title: "アラーム 6:31", appliedSoundId: "strong")
        let e = store.alarmEntries[0]
        #expect(e.fireTime == 2_000_000_060)
        #expect(e.title == "アラーム 6:31")
        #expect(e.appliedSoundId == "strong")
        #expect(e.soundId == "bell")
    }
}
```

- [ ] **Step 2: `AlarmStore.swift` の `updateAlarmFireTime(id:to:title:)` を置き換える**

```swift
    /// 入れ直したときの記録の更新。鳴る時刻と、出している名前・セットしている音を入れ替える(nil の項目はそのまま)
    func updateAlarmScheduled(id: String, fireTime: TimeInterval, title: String? = nil, appliedSoundId: String? = nil) {
        guard let i = alarmEntries.firstIndex(where: { $0.id == id }) else { return }
        alarmEntries[i].fireTime = fireTime
        if let title { alarmEntries[i].title = title }
        if let appliedSoundId { alarmEntries[i].appliedSoundId = appliedSoundId }
        persistAlarms()
    }
```

`grep -rn "updateAlarmFireTime" ios/` で残りの呼び出しがないか確かめる(Step 5 で `AlarmService` の呼び出しを置き換える)。

- [ ] **Step 3: `schedule` に音を渡す**

`AlarmService.swift` の先頭の `#if canImport(AlarmKit)` の中に `import ActivityKit` を足す(`AlertConfiguration` は ActivityKit の型)。

`private func schedule(id:at:title:snooze:)` を `private func schedule(id: String, at date: Date, title titleText: String, snooze snoozeMinutes: Int, sound: AlarmSound) async -> Bool` にし、`AlarmConfiguration` を作る前に:

```swift
            // 同梱した音を拡張子つきで渡す。ファイルが見つからなければ、起きられないことがないよう標準の音
            let alertSound: AlertConfiguration.AlertSound
            if let name = sound.fileName, Bundle.main.url(forResource: name, withExtension: nil) != nil {
                alertSound = .named(name)
            } else {
                alertSound = .default
            }
```

`AlarmManager.AlarmConfiguration(... sound: .default)` の `.default` を `alertSound` にする。

- [ ] **Step 4: `toggle` / `add` / `update` で音を決めて記録する**

`toggle`(スタンプ。いつも設定と同じ):

```swift
        let sound = AlarmSound.resolve(nil)
        guard await schedule(id: id, at: fire, title: title, snooze: snooze, sound: sound) else { return .failed }
        store.addAlarmEntry(AlarmEntry(id: id, kind: spec.kind, minutes: spec.minutes, date: ds,
                                       fireTime: fire.timeIntervalSince1970, snoozeMinutes: snooze, title: title,
                                       appliedSoundId: sound.rawValue))
```

`add` の引数を `func add(spec: AlarmPreset, on ds: String, basisEventId: String?, snooze: Int, sound entrySound: AlarmSound?, store: Store) async -> Outcome` にし、セットと記録を:

```swift
        let sound = AlarmSound.resolve(entrySound)
        guard await schedule(id: id, at: fire, title: title, snooze: snooze, sound: sound) else { return .failed }
        store.addAlarmEntry(AlarmEntry(id: id, kind: spec.kind, minutes: spec.minutes, date: ds,
                                       fireTime: fire.timeIntervalSince1970, snoozeMinutes: snooze,
                                       basisEventId: basis, title: title,
                                       soundId: entrySound?.rawValue, appliedSoundId: sound.rawValue))
```

`update` の引数を `func update(_ entry: AlarmEntry, spec: AlarmPreset, basisEventId: String?, snooze: Int, sound entrySound: AlarmSound?, store: Store) async -> Outcome` にし、同じように `let sound = AlarmSound.resolve(entrySound)` を `schedule` に渡して、`updateAlarmEntry` の `AlarmEntry(...)` に `soundId: entrySound?.rawValue, appliedSoundId: sound.rawValue` を足す。

`AlarmEditSheet.swift` の `save()` の呼び出しに、ひとまず `sound: nil` を足す(Task 6 で選んだ音に替える):

```swift
            outcome = await AlarmService.shared.update(entry, spec: spec, basisEventId: effectiveBasisId,
                                                       snooze: snoozeValue, sound: nil, store: store)
```

```swift
            outcome = await AlarmService.shared.add(spec: spec, on: date, basisEventId: effectiveBasisId,
                                                    snooze: snoozeValue, sound: nil, store: store)
```

- [ ] **Step 5: `refreshOnce` で、音が変わったアラームも入れ直す**

`refreshOnce` のループの `let snooze = ...` の下に `let sound = AlarmSound.resolve(e.sound)` と `let soundChanged = e.appliedSoundId != sound.rawValue` を足し、`missing` のときと、入れ直しの条件・呼び出しを次のようにする(時刻指定のアラームも、名前か音が変われば入れ直す):

```swift
            if missing {
                if authorized == nil { authorized = await authorize() }
                guard authorized == true,
                      await schedule(id: e.id, at: fire, title: title, snooze: snooze, sound: sound) else { continue }
                if abs(fire.timeIntervalSince1970 - e.fireTime) >= 1 || e.title != title || soundChanged {
                    store.updateAlarmScheduled(id: e.id, fireTime: fire.timeIntervalSince1970,
                                               title: title, appliedSoundId: sound.rawValue)
                }
            } else if (e.kind == .beforeShift && abs(fire.timeIntervalSince1970 - e.fireTime) >= 1)
                        || e.title != title || soundChanged {
                await cancel(id: e.id)
                if await schedule(id: e.id, at: fire, title: title, snooze: snooze, sound: sound) {
                    store.updateAlarmScheduled(id: e.id, fireTime: fire.timeIntervalSince1970,
                                               title: title, appliedSoundId: sound.rawValue)
                } else {
                    store.removeAlarmEntry(id: e.id)
                }
            }
```

- [ ] **Step 6: コミット**

```bash
git add ios/Shift/Core/AlarmService.swift ios/Shift/Core/AlarmStore.swift ios/Shift/Views/Sidebar/AlarmEditSheet.swift ios/ShiftTests/AlarmSoundTests.swift
git commit -m "feat: アラームに選んだ音を付けてセットし、設定の音が変わったら入れ直す"
```

---

### Task 5: テストで鳴らす

**Files:**
- Modify: `ios/Shift/Core/AlarmService.swift`
- Test: `ios/ShiftTests/AlarmSoundTests.swift`

**Interfaces:**
- Consumes: Task 4 の `schedule(id:at:title:snooze:sound:)`
- Produces:
  - `AlarmService.playTest(sound: AlarmSound) async -> Outcome`(`.set` / `.denied` / `.unsupported` / `.failed`)
  - `static let testDelay: TimeInterval = 10`
  - `static func keepsScheduled(id: String, entryIds: Set<String>, testAlarms: [String: Date], now: Date) -> Bool`

- [ ] **Step 1: 失敗するテストを書く(片づけで消さない)**

`AlarmSoundTests` に足す:

```swift
    @Test func testAlarmIsKeptUntilShortlyAfterFiring() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        let tests = ["t": now.addingTimeInterval(10)]
        #expect(AlarmService.keepsScheduled(id: "a", entryIds: ["a"], testAlarms: [:], now: now))
        #expect(!AlarmService.keepsScheduled(id: "x", entryIds: ["a"], testAlarms: [:], now: now))
        #expect(AlarmService.keepsScheduled(id: "t", entryIds: [], testAlarms: tests, now: now))
        // 鳴ってから 5 分たったら、テストのアラームも片づける
        #expect(!AlarmService.keepsScheduled(id: "t", entryIds: [], testAlarms: tests, now: now.addingTimeInterval(10 + 301)))
    }
```

- [ ] **Step 2: `AlarmService` に、テストのアラームを足す**

`private var rerun = false` の下に:

```swift
    /// テストで鳴らすまでの秒数(画面を消す時間をとる)
    static let testDelay: TimeInterval = 10
    /// テストで入れたアラームの id と、鳴る時刻。記録には入れないので、片づけで消さないよう覚えておく
    private var testAlarms: [String: Date] = [:]

    /// 片づけで残すアラームか。記録にあるもの、または鳴ってから 5 分以内のテストのアラーム
    static func keepsScheduled(id: String, entryIds: Set<String>, testAlarms: [String: Date], now: Date) -> Bool {
        if entryIds.contains(id) { return true }
        guard let fire = testAlarms[id] else { return false }
        return now < fire.addingTimeInterval(300)
    }

    /// いま選んでいる音で、10 秒後に本物のアラームを 1 回だけ鳴らす(音・音量・震え方を本番どおりに確かめる)
    func playTest(sound: AlarmSound) async -> Outcome {
        guard Self.isSupported else { return .unsupported }
        guard await authorize() else { return .denied }
        let id = UUID().uuidString
        let fire = Date().addingTimeInterval(Self.testDelay)
        guard await schedule(id: id, at: fire, title: "テスト(\(sound.title))", snooze: 0, sound: sound) else { return .failed }
        testAlarms[id] = fire
        return .set
    }
```

`refreshOnce` の最後の片づけを次にする:

```swift
        // 別の端末で解除されたアラームが、この端末に残っていれば消す(テストで鳴らしたものは残す)
        if let existing {
            let keep = Set(store.alarmEntries.map { $0.id })
            let now = Date()
            testAlarms = testAlarms.filter { now < $0.value.addingTimeInterval(300) }
            for id in existing where !Self.keepsScheduled(id: id, entryIds: keep, testAlarms: testAlarms, now: now) {
                await cancel(id: id)
            }
        }
```

- [ ] **Step 3: コミット**

```bash
git add ios/Shift/Core/AlarmService.swift ios/ShiftTests/AlarmSoundTests.swift
git commit -m "feat: 選んだ音で、10秒後に本物のアラームを鳴らす「テストで鳴らす」を足す"
```

---

### Task 6: 音の一覧の画面(試聴・音量・注意・テスト)と、設定・アラームごとの行

**Files:**
- Create: `ios/Shift/Core/AlarmSoundPreview.swift`
- Create: `ios/Shift/Views/Sidebar/AlarmSoundPicker.swift`
- Modify: `ios/Shift/Views/Sidebar/SettingsView.swift`
- Modify: `ios/Shift/Views/Sidebar/AlarmEditSheet.swift`

**Interfaces:**
- Consumes: `AlarmSound`(Task 3)、`AlarmService.refresh(store:)`(Task 4)、`AlarmService.playTest(sound:)`(Task 5)、`AlarmService.add/update(... sound:)`(Task 4)
- Produces:
  - `@Observable final class AlarmSoundPreview` — `playing: AlarmSound?`、`play(_ sound: AlarmSound, volume: Float)`、`setVolume(_ v: Float)`、`stop()`
  - `struct AlarmSoundPicker: View` — `init(selection: Binding<AlarmSound?>, allowsSetting: Bool)`(`allowsSetting` が true なら、いちばん上に「設定と同じ」。nil がそれ)
  - `struct AlarmSoundSettingsView: View`(設定の「アラーム音」の中身)

- [ ] **Step 1: 試聴の再生を書く**

`ios/Shift/Core/AlarmSoundPreview.swift`:

```swift
import AVFoundation
import AudioToolbox
import Observation

/// 音の一覧の試聴。同梱した音を最後まで流す。バイブだけは、標準の振動を 1 秒おきに 30 秒くり返す。
/// マナーモードでも聞こえるよう、再生のあいだだけ .playback にする(アラームはマナーモードでも鳴るため)
@MainActor
@Observable
final class AlarmSoundPreview: NSObject, AVAudioPlayerDelegate {
    private(set) var playing: AlarmSound?
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var vibrateTimer: Timer?
    @ObservationIgnored private var vibrateCount = 0

    func play(_ sound: AlarmSound, volume: Float) {
        stop()
        if sound == .vibrate {
            playing = .vibrate
            vibrateCount = 0
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            vibrateTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.vibrateTick() }
            }
            return
        }
        guard let name = sound.fileName,
              let url = Bundle.main.url(forResource: name, withExtension: nil),
              let p = try? AVAudioPlayer(contentsOf: url) else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)
        p.volume = volume
        p.delegate = self
        p.play()
        player = p
        playing = sound
    }

    func setVolume(_ v: Float) { player?.volume = v }

    func stop() {
        player?.stop()
        player = nil
        vibrateTimer?.invalidate()
        vibrateTimer = nil
        if playing != nil {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        playing = nil
    }

    private func vibrateTick() {
        vibrateCount += 1
        guard vibrateCount < 30 else { return stop() }
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.stop() }
    }
}
```

- [ ] **Step 2: 音の一覧の画面を書く**

`ios/Shift/Views/Sidebar/AlarmSoundPicker.swift`:

```swift
import SwiftUI

/// アラームの音の一覧。行をタップで選んで、その音を最後まで試聴する(流れている行をもう一度タップで止める)。
/// 上に試聴の音量、下に「テストで鳴らす」。設定の画面と、アラームごとの画面で使う
struct AlarmSoundPicker: View {
    @Binding var selection: AlarmSound?
    /// true なら、いちばん上に「設定と同じ」(selection の nil)を出す(アラームごとの画面)
    let allowsSetting: Bool

    @AppStorage(AlarmSound.previewVolumeKey) private var volume = 0.3
    @State private var preview = AlarmSoundPreview()
    @State private var testMessage: String?

    /// いま選んでいる音で、実際に鳴る音
    private var resolved: AlarmSound { AlarmSound.resolve(selection) }

    var body: some View {
        Form {
            Section {
                HStack(spacing: 10) {
                    Image(systemName: "speaker.fill").foregroundStyle(.secondary)
                    Slider(value: $volume, in: 0...1)
                        .onChange(of: volume) { _, v in preview.setVolume(Float(v)) }
                    Image(systemName: "speaker.wave.3.fill").foregroundStyle(.secondary)
                }
            } footer: {
                Text("試聴の音量です。アラームはiPhoneの音量で鳴ります")
            }
            Section {
                if allowsSetting {
                    row(nil, title: "設定と同じ(\(AlarmSound.current().title))")
                }
                ForEach(AlarmSound.allCases) { s in
                    row(s, title: s.title)
                }
            } footer: {
                if resolved == .vibrate {
                    Text("iPhoneの設定で振動がオフになっていると、音も振動もなく鳴りません。「テストで鳴らす」で確かめてください")
                        .foregroundStyle(.red)
                        .font(.app(12, weight: .bold))
                }
            }
            if AlarmService.isSupported {
                Section {
                    Button("テストで鳴らす") {
                        preview.stop()
                        Task { await test() }
                    }
                } footer: {
                    if let testMessage { Text(testMessage) }
                }
            }
        }
        .navigationTitle("アラーム音")
        .navigationBarTitleDisplayMode(.inline)
        .onDisappear { preview.stop() }
    }

    private func row(_ sound: AlarmSound?, title: String) -> some View {
        let actual = AlarmSound.resolve(sound)
        let isPlaying = preview.playing == actual && selection == sound
        return Button {
            if isPlaying {
                preview.stop()
                return
            }
            selection = sound
            UISelectionFeedbackGenerator().selectionChanged()
            if actual != .system { preview.play(actual, volume: Float(volume)) } else { preview.stop() }
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).foregroundStyle(.primary)
                    if sound == .system {
                        Text("試聴できません").font(.app(12)).foregroundStyle(.secondary)
                    } else if sound == .vibrate {
                        Text("実際の震え方はiPhoneのアラームと同じです").font(.app(12)).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 0)
                if isPlaying {
                    Image(systemName: "stop.circle.fill").foregroundStyle(Theme.accent)
                        .accessibilityLabel("試聴を止める")
                }
                if selection == sound {
                    Image(systemName: "checkmark").font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.accent)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selection == sound ? .isSelected : [])
    }

    private func test() async {
        switch await AlarmService.shared.playTest(sound: resolved) {
        case .set:
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            testMessage = "10秒後に鳴ります。画面を消して待つと、本番と同じように鳴ります"
        case .denied: testMessage = "アラームの許可が必要です。設定アプリで、許可してください"
        case .unsupported: testMessage = "アラームは iOS 26 以降で使えます"
        default: testMessage = "テストのアラームをセットできませんでした"
        }
    }
}

/// 設定の「アラーム音」。アプリ全体の初期の音を選ぶ。変えたら「設定と同じ」のアラームを入れ直す
struct AlarmSoundSettingsView: View {
    @Environment(Store.self) private var store
    @AppStorage(AlarmSound.settingKey) private var soundId = AlarmSound.system.rawValue

    var body: some View {
        AlarmSoundPicker(selection: Binding(
            get: { AlarmSound(rawValue: soundId) ?? .system },
            set: { soundId = ($0 ?? .system).rawValue }),
                         allowsSetting: false)
            .onChange(of: soundId) { _, _ in
                Task { await AlarmService.shared.refresh(store: store) }
            }
    }
}
```

- [ ] **Step 3: 設定に「アラーム音」を足す**

`SettingsView.swift` の最初の `Section` の `NavigationLink("誕生日・記念日") { AnniversaryListView() }` の下に:

```swift
                    if AlarmService.isSupported {
                        NavigationLink("アラーム音") { AlarmSoundSettingsView() }
                    }
```

`SettingsView` が `Store` を environment で受け取れているかを確かめる(`grep -n "SettingsView()" ios/Shift/Views/RootView.swift` の呼び出し元が `.environment(store)` の内側か)。受け取れていなければ、`RootView` の `.sheet(isPresented: $showSettings) { SettingsView() }` を `SettingsView().environment(store)` にする。

- [ ] **Step 4: アラームごとの「音」の行を足す**

`AlarmEditSheet.swift`:
- `@State private var snooze: Int` の下に `@State private var sound: AlarmSound?` を足す
- `init(entry:)` の最後に `_sound = State(initialValue: entry.sound)`、`init(addingOn:)` の最後に `_sound = State(initialValue: nil)` を足す
- スヌーズの `Section {` の前に:

```swift
                Section {
                    NavigationLink {
                        AlarmSoundPicker(selection: $sound, allowsSetting: true)
                    } label: {
                        LabeledContent("音", value: sound?.title ?? "設定と同じ(\(AlarmSound.current().title))")
                    }
                }
```

- `save()` の `sound: nil` を 2 か所とも `sound: sound` にする

- [ ] **Step 5: コミット**

```bash
git add ios/Shift/Core/AlarmSoundPreview.swift ios/Shift/Views/Sidebar/AlarmSoundPicker.swift ios/Shift/Views/Sidebar/SettingsView.swift ios/Shift/Views/Sidebar/AlarmEditSheet.swift ios/Shift/Views/RootView.swift
git commit -m "feat: アラーム音の一覧(試聴・音量・テストで鳴らす)を、設定とアラームごとの画面に足す"
```

---

### Task 7: GitHub Actions でビルドとテストを確かめる

**Files:** なし(確認だけ)

- [ ] **Step 1: ユーザーに push してよいか確かめてから push する**

Run: `git push`
(`feat/ios-swiftui` への push で `ios-test` が動く。無料の GitHub Actions。Codemagic は動かない)

- [ ] **Step 2: 結果を見る**

Run: `gh run watch $(gh run list --workflow ios-test --limit 1 --json databaseId -q '.[0].databaseId') --exit-status`
Expected: 成功。`=== RESULT SUMMARY (exit 0) ===` で、`AlarmSoundTests`・`AlarmSoundStoreTests`・`AlarmMathTests` を含めて全部通る

- [ ] **Step 3: 失敗したら、ログ(`gh run view --log-failed`)を読んで原因を直し、コミットして、もう一度 push する。原因の分からないまま再実行しない**

---

### Task 8: TestFlight で実機確認(ほかの変更とまとめて 1 回)

**Files:** なし(確認だけ)

- [ ] **Step 1: ほかのまとまった変更(アラームの編集・追加、2 タップ目の設定、写真一覧、予定の終了時刻など)がそろっているか、ユーザーに確かめてから、`testflight-v<版>-<番号>` のタグで 1 回だけビルドする**
- [ ] **Step 2: 実機で確かめる(結果をユーザーと一緒に記録する)**
  - 10 個の音がそれぞれ鳴る(標準の音に置き換わっていない)
  - バイブだけで、音が出ずに振動が続く
  - 30 秒で止まるか、繰り返すか
  - マナーモードでも鳴る
  - 試聴: 最後まで流れる、止められる、音量シークバーが効く、マナーモードでも聞こえる
  - 設定の音を変えると、「設定と同じ」のアラームの音が変わり、個別のアラームは変わらない
  - テストで鳴らす: 10 秒後に鳴る、画面を消していると本番と同じに鳴る、アラームの一覧に残らない
  - 「消音モードで触覚を再生」をオフにしてマナーモードにすると、バイブだけが振動しない(注意の文が正しいか)
- [ ] **Step 3: 自前の音が鳴らない・30 秒で止まって困る、などがあれば、ログや様子を記録して、設計を見直す(すぐ再ビルドしない)**
