import Foundation

/// アラームのひな形。「時刻」(毎回同じ時刻) か「予定の○分前」
struct AlarmPreset: Codable, Identifiable, Equatable {
    enum Kind: String, Codable { case clock, beforeShift }

    var id: String = UUID().uuidString
    var kind: Kind
    /// clock: 0時からの分(例 6:30 → 390)。beforeShift: 開始の何分前か
    var minutes: Int

    /// バーに出す表記(例「6:30」「予定3時間前」)
    var label: String {
        switch kind {
        case .clock:
            return String(format: "%d:%02d", minutes / 60, minutes % 60)
        case .beforeShift:
            let h = minutes / 60, m = minutes % 60
            if h == 0 { return "予定\(m)分前" }
            return m == 0 ? "予定\(h)時間前" : "予定\(h)時間\(m)分前"
        }
    }
}

/// 実際にセットしたアラーム1件(AlarmKit の id と対応)
struct AlarmEntry: Codable, Identifiable, Equatable {
    /// AlarmKit に渡した UUID 文字列
    var id: String
    var kind: AlarmPreset.Kind
    /// AlarmPreset.minutes と同じ(時刻なら0時からの分、シフト前なら何分前か)
    var minutes: Int
    /// 基準になる日(時刻: かけた日 / シフト前: シフトのある日)
    var date: String
    /// 実際に鳴らす時刻(秒単位の Unix 時間)
    var fireTime: TimeInterval
    /// このアラームのスヌーズの分数(0 はなし)。nil は、セットした当時の設定(古い記録)
    var snoozeMinutes: Int? = nil
    /// 予定前で、基準にする予定の id。nil は「その日いちばん早い予定」(古い記録もこれ)
    var basisEventId: String? = nil
    /// 鳴ったときに出している名前(予定前なら「カフェ バイト(9:30〜)」)。予定名が変わったら入れ直すために覚えておく
    var title: String? = nil
    /// アラームごとに選んだ音の id(AlarmSound の rawValue)。nil は「設定と同じ」(前からある記録もこれ)。
    /// 新しい版で増えた音を古い版が読んでも壊れないよう、enum ではなく文字で持つ
    var soundId: String? = nil
    /// いまセットしている音の id。設定の音が変わったら入れ直すために覚えておく
    var appliedSoundId: String? = nil

    /// アラームごとに選んだ音。知らない id は nil(設定と同じ)
    var sound: AlarmSound? { soundId.flatMap(AlarmSound.init(rawValue:)) }
}

enum AlarmMath {
    /// その日の0:00 から minutes 分後の日時(ローカル時刻)
    static func date(on ds: String, minutes: Int, calendar: Calendar = .current) -> Date? {
        guard let day = Rules.parse(ds) else { return nil }
        let start = calendar.startOfDay(for: day)
        return calendar.date(byAdding: .minute, value: minutes, to: start)
    }

    /// その日に始まる、時刻つき・配置済みの予定(開始の早い順)。予定前の基準に選べる予定
    static func basisEvents(on ds: String, events: [ShiftEvent]) -> [ShiftEvent] {
        events
            .filter { $0.placed && !$0.allDay && $0.startDate == ds && Rules.minutes($0.startTime) != nil }
            .sorted { (Rules.minutes($0.startTime) ?? 0) < (Rules.minutes($1.startTime) ?? 0) }
    }

    /// その日の時刻つき・配置済みの予定のうち、いちばん早い開始(0時からの分)。なければ nil
    static func earliestStartMinutes(on ds: String, events: [ShiftEvent]) -> Int? {
        basisEvents(on: ds, events: events).first.flatMap { Rules.minutes($0.startTime) }
    }

    /// 予定前の基準にする開始(0時からの分。24:00 開始なら 1440)。
    /// 基準の予定が消えたり、別の日に動いたりしたときは、その日いちばん早い予定に戻す
    static func basisStartMinutes(on ds: String, basisEventId: String?, events: [ShiftEvent]) -> Int? {
        let list = basisEvents(on: ds, events: events)
        if let id = basisEventId, let e = list.first(where: { $0.id == id }) {
            return Rules.minutes(e.startTime)
        }
        return list.first.flatMap { Rules.minutes($0.startTime) }
    }

    /// 予定前の基準になる予定。選んだ予定がその日になければ、その日いちばん早い予定
    static func basisEvent(on ds: String, basisEventId: String?, events: [ShiftEvent]) -> ShiftEvent? {
        let list = basisEvents(on: ds, events: events)
        if let id = basisEventId, let e = list.first(where: { $0.id == id }) { return e }
        return list.first
    }

    /// 鳴ったときに出す名前。時刻指定は「アラーム 6:30」、予定前は基準の予定名と開始(「カフェ バイト(9:30〜)」)。
    /// 予定前で基準の予定が見つからなければ「予定2時間前」
    static func title(preset: AlarmPreset, on ds: String, basisEventId: String?, events: [ShiftEvent]) -> String {
        guard preset.kind == .beforeShift else { return "アラーム " + preset.label }
        guard let e = basisEvent(on: ds, basisEventId: basisEventId, events: events),
              let m = Rules.minutes(e.startTime) else { return preset.label }
        let name = e.title.trimmingCharacters(in: .whitespacesAndNewlines)
        return (name.isEmpty ? "予定" : name) + String(format: "(%d:%02d〜)", m / 60, m % 60)
    }

    /// アラームを鳴らす日時。beforeShift でその日に予定がなければ nil
    static func fireDate(preset: AlarmPreset, on ds: String, events: [ShiftEvent],
                         basisEventId: String? = nil, calendar: Calendar = .current) -> Date? {
        switch preset.kind {
        case .clock:
            return date(on: ds, minutes: preset.minutes, calendar: calendar)
        case .beforeShift:
            guard let s = basisStartMinutes(on: ds, basisEventId: basisEventId, events: events) else { return nil }
            return date(on: ds, minutes: s - preset.minutes, calendar: calendar)
        }
    }
}
