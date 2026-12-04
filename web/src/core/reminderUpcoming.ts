import type { EventReminder, ReminderKind } from "./eventReminder";
import { eventTarget, ReminderTargets, taskTarget } from "./reminderMath";
import { ReminderText, type ReminderContent } from "./reminderText";
import type { ShiftEvent } from "./shiftEvent";
import type { TaskItem } from "./taskItem";

/** 共有カレンダーの中の予定に付けた通知 1 件ぶん。届く時刻を決めるため、予定の写し(名前・日付・時刻)も持つ(SharedReminderRecord) */
export interface SharedReminderRecord {
  eventId: string;
  calendarId: string;
  title: string;
  startDate: string;
  startTime?: string;
  endTime?: string;
  allDay: boolean;
  placed: boolean;
  reminders: EventReminder[];
}

/** 届く時刻と文言を決めるための、見かけの予定 */
export function recordEvent(r: SharedReminderRecord): ShiftEvent {
  return {
    id: r.eventId, title: r.title, memo: "", color: "", placed: r.placed, allDay: r.allDay,
    startDate: r.placed ? r.startDate : undefined, endDate: r.placed ? r.startDate : undefined,
    startTime: r.startTime, endTime: r.endTime,
  };
}

/** これから届く 1 件 */
export interface Upcoming {
  reminder: EventReminder;
  fire: Date;
  content: ReminderContent;
  /** アラームが鳴ったときの名前 */
  alarmTitle: string;
}

/** これから届く通知(近い順)。過ぎたもの・届かないものは入れない(ReminderService.upcoming) */
export function upcomingReminders(events: ShiftEvent[], tasks: TaskItem[], shared: SharedReminderRecord[], now: Date): Upcoming[] {
  const out: Upcoming[] = [];
  const add = (e: ShiftEvent, list: EventReminder[]) => {
    const target = eventTarget(e);
    for (const r of list) {
      const f = ReminderTargets.fireDate(target, r);
      if (!f || f <= now) continue;
      out.push({ reminder: r, fire: f, content: ReminderText.event(r, e), alarmTitle: ReminderText.alarmTitle(e) });
    }
  };
  for (const e of events) add(e, e.reminders ?? []);
  for (const s of shared) add(recordEvent(s), s.reminders);
  for (const t of tasks) {
    const target = taskTarget(t);
    for (const r of t.reminders ?? []) {
      const f = ReminderTargets.fireDate(target, r);
      if (!f || f <= now) continue;
      out.push({ reminder: r, fire: f, content: ReminderText.task(r, t), alarmTitle: ReminderText.taskAlarmTitle(r, t) });
    }
  }
  // 同じ時刻なら、入れた順のまま(Swift の sorted と同じく、安定な並べ替え)
  return out.sort((a, b) => a.fire.getTime() - b.fire.getTime());
}

/** 近いものから、種類ごとに上限まで */
export function pickReminders(list: Upcoming[], kind: ReminderKind, limit: number): Upcoming[] {
  return list.filter((u) => u.reminder.kind === kind).slice(0, limit);
}
