/**
 * 週ごとの必要な高さ(need)を満たしたまま、合計が avail になるように、低い週をそろえる高さ。
 * 必要な高さの合計が avail 以上なら、そろえない(0)(MonthView.levelingHeight)
 */
export function levelingHeight(need: number[], avail: number): number {
  if (!need.length || need.reduce((a, b) => a + b, 0) >= avail) return 0;
  let low = 0, high = avail;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (need.reduce((s, h) => s + Math.max(h, mid), 0) > avail) high = mid;
    else low = mid;
  }
  return low;
}
