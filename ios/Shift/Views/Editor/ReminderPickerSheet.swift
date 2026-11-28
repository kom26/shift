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
