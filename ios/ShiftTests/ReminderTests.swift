import Foundation
import Testing
@testable import Shift

private var tokyo: Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: "Asia/Tokyo")!
    return c
}

private func dhm(_ d: Date) -> [Int] {
    let c = tokyo.dateComponents([.day, .hour, .minute], from: d)
    return [c.day ?? -1, c.hour ?? -1, c.minute ?? -1]
}

private func cafe(_ date: String = "2026-11-30", start: String? = "09:30", end: String? = "17:00", allDay: Bool = false) -> ShiftEvent {
    var e = ShiftEvent.new(on: date)
    e.title = "カフェ バイト"
    e.allDay = allDay
    e.startTime = start
    e.endTime = end
    return e
}

private func report(start: String? = nil, startTime: String? = nil, due: String? = "2026-12-01", dueTime: String? = "18:00") -> TaskItem {
    var t = TaskItem.new(startDate: start, dueDate: due)
    t.title = "レポート"
    t.startTime = startTime
    t.dueTime = dueTime
    return t
}

private func before(_ m: Int, _ a: EventReminder.Anchor? = nil) -> EventReminder {
    EventReminder(kind: .notice, timing: .before, minutes: m, anchor: a)
}

private func clock(_ days: Int, _ m: Int, _ a: EventReminder.Anchor? = nil) -> EventReminder {
    EventReminder(kind: .notice, timing: .clock, minutes: m, daysBefore: days, anchor: a)
}

struct ReminderMathTests {
    @Test func eventBefore() throws {
        let t = ReminderTarget.event(cafe())
        #expect(dhm(try #require(t.fireDate(before(60), calendar: tokyo))) == [30, 8, 30])
        #expect(dhm(try #require(t.fireDate(before(1440), calendar: tokyo))) == [29, 9, 30])
        #expect(dhm(try #require(t.fireDate(before(0), calendar: tokyo))) == [30, 9, 30])
    }

    @Test func midnightStartFiresSameDay() throws {
        let t = ReminderTarget.event(cafe(start: "24:00", end: "30:00"))
        #expect(dhm(try #require(t.fireDate(before(30), calendar: tokyo))) == [30, 23, 30])
    }

    @Test func clockAndAllDay() throws {
        let timed = ReminderTarget.event(cafe())
        #expect(dhm(try #require(timed.fireDate(clock(1, 21 * 60), calendar: tokyo))) == [29, 21, 0])
        let allDay = ReminderTarget.event(cafe(start: nil, end: nil, allDay: true))
        #expect(dhm(try #require(allDay.fireDate(clock(1, 21 * 60), calendar: tokyo))) == [29, 21, 0])
        #expect(allDay.fireDate(before(60), calendar: tokyo) == nil)
        #expect(!allDay.hasTime(nil))
    }

    @Test func unplacedHasNoReminders() {
        var e = cafe()
        e.placed = false
        e.startDate = nil
        #expect(ReminderTarget.event(e).fireDate(before(60), calendar: tokyo) == nil)
        #expect(!ReminderTarget.event(e).canHaveReminders)
    }

    @Test func taskDue() throws {
        let t = ReminderTarget.task(report())
        #expect(dhm(try #require(t.fireDate(before(60, .due), calendar: tokyo))) == [1, 17, 0])
        #expect(t.anchors == [.due])
        // 選んだ基準(開始)がないときは締切
        #expect(t.resolvedAnchor(.start) == .due)
        let noTime = ReminderTarget.task(report(dueTime: nil))
        #expect(noTime.fireDate(before(60, .due), calendar: tokyo) == nil)
        #expect(dhm(try #require(noTime.fireDate(clock(1, 21 * 60, .due), calendar: tokyo))) == [30, 21, 0])
    }

    @Test func doneTaskAndPlainTask() {
        var done = report()
        done.done = true
        #expect(ReminderTarget.task(done).fireDate(before(60, .due), calendar: tokyo) == nil)
        let plain = ReminderTarget.task(report(due: nil, dueTime: nil))
        #expect(!plain.canHaveReminders)
        #expect(plain.fireDate(before(60), calendar: tokyo) == nil)
    }

