import { describe, expect, it } from "vitest";
import { decodeShiftEvent, encodeShiftEvent, newEvent, type ShiftEvent } from "../shiftEvent";
import { decodeTask, encodeTask, newTask, type TaskItem } from "../taskItem";
import { newReminder, type EventReminder, type ReminderAnchor } from "../eventReminder";
import { eventTarget, ReminderTargets, taskTarget } from "../reminderMath";
import { ReminderText } from "../reminderText";
import { pickReminders, upcomingReminders } from "../reminderUpcoming";
import { SharedReminders } from "../../sync/sharedReminders";
import { makeShared, type SharedEvent } from "../../sync/sharedEvent";
import { MemoryDefaults } from "../../platform/defaults";

// ios/ShiftTests/ReminderTests.swift と同じ入力・同じ期待値(時刻は端末の時刻で見る)

const dhm = (d: Date | null) => (d ? [d.getDate(), d.getHours(), d.getMinutes()] : null);

function cafe(date = "2026-11-30", start: string | undefined = "09:30", end: string | undefined = "17:00", allDay = false): ShiftEvent {
  return { ...newEvent(date), title: "カフェ バイト", allDay, startTime: start, endTime: end };
}

function report(p: { start?: string; startTime?: string; due?: string | null; dueTime?: string | null } = {}): TaskItem {
  const due = p.due === null ? undefined : p.due ?? "2026-12-01";
  const dueTime = p.dueTime === null ? undefined : p.dueTime ?? "18:00";
  return { ...newTask(p.start, due), title: "レポート", startTime: p.startTime, dueTime };
}

const before = (m: number, a?: ReminderAnchor): EventReminder => newReminder({ kind: "notice", timing: "before", minutes: m, anchor: a });
const clock = (days: number, m: number, a?: ReminderAnchor): EventReminder => newReminder({ kind: "notice", timing: "clock", minutes: m, daysBefore: days, anchor: a });

describe("ReminderMath", () => {
  it("予定前", () => {
    const t = eventTarget(cafe());
    expect(dhm(ReminderTargets.fireDate(t, before(60)))).toEqual([30, 8, 30]);
    expect(dhm(ReminderTargets.fireDate(t, before(1440)))).toEqual([29, 9, 30]);
    expect(dhm(ReminderTargets.fireDate(t, before(0)))).toEqual([30, 9, 30]);
  });

  it("24:00 開始の 30 分前は、同じ日の 23:30", () => {
    const t = eventTarget(cafe("2026-11-30", "24:00", "30:00"));
    expect(dhm(ReminderTargets.fireDate(t, before(30)))).toEqual([30, 23, 30]);
  });

  it("時刻指定と終日", () => {
    expect(dhm(ReminderTargets.fireDate(eventTarget(cafe()), clock(1, 21 * 60)))).toEqual([29, 21, 0]);
    const allDay = eventTarget(cafe("2026-11-30", undefined, undefined, true));
    expect(dhm(ReminderTargets.fireDate(allDay, clock(1, 21 * 60)))).toEqual([29, 21, 0]);
    expect(ReminderTargets.fireDate(allDay, before(60))).toBeNull();
    expect(ReminderTargets.hasTime(allDay, undefined)).toBe(false);
  });

  it("未配置の予定には付けられない", () => {
    const e = { ...cafe(), placed: false, startDate: undefined };
    expect(ReminderTargets.fireDate(eventTarget(e), before(60))).toBeNull();
    expect(ReminderTargets.canHaveReminders(eventTarget(e))).toBe(false);
  });

  it("締切", () => {
    const t = taskTarget(report());
    expect(dhm(ReminderTargets.fireDate(t, before(60, "due")))).toEqual([1, 17, 0]);
    expect(ReminderTargets.anchors(t)).toEqual(["due"]);
    // 選んだ基準(開始)がないときは締切
    expect(ReminderTargets.resolvedAnchor(t, "start")).toBe("due");
    const noTime = taskTarget(report({ dueTime: null }));
    expect(ReminderTargets.fireDate(noTime, before(60, "due"))).toBeNull();
    expect(dhm(ReminderTargets.fireDate(noTime, clock(1, 21 * 60, "due")))).toEqual([30, 21, 0]);
  });

  it("完了した開始・締切と、基準のないタスク", () => {
    const done = { ...report(), done: true };
    expect(ReminderTargets.fireDate(taskTarget(done), before(60, "due"))).toBeNull();
    const plain = taskTarget(report({ due: null, dueTime: null }));
    expect(ReminderTargets.canHaveReminders(plain)).toBe(false);
    expect(ReminderTargets.fireDate(plain, before(60))).toBeNull();
  });

  it("初期値", () => {
    const timed = ReminderTargets.defaultReminder(eventTarget(cafe()));
    expect([timed.timing, timed.minutes]).toEqual(["before", 60]);
    const allDay = ReminderTargets.defaultReminder(eventTarget(cafe("2026-11-30", undefined, undefined, true)));
    expect([allDay.timing, allDay.daysBefore, allDay.minutes]).toEqual(["clock", 1, 21 * 60]);
    const task = ReminderTargets.defaultReminder(taskTarget(report({ start: "2026-11-30", startTime: "09:00", due: "2026-12-01", dueTime: null })));
    expect([task.anchor, task.timing]).toEqual(["due", "clock"]);
  });

  it("名前", () => {
    const e = eventTarget(cafe());
    expect(ReminderTargets.label(e, before(60))).toBe("1時間前");
    expect(ReminderTargets.label(e, before(150))).toBe("2時間30分前");
    expect(ReminderTargets.label(e, before(1440))).toBe("1日前");
    expect(ReminderTargets.label(e, before(0))).toBe("予定の時刻");
    expect(ReminderTargets.label(e, clock(1, 21 * 60))).toBe("前日 21:00");
    const t = taskTarget(report());
    expect(ReminderTargets.label(t, before(60, "due"))).toBe("締切の1時間前");
    expect(ReminderTargets.label(t, before(0, "due"))).toBe("締切の時刻");
    expect(ReminderTargets.label(t, clock(1, 21 * 60, "due"))).toBe("締切の前日 21:00");
  });
});

