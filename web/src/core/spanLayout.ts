import type { ShiftEvent } from "./shiftEvent";

export interface BarSpan {
  event: ShiftEvent;
  col: number;
  span: number;
  isStart: boolean;
  isEnd: boolean;
}

export const SpanLayout = {
  /** 1週間分の予定を、重ならないバーの行に詰める(Web版 computeWeekSpans 相当) */
  rows(events: ShiftEvent[], weekCells: (string | null)[]): BarSpan[][] {
    const valid = weekCells.filter((c): c is string => c !== null);
    if (!valid.length) return [];
    const first = valid[0], last = valid[valid.length - 1];

    const spans: BarSpan[] = [];
    for (const ev of events) {
      if (!ev.placed || !ev.startDate) continue;
      const start = ev.startDate;
      const end = ev.endDate ?? start;
      if (start > last || end < first) continue;
      const cs = weekCells.findIndex((c) => c !== null && c >= start);
      if (cs < 0) continue;
      let ce = -1;
      for (let i = weekCells.length - 1; i >= 0; i--) {
        const c = weekCells[i];
        if (c !== null && c <= end) { ce = i; break; }
      }
      if (ce < 0) ce = 6;
      if (ce < cs) continue;
      spans.push({ event: ev, col: cs, span: ce - cs + 1, isStart: start >= first && start <= last, isEnd: end >= first && end <= last });
    }

    // 同じ列は入力順を保つ(sort は安定ではないため添字で比較する)
    const sorted = spans.map((s, i) => ({ s, i })).sort((a, b) => a.s.col - b.s.col || a.i - b.i).map((x) => x.s);

    const rows: BarSpan[][] = [];
    for (const s of sorted) {
      const free = rows.findIndex((row) => !row.some((o) => o.col < s.col + s.span && o.col + o.span > s.col));
      if (free >= 0) rows[free].push(s);
      else rows.push([s]);
    }
    return rows;
  },
};
