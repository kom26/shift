"""generate.py が書き出す音のファイルを確かめる。python -m unittest で動かす"""
import os
import struct
import tempfile
import unittest
import wave

import generate

IDS = ["beep", "bell", "marimba", "bird", "rise", "strong", "buzzer", "latin", "ethnic", "taiko", "vibrate"]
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
            self.assertEqual(len(samples), generate.frames_of(i), i)

    def test_wav_format_and_length(self):
        for i in IDS:
            with wave.open(os.path.join(self.wav_dir, i + ".wav")) as w:
                self.assertEqual((w.getframerate(), w.getsampwidth(), w.getnchannels()), (22050, 2, 1), i)
                self.assertEqual(w.getnframes(), generate.frames_of(i), i)

    def test_vibrate_is_silent_and_others_are_loud(self):
        for i in IDS:
            samples = read_caf(os.path.join(self.caf_dir, i + ".caf"))[4]
            peak = max(abs(s) for s in samples)
            if i == "vibrate":
                self.assertEqual(peak, 0)
            else:
                self.assertGreater(peak, 20000, i)
                self.assertLessEqual(peak, 32767, i)

    def test_lengths(self):
        # メロディや流れのある音は 30 秒、くり返す音は 1 回りだけ
        for i in ["marimba", "rise", "ethnic"]:
            self.assertEqual(generate.frames_of(i), FRAMES, i)
        for i in ["beep", "bell", "bird", "strong", "buzzer", "latin", "taiko", "vibrate"]:
            self.assertLess(generate.frames_of(i), FRAMES // 3, i)

    def test_loop_has_no_jump_at_seam(self):
        # くり返したときのつなぎ目(最後のサンプル → 最初のサンプル)で、大きく飛ばない
        for i in ["beep", "bell", "strong", "buzzer", "latin", "taiko"]:
            samples = read_caf(os.path.join(self.caf_dir, i + ".caf"))[4]
            self.assertLess(abs(samples[0] - samples[-1]), 8000, i)

    def test_rise_gets_louder(self):
        samples = read_caf(os.path.join(self.caf_dir, "rise.caf"))[4]
        first = max(abs(s) for s in samples[:generate.SAMPLE_RATE * 3])
        last = max(abs(s) for s in samples[-generate.SAMPLE_RATE * 3:])
        self.assertLess(first * 3, last)


if __name__ == "__main__":
    unittest.main()