    @Test func defaults() {
        let timed = ReminderTarget.event(cafe()).defaultReminder()
        #expect(timed.timing == .before && timed.minutes == 60)
        let allDay = ReminderTarget.event(cafe(start: nil, end: nil, allDay: true)).defaultReminder()
        #expect(allDay.timing == .clock && allDay.daysBefore == 1 && allDay.minutes == 21 * 60)
        let task = ReminderTarget.task(report(start: "2026-11-30", startTime: "09:00", due: "2026-12-01", dueTime: nil)).defaultReminder()
        #expect(task.anchor == .due && task.timing == .clock)
    }

    @Test func labels() {
        let e = ReminderTarget.event(cafe())
        #expect(e.label(before(60)) == "1時間前")
        #expect(e.label(before(150)) == "2時間30分前")
        #expect(e.label(before(1440)) == "1日前")
        #expect(e.label(before(0)) == "予定の時刻")
        #expect(e.label(clock(1, 21 * 60)) == "前日 21:00")
        let t = ReminderTarget.task(report())
        #expect(t.label(before(60, .due)) == "締切の1時間前")
        #expect(t.label(before(0, .due)) == "締切の時刻")
        #expect(t.label(clock(1, 21 * 60, .due)) == "締切の前日 21:00")
    }
}

struct ReminderTextTests {
    @Test func eventBodies() {
        let e = cafe()
        #expect(ReminderText.event(before(60), e) == ReminderContent(title: "カフェ バイト", body: "あと1時間で始まります(9:30〜17:00)"))
        #expect(ReminderText.event(before(150), e).body == "あと2時間30分で始まります(9:30〜17:00)")
        #expect(ReminderText.event(before(1440), e).body == "明日 9:30 から(11/30 9:30〜17:00)")
        #expect(ReminderText.event(before(0), e).body == "いま始まりました(9:30〜17:00)")
        #expect(ReminderText.event(clock(1, 21 * 60), e).body == "11/30(月) 9:30〜17:00")
        #expect(ReminderText.event(clock(1, 21 * 60), cafe(start: nil, end: nil, allDay: true)).body == "11/30(月) 終日")
        var untitled = e
        untitled.title = " "
        #expect(ReminderText.event(before(60), untitled).title == "予定")
        #expect(ReminderText.alarmTitle(e) == "カフェ バイト(9:30〜)")
    }

    @Test func taskBodies() {
        let t = report()
        #expect(ReminderText.task(before(60, .due), t) == ReminderContent(title: "レポート", body: "締切まであと1時間です(12/1 18:00)"))
        #expect(ReminderText.task(before(1440, .due), t).body == "明日が締切です(12/1 18:00)")
        #expect(ReminderText.task(before(0, .due), t).body == "締切の時刻です(12/1 18:00)")
        #expect(ReminderText.task(clock(1, 21 * 60, .due), t).body == "締切 12/1(火) 18:00")
        let s = report(start: "2026-12-01", startTime: "09:00", due: nil, dueTime: nil)
        #expect(ReminderText.task(before(30, .start), s).body == "あと30分で開始です(12/1 9:00)")
        #expect(ReminderText.task(before(0, .start), s).body == "開始の時刻です(12/1 9:00)")
        #expect(ReminderText.task(clock(1, 21 * 60, .due), report(dueTime: nil)).body == "締切 12/1(火)")
        #expect(ReminderText.alarmTitle(before(60, .due), t) == "レポート(締切 18:00)")
        #expect(ReminderText.alarmTitle(clock(1, 21 * 60, .due), report(dueTime: nil)) == "レポート(締切 12/1)")
    }
}

