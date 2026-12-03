/**
 * 週表示の列に出す、時刻の印(開始・締切。iOS ではアラームも)の並べ方。
 * 近い印(前の印との差が 1 時間以内)は 1 つの組にして、通常の予定と同じように、列の幅を分け合う。
 * 同じ種類の印は 1 つにまとめて、数を「+n」で添える。なので、1 つの組は最大 3 分割
 */
/** 並びは、左から アラーム・開始・締切 */
export type MarkerKind = "bell" | "start" | "due";
const kindOrder: MarkerKind[] = ["bell", "start", "due"];

export interface MarkerItem {
  kind: MarkerKind;
  /** その日の 0 時からの分 */
  minutes: number;
  /** 開始・締切の色。アラームは null */
  color: string | null;
}

export interface MarkerSlot {
  kind: MarkerKind;
  minutes: number;
  color: string | null;
  /** 組の中で左から何番目か、組が何分割か */
  slot: number;
  count: number;
  /** まとめた、ほかの印の数(「+n」の n) */
  extra: number;
}

export const WeekMarkerLayout = {
  /** 近いとみなす差(分。この値ちょうどを含む) */
  nearMinutes: 60,

  layout(items: MarkerItem[]): MarkerSlot[] {
    const sorted = [...items].sort((a, b) => a.minutes - b.minutes || kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind));
    const groups: MarkerItem[][] = [];
    for (const item of sorted) {
      const g = groups[groups.length - 1];
      const last = g?.[g.length - 1];
      if (last && item.minutes - last.minutes <= WeekMarkerLayout.nearMinutes) g.push(item);
      else groups.push([item]);
    }
    const out: MarkerSlot[] = [];
    for (const group of groups) {
      const kinds = kindOrder.filter((k) => group.some((x) => x.kind === k));
      kinds.forEach((kind, i) => {
        const same = group.filter((x) => x.kind === kind);
        // いちばん早い 1 つを描いて、残りは「+n」に数える
        out.push({ kind, minutes: same[0].minutes, color: same[0].color, slot: i, count: kinds.length, extra: same.length - 1 });
      });
    }
    return out;
  },
};
