# 予定の通知(+ 通知) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 予定・共有カレンダーの予定・開始締切に、通知(プッシュ通知)かアラームを、いくつでも付けられるようにする。

**Architecture:** 通知は `EventReminder` の配列で持つ。自分の予定・開始締切は `ShiftEvent.reminders` / `TaskItem.reminders` に入れてアカウントへ保存し、共有カレンダーの予定はこの端末だけ(`SharedReminders`)に置く。届く日時と文言は純粋な計算(`ReminderTarget` / `ReminderMath` / `ReminderText`)で決め、`ReminderService` が近い通知 50 件を `UNUserNotificationCenter` に、近いアラーム 20 件を `AlarmService` 経由で AlarmKit に入れる。入れ直しは `AlarmService.refresh` の最後に続けて行う(アラームの入れ直しと同じ時に動く)。

**Tech Stack:** Swift / SwiftUI、UserNotifications、AlarmKit(iOS 26)、Swift Testing

**設計書:** `docs/superpowers/specs/2026-11-28-ios-event-reminders-design.md`

## Global Constraints

- 文言は設計書の表のとおり(本文・アラームの名前・説明文・許可がオフのときの赤字)
- 予定前のチップ: 0 / 5 / 10 / 15 / 30 / 60 / 120 / 1440 分 + その他(上限 23 時間 59 分)。時刻指定の日: 当日 / 前日 / 2日前
- 初期値: 時刻のある予定・基準は「予定前 1 時間」、時刻のない予定・基準は「時刻指定 前日 21:00」
- 先に入れる数: 通知 50 件、アラーム 20 件
- 通知の id は `reminder-<EventReminder.id>`。アラームの id は `EventReminder.id`(UUID)
- `Shift/Core` はウィジェットもビルドする。`UserNotifications`・`AlarmService` を使う `ReminderService.swift` は、`project.yml` のウィジェットの `excludes` に入れる。`SharedEvent` を使う `SharedReminders.swift` は `Shift/Sync` に置く
- Swift のテストは GitHub Actions(`feat/ios-**` への push)で確かめる。push の前にユーザーに確認する。TestFlight はアラーム音とまとめて 1 回
- コメントと文言は日本語

---

## ファイルの分け方

| ファイル | 役割 |
|---|---|
| `Shift/Core/EventReminder.swift`(新規) | 通知 1 件の形と、読めない通知を飛ばす読み方 |
| `Shift/Core/ReminderMath.swift`(新規) | 届く日時・名前・初期値(`ReminderTarget` と `ReminderMath`) |
| `Shift/Core/ReminderText.swift`(新規) | 届く通知の文言と、アラームの名前 |
| `Shift/Core/ReminderService.swift`(新規・ウィジェットから外す) | 近いものを選んで、iPhone に入れる。許可の確かめ |
| `Shift/Sync/SharedReminders.swift`(新規) | 共有カレンダーの予定の通知(この端末だけ) |
| `Shift/Core/ShiftEvent.swift`・`TaskItem.swift`(変更) | `reminders` を足す |
| `Shift/Core/AlarmService.swift`(変更) | 予定に付けたアラームを入れる・片づけで残す・許可。refresh の最後に通知も入れ直す |
| `Shift/Views/Editor/TimeWheelField.swift`(新規) | 時刻のチップ + ドラムロール + 数字キーボード(アラームの画面から取り出す) |
| `Shift/Views/Editor/ReminderSection.swift`(新規) | 編集画面の「通知」の欄 |
| `Shift/Views/Editor/ReminderPickerSheet.swift`(新規) | 通知を追加・直す画面 |
| `Shift/Views/Editor/AttachmentFields.swift`(変更) | 「+ 通知」のチップ |
| `EventEditor` / `TaskEditor` / `SharedEventEditor`(変更) | 欄をつなぐ |
| `Shift/Views/Sidebar/AlarmEditSheet.swift`(変更) | `TimeWheelField` を使う |
| `Shift/App.swift`・`Shift/Sync/SharedEvents.swift`・`project.yml`(変更) | 通知の表示・入れ直しのきっかけ・ウィジェットから外す |
| `ShiftTests/ReminderTests.swift`(新規) | 計算・文言・選び方・読み込み・共有の記録 |

---

### Task 1: 通知の形と、予定・開始締切への追加

**Files:** Create `Shift/Core/EventReminder.swift`。Modify `Shift/Core/ShiftEvent.swift`、`Shift/Core/TaskItem.swift`

**Interfaces:**
- Produces: `struct EventReminder: Codable, Identifiable, Equatable`(`kind: Kind(.notice/.alarm)`、`timing: Timing(.before/.clock)`、`minutes`、`daysBefore`、`anchor: Anchor?(.start/.due)`、`snoozeMinutes`、`soundId`、`sound: AlarmSound?`、`presetMinutes`、`dayChoices`)、`struct LossyReminder: Decodable`
- Produces: `ShiftEvent.reminders: [EventReminder]?`、`TaskItem.reminders: [EventReminder]?`

File: `Shift/Core/EventReminder.swift`

```swift
import Foundation

/// 予定・開始締切に付ける通知 1 件。通知(プッシュ通知)か、アラーム(iPhone のアラーム)。
/// 予定前(基準の何分前)か、時刻指定(基準の日の何日前の何時何分)
struct EventReminder: Codable, Identifiable, Equatable {
    enum Kind: String, Codable { case notice, alarm }
    enum Timing: String, Codable { case before, clock }
    /// 開始・締切のときの基準
    enum Anchor: String, Codable { case start, due }

    /// 通知・アラームの id にも使う(AlarmKit に渡すので UUID の文字)
    var id: String = UUID().uuidString
    var kind: Kind
    var timing: Timing
    /// before: 何分前。clock: 0 時からの分
    var minutes: Int
    /// clock: 何日前(0: 当日、1: 前日、2: 2日前)
    var daysBefore: Int = 0
    /// 開始・締切のときの基準。予定では nil
    var anchor: Anchor? = nil
    /// アラームだけ。0 はスヌーズなし
    var snoozeMinutes: Int? = nil
    /// アラームだけ。nil は「設定と同じ」
    var soundId: String? = nil

    var sound: AlarmSound? { soundId.flatMap(AlarmSound.init(rawValue:)) }

    /// 予定前のチップ(分)。0 は予定の時刻、1440 は 1 日前
    static let presetMinutes = [0, 5, 10, 15, 30, 60, 120, 1440]
    /// 時刻指定の日(何日前)
    static let dayChoices = [0, 1, 2]
}

/// 通知を 1 件ずつ読む入れ物。新しい版で増えた種類など、読めない通知は nil にして外す(予定ごと読めなくならないように)
struct LossyReminder: Decodable {
    let value: EventReminder?
    init(from decoder: Decoder) throws { value = try? EventReminder(from: decoder) }
}

extension KeyedDecodingContainer {
    /// 通知の一覧を読む。読めないものは外し、空なら nil
    func decodeReminders(forKey key: Key) -> [EventReminder]? {
        let list = (try? decodeIfPresent([LossyReminder].self, forKey: key))?.compactMap(\.value) ?? []
        return list.isEmpty ? nil : list
    }
}
```