describe("ReminderText", () => {
  it("予定の本文", () => {
    const e = cafe();
    expect(ReminderText.event(before(60), e)).toEqual({ title: "カフェ バイト", body: "あと1時間で始まります(9:30〜17:00)" });
    expect(ReminderText.event(before(150), e).body).toBe("あと2時間30分で始まります(9:30〜17:00)");
    expect(ReminderText.event(before(1440), e).body).toBe("明日 9:30 から(11/30 9:30〜17:00)");
    expect(ReminderText.event(before(0), e).body).toBe("いま始まりました(9:30〜17:00)");
    expect(ReminderText.event(clock(1, 21 * 60), e).body).toBe("11/30(月) 9:30〜17:00");
    expect(ReminderText.event(clock(1, 21 * 60), cafe("2026-11-30", undefined, undefined, true)).body).toBe("11/30(月) 終日");
    expect(ReminderText.event(before(60), { ...e, title: " " }).title).toBe("予定");
    expect(ReminderText.alarmTitle(e)).toBe("カフェ バイト(9:30〜)");
  });

  it("開始・締切の本文", () => {
    const t = report();
    expect(ReminderText.task(before(60, "due"), t)).toEqual({ title: "レポート", body: "締切まであと1時間です(12/1 18:00)" });
    expect(ReminderText.task(before(1440, "due"), t).body).toBe("明日が締切です(12/1 18:00)");
    expect(ReminderText.task(before(0, "due"), t).body).toBe("締切の時刻です(12/1 18:00)");
    expect(ReminderText.task(clock(1, 21 * 60, "due"), t).body).toBe("締切 12/1(火) 18:00");
    const s = report({ start: "2026-12-01", startTime: "09:00", due: null, dueTime: null });
    expect(ReminderText.task(before(30, "start"), s).body).toBe("あと30分で開始です(12/1 9:00)");
    expect(ReminderText.task(before(0, "start"), s).body).toBe("開始の時刻です(12/1 9:00)");
    expect(ReminderText.task(clock(1, 21 * 60, "due"), report({ dueTime: null })).body).toBe("締切 12/1(火)");
    expect(ReminderText.taskAlarmTitle(before(60, "due"), t)).toBe("レポート(締切 18:00)");
    expect(ReminderText.taskAlarmTitle(clock(1, 21 * 60, "due"), report({ dueTime: null }))).toBe("レポート(締切 12/1)");
  });
});

