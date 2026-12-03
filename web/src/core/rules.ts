import { pad2, roundHalfAway } from "./json";
import type { ShiftEvent } from "./shiftEvent";

export type DayType = "normal" | "saturday" | "sunday" | "holiday";

/** 日付は "yyyy-MM-dd" 文字列で扱い、計算時だけ UTC の日付に変換する(夏時間や時差の影響を避けるため) */
const DAY = 86400000;

function fmt4(n: number): string {
  return String(n).padStart(4, "0");
}

/** Swift の split(separator: "-").compactMap { Int($0) } と同じ(空の部分と数でない部分は捨てる) */
function intParts(s: string): number[] {
  return s.split("-").filter((x) => /^[+]?\d+$/.test(x)).map(Number);
}

/** 空文字を無いことにする */
function ne(s: string | null | undefined): string | undefined {
  return s ? s : undefined;
}

export const Rules = {
  /** 開始時刻の上限(27:00)と終了時刻の上限(36:00)。分で表す */
  maxStartMinutes: 27 * 60,
  maxEndMinutes: 36 * 60,

  /** 手入力の時刻("0930" / "09:30")を "HH:mm" に正規化する。不正・上限超えなら null */
  parseTimeDigits(text: string, maxMinutes: number): string | null {
    const digits = [...text].filter((c) => c >= "0" && c <= "9").join("");
    if (digits.length !== 4) return null;
    const v = Number(digits);
    const h = Math.floor(v / 100), m = v % 100;
    if (m > 59 || h * 60 + m > maxMinutes) return null;
    return `${pad2(h)}:${pad2(m)}`;
  },

  /** ホイールの時の候補(0...maxHour) */
  hourOptions(maxHour: number): number[] {
    return Array.from({ length: maxHour + 1 }, (_, i) => i);
  },

  /** ホイールの分の候補(0,5,...,55) */
  minuteOptions: Array.from({ length: 12 }, (_, i) => i * 5),

  // MARK: 日付

  ymd(s: string): { year: number; month: number; day: number } {
    const p = intParts(s);
    return p.length === 3 ? { year: p[0], month: p[1], day: p[2] } : { year: 1970, month: 1, day: 1 };
  },

  /** 不正なら null。月や日のはみ出しは、Swift の Calendar と同じく繰り上げる */
  parse(s: string): number | null {
    const p = intParts(s);
    if (p.length !== 3) return null;
    const d = new Date(0);
    d.setUTCFullYear(p[0], p[1] - 1, p[2]);
    return d.getTime();
  },

  format(t: number): string {
    const d = new Date(t);
    return `${fmt4(d.getUTCFullYear())}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  },

  /** 端末の時刻での今日 */
  today(now: Date = new Date()): string {
    return `${fmt4(now.getFullYear())}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  },

  /** 0 = 日曜 … 6 = 土曜(JSの getDay() と同じ) */
  weekday(s: string): number {
    const t = Rules.parse(s);
    return t === null ? 0 : new Date(t).getUTCDay();
  },

  addDays(s: string, n: number): string {
    const t = Rules.parse(s);
    return t === null ? s : Rules.format(t + n * DAY);
  },

  /** 月を足す。日がはみ出すときは、その月の最後の日にする(Swift の Calendar と同じ) */
  addMonths(s: string, n: number): string {
    const t = Rules.parse(s);
    if (t === null) return s;
    const d = new Date(t);
    const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + n;
    const y = Math.floor(total / 12), m = total - y * 12;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Rules.format(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
  },

  weekStart(s: string, startMonday: boolean): string {
    const day = Rules.weekday(s);
    const offset = startMonday ? (day === 0 ? -6 : 1 - day) : -day;
    return Rules.addDays(s, offset);
  },

  daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  },

  monthWeeks(year: number, month: number, startMonday: boolean): (string | null)[][] {
    const first = `${fmt4(year)}-${pad2(month)}-01`;
    const w = Rules.weekday(first);
    const offset = startMonday ? (w + 6) % 7 : w;
    const days = Rules.daysInMonth(year, month);
    const cells: (string | null)[] = Array(offset).fill(null);
    for (let d = 1; d <= days; d++) cells.push(`${fmt4(year)}-${pad2(month)}-${pad2(d)}`);
    while (cells.length % 7 !== 0) cells.push(null);
    const rows: (string | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  },

  /** 隣接月の日付も含む月グリッド(各週7日)。行数は monthWeeks と同じ */
  monthGrid(year: number, month: number, startMonday: boolean): string[][] {
    const first = `${fmt4(year)}-${pad2(month)}-01`;
    const start = Rules.weekStart(first, startMonday);
    const rows = Rules.monthWeeks(year, month, startMonday).length;
    return Array.from({ length: rows }, (_, r) => Array.from({ length: 7 }, (_, c) => Rules.addDays(start, r * 7 + c)));
  },

  isSameMonth(ds: string, anchor: string): boolean {
    const a = Rules.ymd(ds), b = Rules.ymd(anchor);
    return a.year === b.year && a.month === b.month;
  },

  monthBounds(s: string): { first: string; last: string } {
    const { year, month } = Rules.ymd(s);
    const first = `${fmt4(year)}-${pad2(month)}-01`;
    return { first, last: `${fmt4(year)}-${pad2(month)}-${pad2(Rules.daysInMonth(year, month))}` };
  },

  weekdayLabels(startMonday: boolean): string[] {
    const sun = ["日", "月", "火", "水", "木", "金", "土"];
    return startMonday ? [...sun.slice(1), sun[0]] : sun;
  },

  dateInRange(ds: string, start: string, end?: string | null): boolean {
    return ds >= start && ds <= (end ?? start);
  },

  daysBetween(a: string, b: string): number {
    const da = Rules.parse(a), db = Rules.parse(b);
    if (da === null || db === null) return 0;
    return Math.round((db - da) / DAY);
  },

  /** 開始時刻の昇順(終日・時刻なしは末尾)、同時刻は勤務時間の短い順、同値は元の順(Web版 sortUnplaced 相当) */
  sortUnplaced(evs: ShiftEvent[]): ShiftEvent[] {
    const key = (e: ShiftEvent) => (e.allDay ? "99:99" : e.startTime ?? "99:99");
    const hours = (e: ShiftEvent) => effectiveHours(e) ?? 999;
    return evs
      .map((e, i) => ({ e, i }))
      .sort((a, b) => {
        const ka = key(a.e), kb = key(b.e);
        if (ka !== kb) return ka < kb ? -1 : 1;
        const ha = hours(a.e), hb = hours(b.e);
        if (ha !== hb) return ha - hb;
        return a.i - b.i;
      })
      .map((x) => x.e);
  },

  dayType(ds: string, isHoliday: boolean): DayType {
    if (isHoliday) return "holiday";
    switch (Rules.weekday(ds)) {
      case 0: return "sunday";
      case 6: return "saturday";
      default: return "normal";
    }
  },

  // MARK: 時間

  resolveEndDate(start: string | null | undefined, end: string | null | undefined, allDay: boolean,
                 startTime: string | null | undefined, endTime: string | null | undefined): string | undefined {
    const sd = ne(start);
    if (!sd) return end ?? undefined;
    const ed = ne(end);
    const st = ne(startTime), et = ne(endTime);
    if (allDay || !st || !et) return ed ?? sd;
    const sm = Rules.minutes(st) ?? 0, em = Rules.minutes(et) ?? 0;
    const base = ed !== undefined && ed >= sd ? ed : sd;
    // 同日で終了が開始と同じなら翌日。それ以外は日付込みで終了が開始より前になる分だけ進める
    if (base === sd && em === sm) return Rules.addDays(sd, 1);
    return Rules.normalizedEndDate(sd, st, base, et);
  },

  /** 終了時刻に24時間を足した表記("02:00" → "26:00")。24:00以上・36:00超・不正は null */
  extendedEndText(endTime: string): string | null {
    const m = Rules.minutes(endTime);
    if (m === null || m < 0 || m >= 1440) return null;
    const ext = m + 1440;
    if (ext > Rules.maxEndMinutes) return null;
    return `${pad2(Math.floor(ext / 60))}:${pad2(ext % 60)}`;
  },

  /** 終了が開始より前なら、終了日を必要な日数(通常1日)だけ進める。それ以外・不正入力は endDate のまま */
  normalizedEndDate(startDate: string, startTime: string, endDate: string, endTime: string): string {
    const sm = Rules.minutes(startTime), em = Rules.minutes(endTime);
    if (Rules.parse(startDate) === null || Rules.parse(endDate) === null || sm === null || em === null) return endDate;
    const endAbs = Rules.daysBetween(startDate, endDate) * 1440 + em;
    if (endAbs >= sm) return endDate;
    const n = Math.trunc((sm - endAbs + 1439) / 1440);
    return Rules.addDays(endDate, n);
  },

  /** 終了が開始より厳密に前なら true(絶対分 = 日差*1440 + 時刻分で比較)。不正入力は false */
  isEndBeforeStart(startDate: string, startTime: string, endDate: string, endTime: string): boolean {
    const sm = Rules.minutes(startTime), em = Rules.minutes(endTime);
    if (Rules.parse(startDate) === null || Rules.parse(endDate) === null || sm === null || em === null) return false;
    return Rules.daysBetween(startDate, endDate) * 1440 + em < sm;
  },

  minutes(t: string | null | undefined): number | null {
    if (!t) return null;
    const p = t.split(":").filter((x) => /^[+-]?\d+$/.test(x)).map(Number);
    if (p.length !== 2) return null;
    return p[0] * 60 + p[1];
  },

  totalMinutes(start: string | null | undefined, end: string | null | undefined): number | null {
    const s = Rules.minutes(start), e = Rules.minutes(end);
    if (s === null || e === null) return null;
    let m = e - s;
    if (m <= 0) m += 1440;
    return m;
  },

  /** 日付差を含む拘束時間(分)。日付が不正・欠落なら時刻のみの totalMinutes。終了日なしは開始日扱い。
   *  結果が0以下なら従来どおり24時間を1回足す */
  spanMinutes(startDate: string | null | undefined, startTime: string | null | undefined,
              endDate: string | null | undefined, endTime: string | null | undefined): number | null {
    const sm = Rules.minutes(startTime), em = Rules.minutes(endTime);
    if (sm === null || em === null) return null;
    const sd = ne(startDate);
    if (!sd || Rules.parse(sd) === null) return Rules.totalMinutes(startTime, endTime);
    const ed = ne(endDate) ?? sd;
    if (Rules.parse(ed) === null) return Rules.totalMinutes(startTime, endTime);
    let span = Rules.daysBetween(sd, ed) * 1440 + (em - sm);
    if (span <= 0) span += 1440;
    return span;
  },

  /** 労働基準法34条: 実労働が6時間超で45分、8時間超で60分。
   *  引数は拘束時間(休憩込み)なので、45分休んでも実労働が8時間を超える8時間45分超から60分にする */
  defaultBreak(total: number): number {
    return total > 525 ? 60 : total > 360 ? 45 : 0;
  },

  workHours(start: string | null | undefined, end: string | null | undefined, allDay: boolean, breakMinutes?: number | null): number | null {
    const total = Rules.totalMinutes(start, end);
    if (allDay || total === null) return null;
    const brk = breakMinutes ?? Rules.defaultBreak(total);
    return roundHalfAway(((total - brk) / 60) * 100) / 100;
  },

  workHoursOn(startDate: string | null | undefined, startTime: string | null | undefined, endDate: string | null | undefined,
              endTime: string | null | undefined, allDay: boolean, breakMinutes?: number | null): number | null {
    if (allDay) return null;
    const total = Rules.spanMinutes(startDate, startTime, endDate, endTime);
    if (total === null) return null;
    const brk = breakMinutes ?? Rules.defaultBreak(total);
    return roundHalfAway(((total - brk) / 60) * 100) / 100;
  },

  /** 保存済みの workHours から、既定値と異なる休憩分を逆算する */
  breakOverride(ev: ShiftEvent): number | null {
    const wh = ev.workHours;
    if (wh === undefined || wh === null || ev.allDay) return null;
    const total = Rules.spanMinutes(ev.startDate, ev.startTime, ev.endDate, ev.endTime);
    if (total === null) return null;
    const brk = roundHalfAway(total - wh * 60);
    return brk !== Rules.defaultBreak(total) ? brk : null;
  },

  formatHours(h: number | null | undefined): string {
    if (h === null || h === undefined || Number.isNaN(h)) return "-";
    const hh = Math.floor(h);
    const mm = roundHalfAway((h - hh) * 60);
    return mm > 0 ? `${hh}h${mm}m` : `${hh}h`;
  },

  timeLabel(ev: ShiftEvent): string {
    if (ev.allDay) return "終日";
    if (ev.startTime && ev.endTime) return `${ev.startTime}-${ev.endTime}`;
    if (ev.startTime) return `${ev.startTime}-`;
    return "";
  },

  /** 週ビューの1日分の縦位置(0...1)。開始日の0:00からの分で [s, e) を求め、表示日の範囲と交差させる */
  timedSegment(ev: ShiftEvent, ds: string): { top: number; height: number } | null {
    const start = ev.startDate;
    if (ev.allDay || !start) return null;
    const k = Rules.daysBetween(start, ds);
    if (k < 0) return null;
    const endDate = ev.endDate ?? start;
    const s = Rules.minutes(ev.startTime) ?? 0;
    let e = Rules.daysBetween(start, endDate) * 1440 + (Rules.minutes(ev.endTime) ?? 1440);
    if (e <= s && endDate === start) e = 1440;
    const lo = 1440 * k, hi = 1440 * (k + 1);
    const from = Math.max(s, lo), to = Math.min(e, hi);
    if (to <= from) return null;
    const top = (from - lo) / 1440;
    const height = Math.min(Math.max(30, to - from), 1440 - (from - lo));
    return { top, height: height / 1440 };
  },
};

/** 保存した時間があればそれ、なければ時刻から求めた時間 */
export function effectiveHours(e: ShiftEvent): number | null {
  return e.workHours ?? Rules.workHoursOn(e.startDate, e.startTime, e.endDate, e.endTime, e.allDay);
}