`ShiftEvent.swift`:
- `var imageId: String? = nil` の下に `/// 付けた通知。nil は無い` + `var reminders: [EventReminder]? = nil`
- `CodingKeys` の最後に `, reminders`
- `init(from:)` の `imageId = ...` の下に `reminders = c.decodeReminders(forKey: .reminders)`

`TaskItem.swift`:
- `var linkDots: Bool? = nil` の下に `/// 付けた通知。nil は無い` + `var reminders: [EventReminder]? = nil`
- `CodingKeys` の最後に `, reminders`
- `init(from:)` の `linkDots = ...` の下に `reminders = c.decodeReminders(forKey: .reminders)`

- [ ] Step 1: 上のとおり書く
- [ ] Step 2: コミット `feat: 予定と開始・締切に、通知(EventReminder)を持たせる`

---

### Task 2: 届く日時・名前・文言の計算とテスト

**Files:** Create `Shift/Core/ReminderMath.swift`、`Shift/Core/ReminderText.swift`、`ShiftTests/ReminderTests.swift`

**Interfaces:**
- Produces: `struct ReminderBase { date: String; minutes: Int? }`
- Produces: `enum ReminderTarget { case event(ShiftEvent), task(TaskItem) }` — `canHaveReminders`、`anchors`、`isTask`、`resolvedAnchor(_:)`、`base(_:)`、`hasTime(_:)`、`fireDate(_:calendar:)`、`baseWord(_:)`、`defaultReminder()`、`label(_:)`
- Produces: `enum ReminderMath` — `fireDate(_:base:calendar:)`、`durationText(_:)`、`dayName(_:)`、`label(_:baseWord:)`
- Produces: `struct ReminderContent { title; body }`、`enum ReminderText` — `event(_:_:)`、`task(_:_:)`、`alarmTitle(_ e: ShiftEvent)`、`alarmTitle(_ r:, _ t: TaskItem)`、`dateText(_ d: Date)`

File: `Shift/Core/ReminderMath.swift`

```swift
import Foundation

/// 通知の基準(予定の開始、開始・締切の開始か締切)。minutes が nil は時刻なし(終日・時刻のない開始締切)
struct ReminderBase: Equatable {
    var date: String
    var minutes: Int?
}

/// 通知を付ける相手。編集中の下書きからも作る
enum ReminderTarget: Equatable {
    case event(ShiftEvent)
    case task(TaskItem)

    var isTask: Bool {
        if case .task = self { return true }
        return false
    }

    /// 通知を付けられるか(予定は日付があるとき、開始・締切は開始か締切があるとき)
    var canHaveReminders: Bool {
        switch self {
        case .event(let e): return e.placed && e.startDate != nil
        case .task(let t): return t.hasStart || t.hasDue
        }
    }

    /// 選べる基準(開始・締切の両方があるときだけ 2 つ。予定は空)
    var anchors: [EventReminder.Anchor] {
        guard case .task(let t) = self else { return [] }
        return (t.hasStart ? [.start] : []) + (t.hasDue ? [.due] : [])
    }

    /// 基準を決める。開始・締切で、選んだ側がないときは、締切 → 開始の順。予定は nil
    func resolvedAnchor(_ a: EventReminder.Anchor?) -> EventReminder.Anchor? {
        guard case .task(let t) = self else { return nil }
        if let a, a == .due ? t.hasDue : t.hasStart { return a }
        return t.hasDue ? .due : (t.hasStart ? .start : nil)
    }

    func base(_ a: EventReminder.Anchor?) -> ReminderBase? {
        switch self {
        case .event(let e):
            guard e.placed, let d = e.startDate else { return nil }
            return ReminderBase(date: d, minutes: e.allDay ? nil : Rules.minutes(e.startTime))
        case .task(let t):
            switch resolvedAnchor(a) {
            case .start?: return t.startDate.map { ReminderBase(date: $0, minutes: Rules.minutes(t.startTime)) }
            case .due?: return t.dueDate.map { ReminderBase(date: $0, minutes: Rules.minutes(t.dueTime)) }
            case nil: return nil
            }
        }
    }

    /// その基準に時刻があるか(ないときは「時刻指定」だけ)
    func hasTime(_ a: EventReminder.Anchor?) -> Bool { base(a)?.minutes != nil }

    /// 届く日時。届かないもの(完了した開始・締切、時刻のない基準の予定前)は nil
    func fireDate(_ r: EventReminder, calendar: Calendar = .current) -> Date? {
        if case .task(let t) = self, t.done { return nil }
        guard let b = base(r.anchor) else { return nil }
        return ReminderMath.fireDate(r, base: b, calendar: calendar)
    }

    /// 基準の呼び名(「予定」「開始」「締切」)
    func baseWord(_ a: EventReminder.Anchor?) -> String {
        switch resolvedAnchor(a) {
        case .start?: return "開始"
        case .due?: return "締切"
        case nil: return "予定"
        }
    }

    /// 新しく付けるときの初期値。時刻のある基準は 1 時間前、時刻のない基準は前日 21:00
    func defaultReminder() -> EventReminder {
        let a = resolvedAnchor(nil)
        if hasTime(a) { return EventReminder(kind: .notice, timing: .before, minutes: 60, anchor: a) }
        return EventReminder(kind: .notice, timing: .clock, minutes: 21 * 60, daysBefore: 1, anchor: a)
    }

    /// 行に出す名前(「1時間前」「前日 21:00」。開始・締切は「締切の1時間前」)
    func label(_ r: EventReminder) -> String {
        ReminderMath.label(r, baseWord: isTask ? baseWord(r.anchor) : nil)
    }
}

enum ReminderMath {
    static func fireDate(_ r: EventReminder, base: ReminderBase, calendar: Calendar = .current) -> Date? {
        switch r.timing {
        case .before:
            guard let m = base.minutes else { return nil }
            return AlarmMath.date(on: base.date, minutes: m - r.minutes, calendar: calendar)
        case .clock:
            return AlarmMath.date(on: Rules.addDays(base.date, -r.daysBefore), minutes: r.minutes, calendar: calendar)
        }
    }

    /// 「1時間30分」「15分」「2時間」
    static func durationText(_ minutes: Int) -> String {
        let h = minutes / 60, m = minutes % 60
        if h == 0 { return "\(m)分" }
        return m == 0 ? "\(h)時間" : "\(h)時間\(m)分"
    }

    static func dayName(_ daysBefore: Int) -> String {
        switch daysBefore {
        case 0: return "当日"
        case 1: return "前日"
        default: return "\(daysBefore)日前"
        }
    }

    /// 行に出す名前。baseWord は開始・締切のときの「開始」「締切」
    static func label(_ r: EventReminder, baseWord: String? = nil) -> String {
        let prefix = baseWord.map { $0 + "の" } ?? ""
        switch r.timing {
        case .before:
            if r.minutes == 0 { return (baseWord ?? "予定") + "の時刻" }
            if r.minutes == 1440 { return prefix + "1日前" }
            return prefix + durationText(r.minutes) + "前"
        case .clock:
            return prefix + dayName(r.daysBefore) + " " + String(format: "%d:%02d", r.minutes / 60, r.minutes % 60)
        }
    }
}
```

