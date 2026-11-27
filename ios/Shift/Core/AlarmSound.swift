import Foundation

/// アラームで鳴らす音。system は iPhone の標準の音。vibrate は無音のファイルを鳴らして、振動だけにする
/// (AlarmKit に無音の選択肢がないため)。音は scripts/alarm-sounds/generate.py で合成して同梱している
enum AlarmSound: String, CaseIterable, Identifiable {
    case system, beep, bell, marimba, bird, rise, strong, buzzer, latin, ethnic, taiko, vibrate

    var id: String { rawValue }

    /// 設定の音(アプリ全体の初期の音)。アカウントで引き継ぐ
    static let settingKey = "alarmSound"
    /// 試聴の音量(0〜1)。端末ごとに感じ方が違うので、引き継がない
    static let previewVolumeKey = "alarmPreviewVolume"

    var title: String {
        switch self {
        case .system: return "iPhoneの標準の音"
        case .beep: return "デジタル"
        case .bell: return "ドアチャイム"
        case .marimba: return "朝のメロディ"
        case .bird: return "さえずり"
        case .rise: return "夜明け"
        case .strong: return "スクランブル"
        case .buzzer: return "ブザー"
        case .latin: return "ラテン"
        case .ethnic: return "民族"
        case .taiko: return "太鼓"
        case .vibrate: return "バイブだけ"
        }
    }

    /// 同梱したファイルの名前(拡張子つき。AlarmKit には拡張子まで渡す)。system は nil
    var fileName: String? { self == .system ? nil : rawValue + ".caf" }

    /// 設定の音。知らない値や未設定は、iPhone の標準の音
    static func current(_ defaults: UserDefaults = .standard) -> AlarmSound {
        defaults.string(forKey: settingKey).flatMap(AlarmSound.init(rawValue:)) ?? .system
    }

    /// アラームで実際に鳴らす音。アラームごとの音がなければ(設定と同じ)、設定の音
    static func resolve(_ entrySound: AlarmSound?, defaults: UserDefaults = .standard) -> AlarmSound {
        entrySound ?? current(defaults)
    }
}
