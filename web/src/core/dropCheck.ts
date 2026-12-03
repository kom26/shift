import { Rules } from "./rules";
import type { ShiftEvent } from "./shiftEvent";

/** ref の 0:00 からの絶対分 [s, e)。時刻つき・配置済み・終日でない予定のみ */
function interval(ev: ShiftEvent, ref: string): { s: number; e: number } | null {
  const sm = Rules.minutes(ev.startTime);
  if (!ev.placed || ev.allDay || !ev.startDate || sm === null) return null;
  const sd = ev.startDate;
  const endDate = ev.endDate ?? sd;
  let e = Rules.daysBetween(sd, endDate) * 1440 + (Rules.minutes(ev.endTime) ?? 1440);
  if (e <= sm && endDate === sd) e = 1440;
  const base = Rules.daysBetween(ref, sd) * 1440;
  return { s: base + sm, e: base + e };
}

/** ドラッグ中の配置先で、時間つきの他の予定と時間が重なるかの判定 */
export const DropCheck = {
  /** moved(移動後の姿)が、others のうち時刻つきの予定と実時間で重なれば true */
  overlaps(moved: ShiftEvent, others: ShiftEvent[]): boolean {
    const sd = moved.startDate;
    if (!sd) return false;
    const m = interval(moved, sd);
    if (!m) return false;
    for (const o of others) {
      if (o.id === moved.id) continue;
      const t = interval(o, sd);
      if (t && Math.max(m.s, t.s) < Math.min(m.e, t.e)) return true;
    }
    return false;
  },
};
