import type { EventReminder } from "./eventReminder";
import { ReminderMath, ReminderTargets, taskTarget } from "./reminderMath";
import { Rules } from "./rules";
import type { ShiftEvent } from "./shiftEvent";
import type { TaskItem } from "./taskItem";

/** 届く通知の文言 */
export interface ReminderContent {
  title: string;
  body: string;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** 通知の文言と、アラームが鳴ったときの名前(設計書の表のとおり。ReminderText.swift) */
export const ReminderText = {
  md(ds: string): string {
    const p = Rules.ymd(ds);
    return `${p.month}/${p.day}`;
  },

  mdw(ds: string): string {
    return ReminderText.md(ds) + "(" + Rules.weekdayLabels(false)[Rules.weekday(ds)] + ")";
  },

  hm: (m: number) => `${Math.floor(m / 60)}:${pad2(m % 60)}`,

  /** 「11/29 21:00」(画面に出す届く時刻) */
  dateText: (d: Date) => `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${pad2(d.getMinutes())}`,

  /** 「9:30〜17:00」(24 時以降の開始は、そのまま「24:00〜30:00」) */
  range(e: ShiftEvent): string {
    const s = Rules.minutes(e.startTime);
    if (s === null) return "";
    const end = Rules.minutes(e.endTime);
    return ReminderText.hm(s) + "〜" + (end === null ? "" : ReminderText.hm(end));
  },

  name(title: string, fallback: string): string {
    const t = title.trim();
    return t ? t : fallback;
  },

  event(r: EventReminder, e: ShiftEvent): ReminderContent {
    const title = ReminderText.name(e.title, "予定");
    const d = e.startDate;
    if (!d) return { title, body: "" };
    const s = Rules.minutes(e.startTime);
    if (e.allDay || s === null) return { title, body: ReminderText.mdw(d) + " 終日" };
    const rg = ReminderText.range(e);
    if (r.timing === "before") {
      if (r.minutes === 0) return { title, body: `いま始まりました(${rg})` };
      if (r.minutes === 1440) return { title, body: `明日 ${ReminderText.hm(s)} から(${ReminderText.md(d)} ${rg})` };
      return { title, body: `あと${ReminderMath.durationText(r.minutes)}で始まります(${rg})` };
    }
    return { title, body: `${ReminderText.mdw(d)} ${rg}` };
  },

  task(r: EventReminder, t: TaskItem): ReminderContent {
    const target = taskTarget(t);
    const title = ReminderText.name(t.title, "開始・締切");
    const b = ReminderTargets.base(target, r.anchor);
    if (!b) return { title, body: "" };
    const word = ReminderTargets.baseWord(target, r.anchor);
    const when = b.minutes === null ? ReminderText.md(b.date) : `${ReminderText.md(b.date)} ${ReminderText.hm(b.minutes)}`;
    if (r.timing === "before") {
      if (r.minutes === 0) return { title, body: `${word}の時刻です(${when})` };
      if (r.minutes === 1440) return { title, body: `明日が${word}です(${when})` };
      const dur = ReminderMath.durationText(r.minutes);
      return { title, body: word === "締切" ? `締切まであと${dur}です(${when})` : `あと${dur}で開始です(${when})` };
    }
    return { title, body: `${word} ${ReminderText.mdw(b.date)}` + (b.minutes === null ? "" : " " + ReminderText.hm(b.minutes)) };
  },

  /** 予定に付けたアラームが鳴ったときの名前「カフェ バイト(9:30〜)」 */
  alarmTitle(e: ShiftEvent): string {
    const n = ReminderText.name(e.title, "予定");
    const s = Rules.minutes(e.startTime);
    if (e.allDay || s === null) return n;
    return `${n}(${ReminderText.hm(s)}〜)`;
  },

  /** 開始・締切に付けたアラームの名前「レポート(締切 18:00)」「レポート(締切 12/1)」 */
  taskAlarmTitle(r: EventReminder, t: TaskItem): string {
    const target = taskTarget(t);
    const n = ReminderText.name(t.title, "開始・締切");
    const b = ReminderTargets.base(target, r.anchor);
    if (!b) return n;
    return `${n}(${ReminderTargets.baseWord(target, r.anchor)} ` + (b.minutes === null ? ReminderText.md(b.date) : ReminderText.hm(b.minutes)) + ")";
  },
};
