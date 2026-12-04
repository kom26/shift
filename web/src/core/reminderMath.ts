import { newReminder, type EventReminder, type ReminderAnchor } from "./eventReminder";
import { Rules } from "./rules";
import type { ShiftEvent } from "./shiftEvent";
import { hasDue, hasStart, type TaskItem } from "./taskItem";

/** 通知の基準(予定の開始、開始・締切の開始か締切)。minutes が null は時刻なし(終日・時刻のない開始締切) */
export interface ReminderBase {
  date: string;
  minutes: number | null;
}

/** 通知を付ける相手。編集中の下書きからも作る(ReminderTarget) */
export type ReminderTarget = { kind: "event"; event: ShiftEvent } | { kind: "task"; task: TaskItem };

export const eventTarget = (event: ShiftEvent): ReminderTarget => ({ kind: "event", event });
export const taskTarget = (task: TaskItem): ReminderTarget => ({ kind: "task", task });

/** その日の 0 時から minutes 分たった時刻(端末の時刻。マイナスや 24 時以降は前後の日へ繰る)。日付が不正なら null */
export function dateOn(ds: string, minutes: number): Date | null {
  if (Rules.parse(ds) === null) return null;
  const p = Rules.ymd(ds);
  return new Date(p.year, p.month - 1, p.day, 0, minutes);
}

export const ReminderTargets = {
  isTask: (t: ReminderTarget) => t.kind === "task",

  /** 通知を付けられるか(予定は日付があるとき、開始・締切は開始か締切があるとき) */
  canHaveReminders(t: ReminderTarget): boolean {
    if (t.kind === "event") return t.event.placed && t.event.startDate !== undefined;
    return hasStart(t.task) || hasDue(t.task);
  },

  /** 選べる基準(開始・締切の両方があるときだけ 2 つ。予定は空) */
  anchors(t: ReminderTarget): ReminderAnchor[] {
    if (t.kind !== "task") return [];
    return [...(hasStart(t.task) ? ["start" as const] : []), ...(hasDue(t.task) ? ["due" as const] : [])];
  },

  /** 基準を決める。開始・締切で、選んだ側がないときは、締切 → 開始の順。予定は undefined */
  resolvedAnchor(t: ReminderTarget, a: ReminderAnchor | undefined): ReminderAnchor | undefined {
    if (t.kind !== "task") return undefined;
    if (a && (a === "due" ? hasDue(t.task) : hasStart(t.task))) return a;
    return hasDue(t.task) ? "due" : hasStart(t.task) ? "start" : undefined;
  },

  base(t: ReminderTarget, a: ReminderAnchor | undefined): ReminderBase | null {
    if (t.kind === "event") {
      const e = t.event;
      if (!e.placed || !e.startDate) return null;
      return { date: e.startDate, minutes: e.allDay ? null : Rules.minutes(e.startTime) };
    }
    const task = t.task;
    switch (ReminderTargets.resolvedAnchor(t, a)) {
      case "start": return task.startDate ? { date: task.startDate, minutes: Rules.minutes(task.startTime) } : null;
      case "due": return task.dueDate ? { date: task.dueDate, minutes: Rules.minutes(task.dueTime) } : null;
      default: return null;
    }
  },

  /** その基準に時刻があるか(ないときは「時刻指定」だけ) */
  hasTime: (t: ReminderTarget, a: ReminderAnchor | undefined) => (ReminderTargets.base(t, a)?.minutes ?? null) !== null,

  /** 届く日時。届かないもの(完了した開始・締切、時刻のない基準の予定前)は null */
  fireDate(t: ReminderTarget, r: EventReminder): Date | null {
    if (t.kind === "task" && t.task.done) return null;
    const b = ReminderTargets.base(t, r.anchor);
    return b ? ReminderMath.fireDate(r, b) : null;
  },

  /** 基準の呼び名(「予定」「開始」「締切」) */
  baseWord(t: ReminderTarget, a: ReminderAnchor | undefined): string {
    const r = ReminderTargets.resolvedAnchor(t, a);
    return r === "start" ? "開始" : r === "due" ? "締切" : "予定";
  },

  /** 新しく付けるときの初期値。時刻のある基準は 1 時間前、時刻のない基準は前日 21:00 */
  defaultReminder(t: ReminderTarget): EventReminder {
    const a = ReminderTargets.resolvedAnchor(t, undefined);
    if (ReminderTargets.hasTime(t, a)) return newReminder({ kind: "notice", timing: "before", minutes: 60, anchor: a });
    return newReminder({ kind: "notice", timing: "clock", minutes: 21 * 60, daysBefore: 1, anchor: a });
  },

  /** 行に出す名前(「1時間前」「前日 21:00」。開始・締切は「締切の1時間前」) */
  label(t: ReminderTarget, r: EventReminder): string {
    return ReminderMath.label(r, t.kind === "task" ? ReminderTargets.baseWord(t, r.anchor) : undefined);
  },
};

export const ReminderMath = {
  fireDate(r: EventReminder, base: ReminderBase): Date | null {
    if (r.timing === "before") {
      if (base.minutes === null) return null;
      return dateOn(base.date, base.minutes - r.minutes);
    }
    return dateOn(Rules.addDays(base.date, -r.daysBefore), r.minutes);
  },

  /** 「1時間30分」「15分」「2時間」 */
  durationText(minutes: number): string {
    const h = Math.floor(minutes / 60), m = minutes % 60;
    if (h === 0) return `${m}分`;
    return m === 0 ? `${h}時間` : `${h}時間${m}分`;
  },

  dayName(daysBefore: number): string {
    return daysBefore === 0 ? "当日" : daysBefore === 1 ? "前日" : `${daysBefore}日前`;
  },

  /** 行に出す名前。baseWord は開始・締切のときの「開始」「締切」 */
  label(r: EventReminder, baseWord?: string): string {
    const prefix = baseWord ? baseWord + "の" : "";
    if (r.timing === "before") {
      if (r.minutes === 0) return (baseWord ?? "予定") + "の時刻";
      if (r.minutes === 1440) return prefix + "1日前";
      return prefix + ReminderMath.durationText(r.minutes) + "前";
    }
    return `${prefix}${ReminderMath.dayName(r.daysBefore)} ${Math.floor(r.minutes / 60)}:${String(r.minutes % 60).padStart(2, "0")}`;
  },
};
