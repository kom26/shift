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
