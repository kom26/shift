/**
 * バーの時刻表示。数字を一番広い数字の幅の枠に入れて、どの時刻でも「00:00-00:00」と同じ横幅にそろえる(FixedWidthTime.swift)
 */
export const widest = "00:00-00:00";

const cache = new Map<string, number>();
let ctx: CanvasRenderingContext2D | null = null;

function measure(text: string, family: string, weight: number): number {
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return text.length * 0.55;
  ctx.font = `${weight} 100px ${family}`;
  return ctx.measureText(text).width / 100;
}

/** 1文字ぶんの枠の幅(文字サイズ 1px あたり)。数字はどれも同じ幅になる */
export function cell(ch: string, family: string, weight = 700): number {
  const isDigit = ch >= "0" && ch <= "9";
  const key = `${family}|${weight}|${isDigit ? "#" : ch}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const chars = isDigit ? [..."0123456789"] : [ch];
  const w = Math.max(...chars.map((c) => measure(c, family, weight)));
  cache.set(key, w);
  return w;
}

/** フォントの読み込みが終わったら、測り直す */
if (typeof document !== "undefined") document.fonts?.addEventListener?.("loadingdone", () => cache.clear());

export function textWidth(text: string, size: number, family: string, weight = 700): number {
  let w = 0;
  for (const ch of text) w += cell(ch, family, weight);
  return w * size;
}

/** 横幅 avail に「00:00-00:00」がちょうど収まる文字サイズ */
export function fitSize(avail: number, family: string, weight = 700): number {
  const perPoint = textWidth(widest, 1, family, weight);
  return perPoint > 0 ? avail / perPoint : 9;
}

/** 入り切らないときに末尾を削って「…」にした文字 */
export function fittedTime(text: string, size: number, family: string, maxWidth?: number, weight = 700): string {
  // 標準の文字サイズは「00:00-00:00」がちょうど収まる大きさなので、計算の誤差で溢れ扱いにならないよう 0.05 の余裕を見る
  if (maxWidth === undefined || textWidth(text, size, family, weight) <= maxWidth + 0.05) return text;
  const m = maxWidth + 0.05;
  let t = text;
  while (t && textWidth(t + "…", size, family, weight) > m) t = t.slice(0, -1);
  return t + "…";
}
