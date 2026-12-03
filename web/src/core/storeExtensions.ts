/**
 * iOS の extension Store(Anniversary.swift・TaskItem.swift・DaySummary.swift・SummaryCards.swift・MonthlyPay.swift)。
 * Store に足して使う。core/index.ts から一度だけ読み込む
 */
import { isAccountBirthday, newAnniversary, occurs, type Anniversary } from "./anniversary";
import { roundHalfAway } from "./json";
import { Money } from "./money";
import { Rules } from "./rules";
import type { ShiftEvent } from "./shiftEvent";
import { Store, type PaymentRow } from "./store";
import {
  hasDue, hasStart, isPlainTask, taskDueSource, taskLinkSource, taskRowDate, taskRowTime, taskStartSource,
  type TaskItem, type TaskKind, type TaskRow,
} from "./taskItem";

export type PayBasis = "work" | "payday";

export interface MonthlyPay {
  amount: number;
  label: string;
}

export interface DayEventRow {
  event: ShiftEvent;
  isAllDay: boolean;
  isContinuation: boolean;
}

export interface DaySummary {
  date: string;
  paydays: PaymentRow[];
  events: DayEventRow[];
}

export interface SummaryCardsData {
  weekStart: string;
  weekEnd: string;
  weekHours: number;
  prevWeekHours: number;
  monthHours: number;
  prevMonthHours: number;
  monthPay: number;
  prevMonthPay: number;
  weekLabel: string;
  monthLabel: string;
  payLabel: string;
}

export interface TaskLine {
  minutes: number;
  isStart: boolean;
  task: TaskItem;
}

type Holiday = (ds: string) => boolean;
const noHoliday: Holiday = () => false;

declare module "./store" {
  interface Store {
    // 記念日・誕生日
    saveAnniversary(a: Anniversary): void;
    deleteAnniversary(id: string): void;
    anniversariesOn(ds: string): Anniversary[];
    readonly myBirthday: Anniversary | undefined;
    setMyBirthday(name: string, year: number | undefined, month: number, day: number): void;
    clearMyBirthday(): void;
    // 開始・締切・タスク
    task(id: string): TaskItem | undefined;
    saveTask(t: TaskItem): void;
    deleteTask(id: string): void;
    moveTask(id: string, isStart: boolean, date: string): void;
    toggleTaskDone(id: string): void;
    taskMarkers(timelessOnly?: boolean, linked?: boolean): ShiftEvent[];
    taskMarkerEvent(taskId: string, isStart: boolean): ShiftEvent | null;
    taskLines(ds: string): TaskLine[];
    taskRowsOn(ds: string): TaskRow[];
    taskRowsOfKind(kind: TaskKind): TaskRow[];
    openTaskCount(kind: TaskKind): number;
    // 1 日のまとめ・集計
    daySummary(date: string, isHoliday?: Holiday): DaySummary;
    periodTotals(from: string, to: string, isHoliday?: Holiday): { hours: number; pay: number };
    summaryCards(p: { selectedDate: string | null; today: string; anchor: string; startMonday: boolean; payBasis?: PayBasis; isHoliday?: Holiday }): SummaryCardsData;
    monthlyPay(anchor: string, basis: PayBasis, isHoliday?: Holiday): MonthlyPay;
  }
}

const P = Store.prototype;

// MARK: 記念日・誕生日(Anniversary.swift)

P.saveAnniversary = function (this: Store, a: Anniversary) {
  const i = this.anniversaries.findIndex((x) => x.id === a.id);
  this.anniversaries = i >= 0 ? this.anniversaries.map((x, j) => (j === i ? a : x)) : [...this.anniversaries, a];
  this.persistAnniversaries();
};

P.deleteAnniversary = function (this: Store, id: string) {
  this.anniversaries = this.anniversaries.filter((a) => a.id !== id);
  this.persistAnniversaries();
};

P.anniversariesOn = function (this: Store, ds: string) {
  return this.anniversaries.filter((a) => occurs(a, ds));
};

Object.defineProperty(P, "myBirthday", {
  get(this: Store) {
    return this.anniversaries.find(isAccountBirthday);
  },
});

/** 自分の誕生日を、誕生日・記念日に入れる。すでにあれば、名前と日付だけ直す(アイコンと色は、そのまま) */
P.setMyBirthday = function (this: Store, name: string, year: number | undefined, month: number, day: number) {
  const a: Anniversary = { ...(this.myBirthday ?? newAnniversary()), isMine: true, kind: "birthday", monthly: false, month, day };
  const trimmed = name.trim();
  a.name = trimmed ? trimmed + "の誕生日" : "自分の誕生日";
  if (year === undefined) delete a.year;
  else a.year = year;
  this.saveAnniversary(a);
};

