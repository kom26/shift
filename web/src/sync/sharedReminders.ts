import { decodeReminders, encodeReminder, type EventReminder } from "../core/eventReminder";
import type { SharedReminderRecord } from "../core/reminderUpcoming";
import type { Defaults } from "../platform/defaults";
import type { SharedEvent } from "./sharedEvent";

const key = "shared-event-reminders";

function decodeRecord(raw: unknown): SharedReminderRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : undefined);
  const eventId = s(o.eventId), calendarId = s(o.calendarId), startDate = s(o.startDate);
  if (eventId === undefined || calendarId === undefined || startDate === undefined) return null;
  if (typeof o.allDay !== "boolean" || typeof o.placed !== "boolean") return null;
  return {
    eventId, calendarId, startDate, title: s(o.title) ?? "", startTime: s(o.startTime), endTime: s(o.endTime),
    allDay: o.allDay, placed: o.placed, reminders: decodeReminders(o.reminders) ?? [],
  };
}

function encodeRecord(r: SharedReminderRecord): Record<string, unknown> {
  const out: Record<string, unknown> = { ...r, reminders: r.reminders.map(encodeReminder) };
  if (r.startTime === undefined) delete out.startTime;
  if (r.endTime === undefined) delete out.endTime;
  return out;
}

const same = (a: SharedReminderRecord, b: SharedReminderRecord) => JSON.stringify(encodeRecord(a)) === JSON.stringify(encodeRecord(b));

/**
 * 共有カレンダーの中の予定に付けた通知(SharedReminders)。ほかの参加者に見えないよう、この端末にだけ置く。
 * 予定の写しは、予定を保存したときと、共有カレンダーを開いて予定を読んだときに新しくする
 */
export const SharedReminders = {
  key,

  all(d: Defaults): Record<string, SharedReminderRecord> {
    const raw = d.get(key);
    if (!raw || typeof raw !== "object") return {};
    const out: Record<string, SharedReminderRecord> = {};
    for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
      const r = decodeRecord(v);
      if (r) out[id] = r;
    }
    return out;
  },

  write(list: Record<string, SharedReminderRecord>, d: Defaults): void {
    d.set(key, Object.fromEntries(Object.entries(list).map(([id, r]) => [id, encodeRecord(r)])));
  },

  reminders(eventId: string, d: Defaults): EventReminder[] {
    return SharedReminders.all(d)[eventId]?.reminders ?? [];
  },

  record(e: SharedEvent, calendarId: string, reminders: EventReminder[]): SharedReminderRecord {
    return {
      eventId: e.id, calendarId, title: e.title, startDate: e.startDate, startTime: e.startTime ?? undefined,
      endTime: e.endTime ?? undefined, allDay: e.allDay, placed: e.placed, reminders,
    };
  },

  /** 予定を保存したとき。通知がなければ記録を消す */
  save(e: SharedEvent, calendarId: string, reminders: EventReminder[], d: Defaults): void {
    const list = SharedReminders.all(d);
    if (reminders.length === 0) delete list[e.id];
    else list[e.id] = SharedReminders.record(e, calendarId, reminders);
    SharedReminders.write(list, d);
  },

  /** 予定を消したとき */
  remove(eventId: string, d: Defaults): void {
    const list = SharedReminders.all(d);
    if (!(eventId in list)) return;
    delete list[eventId];
    SharedReminders.write(list, d);
  },

  /**
   * 共有カレンダーの予定を読んだとき。写しを新しくし、もうない予定の通知は消す(読めた予定が 1 件もないときは、
   * 読み込みの途中かもしれないので消さない)。変わったら true
   */
  sync(calendarId: string, events: SharedEvent[], d: Defaults): boolean {
    const list = SharedReminders.all(d);
    const byId = new Map<string, SharedEvent>();
    for (const e of events) if (!byId.has(e.id)) byId.set(e.id, e);
    let changed = false;
    for (const [id, rec] of Object.entries(list)) {
      if (rec.calendarId !== calendarId) continue;
      const e = byId.get(id);
      if (e) {
        const fresh = SharedReminders.record(e, calendarId, rec.reminders);
        if (!same(fresh, rec)) {
          list[id] = fresh;
          changed = true;
        }
      } else if (events.length > 0) {
        delete list[id];
        changed = true;
      }
    }
    if (changed) SharedReminders.write(list, d);
    return changed;
  },
};
