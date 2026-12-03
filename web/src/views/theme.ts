/**
 * 色の決まり(Theme.swift)。CSS 変数(base.css)で切り替わる色は var(--…) で使う。
 * 予定の色から作る色は、ライト・ダークで計算が違うので、scheme を受け取る
 */
export type Scheme = "light" | "dark";

export function hexToRgb(hex: string): [number, number, number] {
  let s = hex.replace(/^#+|#+$/g, "");
  if (s.length === 3) s = [...s].map((c) => c + c).join("");
  const v = parseInt(s, 16) || 0;
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
}

/** RGB(0〜255)→ HSB(0〜1)。UIColor.getHue と同じ */
function rgbToHsb([r, g, b]: [number, number, number]): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

function hsbToCss(h: number, s: number, b: number): string {
  const i = Math.floor(h * 6), f = h * 6 - i;
  const p = b * (1 - s), q = b * (1 - f * s), t = b * (1 - (1 - f) * s);
  const [r, g, bl] = [[b, t, p], [q, b, p], [p, b, t], [p, q, b], [t, p, b], [b, p, q]][((i % 6) + 6) % 6];
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(bl * 255)})`;
}

/** パステル塗りの上で読める文字色/線色(EventColor.text) */
export function eventText(hex: string, scheme: Scheme): string {
  const [h, s] = rgbToHsb(hexToRgb(hex));
  if (scheme === "dark") return hsbToCss(h, s * 0.6, 0.93);
  return hsbToCss(h, Math.min(1, s * 1.1 + 0.18), 0.52);
}

/** 予定バーの薄塗り(EventColor.fill)。下に標準の背景(var(--system-background))を敷いて使う */
export function eventFill(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${r} ${g} ${b} / var(--event-fill-alpha))`;
}

/** 薄塗りを標準の背景の上に重ねた、不透明な背景(CSS の background に入れる) */
export function eventBackground(hex: string): string {
  return `linear-gradient(${eventFill(hex)}, ${eventFill(hex)}), var(--system-background)`;
}

export function dayTypeColor(t: "normal" | "saturday" | "sunday" | "holiday"): string {
  switch (t) {
    case "normal": return "var(--secondary-label)";
    case "saturday": return "var(--saturday)";
    default: return "var(--sunday)";
  }
}