describe("通知の読み書き", () => {
  it("通知のない古い予定は、通知なし", () => {
    const e = decodeShiftEvent({ id: "a", title: "x", startDate: "2026-11-30", allDay: false, startTime: "09:30" });
    expect(e.reminders).toBeUndefined();
  });

  it("知らない種類の通知は飛ばす", () => {
    const e = decodeShiftEvent({
      id: "a", title: "x", startDate: "2026-11-30", allDay: false, startTime: "09:30",
      reminders: [{ id: "r1", kind: "notice", timing: "before", minutes: 60, daysBefore: 0 }, { id: "r2", kind: "future", timing: "before", minutes: 5, daysBefore: 0 }],
    });
    expect(e.reminders?.map((r) => r.id)).toEqual(["r1"]);
  });

  it("通知を書いて読み戻せる", () => {
    const t = { ...report(), reminders: [before(60, "due")] };
    expect(decodeTask(JSON.parse(JSON.stringify(encodeTask(t)))).reminders).toEqual(t.reminders);
    const e = { ...cafe(), reminders: [clock(1, 21 * 60)] };
    expect(decodeShiftEvent(JSON.parse(JSON.stringify(encodeShiftEvent(e)))).reminders).toEqual(e.reminders);
  });
});

describe("SharedReminders", () => {
  const shared = (id: string, start = "09:30"): SharedEvent => makeShared({
    id, ownerUid: "u", sourceKey: "", title: "会議", startDate: "2026-11-30", endDate: "2026-11-30",
    startTime: start, endTime: "10:30", allDay: false, name: "", color: "#000000",
  });

  it("保存・読み直し・削除", () => {
    const d = new MemoryDefaults();
    SharedReminders.save(shared("a"), "c1", [before(30)], d);
    expect(SharedReminders.reminders("a", d)).toHaveLength(1);
    // 時間が変わった予定を読んだら、写しが新しくなる
    expect(SharedReminders.sync("c1", [shared("a", "11:00")], d)).toBe(true);
    expect(SharedReminders.all(d).a?.startTime).toBe("11:00");
    // 読めた予定が 0 件のときは消さない
    expect(SharedReminders.sync("c1", [], d)).toBe(false);
    // もうない予定の通知は消す
    expect(SharedReminders.sync("c1", [shared("b")], d)).toBe(true);
    expect(SharedReminders.all(d).a).toBeUndefined();
    SharedReminders.save(shared("b"), "c1", [before(30)], d);
    SharedReminders.remove("b", d);
    expect(SharedReminders.all(d)).toEqual({});
  });

  it("通知を空にすると記録を消す", () => {
    const d = new MemoryDefaults();
    SharedReminders.save(shared("a"), "c1", [before(30)], d);
    SharedReminders.save(shared("a"), "c1", [], d);
    expect(SharedReminders.all(d)).toEqual({});
  });
});

describe("これから届く通知", () => {
  it("過ぎたものを外し、近い順に並べる", () => {
    const e = { ...cafe("2026-11-30"), reminders: [before(60), before(1440), clock(2, 9 * 60)] };
    const t = { ...report(), reminders: [newReminder({ kind: "alarm", timing: "before", minutes: 60, anchor: "due" })] };
    const now = new Date(2026, 10, 29, 0);
    const list = upcomingReminders([e], [t], [], now);
    // 2日前の 9:00(11/28)は過ぎている
    expect(list.map((u) => dhm(u.fire))).toEqual([[29, 9, 30], [30, 8, 30], [1, 17, 0]]);
    expect(list[0].content.body).toBe("明日 9:30 から(11/30 9:30〜17:00)");
    expect(pickReminders(list, "alarm", 20).map((u) => u.reminder.kind)).toEqual(["alarm"]);
    expect(pickReminders(list, "notice", 1)).toHaveLength(1);
  });
});