/** アカウント設定で、誕生日の登録をやめたとき */
P.clearMyBirthday = function (this: Store) {
  const a = this.myBirthday;
  if (a) this.deleteAnniversary(a.id);
};

// MARK: 開始・締切・タスク(TaskItem.swift)

P.task = function (this: Store, id: string) {
  return this.tasks.find((t) => t.id === id);
};

P.saveTask = function (this: Store, t: TaskItem) {
  const i = this.tasks.findIndex((x) => x.id === t.id);
  this.tasks = i >= 0 ? this.tasks.map((x, j) => (j === i ? t : x)) : [...this.tasks, t];
  this.persistTasks();
};

P.deleteTask = function (this: Store, id: string) {
  this.tasks = this.tasks.filter((t) => t.id !== id);
  this.persistTasks();
};

/** 開始か締切の、片方の日だけを動かす。開始が締切より後ろになるときは、もう片方も、同じ日まで動かす */
P.moveTask = function (this: Store, id: string, isStart: boolean, date: string) {
  const i = this.tasks.findIndex((t) => t.id === id);
  if (i < 0) return;
  const t = { ...this.tasks[i] };
  if (isStart) {
    t.startDate = date;
    if (t.dueDate !== undefined && t.dueDate < date) t.dueDate = date;
  } else {
    t.dueDate = date;
    if (t.startDate !== undefined && t.startDate > date) t.startDate = date;
  }
  this.tasks = this.tasks.map((x, j) => (j === i ? t : x));
  this.persistTasks();
};

P.toggleTaskDone = function (this: Store, id: string) {
  const i = this.tasks.findIndex((t) => t.id === id);
  if (i < 0) return;
  this.tasks = this.tasks.map((x, j) => (j === i ? { ...x, done: !x.done } : x));
  this.persistTasks();
};

function marker(t: TaskItem, date: string, time: string | undefined, isStart: boolean): ShiftEvent {
  const e: ShiftEvent = {
    id: `task:${t.id}:${isStart ? "start" : "due"}`, title: t.title, memo: "", color: t.color,
    startDate: date, endDate: date, placed: true, allDay: time === undefined,
    source: isStart ? taskStartSource : taskDueSource,
  };
  if (time !== undefined) e.startTime = time;
  return e;
}

/** カレンダーに出す開始・締切の印。チェックを付けたものは出さない */
P.taskMarkers = function (this: Store, timelessOnly = false, linked = false) {
  const list: ShiftEvent[] = [];
  for (const t of this.tasks) {
    if (t.done) continue;
    // 月表示: 開始と締切が別の日なら、1 本につなぐ(間は点線)
    if (linked && t.linkDots === true && t.startDate && t.dueDate && t.startDate < t.dueDate) {
      list.push({ id: `task:${t.id}:link`, title: t.title, memo: "", color: t.color, startDate: t.startDate, endDate: t.dueDate, placed: true, allDay: true, source: taskLinkSource });
      continue;
    }
    if (t.startDate && (!timelessOnly || t.startTime === undefined)) list.push(marker(t, t.startDate, t.startTime, true));
    if (t.dueDate && (!timelessOnly || t.dueTime === undefined)) list.push(marker(t, t.dueDate, t.dueTime, false));
  }
  const key = (e: ShiftEvent) => [e.startDate ?? "", e.startTime ?? ""] as const;
  return list
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const [ad, at] = key(a.e), [bd, bt] = key(b.e);
      if (ad !== bd) return ad < bd ? -1 : 1;
      if (at !== bt) return at < bt ? -1 : 1;
      return a.i - b.i;
    })
    .map((x) => x.e);
};

P.taskMarkerEvent = function (this: Store, taskId: string, isStart: boolean) {
  const t = this.task(taskId);
  if (!t) return null;
  const date = isStart ? t.startDate : t.dueDate;
  if (!date) return null;
  return marker(t, date, isStart ? t.startTime : t.dueTime, isStart);
};

function lineMinutes(time: string | undefined): number | null {
  if (!time) return null;
  const p = time.split(":").filter((x) => /^[+-]?\d+$/.test(x)).map(Number);
  if (p.length !== 2) return null;
  return Math.min(1439, p[0] * 60 + p[1]);
}