File: `Shift/Core/ReminderText.swift`

```swift
import Foundation

/// 届く通知の文言
struct ReminderContent: Equatable {
    var title: String
    var body: String
}

/// 通知の文言と、アラームが鳴ったときの名前(設計書の表のとおり)
enum ReminderText {
    static func md(_ ds: String) -> String {
        let p = Rules.ymd(ds)
        return "\(p.month)/\(p.day)"
    }

    static func mdw(_ ds: String) -> String {
        md(ds) + "(" + Rules.weekdayLabels(startMonday: false)[Rules.weekday(ds)] + ")"
    }

    static func hm(_ m: Int) -> String { String(format: "%d:%02d", m / 60, m % 60) }

    /// 「11/29 21:00」(画面に出す届く時刻)
    static func dateText(_ d: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.month, .day, .hour, .minute], from: d)
        return String(format: "%d/%d %d:%02d", c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0)
    }

    /// 「9:30〜17:00」(24 時以降の開始は、そのまま「24:00〜30:00」)
    static func range(_ e: ShiftEvent) -> String {
        guard let s = Rules.minutes(e.startTime) else { return "" }
        return hm(s) + "〜" + (Rules.minutes(e.endTime).map(hm) ?? "")
    }

    static func name(_ title: String, fallback: String) -> String {
        let t = title.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? fallback : t
    }

    static func event(_ r: EventReminder, _ e: ShiftEvent) -> ReminderContent {
        let title = name(e.title, fallback: "予定")
        guard let d = e.startDate else { return ReminderContent(title: title, body: "") }
        guard !e.allDay, let s = Rules.minutes(e.startTime) else {
            return ReminderContent(title: title, body: mdw(d) + " 終日")
        }
        let rg = range(e)
        switch r.timing {
        case .before:
            if r.minutes == 0 { return ReminderContent(title: title, body: "いま始まりました(\(rg))") }
            if r.minutes == 1440 { return ReminderContent(title: title, body: "明日 \(hm(s)) から(\(md(d)) \(rg))") }
            return ReminderContent(title: title, body: "あと\(ReminderMath.durationText(r.minutes))で始まります(\(rg))")
        case .clock:
            return ReminderContent(title: title, body: "\(mdw(d)) \(rg)")
        }
    }

    static func task(_ r: EventReminder, _ t: TaskItem) -> ReminderContent {
        let target = ReminderTarget.task(t)
        let title = name(t.title, fallback: "開始・締切")
        guard let b = target.base(r.anchor) else { return ReminderContent(title: title, body: "") }
        let word = target.baseWord(r.anchor)
        let when = b.minutes.map { "\(md(b.date)) \(hm($0))" } ?? md(b.date)
        switch r.timing {
        case .before:
            if r.minutes == 0 { return ReminderContent(title: title, body: "\(word)の時刻です(\(when))") }
            if r.minutes == 1440 { return ReminderContent(title: title, body: "明日が\(word)です(\(when))") }
            let dur = ReminderMath.durationText(r.minutes)
            let body = word == "締切" ? "締切まであと\(dur)です(\(when))" : "あと\(dur)で開始です(\(when))"
            return ReminderContent(title: title, body: body)
        case .clock:
            return ReminderContent(title: title, body: "\(word) \(mdw(b.date))" + (b.minutes.map { " " + hm($0) } ?? ""))
        }
    }

    /// 予定に付けたアラームが鳴ったときの名前「カフェ バイト(9:30〜)」
    static func alarmTitle(_ e: ShiftEvent) -> String {
        let n = name(e.title, fallback: "予定")
        guard !e.allDay, let s = Rules.minutes(e.startTime) else { return n }
        return n + "(\(hm(s))〜)"
    }

    /// 開始・締切に付けたアラームの名前「レポート(締切 18:00)」「レポート(締切 12/1)」
    static func alarmTitle(_ r: EventReminder, _ t: TaskItem) -> String {
        let target = ReminderTarget.task(t)
        let n = name(t.title, fallback: "開始・締切")
        guard let b = target.base(r.anchor) else { return n }
        return n + "(\(target.baseWord(r.anchor)) " + (b.minutes.map(hm) ?? md(b.date)) + ")"
    }
}
```

File: `ShiftTests/ReminderTests.swift`(Task 3・5 で足していく)

```swift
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
```

- [ ] Step 1: テストを書く(この時点では `ReminderTarget` などがないので、ビルドが通らない)
- [ ] Step 2: `ReminderMath.swift`・`ReminderText.swift` を書く
- [ ] Step 3: コミット `feat: 通知の届く日時・名前・文言の計算と、そのテストを足す`

---

### Task 3: 共有カレンダーの予定の通知(この端末だけ)

**Files:** Create `Shift/Sync/SharedReminders.swift`。Modify `ShiftTests/ReminderTests.swift`

**Interfaces:**
- Produces: `struct SharedReminderRecord: Codable, Equatable`(`eventId`、`calendarId`、予定の写し、`reminders`、`event: ShiftEvent`)
- Produces: `enum SharedReminders` — `key`、`all(_:)`、`reminders(for:_:)`、`save(_:calendarId:reminders:_:)`、`remove(eventId:_:)`、`sync(calendarId:events:_:) -> Bool`、`record(_:calendarId:reminders:)`

File: `Shift/Sync/SharedReminders.swift`

