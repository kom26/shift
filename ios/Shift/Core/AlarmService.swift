import Foundation
import SwiftUI
#if canImport(AlarmKit)
import ActivityKit
import AlarmKit
#endif

#if canImport(AlarmKit)
struct ShiftAlarmMetadata: AlarmMetadata {}
#endif

/// iPhone の本物のアラーム(iOS 26 の AlarmKit)をセット・解除する
@MainActor
final class AlarmService {
    static let shared = AlarmService()

    enum Outcome: Equatable {
        case set, removed
        case noShift, past, denied, unsupported, failed
        /// 同じ日に、同じアラームがもうある(予定一覧の「アラームを追加」から)
        case duplicate
    }

    /// 設定のスヌーズの分数(0 はスヌーズなし)。これからセットするアラームに使う
    static let snoozeKey = "alarmSnoozeMinutes"
    /// 選べるスヌーズの分数(オフは、アラームのページのトグルで)
    static let snoozeOptions = [5, 9, 10, 15, 20]

    static var snoozeMinutes: Int {
        UserDefaults.standard.object(forKey: snoozeKey) as? Int ?? 9
    }

    static var isSupported: Bool {
        if #available(iOS 26.0, *) { return true }
        return false
    }

    /// stamp のアラームを日付 ds にセットする。すでにあれば解除する
    func toggle(spec: AlarmPreset, on ds: String, store: Store) async -> Outcome {
        guard Self.isSupported else { return .unsupported }
        if let existing = store.alarmEntry(matching: spec, on: ds) {
            await cancel(id: existing.id)
            store.removeAlarmEntry(id: existing.id)
            return .removed
        }
        guard let fire = AlarmMath.fireDate(preset: spec, on: ds, events: store.events) else { return .noShift }
        guard fire > Date() else { return .past }
        guard await authorize() else { return .denied }
        let id = UUID().uuidString
        let snooze = Self.snoozeMinutes
        let title = AlarmMath.title(preset: spec, on: ds, basisEventId: nil, events: store.events)
        // スタンプでかけるアラームは、いつも「設定と同じ」の音
        let sound = AlarmSound.resolve(nil)
        guard await schedule(id: id, at: fire, title: title, snooze: snooze, sound: sound) else { return .failed }
        store.addAlarmEntry(AlarmEntry(id: id, kind: spec.kind, minutes: spec.minutes, date: ds,
                                       fireTime: fire.timeIntervalSince1970, snoozeMinutes: snooze, title: title,
                                       appliedSoundId: sound.rawValue))
        return .set
    }

    /// 予定一覧の「アラームを追加」から、日付 ds に新しくアラームをかける(スタンプと違って、同じものがあっても解除しない)
    /// sound はアラームごとに選んだ音。nil は「設定と同じ」
    func add(spec: AlarmPreset, on ds: String, basisEventId: String?, snooze: Int, sound entrySound: AlarmSound?,
             store: Store) async -> Outcome {
        guard Self.isSupported else { return .unsupported }
        let basis = spec.kind == .beforeShift ? basisEventId : nil
        if store.alarmEntries.contains(where: {
            $0.date == ds && $0.kind == spec.kind && $0.minutes == spec.minutes && $0.basisEventId == basis
        }) { return .duplicate }
        guard let fire = AlarmMath.fireDate(preset: spec, on: ds, events: store.events, basisEventId: basis) else { return .noShift }
        guard fire > Date() else { return .past }
        guard await authorize() else { return .denied }
        let id = UUID().uuidString
        let title = AlarmMath.title(preset: spec, on: ds, basisEventId: basis, events: store.events)
        let sound = AlarmSound.resolve(entrySound)
        guard await schedule(id: id, at: fire, title: title, snooze: snooze, sound: sound) else { return .failed }
        store.addAlarmEntry(AlarmEntry(id: id, kind: spec.kind, minutes: spec.minutes, date: ds,
                                       fireTime: fire.timeIntervalSince1970, snoozeMinutes: snooze,
                                       basisEventId: basis, title: title,
                                       soundId: entrySound?.rawValue, appliedSoundId: sound.rawValue))
        return .set
    }