/** 週表示の線: その日の、時刻つきの開始・締切(分で、0〜1439) */
P.taskLines = function (this: Store, ds: string) {
  const list: TaskLine[] = [];
  for (const t of this.tasks) {
    if (t.done) continue;
    const s = t.startDate === ds ? lineMinutes(t.startTime) : null;
    if (s !== null) list.push({ minutes: s, isStart: true, task: t });
    const d = t.dueDate === ds ? lineMinutes(t.dueTime) : null;
    if (d !== null) list.push({ minutes: d, isStart: false, task: t });
  }
  return list.map((x, i) => ({ x, i })).sort((a, b) => a.x.minutes - b.x.minutes || a.i - b.i).map((v) => v.x);
};

/** その日の開始・締切の行(チェックを付けたものも、取消線つきで残す)。時刻のあるものを先に、時刻順 */
P.taskRowsOn = function (this: Store, ds: string) {
  const rows: TaskRow[] = [];
  for (const t of this.tasks) {
    if (t.startDate === ds) rows.push({ task: t, isStart: true });
    if (t.dueDate === ds) rows.push({ task: t, isStart: false });
  }
  return rows.map((r, i) => ({ r, i })).sort((a, b) => {
    const x = taskRowTime(a.r), y = taskRowTime(b.r);
    if (x !== undefined && y !== undefined) return x < y ? -1 : x > y ? 1 : a.i - b.i;
    if (x !== undefined) return -1;
    if (y !== undefined) return 1;
    return a.i - b.i;
  }).map((v) => v.r);
};

function byDate(a: TaskRow, b: TaskRow): number {
  const ad = taskRowDate(a) ?? "", bd = taskRowDate(b) ?? "";
  if (ad !== bd) return ad < bd ? -1 : 1;
  const at = taskRowTime(a) ?? "99:99", bt = taskRowTime(b) ?? "99:99";
  return at < bt ? -1 : at > bt ? 1 : 0;
}

/** 管理画面のタブごとの行。日付の昇順(同じ日は時刻順)でまとめる。タスクは、追加した順 */
P.taskRowsOfKind = function (this: Store, kind: TaskKind) {
  switch (kind) {
    case "plain": return this.tasks.filter(isPlainTask).map((t) => ({ task: t, isStart: null }));
    case "start": return this.tasks.filter(hasStart).map((t) => ({ task: t, isStart: true })).sort(byDate);
    case "due": return this.tasks.filter(hasDue).map((t) => ({ task: t, isStart: false })).sort(byDate);
  }
};

/** 管理画面のタブのバッジ(チェックを付けていない件数) */
P.openTaskCount = function (this: Store, kind: TaskKind) {
  return this.taskRowsOfKind(kind).filter((r) => !r.task.done).length;
};

// MARK: 1 日のまとめ(DaySummary.swift)