```swift
import Foundation

/// 共有カレンダーの中の予定に付けた通知 1 件ぶん。届く時刻を決めるため、予定の写し(名前・日付・時刻)も持つ
struct SharedReminderRecord: Codable, Equatable {
    var eventId: String
    var calendarId: String
    var title: String
    var startDate: String
    var startTime: String?
    var endTime: String?
    var allDay: Bool
    var placed: Bool
    var reminders: [EventReminder]

    /// 届く時刻と文言を決めるための、見かけの予定
    var event: ShiftEvent {
        ShiftEvent(id: eventId, title: title, memo: "", color: "", startDate: placed ? startDate : nil,
                   endDate: placed ? startDate : nil, placed: placed, allDay: allDay,
                   startTime: startTime, endTime: endTime, workHours: nil)
    }
}

/// 共有カレンダーの中の予定に付けた通知。ほかの参加者に見えないよう、この端末にだけ置く。
/// 予定の写しは、予定を保存したときと、共有カレンダーを開いて予定を読んだときに新しくする
enum SharedReminders {
    static let key = "shared-event-reminders"

    static func all(_ d: UserDefaults = .standard) -> [String: SharedReminderRecord] {
        guard let data = d.data(forKey: key),
              let list = try? JSONDecoder().decode([String: SharedReminderRecord].self, from: data) else { return [:] }
        return list
    }

    private static func write(_ list: [String: SharedReminderRecord], _ d: UserDefaults) {
        if let data = try? JSONEncoder().encode(list) { d.set(data, forKey: key) }
    }

    static func reminders(for eventId: String, _ d: UserDefaults = .standard) -> [EventReminder] {
        all(d)[eventId]?.reminders ?? []
    }

    static func record(_ e: SharedEvent, calendarId: String, reminders: [EventReminder]) -> SharedReminderRecord {
        SharedReminderRecord(eventId: e.id, calendarId: calendarId, title: e.title, startDate: e.startDate,
                             startTime: e.startTime, endTime: e.endTime, allDay: e.allDay, placed: e.placed,
                             reminders: reminders)
    }

    /// 予定を保存したとき。通知がなければ記録を消す
    static func save(_ e: SharedEvent, calendarId: String, reminders: [EventReminder], _ d: UserDefaults = .standard) {
        var list = all(d)
        list[e.id] = reminders.isEmpty ? nil : record(e, calendarId: calendarId, reminders: reminders)
        write(list, d)
    }

    /// 予定を消したとき
    static func remove(eventId: String, _ d: UserDefaults = .standard) {
        var list = all(d)
        guard list.removeValue(forKey: eventId) != nil else { return }
        write(list, d)
    }

    /// 共有カレンダーの予定を読んだとき。写しを新しくし、もうない予定の通知は消す(読めた予定が 1 件もないときは、
    /// 読み込みの途中かもしれないので消さない)。変わったら true
    @discardableResult
    static func sync(calendarId: String, events: [SharedEvent], _ d: UserDefaults = .standard) -> Bool {
        var list = all(d)
        let byId = Dictionary(events.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var changed = false
        for (id, rec) in list where rec.calendarId == calendarId {
            if let e = byId[id] {
                let fresh = record(e, calendarId: calendarId, reminders: rec.reminders)
                if fresh != rec {
                    list[id] = fresh
                    changed = true
                }
            } else if !events.isEmpty {
                list[id] = nil
                changed = true
            }
        }
        if changed { write(list, d) }
        return changed
    }
}
```

テストを `ReminderTests.swift` の末尾に足す:

```swift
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
```

- [ ] Step 1: テストを足し、`SharedReminders.swift` を書く
- [ ] Step 2: コミット `feat: 共有カレンダーの予定の通知を、この端末だけに置く`

---

### Task 4: iPhone に入れる(ReminderService と AlarmService)

**Files:** Create `Shift/Core/ReminderService.swift`。Modify `Shift/Core/AlarmService.swift`、`Shift/App.swift`、`Shift/Sync/SharedEvents.swift`、`project.yml`、`ShiftTests/ReminderTests.swift`

**Interfaces:**
- Consumes: Task 1〜3
- Produces: `ReminderService.shared`(`store`、`refresh(store:)`、`refreshAttached()`、`noticePermission()`、`requestNoticePermission()`、`static noticeSettingsURL`、`static appSettingsURL`)、`ReminderService.Upcoming`、`ReminderService.Permission(.allowed/.notAsked/.denied)`、`static upcoming(events:tasks:shared:now:calendar:)`、`static pick(_:kind:limit:)`
- Produces: `AlarmService.syncReminderAlarms(_:)`、`AlarmService.alarmPermission()`、`AlarmService.requestAlarmPermission()`、`AlarmService.reminderAlarmIds(_:)`

File: `Shift/Core/ReminderService.swift`

```swift
import Foundation
import UIKit
import UserNotifications

/// 予定・開始締切に付けた通知を、iPhone に入れる(通知は UNUserNotificationCenter、アラームは AlarmService)。
/// 先に入れておける数に限りがあるので、近いものから、通知は 50 件、アラームは 20 件まで入れ、入れ直しのたびに繰り上げる
@MainActor
final class ReminderService {
    static let shared = ReminderService()
    static let noticeLimit = 50
    static let alarmLimit = 20
    /// 通知の id の頭(ほかの通知と分けるため)
    static let noticePrefix = "reminder-"

    /// これから届く 1 件
    struct Upcoming: Equatable {
        var reminder: EventReminder
        var fire: Date
        var content: ReminderContent
        /// アラームが鳴ったときの名前
        var alarmTitle: String
    }

    enum Permission { case allowed, notAsked, denied }

    /// 共有カレンダーの予定を読んだときなどに入れ直すための Store(アプリの起動時に渡す)
    weak var store: Store?

    /// これから届く通知(近い順)。過ぎたもの・届かないものは入れない
    static func upcoming(events: [ShiftEvent], tasks: [TaskItem], shared: [SharedReminderRecord],
                         now: Date, calendar: Calendar = .current) -> [Upcoming] {
        var out: [Upcoming] = []
        func add(_ e: ShiftEvent, _ list: [EventReminder]) {
            let target = ReminderTarget.event(e)
            for r in list {
                guard let f = target.fireDate(r, calendar: calendar), f > now else { continue }
                out.append(Upcoming(reminder: r, fire: f, content: ReminderText.event(r, e), alarmTitle: ReminderText.alarmTitle(e)))
            }
        }
        for e in events { add(e, e.reminders ?? []) }
        for s in shared { add(s.event, s.reminders) }
        for t in tasks {
            let target = ReminderTarget.task(t)
            for r in t.reminders ?? [] {
                guard let f = target.fireDate(r, calendar: calendar), f > now else { continue }
                out.append(Upcoming(reminder: r, fire: f, content: ReminderText.task(r, t),
                                    alarmTitle: ReminderText.alarmTitle(r, t)))
            }
        }
        return out.sorted { $0.fire < $1.fire }
    }

    /// 近いものから、種類ごとに上限まで
    static func pick(_ list: [Upcoming], kind: EventReminder.Kind, limit: Int) -> [Upcoming] {
        Array(list.filter { $0.reminder.kind == kind }.prefix(limit))
    }

    private var refreshing = false
    private var rerun = false

    /// 入れ直す(重なって呼ばれたら、1 つずつ順に)
    func refresh(store: Store) async {
        if refreshing {
            rerun = true
            return
        }
        refreshing = true
        repeat {
            rerun = false
            await refreshOnce(store: store)
        } while rerun
        refreshing = false
    }

    /// 起動時に渡した Store で入れ直す(共有カレンダーの予定を読んだとき・直したとき)
    func refreshAttached() {
        guard let store else { return }
        Task { await refresh(store: store) }
    }

    private func refreshOnce(store: Store) async {
        let list = Self.upcoming(events: store.events, tasks: store.tasks,
                                 shared: Array(SharedReminders.all().values), now: Date())
        await syncNotices(Self.pick(list, kind: .notice, limit: Self.noticeLimit))
        await AlarmService.shared.syncReminderAlarms(Self.pick(list, kind: .alarm, limit: Self.alarmLimit))
    }

    private func syncNotices(_ wanted: [Upcoming]) async {
        let center = UNUserNotificationCenter.current()
        let pending = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(Self.noticePrefix) }
        let keep = Set(wanted.map { Self.noticePrefix + $0.reminder.id })
        let stale = pending.filter { !keep.contains($0) }
        if !stale.isEmpty { center.removePendingNotificationRequests(withIdentifiers: stale) }
        guard await noticePermission() == .allowed else { return }
        let cal = Calendar.current
        for u in wanted {
            let content = UNMutableNotificationContent()
            content.title = u.content.title
            content.body = u.content.body
            content.sound = .default
            let comps = cal.dateComponents([.year, .month, .day, .hour, .minute], from: u.fire)
            let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
            // 同じ id で入れ直すと、前のものと入れ替わる
            try? await center.add(UNNotificationRequest(identifier: Self.noticePrefix + u.reminder.id,
                                                        content: content, trigger: trigger))
        }
    }

    // MARK: 許可

    func noticePermission() async -> Permission {
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .authorized, .provisional, .ephemeral: return .allowed
        case .notDetermined: return .notAsked
        default: return .denied
        }
    }

    func requestNoticePermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
    }

    /// 設定アプリの、このアプリの通知の画面
    static var noticeSettingsURL: URL? { URL(string: UIApplication.openNotificationSettingsURLString) }
    /// 設定アプリの、このアプリの画面(アラームの許可)
    static var appSettingsURL: URL? { URL(string: UIApplication.openSettingsURLString) }
}

/// アプリを開いているあいだも、通知を画面の上に出す
final class ReminderNotificationDelegate: NSObject, UNUserNotificationCenterDelegate {
    static let shared = ReminderNotificationDelegate()

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async
        -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }
}
```

