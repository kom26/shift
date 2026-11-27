import SwiftUI

/// アラームの音の一覧。行をタップで選んで、その音を最後まで試聴する(流れている行をもう一度タップで止める)。
/// 上に試聴の音量、下に「テストで鳴らす」。設定の画面と、アラームごとの画面で使う
struct AlarmSoundPicker: View {
    @Binding var selection: AlarmSound?
    /// true なら、いちばん上に「設定と同じ」(selection の nil)を出す(アラームごとの画面)
    let allowsSetting: Bool

    @AppStorage(AlarmSound.previewVolumeKey) private var volume = 0.3
    @State private var preview = AlarmSoundPreview()
    @State private var testMessage: String?

    /// いま選んでいる音で、実際に鳴る音
    private var resolved: AlarmSound { AlarmSound.resolve(selection) }

    var body: some View {
        Form {
            Section {
                HStack(spacing: 10) {
                    Image(systemName: "speaker.fill").foregroundStyle(.secondary)
                    Slider(value: $volume, in: 0...1)
                        .onChange(of: volume) { _, v in preview.setVolume(Float(v)) }
                    Image(systemName: "speaker.wave.3.fill").foregroundStyle(.secondary)
                }
            } footer: {
                Text("試聴の音量です。アラームはiPhoneの音量で鳴ります")
            }
            Section {
                if allowsSetting {
                    row(nil, title: "設定と同じ(\(AlarmSound.current().title))")
                }
                ForEach(AlarmSound.allCases) { s in
                    row(s, title: s.title)
                }
            } footer: {
                if resolved == .vibrate {
                    Text("iPhoneの設定で振動がオフになっていると、音も振動もなく鳴りません。「テストで鳴らす」で確かめてください")
                        .foregroundStyle(.red)
                        .font(.app(12, weight: .bold))
                }
            }
            if AlarmService.isSupported {
                Section {
                    Button("テストで鳴らす") {
                        preview.stop()
                        Task { await test() }
                    }
                } footer: {
                    if let testMessage { Text(testMessage) }
                }
            }
        }
        .navigationTitle("アラーム音")
        .navigationBarTitleDisplayMode(.inline)
        .onDisappear { preview.stop() }
    }

    private func row(_ sound: AlarmSound?, title: String) -> some View {
        let actual = AlarmSound.resolve(sound)
        let isPlaying = preview.playing == actual && selection == sound
        return Button {
            if isPlaying {
                preview.stop()
                return
            }
            selection = sound
            UISelectionFeedbackGenerator().selectionChanged()
            if actual != .system { preview.play(actual, volume: Float(volume)) } else { preview.stop() }
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).foregroundStyle(.primary)
                    if sound == .system {
                        Text("試聴できません").font(.app(12)).foregroundStyle(.secondary)
                    } else if sound == .vibrate {
                        Text("実際の震え方はiPhoneのアラームと同じです").font(.app(12)).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 0)
                if isPlaying {
                    Image(systemName: "stop.circle.fill").foregroundStyle(Theme.accent)
                        .accessibilityLabel("試聴を止める")
                }
                if selection == sound {
                    Image(systemName: "checkmark").font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.accent)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selection == sound ? .isSelected : [])
    }

    private func test() async {
        switch await AlarmService.shared.playTest(sound: resolved) {
        case .set:
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            testMessage = "10秒後に鳴ります。画面を消して待つと、本番と同じように鳴ります"
        case .denied: testMessage = "アラームの許可が必要です。設定アプリで、許可してください"
        case .unsupported: testMessage = "アラームは iOS 26 以降で使えます"
        default: testMessage = "テストのアラームをセットできませんでした"
        }
    }
}

/// 設定の「アラーム音」。アプリ全体の初期の音を選ぶ。変えたら「設定と同じ」のアラームを入れ直す
struct AlarmSoundSettingsView: View {
    @Environment(Store.self) private var store
    @AppStorage(AlarmSound.settingKey) private var soundId = AlarmSound.system.rawValue

    var body: some View {
        AlarmSoundPicker(selection: Binding(
            get: { AlarmSound(rawValue: soundId) ?? .system },
            set: { soundId = ($0 ?? .system).rawValue }),
                         allowsSetting: false)
            .onChange(of: soundId) { _, _ in
                Task { await AlarmService.shared.refresh(store: store) }
            }
    }
}