P.daySummary = function (this: Store, date: string, isHoliday: Holiday = noHoliday) {
  const allDay: DayEventRow[] = [];
  const timed: { top: number; row: DayEventRow }[] = [];
  for (const ev of [...this.events, ...this.overlayEvents]) {
    if (!ev.placed || !ev.startDate) continue;
    const sd = ev.startDate;
    const cont = sd !== date;
    if (ev.allDay) {
      if (Rules.dateInRange(date, sd, ev.endDate)) allDay.push({ event: ev, isAllDay: true, isContinuation: cont });
      continue;
    }
    const seg = Rules.timedSegment(ev, date);
    if (seg && (!cont || Rules.dateInRange(date, sd, ev.endDate))) {
      // 前の日から続く予定は、終了日までだけ出す(カレンダーのバーと同じ)
      timed.push({ top: seg.top, row: { event: ev, isAllDay: false, isContinuation: cont } });
    } else if (!cont && ev.startTime !== undefined) {
      // 24:00 以降の開始(営業日の25:00 など)は、時刻としては翌日に入るが、始まった日の予定としても出す
      const s = (Rules.minutes(ev.startTime) ?? 1440) / 1440;
      timed.push({ top: s, row: { event: ev, isAllDay: false, isContinuation: false } });
    }
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const allDaySorted = allDay.map((r, i) => ({ r, i })).sort((a, b) => cmp(a.r.event.title, b.r.event.title) || a.i - b.i).map((v) => v.r);
  const timedSorted = timed.map((t, i) => ({ t, i })).sort((a, b) => (a.t.top !== b.t.top ? a.t.top - b.t.top : cmp(a.t.row.event.title, b.t.row.event.title) || a.i - b.i)).map((v) => v.t.row);
  return { date, paydays: this.payments(date, isHoliday), events: [...allDaySorted, ...timedSorted] };
};

// MARK: 集計(SummaryCards.swift・MonthlyPay.swift)

/** 期間内の合計時間と見込み給料(職場フィルタは totals と同じ) */
P.periodTotals = function (this: Store, from: string, to: string, isHoliday: Holiday = noHoliday) {
  const list = this.totals(from, to, isHoliday);
  return { hours: list.reduce((s, t) => s + t.hours, 0), pay: list.reduce((s, t) => s + t.pay, 0) };
};

/** anchor の月の給与。work は勤務ベース、payday はその月に支払われる給与の合計 */
P.monthlyPay = function (this: Store, anchor: string, basis: PayBasis, isHoliday: Holiday = noHoliday) {
  const mb = Rules.monthBounds(anchor);
  if (basis === "work") {
    const t = this.periodTotals(mb.first, mb.last, isHoliday);
    const a = Rules.ymd(anchor);
    return { amount: t.pay, label: `${a.year}年${a.month}月勤務分` };
  }
  const rows: PaymentRow[] = [];
  for (let d = mb.first; d <= mb.last; d = Rules.addDays(d, 1)) {
    rows.push(...this.payments(d, isHoliday).filter((r) => this.checkedWorkplaces.size === 0 || this.checkedWorkplaces.has(r.workplace.id)));
  }
  if (!rows.length) return { amount: 0, label: "給料日なし" };
  const start = rows.map((r) => r.start).reduce((a, b) => (a < b ? a : b));
  const end = rows.map((r) => r.end).reduce((a, b) => (a > b ? a : b));
  const amount = rows.reduce((s, r) => s + r.amount, 0);
  const s = Rules.ymd(start), e = Rules.ymd(end);
  const label = s.year === e.year && s.month === e.month ? `${s.year}年${s.month}月勤務分` : `${s.month}/${s.day}〜${e.month}/${e.day}勤務分`;
  return { amount, label };
};

P.summaryCards = function (this: Store, p) {
  const isHoliday = p.isHoliday ?? noHoliday;
  const ws = Rules.weekStart(p.selectedDate ?? p.today, p.startMonday);
  const we = Rules.addDays(ws, 6);
  const pws = Rules.addDays(ws, -7);
  const pwe = Rules.addDays(ws, -1);
  const mb = Rules.monthBounds(p.anchor);
  const pmb = Rules.monthBounds(Rules.addMonths(p.anchor, -1));
  const w = this.periodTotals(ws, we, isHoliday);
  const pw = this.periodTotals(pws, pwe, isHoliday);
  const m = this.periodTotals(mb.first, mb.last, isHoliday);
  const pm = this.periodTotals(pmb.first, pmb.last, isHoliday);
  const mp = this.monthlyPay(p.anchor, p.payBasis ?? "work", isHoliday);
  const pmp = this.monthlyPay(Rules.addMonths(p.anchor, -1), p.payBasis ?? "work", isHoliday);
  const labels = Rules.weekdayLabels(false);
  const wsd = Rules.ymd(ws), wed = Rules.ymd(we), am = Rules.ymd(p.anchor);
  const endPart = wsd.month === wed.month ? `${wed.day}日` : `${wed.month}月${wed.day}日`;
  const weekLabel = `${wsd.month}月${wsd.day}日(${labels[Rules.weekday(ws)]})〜${endPart}(${labels[Rules.weekday(we)]})`;
  return {
    weekStart: ws, weekEnd: we, weekHours: w.hours, prevWeekHours: pw.hours,
    monthHours: m.hours, prevMonthHours: pm.hours, monthPay: mp.amount, prevMonthPay: pmp.amount,
    weekLabel, monthLabel: `${am.year}年${am.month}月`, payLabel: mp.label,
  };
};

export type Trend = "up" | "down" | "flat";

export const DeltaFormat = {
  hours(delta: number): { text: string; trend: Trend } {
    const r = roundHalfAway(delta * 10) / 10;
    if (Math.abs(r) === 0) return { text: "±0h", trend: "flat" };
    let n = Math.abs(r).toFixed(1);
    if (n.endsWith(".0")) n = n.slice(0, -2);
    return r > 0 ? { text: `+${n}h ↑`, trend: "up" } : { text: `-${n}h ↓`, trend: "down" };
  },

  yen(delta: number): { text: string; trend: Trend } {
    const r = roundHalfAway(delta);
    if (r === 0) return { text: "±¥0", trend: "flat" };
    return r > 0 ? { text: `+${Money.yen(Math.abs(r))} ↑`, trend: "up" } : { text: `-${Money.yen(Math.abs(r))} ↓`, trend: "down" };
  },
};