`AlarmService.swift` に足す(`playTest` の下):

```swift
    // MARK: 予定に付けたアラーム

    /// 予定に付けたアラームで、いまセットしているもの(id → 鳴る時刻・名前・音・スヌーズの印)。この端末だけ。
    /// 入れ直すかどうかの判定と、片づけで残すアラームに使う
    static let reminderLedgerKey = "reminder-alarm-ledger"

    static func reminderAlarmIds(_ d: UserDefaults = .standard) -> Set<String> {
        Set((d.dictionary(forKey: reminderLedgerKey) as? [String: String] ?? [:]).keys)
    }

    /// 予定に付けたアラームを wanted のとおりにそろえる(なくなったものは消し、変わったものは入れ直す)
    func syncReminderAlarms(_ wanted: [ReminderService.Upcoming]) async {
        guard Self.isSupported else { return }
        let d = UserDefaults.standard
        var ledger = d.dictionary(forKey: Self.reminderLedgerKey) as? [String: String] ?? [:]
        let wantedIds = Set(wanted.map { $0.reminder.id })
        for id in ledger.keys where !wantedIds.contains(id) {
            await cancel(id: id)
            ledger[id] = nil
        }
        let existing = scheduledIds()
        var authorized: Bool?
        for u in wanted {
            let r = u.reminder
            let sound = AlarmSound.resolve(r.sound)
            let snooze = r.snoozeMinutes ?? Self.snoozeMinutes
            let sign = "\(Int(u.fire.timeIntervalSince1970))|\(u.alarmTitle)|\(sound.rawValue)|\(snooze)"
            let present = existing.map { $0.contains(r.id) } ?? true
            if ledger[r.id] == sign && present { continue }
            if authorized == nil { authorized = await authorize() }
            guard authorized == true else { break }
            await cancel(id: r.id)
            ledger[r.id] = await schedule(id: r.id, at: u.fire, title: u.alarmTitle, snooze: snooze, sound: sound) ? sign : nil
        }
        d.set(ledger, forKey: Self.reminderLedgerKey)
    }

    func alarmPermission() -> ReminderService.Permission {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            switch AlarmManager.shared.authorizationState {
            case .authorized: return .allowed
            case .denied: return .denied
            default: return .notAsked
            }
        }
        #endif
        return .denied
    }

    func requestAlarmPermission() async -> Bool { await authorize() }
```

`AlarmService.refresh` を次にする(iOS 26 より前でも、通知は入れ直す。アラームの片づけのあとに、通知を入れ直す):

```swift
    func refresh(store: Store) async {
        guard Self.isSupported else {
            await ReminderService.shared.refresh(store: store)
            return
        }
        if refreshing {
            rerun = true
            return
        }
        refreshing = true
        repeat {
            rerun = false
            await refreshOnce(store: store)
        } while rerun
        refreshing = false
        // 予定に付けた通知・アラームも、続けて入れ直す(予定を直したとき・設定の音を変えたときなど)
        await ReminderService.shared.refresh(store: store)
    }
```

`refreshOnce` の片づけの `let keep = Set(store.alarmEntries.map { $0.id })` を `let keep = Set(store.alarmEntries.map { $0.id }).union(Self.reminderAlarmIds())` にする(予定に付けたアラームを消さない)。

`App.swift` の `let s = Store()` の下に:

```swift
        // 予定に付けた通知: アプリを開いているあいだも出す。共有カレンダーの予定を読んだときの入れ直しに Store を渡す
        UNUserNotificationCenter.current().delegate = ReminderNotificationDelegate.shared
        ReminderService.shared.store = s
```

(`import UserNotifications` を足す)

`SharedEvents.swift` の `apply(_:for:)` の `rebuild()` の下と、`applyOverlay(_:for:)` の `rebuildOverlay()` の下に:

```swift
        // 共有カレンダーの予定に付けた通知の、予定の写しを新しくする(時間が変わっていれば入れ直す)
        if SharedReminders.sync(calendarId: id, events: list) { ReminderService.shared.refreshAttached() }
```

(`applyOverlay` では `id` を `cid` にする)

`project.yml` の `ShiftWidget` の `excludes` に `- ReminderService.swift` を足す。

テストを足す:

```swift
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
```

- [ ] Step 1: 上のとおり書く
- [ ] Step 2: コミット `feat: 予定に付けた通知・アラームを、近いものから iPhone に入れる`

---

### Task 5: 時刻のチップとドラムロールを、部品に取り出す

**Files:** Create `Shift/Views/Editor/TimeWheelField.swift`。Modify `Shift/Views/Sidebar/AlarmEditSheet.swift`

**Interfaces:**
- Produces: `struct TimeWheelField: View` — `init(label: String, minutes: Binding<Int>, isDuration: Bool = false, maxHour: Int = 23, typing: FocusState<Bool>.Binding)`

File: `Shift/Views/Editor/TimeWheelField.swift`

