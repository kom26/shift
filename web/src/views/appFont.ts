import { usePref } from "../state/app";

/**
 * 予定バーのフォントの選択肢(AppFont.swift の BarFontChoice)。
 * iOS の端末に入っているフォント(ヒラギノ・游ゴシック)は Android に無いので、近いフォントで代える。
 * 丸ゴシック(標準)はアプリに入れてある。ほかは、選んだときだけ読み込む
 */
export type BarFontChoice = "zen" | "gothic" | "maru" | "mincho" | "yu";
export const barFontKey = "barFont";
export const barFontChoices: BarFontChoice[] = ["zen", "gothic", "maru", "mincho", "yu"];

export const barFontLabel: Record<BarFontChoice, string> = {
  zen: "丸ゴシック(標準)",
  gothic: "ゴシック",
  maru: "やわらかい丸ゴシック",
  mincho: "明朝",
  yu: "游ゴシック",
};

/** CSS の font-family */
export const barFontFamily: Record<BarFontChoice, string> = {
  zen: `"ZenMaruGothic", system-ui, sans-serif`,
  gothic: `"Noto Sans JP", "Noto Sans CJK JP", "Hiragino Sans", system-ui, sans-serif`,
  maru: `"Kosugi Maru", "Hiragino Maru Gothic ProN", "ZenMaruGothic", sans-serif`,
  mincho: `"Noto Serif JP", "Noto Serif CJK JP", "Hiragino Mincho ProN", serif`,
  yu: `"BIZ UDPGothic", "Yu Gothic", "YuGothic", system-ui, sans-serif`,
};

/** 読み込みが要るフォント(Google Fonts) */
const webFonts: Partial<Record<BarFontChoice, string>> = {
  gothic: "Noto+Sans+JP:wght@400;700",
  maru: "Kosugi+Maru",
  mincho: "Noto+Serif+JP:wght@400;700",
  yu: "BIZ+UDPGothic:wght@400;700",
};

const loaded = new Set<string>();

/** 選んだフォントを読み込む(初めて選んだときだけ) */
export function ensureBarFont(choice: BarFontChoice): void {
  const q = webFonts[choice];
  if (!q || loaded.has(q)) return;
  loaded.add(q);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${q}&display=swap`;
  document.head.appendChild(link);
}

export function parseBarFont(v: string): BarFontChoice {
  return (barFontChoices as string[]).includes(v) ? (v as BarFontChoice) : "zen";
}

/** いま選んでいるバーのフォント */
export function useBarFont(): { choice: BarFontChoice; family: string } {
  const [raw] = usePref<string>(barFontKey, "zen");
  const choice = parseBarFont(raw);
  ensureBarFont(choice);
  return { choice, family: barFontFamily[choice] };
}
