import { BreakRules, type BreakRule } from "./breakRules";
import { roundHalfAway } from "./json";
import { Rules } from "./rules";
import type { ShiftEvent } from "./shiftEvent";

/**
 * 職場の休憩ルールを変えたときに、すでにある予定の実労働時間を、新しいルールで計算し直す。
 * 変えるのは、休憩を手で直していない予定だけ(保存した休憩が、前のルールの休憩と同じ予定)。
 */
export type RecalcScope =
  /** これから作る予定だけ(すでにある予定は変えない) */
  | { kind: "none" }
  /** 開始日がこの日以降の予定(日付のない予定も入れる) */
  | { kind: "from"; day: string }
  /** すべての予定 */
  | { kind: "all" };

export interface RecalcPlan {
  /** 予定 ID → 書き込む実労働時間 */
  updates: Record<string, number>;
  /** 実労働時間が変わる予定の数 */
  changed: number;
  /** 休憩を手で直しているので、変えない予定の数(範囲の中の分) */
  manual: number;
}

export const BreakRecalc = {
  /** ルールの中身が同じか(行の ID は見ない) */
  sameRules(a: BreakRule[], b: BreakRule[]): boolean {
    return a.length === b.length && a.every((x, i) => x.hours === b[i].hours && x.comparison === b[i].comparison && x.minutes === b[i].minutes);
  },

  /** 拘束時間(分)。終日・時刻なしは null */
  span(ev: ShiftEvent): number | null {
    if (ev.allDay) return null;
    return Rules.spanMinutes(ev.startDate, ev.startTime, ev.endDate, ev.endTime);
  },

  hours(ev: ShiftEvent, breakMinutes: number): number | null {
    return Rules.workHoursOn(ev.startDate, ev.startTime, ev.endDate, ev.endTime, ev.allDay, breakMinutes);
  },

  /** 休憩を手で直していないか(実労働時間が保存されていない予定も、手で直していない) */
  untouched(ev: ShiftEvent, rules: BreakRule[]): boolean {
    if (ev.workHours === undefined) return true;
    const span = BreakRecalc.span(ev);
    if (span === null) return false;
    return roundHalfAway(span - ev.workHours * 60) === BreakRules.minutes(span, rules);
  },

  inScope(ev: ShiftEvent, scope: RecalcScope): boolean {
    switch (scope.kind) {
      case "none": return false;
      case "all": return true;
      case "from":
        if (!ev.placed || !ev.startDate) return true;
        return ev.startDate >= scope.day;
    }
  },

  plan(events: ShiftEvent[], workplaceId: string, old: BreakRule[], next: BreakRule[], scope: RecalcScope): RecalcPlan {
    const p: RecalcPlan = { updates: {}, changed: 0, manual: 0 };
    for (const ev of events) {
      if (ev.workplaceId !== workplaceId) continue;
      const span = BreakRecalc.span(ev);
      if (span === null) continue;
      const oldBreak = BreakRules.minutes(span, old);
      if (!BreakRecalc.untouched(ev, old)) {
        if (BreakRecalc.inScope(ev, scope)) p.manual += 1;
        continue;
      }
      if (BreakRecalc.inScope(ev, scope)) {
        const h = BreakRecalc.hours(ev, BreakRules.minutes(span, next));
        if (h === null) continue;
        const before = ev.workHours ?? BreakRecalc.hours(ev, oldBreak);
        if (h !== before) {
          p.updates[ev.id] = h;
          p.changed += 1;
        }
      } else if (ev.workHours === undefined) {
        // 実労働時間が保存されていない予定は、いつも今のルールで計算されるので、
        // 範囲の外の予定は前のルールの値を書き込んで、変わらないようにする
        const h = BreakRecalc.hours(ev, oldBreak);
        if (h !== null) p.updates[ev.id] = h;
      }
    }
    return p;
  },
};