    /// セット済みのアラームの内容(時刻・予定前の長さ・基準の予定・スヌーズ・音)を直す。鳴る時刻は、その日の予定から決め直す。
    /// sound はアラームごとに選んだ音。nil は「設定と同じ」
    func update(_ entry: AlarmEntry, spec: AlarmPreset, basisEventId: String?, snooze: Int, sound entrySound: AlarmSound?,
                store: Store) async -> Outcome {
        guard Self.isSupported else { return .unsupported }
        let basis = spec.kind == .beforeShift ? basisEventId : nil
        guard let fire = AlarmMath.fireDate(preset: spec, on: entry.date, events: store.events, basisEventId: basis) else { return .noShift }
        guard fire > Date() else { return .past }
        guard await authorize() else { return .denied }
        await cancel(id: entry.id)
        let title = AlarmMath.title(preset: spec, on: entry.date, basisEventId: basis, events: store.events)
        let sound = AlarmSound.resolve(entrySound)
        guard await schedule(id: entry.id, at: fire, title: title, snooze: snooze, sound: sound) else {
            // 実体のない記録を残さない
            store.removeAlarmEntry(id: entry.id)
            return .failed
        }
        store.updateAlarmEntry(AlarmEntry(id: entry.id, kind: spec.kind, minutes: spec.minutes, date: entry.date,
                                          fireTime: fire.timeIntervalSince1970, snoozeMinutes: snooze,
                                          basisEventId: basis, title: title,
                                          soundId: entrySound?.rawValue, appliedSoundId: sound.rawValue))
        return .set
    }

    /// セット済みのアラームを削除する
    func remove(_ entry: AlarmEntry, store: Store) async {
        await cancel(id: entry.id)
        store.removeAlarmEntry(id: entry.id)
    }

    private var refreshing = false
    private var rerun = false

    /// テストで鳴らすまでの秒数(画面を消す時間をとる)
    static let testDelay: TimeInterval = 10
    /// テストで入れたアラームの id と、鳴る時刻。記録には入れないので、片づけで消さないよう覚えておく
    private var testAlarms: [String: Date] = [:]

    /// 片づけで残すアラームか。記録にあるもの、または鳴ってから 5 分以内のテストのアラーム。
    /// 計算だけで、クラスの中の値に触らないので、どこからでも呼べるようにする(テストからも)
    nonisolated static func keepsScheduled(id: String, entryIds: Set<String>, testAlarms: [String: Date], now: Date) -> Bool {
        if entryIds.contains(id) { return true }
        guard let fire = testAlarms[id] else { return false }
        return now < fire.addingTimeInterval(300)
    }

    /// いま選んでいる音で、10 秒後に本物のアラームを 1 回だけ鳴らす(音・音量・震え方を本番どおりに確かめる)
    func playTest(sound: AlarmSound) async -> Outcome {
        guard Self.isSupported else { return .unsupported }
        guard await authorize() else { return .denied }
        let id = UUID().uuidString
        let fire = Date().addingTimeInterval(Self.testDelay)
        guard await schedule(id: id, at: fire, title: "テスト(\(sound.title))", snooze: 0, sound: sound) else { return .failed }
        testAlarms[id] = fire
        return .set
    }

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

    /// 起動時・復帰時・予定を直したときの同期。過ぎた記録を消し、予定前のアラームは予定の変更に合わせて入れ直す。
    /// 重なって呼ばれたときは、1 つずつ順に行う(同じアラームを二重に入れ直さないため)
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

    /// iCloud 経由で引き継いだ記録で、この端末に実体がないアラームは、許可を取ってから入れ直す
    private func refreshOnce(store: Store) async {
        store.pruneAlarmEntries()
        let existing = scheduledIds()
        var authorized: Bool?
        for e in store.alarmEntries {
            let spec = AlarmPreset(kind: e.kind, minutes: e.minutes)
            let fire: Date
            if e.kind == .beforeShift {
                guard let f = AlarmMath.fireDate(preset: spec, on: e.date, events: store.events,
                                                 basisEventId: e.basisEventId), f > Date() else {
                    await cancel(id: e.id)
                    store.removeAlarmEntry(id: e.id)
                    continue
                }
                fire = f
            } else {
                fire = Date(timeIntervalSince1970: e.fireTime)
            }
            // 予定前は、基準の予定名(と開始)を出す。予定名が変わったり、いちばん早い予定が入れ替わったりしたら入れ直す
            let title = AlarmMath.title(preset: spec, on: e.date, basisEventId: e.basisEventId, events: store.events)
            let snooze = e.snoozeMinutes ?? Self.snoozeMinutes
            // 「設定と同じ」のアラームは、設定の音が変わったら(別の端末で変えたときも)入れ直す
            let sound = AlarmSound.resolve(e.sound)
            let soundChanged = e.appliedSoundId != sound.rawValue
            let missing = existing.map { !$0.contains(e.id) } ?? false
            if missing {
                if authorized == nil { authorized = await authorize() }
                guard authorized == true,
                      await schedule(id: e.id, at: fire, title: title, snooze: snooze, sound: sound) else { continue }
                if abs(fire.timeIntervalSince1970 - e.fireTime) >= 1 || e.title != title || soundChanged {
                    store.updateAlarmScheduled(id: e.id, fireTime: fire.timeIntervalSince1970,
                                               title: title, appliedSoundId: sound.rawValue)
                }
            } else if (e.kind == .beforeShift && abs(fire.timeIntervalSince1970 - e.fireTime) >= 1)
                        || e.title != title || soundChanged {
                await cancel(id: e.id)
                if await schedule(id: e.id, at: fire, title: title, snooze: snooze, sound: sound) {
                    store.updateAlarmScheduled(id: e.id, fireTime: fire.timeIntervalSince1970,
                                               title: title, appliedSoundId: sound.rawValue)
                } else {
                    store.removeAlarmEntry(id: e.id)
                }
            }
        }
        // 別の端末で解除されたアラームが、この端末に残っていれば消す(テストで鳴らしたものは残す)
        if let existing {
            // 予定に付けたアラームも消さない
            let keep = Set(store.alarmEntries.map { $0.id }).union(Self.reminderAlarmIds())
            let now = Date()
            testAlarms = testAlarms.filter { now < $0.value.addingTimeInterval(300) }
            for id in existing where !Self.keepsScheduled(id: id, entryIds: keep, testAlarms: testAlarms, now: now) {
                await cancel(id: id)
            }
        }
    }

