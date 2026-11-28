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
