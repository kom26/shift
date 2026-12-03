import { roundHalfAway } from "./json";

/** 予定の色は元の色を 30% の濃さで白地に塗って表示する。表示色と元の色の相互変換 */
export const ColorMath = {
  alpha: 0.3,

  channels(hex: string): number[] | null {
    const s = hex.replace(/^#+|#+$/g, "");
    if (s.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(s)) return null;
    const v = parseInt(s, 16);
    return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  },

  hex(c: number[]): string {
    return "#" + c.map((x) => roundHalfAway(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
  },

  /** 2 つの色が、各成分で tolerance 以内(色空間の変換のずれ)か */
  isClose(a: string, b: string, tolerance = 2): boolean {
    const x = ColorMath.channels(a), y = ColorMath.channels(b);
    if (!x || !y) return a === b;
    return x.every((v, i) => Math.abs(v - y[i]) <= tolerance);
  },

  /** 元の色を白地に薄塗りした見た目の色 */
  visible(base: string): string {
    const c = ColorMath.channels(base);
    if (!c) return base;
    return ColorMath.hex(c.map((v) => v * ColorMath.alpha + 255 * (1 - ColorMath.alpha)));
  },

  /** 見た目の色から元の色を求める(濃すぎて表せない成分は 0 に丸める) */
  baseFromVisible(v: string): string {
    const c = ColorMath.channels(v);
    if (!c) return v;
    return ColorMath.hex(c.map((x) => (x - 255 * (1 - ColorMath.alpha)) / ColorMath.alpha));
  },
};