```swift
import SwiftUI

/// 時刻(または「何時間何分前」)のチップと、出したままのドラムロール。チップをタップすると数字キーボードで打てる
/// (予定の編集と同じ打ち方: 4 桁そろうと決まり、4 桁のあとの打鍵は次の打ち始め)。分は 1 分ずつ
struct TimeWheelField: View {
    let label: String
    @Binding var minutes: Int
    /// true なら「◯時間◯◯分 前」、false なら「HH:MM」
    var isDuration = false
    var maxHour = 23
    @FocusState.Binding var typing: Bool
    @State private var typed = ""

    var body: some View {
        Group {
            HStack(spacing: 6) {
                Text(label)
                Spacer(minLength: 0)
                Button {
                    if typing {
                        typing = false
                    } else {
                        typed = String(format: "%02d%02d", minutes / 60, minutes % 60)
                        typing = true
                    }
                } label: {
                    Text(chipText)
                        .font(.app(17).monospacedDigit())
                        .foregroundStyle(typing ? Theme.accent : Color.primary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(typing ? Theme.accent.opacity(0.14) : Color(.tertiarySystemFill),
                                    in: RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.borderless)
                .accessibilityHint("タップで数字を入力")
                if isDuration { Text("前").foregroundStyle(.secondary) }
            }
            .background(alignment: .leading) {
                TextField("", text: typedBinding)
                    .keyboardType(.numberPad)
                    .focused($typing)
                    .frame(width: 1, height: 1)
                    .opacity(0.02)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            wheel
        }
        .onChange(of: typing) { _, on in
            if !on { typed = "" }
        }
    }

    /// チップの表示。数字キーボードで打っている途中なら、打った数字を時刻の形で見せる
    private var chipText: String {
        let h = minutes / 60, m = minutes % 60
        let partial = typing && !typed.isEmpty && typed.count < 4
        if !isDuration {
            guard partial else { return String(format: "%02d:%02d", h, m) }
            return typed.count <= 2 ? typed : String(typed.prefix(2)) + ":" + String(typed.dropFirst(2))
        }
        guard partial else { return String(format: "%d時間%02d分", h, m) }
        return typed.count <= 2 ? typed + "時間" : String(typed.prefix(2)) + "時間" + String(typed.dropFirst(2)) + "分"
    }

    private var wheel: some View {
        let hourBinding = Binding<Int>(get: { minutes / 60 }, set: { setTime(h: $0, m: minutes % 60) })
        let minuteBinding = Binding<Int>(get: { minutes % 60 }, set: { setTime(h: minutes / 60, m: $0) })
        return HStack(spacing: 0) {
            Picker("時", selection: hourBinding) {
                ForEach(0...maxHour, id: \.self) { Text(isDuration ? "\($0)" : String(format: "%02d", $0)).tag($0) }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
            if isDuration {
                Text("時間").font(.app(14)).foregroundStyle(.secondary)
            } else {
                Text(":").font(.app(22, weight: .bold))
            }
            Picker("分", selection: minuteBinding) {
                ForEach(0..<60, id: \.self) { Text(String(format: "%02d", $0)).tag($0) }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
            if isDuration { Text("分前").font(.app(14)).foregroundStyle(.secondary) }
        }
        .frame(height: 150)
        .compositingGroup()
        .clipped()
    }

    private func setTime(h: Int, m: Int) {
        let v = min(max(h, 0), maxHour) * 60 + min(max(m, 0), 59)
        minutes = v
        if typing { typed = String(format: "%02d%02d", v / 60, v % 60) }
    }

    private var typedBinding: Binding<String> {
        Binding(
            get: { typed },
            set: { input in
                var digits = String(input.filter { $0.isASCII && $0.isNumber })
                if digits.count > 4 { digits = String(digits.dropFirst(4).prefix(4)) }
                if digits.isEmpty {
                    setTime(h: 0, m: 0)
                    typed = ""
                } else if digits.count == 4 {
                    let v = Int(digits) ?? 0
                    let h = v / 100, m = v % 100
                    if h <= maxHour, m <= 59 {
                        setTime(h: h, m: m)
                        typed = digits
                    } else {
                        UINotificationFeedbackGenerator().notificationOccurred(.error)
                        typed = String(format: "%02d%02d", minutes / 60, minutes % 60)
                    }
                } else {
                    typed = digits
                }
            })
    }
}
```

`AlarmEditSheet.swift`:
- `@State private var typed = ""` を消す
- `timeSection` の最初の `HStack { ... }.background { TextField ... }` と `wheel` を、`TimeWheelField(label: isClock ? "時刻" : "予定より", minutes: minutesBinding, isDuration: !isClock, maxHour: maxHour, typing: $typing)` にする。`minutesBinding` は `Binding(get: { minutes }, set: { if isClock { clockMinutes = $0 } else { beforeMinutes = $0 } })`
- `chipText`・`wheel`・`setTime`・`typedBinding` を消す
- `keyboardDismissBar { typing = false; typed = "" }` を `keyboardDismissBar { typing = false }` に、`kindBinding` の `typed = ""` を消す

- [ ] Step 1: 上のとおり書く
- [ ] Step 2: コミット `refactor: 時刻のチップとドラムロールを TimeWheelField に取り出す`

---

### Task 6: 通知の欄と、通知を追加する画面

**Files:** Create `Shift/Views/Editor/ReminderSection.swift`、`Shift/Views/Editor/ReminderPickerSheet.swift`

**Interfaces:**
- Consumes: Task 1・2・4・5、`AlarmSoundPicker`、`TwoWayPicker`
- Produces: `struct ReminderSection: View` — `init(reminders: Binding<[EventReminder]>, target: ReminderTarget, isShared: Bool = false)`
- Produces: `struct ReminderPickerSheet: View` — `init(original: EventReminder, isNew: Bool, target: ReminderTarget, isShared: Bool, onSave: @escaping (EventReminder) -> Void)`

File: `Shift/Views/Editor/ReminderSection.swift`

```swift
import SwiftUI

/// 予定・開始締切の編集画面の「通知」の欄。1 件ずつ、名前と届く時刻。タップで直し、赤の − で外す
struct ReminderSection: View {
    @Binding var reminders: [EventReminder]
    let target: ReminderTarget
    var isShared = false

    private struct Editing: Identifiable {
        let id = UUID()
        let reminder: EventReminder
        let isNew: Bool
    }

    @State private var editing: Editing?

    var body: some View {
        Section {
            ForEach(reminders) { r in
                HStack(spacing: 12) {
                    Button {
                        withAnimation { reminders.removeAll { $0.id == r.id } }
                    } label: {
                        Image(systemName: "minus.circle.fill")
                            .font(.system(size: 20))
                            .foregroundStyle(.red)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("この通知を外す")
                    Button { editing = Editing(reminder: r, isNew: false) } label: {
                        HStack(spacing: 10) {
                            Image(systemName: r.kind == .alarm ? "alarm" : "bell")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(r.kind == .alarm ? Theme.alarm : Theme.accent)
                                .frame(width: 30, height: 30)
                                .background((r.kind == .alarm ? Theme.alarm : Theme.accent).opacity(0.14), in: Circle())
                            VStack(alignment: .leading, spacing: 1) {
                                Text(target.label(r)).foregroundStyle(.primary)
                                Text(fireLine(r))
                                    .font(.app(12))
                                    .foregroundStyle(isPast(r) ? Color.red : Color.secondary)
                            }
                            Spacer(minLength: 0)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("タップで変更")
                }
            }
            Button { editing = Editing(reminder: target.defaultReminder(), isNew: true) } label: {
                Label("通知を追加", systemImage: "plus.circle.fill")
            }
        } header: {
            Text("通知")
        } footer: {
            Text(target.isTask
                 ? "開始・締切の時間を変えると、「○分前」の通知も付いていきます。完了にすると届きません。"
                 : "予定の時間を変えると、「○分前」の通知も付いていきます。")
        }
        .sheet(item: $editing) { ed in
            ReminderPickerSheet(original: ed.reminder, isNew: ed.isNew, target: target, isShared: isShared) { saved in
                if let i = reminders.firstIndex(where: { $0.id == saved.id }) {
                    reminders[i] = saved
                } else {
                    reminders.append(saved)
                }
            }
        }
    }

    private func isPast(_ r: EventReminder) -> Bool {
        guard let d = target.fireDate(r) else { return false }
        return d <= Date()
    }

    private func fireLine(_ r: EventReminder) -> String {
        guard let d = target.fireDate(r) else {
            if case .task(let t) = target, t.done { return "完了しているので届きません" }
            return "届きません"
        }
        let s = ReminderText.dateText(d) + (r.kind == .alarm ? " にアラーム" : " に通知")
        return d <= Date() ? s + "(過ぎています)" : s
    }
}
```

