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
