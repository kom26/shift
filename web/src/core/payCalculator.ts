import { BreakRules } from "./breakRules";
import { roundHalfAway } from "./json";
import { Rules } from "./rules";
import type { ShiftEvent } from "./shiftEvent";
import { isDaily, resolvedWorkplace, type Workplace } from "./workplace";

export interface PayBreakdown {
  base: number;
  night: number;
  overtime: number;
  bonus: number;
  transport: number;
  total: number;
  netMinutes: number;
  nightMinutes: number;
  overtimeMinutes: number;
  /** 一律加給・調整給(手入力。total に含む) */
  adjustment: number;
  /** 曜日・祝日加給の対象になった分数(加給がない日は 0) */
  bonusMinutes: number;
}

export const payZero: PayBreakdown = {
  base: 0, night: 0, overtime: 0, bonus: 0, transport: 0, total: 0,
  netMinutes: 0, nightMinutes: 0, overtimeMinutes: 0, adjustment: 0, bonusMinutes: 0,
};

export function addPay(a: PayBreakdown, b: PayBreakdown): PayBreakdown {
  return {
    base: a.base + b.base, night: a.night + b.night, overtime: a.overtime + b.overtime,
    bonus: a.bonus + b.bonus, transport: a.transport + b.transport, total: a.total + b.total,
    netMinutes: a.netMinutes + b.netMinutes, nightMinutes: a.nightMinutes + b.nightMinutes,
    overtimeMinutes: a.overtimeMinutes + b.overtimeMinutes,
    adjustment: a.adjustment + b.adjustment, bonusMinutes: a.bonusMinutes + b.bonusMinutes,
  };
}

/** 深夜帯(開始日0:00からの分): [0,300) と、各日k>=0の [1440k+1320, 1440k+1740)(22:00-翌5:00)。
 *  二重計上しないよう、翌朝の窓は別に足さない */
function nightOverlap(s: number, span: number): number {
  const end = s + span;
  let n = Math.max(0, Math.min(end, 300) - Math.max(s, 0));
  for (let k = 0; 1440 * k + 1320 < end; k++) {
    const a = 1440 * k + 1320, b = 1440 * k + 1740;
    n += Math.max(0, Math.min(end, b) - Math.max(s, a));
  }
  return n;
}

export const PayCalculator = {
  /** 日付を含む拘束時間のうち、深夜帯と重なる分数 */
  nightMinutesOn(startDate: string | undefined, startTime: string | undefined, endDate: string | undefined, endTime: string | undefined): number {
    const s = Rules.minutes(startTime);
    const span = Rules.spanMinutes(startDate, startTime, endDate, endTime);
    if (s === null || span === null) return 0;
    return nightOverlap(s, span);
  },

  /** 開始・終了時刻(HH:mm)の拘束時間のうち、深夜帯(22:00-翌5:00)と重なる分数 */
  nightMinutes(startTime: string | undefined, endTime: string | undefined): number {
    const s = Rules.minutes(startTime);
    const span = Rules.totalMinutes(startTime, endTime);
    if (s === null || span === null) return 0;
    return nightOverlap(s, span);
  },

  pay(event: ShiftEvent, workplace: Workplace, isHoliday: boolean): PayBreakdown | null {
    const s = Rules.minutes(event.startTime);
    const span = Rules.spanMinutes(event.startDate, event.startTime, event.endDate, event.endTime);
    if (event.allDay || s === null || span === null) return null;

    // 日給の職場は、手入力の日給がそのまま給与(時給・深夜・交通費・加給は使わない)
    if (isDaily(workplace)) {
      const wage = event.dailyWage;
      if (wage === undefined || wage <= 0) return null;
      return { ...payZero, base: wage, total: wage, netMinutes: span };
    }

    // 時給・交通費・加給は、予定の開始日の時点の設定を使う(途中の昇給で過去が変わらないように)
    const w = resolvedWorkplace(workplace, event.startDate);

    const brk = event.workHours !== undefined
      ? Math.max(0, roundHalfAway(span - event.workHours * 60))
      : BreakRules.minutes(span, w.breakRules);
    const net = span - brk;
    if (net <= 0) return null;

    const n = nightOverlap(s, span);
    const d = span - n;

    const fromNight = event.breakInNight ?? w.breakFromNight;
    let nn: number;
    if (fromNight) {
      nn = n - Math.min(brk, n);
    } else {
      const takeD = Math.min(brk, d);
      nn = n - (brk - takeD);
    }

    const overtime = Math.max(0, net - 480);
    const wage = w.hourlyWage;
    let bonusRate: number;
    if (isHoliday) bonusRate = w.holidayBonus;
    else if (event.startDate && w.weekdayBonus.length === 7) bonusRate = w.weekdayBonus[Rules.weekday(event.startDate)];
    else bonusRate = 0;

    const base = (net / 60) * wage;
    const night = (nn / 60) * wage * 0.25;
    const ot = (overtime / 60) * wage * 0.25;
    const bonus = (net / 60) * bonusRate;
    const transport = w.transport * 2; // 片道 × 2(往復)
    const adjustment = event.adjustment ?? 0;
    return {
      base, night, overtime: ot, bonus, transport,
      total: base + night + ot + bonus + transport + adjustment,
      netMinutes: net, nightMinutes: nn, overtimeMinutes: overtime,
      adjustment, bonusMinutes: bonusRate > 0 ? net : 0,
    };
  },
};