File: `Shift/Views/Editor/ReminderPickerSheet.swift`

```swift
import SwiftUI

/// 通知を追加・直す画面。通知 / アラーム、予定前 / 時刻指定(開始・締切は、開始 / 締切も)。
/// 許可がオフのときは赤字で知らせ、設定アプリへの案内を出して、追加できないようにする
struct ReminderPickerSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    let original: EventReminder
    let isNew: Bool
    let target: ReminderTarget
    var isShared = false
    let onSave: (EventReminder) -> Void

    @State private var kind: EventReminder.Kind
    @State private var timing: EventReminder.Timing
    @State private var anchor: EventReminder.Anchor?
    /// 予定前のチップで選んだ分。nil は「その他」
    @State private var preset: Int?
    @State private var otherMinutes: Int
    @State private var daysBefore: Int
    @State private var clockMinutes: Int
    @State private var snoozeOn: Bool
    @State private var snooze: Int
    @State private var sound: AlarmSound?
    @State private var permission: ReminderService.Permission = .allowed
    @FocusState private var typing: Bool

    init(original: EventReminder, isNew: Bool, target: ReminderTarget, isShared: Bool = false,
         onSave: @escaping (EventReminder) -> Void) {
        self.original = original
        self.isNew = isNew
        self.target = target
        self.isShared = isShared
        self.onSave = onSave
        let r = original
        let a = target.resolvedAnchor(r.anchor)
        _kind = State(initialValue: AlarmService.isSupported ? r.kind : .notice)
        _anchor = State(initialValue: a)
        _timing = State(initialValue: target.hasTime(a) ? r.timing : .clock)
        let isPreset = EventReminder.presetMinutes.contains(r.minutes)
        _preset = State(initialValue: r.timing == .before ? (isPreset ? r.minutes : nil) : 60)
        _otherMinutes = State(initialValue: r.timing == .before && !isPreset ? min(r.minutes, 23 * 60 + 59) : 90)
        _daysBefore = State(initialValue: r.timing == .clock ? r.daysBefore : 1)
        _clockMinutes = State(initialValue: r.timing == .clock ? r.minutes : 21 * 60)
        let s = r.snoozeMinutes ?? AlarmService.snoozeMinutes
        _snoozeOn = State(initialValue: s > 0)
        _snooze = State(initialValue: AlarmService.snoozeOptions.contains(s) ? s : 9)
        _sound = State(initialValue: r.sound)
    }

    private var timed: Bool { target.hasTime(anchor) }
    private var effectiveTiming: EventReminder.Timing { timed ? timing : .clock }
    private var baseWord: String { target.baseWord(anchor) }
    private var blocked: Bool { permission == .denied }

    private var built: EventReminder {
        var r = original
        r.kind = kind
        r.anchor = target.isTask ? anchor : nil
        r.timing = effectiveTiming
        if effectiveTiming == .before {
            r.minutes = preset ?? otherMinutes
            r.daysBefore = 0
        } else {
            r.minutes = clockMinutes
            r.daysBefore = daysBefore
        }
        r.snoozeMinutes = kind == .alarm ? (snoozeOn ? snooze : 0) : nil
        r.soundId = kind == .alarm ? sound?.rawValue : nil
        return r
    }

    var body: some View {
        NavigationStack {
            Form {
                if AlarmService.isSupported {
                    Section {
                        TwoWayPicker("種類", selection: $kind,
                                     first: ("通知", EventReminder.Kind.notice), second: ("アラーム", EventReminder.Kind.alarm))
                    } footer: {
                        Text(kind == .alarm ? "iPhoneのアラームが鳴ります。\n※サイレントモードでも音が鳴ります。" : "プッシュ通知でお知らせします。")
                    }
                }
                if blocked { permissionSection }
                if target.anchors.count == 2 {
                    Section {
                        TwoWayPicker("基準", selection: anchorBinding,
                                     first: ("開始", EventReminder.Anchor.start), second: ("締切", EventReminder.Anchor.due))
                    } header: {
                        Text("基準")
                    }
                }
                if timed {
                    Section {
                        TwoWayPicker("決め方", selection: $timing,
                                     first: ("\(baseWord)前", EventReminder.Timing.before), second: ("時刻指定", EventReminder.Timing.clock))
                    }
                }
                if effectiveTiming == .before { beforeSection } else { clockSection }
                Section {
                    LabeledContent(kind == .alarm ? "鳴る時刻" : "届く時刻") {
                        Text(fireText)
                            .font(.app(15, weight: .bold).monospacedDigit())
                            .foregroundStyle(fireIsPast ? Color.red : Color.primary)
                    }
                } footer: {
                    if effectiveTiming == .before {
                        Label("\(baseWord)の時間が変わると、\(kind == .alarm ? "アラーム" : "通知")の時刻も自動で変わります",
                              systemImage: "exclamationmark.circle")
                            .font(.app(12, weight: .bold))
                            .foregroundStyle(Color.red)
                    }
                }
                if kind == .alarm { alarmSection }
                if !target.isTask {
                    Section {} footer: {
                        Text("共有カレンダーの予定に付けても、届くのは自分の端末だけです。"
                             + (isShared ? "\n共有カレンダーの予定は、カレンダーを開いたときに時刻を合わせ直します。" : ""))
                    }
                }
            }
            .navigationTitle(isNew ? "通知を追加" : "通知を編集")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("キャンセル") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isNew ? "追加" : "保存") { Task { await save() } }
                        .disabled(blocked)
                }
            }
            .keyboardDismissBar { typing = false }
            .task { await checkPermission() }
            .onChange(of: kind) { _, _ in Task { await checkPermission() } }
        }
        .presentationDetents([.large])
    }

    // MARK: 予定前

    private var beforeSection: some View {
        Section {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                ForEach(EventReminder.presetMinutes, id: \.self) { m in
                    chip(presetTitle(m), selected: preset == m) {
                        preset = m
                        typing = false
                    }
                }
                chip("その他", selected: preset == nil) { preset = nil }
            }
            .padding(.vertical, 4)
            if preset == nil {
                TimeWheelField(label: "\(baseWord)より", minutes: $otherMinutes, isDuration: true, maxHour: 23, typing: $typing)
            }
        }
    }

    private func presetTitle(_ m: Int) -> String {
        if m == 0 { return "\(baseWord)の時刻" }
        if m == 1440 { return "1日前" }
        return ReminderMath.durationText(m) + "前"
    }

    // MARK: 時刻指定

    private var clockSection: some View {
        Section {
            HStack(spacing: 8) {
                ForEach(EventReminder.dayChoices, id: \.self) { d in
                    chip(ReminderMath.dayName(d), selected: daysBefore == d) { daysBefore = d }
                }
            }
            .padding(.vertical, 4)
            TimeWheelField(label: "時刻", minutes: $clockMinutes, isDuration: false, maxHour: 23, typing: $typing)
        } header: {
            Text(target.isTask ? "\(baseWord)の日から" : "予定の日から")
        }
    }

    // MARK: アラーム

    private var alarmSection: some View {
        Section {
            NavigationLink {
                AlarmSoundPicker(selection: $sound, allowsSetting: true)
            } label: {
                LabeledContent("音", value: sound?.title ?? "設定と同じ(\(AlarmSound.current().title))")
            }
            Toggle("スヌーズ", isOn: $snoozeOn)
            if snoozeOn {
                Picker("長さ", selection: $snooze) {
                    ForEach(AlarmService.snoozeOptions, id: \.self) { Text("\($0)分").tag($0) }
                }
                .pickerStyle(.segmented)
            }
        }
    }

    // MARK: 許可

    private var permissionSection: some View {
        Section {
            Label(kind == .alarm
                  ? "アラームが許可されていないので、セットできません。設定アプリで「アラーム」をオンにしてください。"
                  : "プッシュ通知がオフになっているので、セットできません。設定アプリで「通知」をオンにしてください。",
                  systemImage: "exclamationmark.circle")
                .font(.app(13, weight: .bold))
                .foregroundStyle(Color.red)
            Button("設定アプリを開く") {
                if let url = kind == .alarm ? ReminderService.appSettingsURL : ReminderService.noticeSettingsURL {
                    openURL(url)
                }
            }
        }
    }

    private func checkPermission() async {
        permission = kind == .alarm ? AlarmService.shared.alarmPermission() : await ReminderService.shared.noticePermission()
    }

    private func save() async {
        if permission == .notAsked {
            let ok = kind == .alarm
                ? await AlarmService.shared.requestAlarmPermission()
                : await ReminderService.shared.requestNoticePermission()
            if !ok {
                permission = .denied
                return
            }
            permission = .allowed
        }
        onSave(built)
        dismiss()
    }

    // MARK: 部品

    private var anchorBinding: Binding<EventReminder.Anchor> {
        Binding(get: { anchor ?? .due }, set: { anchor = $0 })
    }

    private var fireDate: Date? { target.fireDate(built) }
    private var fireIsPast: Bool { fireDate.map { $0 <= Date() } ?? false }

    private var fireText: String {
        guard let d = fireDate else {
            if case .task(let t) = target, t.done { return "完了しているので届きません" }
            return "—"
        }
        let s = ReminderText.dateText(d)
        return d <= Date() ? s + "(過ぎています)" : s
    }

    private func chip(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.app(14, weight: .bold))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .foregroundStyle(selected ? Theme.onAccent : Color.primary)
                .frame(maxWidth: .infinity, minHeight: 40)
                .background(selected ? Theme.accent : Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
        }
        .buttonStyle(.borderless)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
```

