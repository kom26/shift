/** 月表示とルート画面で共有する縦方向のレイアウト定数・計算(px。iOS の pt と同じ値) */
export const LayoutMath = {
  numH: 17,
  bottomPad: 0,
  barGap: 1,
  weekStripH: 16,
  /** 給料日・記念日のアイコンの大きさ(マスの横幅の1/4の枠に収める) */
  slotIconSize: 12,
  refBarH: 13,
  weekdayHeaderH: 24,
  monthStripH: 20,
  unplacedHeaderH: 24,
  minUnplacedBody: 92,
  /** 未配置エリアの本体(minUnplacedBody)の上端にある、件数と回収・並べ替えの行 */
  unplacedToolbarH: 26,

  /** available = ヘッダーより下 (カレンダー + 未配置エリア) の高さ */
  monthCalendarHeight(available: number, weeks: number): number {
    const L = LayoutMath;
    const perWeek = L.numH + 4 * (L.refBarH + L.barGap) + L.bottomPad + L.weekStripH + 1;
    const needed = L.weekdayHeaderH + weeks * perWeek + L.monthStripH;
    const cap = available - L.unplacedHeaderH - L.minUnplacedBody;
    return Math.min(needed, Math.max(cap, 0));
  },
};
