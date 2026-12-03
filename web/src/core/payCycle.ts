import { pad2 } from "./json";
import { Rules } from "./rules";
import { isDaily, type Workplace } from "./workplace";

function resolvedDay(day: number, year: number, month: number): number {
  const n = Rules.daysInMonth(year, month);
  return day === 0 ? n : Math.min(day, n);
}

/** month を delta か月ずらした (year, month) */
function shifted(year: number, month: number, delta: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (((idx % 12) + 12) % 12) + 1 };
}

/** 職場ごとの締め日・給料日の計算 */
export const PayCycle = {
  closeDate(year: number, month: number, closingDay: number): string {
    return `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(resolvedDay(closingDay, year, month))}`;
  },

  isPayday(ds: string, w: Workplace): boolean {
    const pd = w.paydayDay;
    if (pd === undefined || (isDaily(w) && !w.dailyPaidMonthly)) return false;
    const { year, month, day } = Rules.ymd(ds);
    return day === resolvedDay(pd, year, month);
  },

  period(ds: string, w: Workplace): { start: string; end: string } | null {
    if (!PayCycle.isPayday(ds, w)) return null;
    const { year, month } = Rules.ymd(ds);
    const c = shifted(year, month, -w.paydayMonthOffset);
    const p = shifted(c.year, c.month, -1);
    const end = PayCycle.closeDate(c.year, c.month, w.closingDay);
    const prevClose = PayCycle.closeDate(p.year, p.month, w.closingDay);
    return { start: Rules.addDays(prevClose, 1), end };
  },
};