struct ReminderDecodeTests {
    @Test func oldEventHasNoReminders() throws {
        let json = #"{"id":"a","title":"x","startDate":"2026-11-30","allDay":false,"startTime":"09:30"}"#
        let e = try JSONDecoder().decode(ShiftEvent.self, from: Data(json.utf8))
        #expect(e.reminders == nil)
    }

    @Test func unknownReminderIsSkipped() throws {
        let json = #"{"id":"a","title":"x","startDate":"2026-11-30","allDay":false,"startTime":"09:30","reminders":[{"id":"r1","kind":"notice","timing":"before","minutes":60,"daysBefore":0},{"id":"r2","kind":"future","timing":"before","minutes":5,"daysBefore":0}]}"#
        let e = try JSONDecoder().decode(ShiftEvent.self, from: Data(json.utf8))
        #expect(e.reminders?.map(\.id) == ["r1"])
    }

    @Test func remindersRoundTrip() throws {
        var t = report()
        t.reminders = [before(60, .due)]
        let back = try JSONDecoder().decode(TaskItem.self, from: JSONEncoder().encode(t))
        #expect(back.reminders == t.reminders)
    }
}

struct SharedRemindersTests {
    private func defaults() -> UserDefaults { UserDefaults(suiteName: UUID().uuidString)! }

    private func shared(_ id: String, start: String = "09:30") -> SharedEvent {
        SharedEvent(id: id, ownerUid: "u", sourceKey: "", title: "会議", startDate: "2026-11-30", endDate: "2026-11-30",
                    startTime: start, endTime: "10:30", allDay: false, name: "", color: "#000000")
    }

    @Test func saveSyncRemove() {
        let d = defaults()
        SharedReminders.save(shared("a"), calendarId: "c1", reminders: [before(30)], d)
        #expect(SharedReminders.reminders(for: "a", d).count == 1)
        // 時間が変わった予定を読んだら、写しが新しくなる
        #expect(SharedReminders.sync(calendarId: "c1", events: [shared("a", start: "11:00")], d))
        #expect(SharedReminders.all(d)["a"]?.startTime == "11:00")
        // 読めた予定が 0 件のときは消さない
        #expect(!SharedReminders.sync(calendarId: "c1", events: [], d))
        // もうない予定の通知は消す
        #expect(SharedReminders.sync(calendarId: "c1", events: [shared("b")], d))
        #expect(SharedReminders.all(d)["a"] == nil)
        SharedReminders.save(shared("b"), calendarId: "c1", reminders: [before(30)], d)
        SharedReminders.remove(eventId: "b", d)
        #expect(SharedReminders.all(d).isEmpty)
    }

    @Test func emptyRemindersRemoveRecord() {
        let d = defaults()
        SharedReminders.save(shared("a"), calendarId: "c1", reminders: [before(30)], d)
        SharedReminders.save(shared("a"), calendarId: "c1", reminders: [], d)
        #expect(SharedReminders.all(d).isEmpty)
    }
}

@MainActor
struct ReminderServiceTests {
    @Test func upcomingSkipsPastAndSorts() {
        var e = cafe("2026-11-30")
        e.reminders = [before(60), before(1440), clock(2, 9 * 60)]
        var t = report()
        t.reminders = [EventReminder(kind: .alarm, timing: .before, minutes: 60, anchor: .due)]
        let now = tokyo.date(from: DateComponents(year: 2026, month: 11, day: 29, hour: 0))!
        let list = ReminderService.upcoming(events: [e], tasks: [t], shared: [], now: now, calendar: tokyo)
        // 2日前の 9:00(11/28)は過ぎている
        #expect(list.map { dhm($0.fire) } == [[29, 9, 30], [30, 8, 30], [1, 17, 0]])
        #expect(list[0].content.body == "明日 9:30 から(11/30 9:30〜17:00)")
        #expect(ReminderService.pick(list, kind: .alarm, limit: 20).map(\.reminder.kind) == [.alarm])
        #expect(ReminderService.pick(list, kind: .notice, limit: 1).count == 1)
    }
}
