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