    /// この端末の AlarmKit にセット済みのアラームの id。取得できなければ nil
    private func scheduledIds() -> Set<String>? {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            guard let list = try? AlarmManager.shared.alarms else { return nil }
            return Set(list.map { $0.id.uuidString })
        }
        #endif
        return nil
    }

    // MARK: AlarmKit

    private func authorize() async -> Bool {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            let manager = AlarmManager.shared
            switch manager.authorizationState {
            case .authorized: return true
            case .denied: return false
            default:
                return (try? await manager.requestAuthorization()) == .authorized
            }
        }
        #endif
        return false
    }

    private func schedule(id: String, at date: Date, title titleText: String, snooze snoozeMinutes: Int,
                          sound: AlarmSound) async -> Bool {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *), let uuid = UUID(uuidString: id) {
            let title = LocalizedStringResource(stringLiteral: titleText)
            // スヌーズ(0 ならボタンを出さない)。押すと、その分あとにもう一度鳴る
            let snooze: AlarmButton? = snoozeMinutes > 0
                ? AlarmButton(text: LocalizedStringResource(stringLiteral: "スヌーズ"),
                              textColor: Color.white, systemImageName: "zzz")
                : nil
            let alert: AlarmPresentation.Alert
            if #available(iOS 26.1, *) {
                alert = AlarmPresentation.Alert(title: title, secondaryButton: snooze,
                                                secondaryButtonBehavior: snooze == nil ? nil : .countdown)
            } else {
                let stop = AlarmButton(text: LocalizedStringResource(stringLiteral: "停止"),
                                       textColor: Color.white, systemImageName: "stop.circle")
                alert = AlarmPresentation.Alert(title: title, stopButton: stop, secondaryButton: snooze,
                                                secondaryButtonBehavior: snooze == nil ? nil : .countdown)
            }
            let attributes = AlarmAttributes<ShiftAlarmMetadata>(
                presentation: AlarmPresentation(alert: alert),
                metadata: ShiftAlarmMetadata(),
                tintColor: Color.orange)
            let countdown = snoozeMinutes > 0
                ? Alarm.CountdownDuration(preAlert: nil, postAlert: TimeInterval(snoozeMinutes * 60))
                : nil
            // 同梱した音を拡張子つきで渡す。ファイルが見つからなければ、起きられないことがないよう標準の音
            let alertSound: AlertConfiguration.AlertSound
            if let name = sound.fileName, Bundle.main.url(forResource: name, withExtension: nil) != nil {
                alertSound = .named(name)
            } else {
                alertSound = .default
            }
            let config = AlarmManager.AlarmConfiguration<ShiftAlarmMetadata>(
                countdownDuration: countdown, schedule: .fixed(date), attributes: attributes,
                stopIntent: nil, secondaryIntent: nil, sound: alertSound)
            do {
                _ = try await AlarmManager.shared.schedule(id: uuid, configuration: config)
                return true
            } catch {
                return false
            }
        }
        #endif
        return false
    }

    private func cancel(id: String) async {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *), let uuid = UUID(uuidString: id) {
            try? AlarmManager.shared.cancel(id: uuid)
        }
        #endif
    }
}
