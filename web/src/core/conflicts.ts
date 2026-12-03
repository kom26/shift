import { Rules } from "./rules";
import type { ShiftEvent } from "./shiftEvent";

/** 時間が重なっている予定のある日を求める */
export const Conflicts = {
  /** 時刻つき・配置済みの予定同士が実時間で重なる、または間が minGapMinutes 分未満の日(yyyy-MM-dd)の集合。終日・未配置は無視する */
  days(events: ShiftEvent[], minGapMinutes = 0): Set<string> {
    let reference: string | undefined;
    const items: { s: number; e: number }[] = [];
    for (const ev of events) {
      const sm = Rules.minutes(ev.startTime);
      if (!ev.placed || ev.allDay || !ev.startDate || sm === null) continue;
      const sd = ev.startDate;
      const ref = reference ?? sd;
      reference = ref;
      const base = Rules.daysBetween(ref, sd) * 1440;
      const endDate = ev.endDate ?? sd;
      let e = Rules.daysBetween(sd, endDate) * 1440 + (Rules.minutes(ev.endTime) ?? 1440);
      if (e <= sm && endDate === sd) e = 1440;
      items.push({ s: base + sm, e: base + e });
    }
    const result = new Set<string>();
    if (reference === undefined || items.length <= 1) return result;
    const ref = reference;
    items.sort((a, b) => (a.s !== b.s ? a.s - b.s : a.e - b.e));
    for (let i = 0; i < items.length; i++) {
      let j = i + 1;
      while (j < items.length && items[j].s < items[i].e + minGapMinutes) {
        const lo = Math.max(items[i].s, items[j].s);
        const hi = Math.min(items[i].e, items[j].e);
        const gap = items[j].s - items[i].e;
        if (gap >= 0) {
          if (gap < minGapMinutes) {
            for (let d = Math.floor(items[i].e / 1440); d <= Math.floor(items[j].s / 1440); d++) result.add(Rules.addDays(ref, d));
          }
        } else if (lo < hi) {
          // 負の値にも対応するため切り下げ除算を使う
          const first = Math.floor(lo / 1440);
          const last = Math.ceil(hi / 1440) - 1;
          for (let d = first; d <= last; d++) result.add(Rules.addDays(ref, d));
        }
        j++;
      }
    }
    return result;
  },
};