- [ ] Step 1: 上のとおり書く
- [ ] Step 2: コミット `feat: 通知の欄と、通知を追加する画面を足す`

---

### Task 7: 「+ 通知」のチップと、3 つの編集画面につなぐ

**Files:** Modify `AttachmentFields.swift`、`EventEditor.swift`、`TaskEditor.swift`、`SharedEventEditor.swift`

**Interfaces:**
- Consumes: Task 3・6
- Produces: `AttachmentFields(… reminderChip: (() -> Void)? = nil)`

`AttachmentFields.swift`:
- `var onFieldFocus` の下に `/// 「+ 通知」のチップを押したとき(nil ならチップを出さない)` + `var reminderChip: (() -> Void)?`
- `init` の引数の最後に `reminderChip: (() -> Void)? = nil`、本体に `self.reminderChip = reminderChip`
- チップの `ForEach` の下に、同じ見た目で `if let reminderChip { Button { reminderChip() } label: { Text("+ 通知") … }.buttonStyle(.borderless) }`
- `frame(minHeight:)` と `listRowInsets` の条件 `openKinds.count < Self.order.count` を `showsChipRow`(`openKinds.count < Self.order.count || reminderChip != nil`)にする

`EventEditor.swift`:
- `@State private var reminders: [EventReminder]` と `@State private var showReminders: Bool`。`init` で `original.reminders ?? []` と `!(original.reminders ?? []).isEmpty`
- 通知を付けられるのは `canRemind`(`!favoriteMode && onCommit == nil && hasDate`)
- `AttachmentFields(…, reminderChip: canRemind && !showReminders ? { withAnimation { showReminders = true } } : nil)`
- その下に `if canRemind && showReminders { ReminderSection(reminders: $reminders, target: .event(build())) }`
- `build()` の最後に `e.reminders = (favoriteMode || reminders.isEmpty) ? nil : reminders`

`TaskEditor.swift`: 同じ(`canRemind` は `onCommit == nil && (hasStart || hasDue)`、`target: .task(build())`、`build()` で `t.reminders = reminders.isEmpty ? nil : reminders`)

`SharedEventEditor.swift`:
- `reminders` は `SharedReminders.reminders(for: target.event.id)` から。`canRemind` は `hasDate`
- `ReminderSection(reminders: $reminders, target: .event(SharedReminders.record(built(), calendarId: "", reminders: []).event), isShared: true)`
- 保存できたら `SharedReminders.save(e, calendarId: savedCalendarId, reminders: reminders)` と `ReminderService.shared.refreshAttached()`(`savedCalendarId` は、保存先を変えたときは `flow.destination`、それ以外は `attachmentCalendarId ?? ""`)
- 削除できたら `SharedReminders.remove(eventId: target.event.id)` と `ReminderService.shared.refreshAttached()`

- [ ] Step 1: 上のとおり書く
- [ ] Step 2: コミット `feat: 予定・開始締切・共有の予定の編集画面に「+ 通知」を足す`

---

### Task 8: GitHub Actions で確かめる → TestFlight

- [ ] Step 1: ユーザーに確かめてから push し、`ios-test` の結果を見る(失敗したらログを読んで直す)
- [ ] Step 2: アラーム音とまとめて、ユーザーに確かめてから `testflight-v3-78` で 1 回ビルド。設計書の「実機」の項目を確かめる
