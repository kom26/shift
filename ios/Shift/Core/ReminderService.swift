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
