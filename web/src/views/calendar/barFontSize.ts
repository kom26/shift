import type { Defaults } from "../../platform/defaults";

/** 設定の「予定バーの文字サイズ」。標準からの増減(px)を週・月で別々に持つ(EventBar.swift の BarFontSize) */
export const BarFontSize = {
  monthKey: "monthBarFontDelta",
  weekKey: "weekBarFontDelta",
  /** タイトルの文字サイズの増減(週・月)。上の monthKey・weekKey は、時間の文字サイズ */
  monthTitleKey: "monthBarTitleDelta",
  weekTitleKey: "weekBarTitleDelta",
  range: [-2, 3] as const,
  /** バーの左右の余白(先頭の 5 と末尾の 3) */
  sidePadding: 8,
  /** 月表示のバーの太さ(px)。0 は標準(画面に合わせて自動) */
  thicknessKey: "monthBarThickness",
  thicknessMax: 26,
  /** 月表示で、入りきらない予定を、縦スクロールにするか(false は「+件数」) */
  scrollKey: "monthBarOverflowScroll",

  /** 文字がはみ出さない、いちばん細いバーの太さ(文字が大きいほど、太くなる) */
  minBar(font: number): number {
    return Math.ceil(font + 2);
  },

  /** 文字サイズを、タイトルと時間で分ける前は、1 つの値だった。分けたあとは、その値を、両方の最初の値にする(一度だけ) */
  migrate(defaults: Defaults): void {
    for (const [legacy, title] of [[BarFontSize.monthKey, BarFontSize.monthTitleKey], [BarFontSize.weekKey, BarFontSize.weekTitleKey]]) {
      if (defaults.get(title) !== undefined) continue;
      const v = defaults.get(legacy);
      defaults.set(title, typeof v === "number" ? v : 0);
    }
  },
};
