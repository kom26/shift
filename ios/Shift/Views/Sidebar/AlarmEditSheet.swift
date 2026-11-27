import SwiftUI

/// アラームを直す・消す(日の一覧の上のアラームのチップから)と、新しくかける(日の一覧の左上のボタンから)。
/// 「時刻」と「予定前」をタブで切り替え、予定前は、基準にする予定(その日いちばん早い予定か、その日の予定のどれか)を選べる。
/// 時刻は、ドラムロールのほか、時刻のチップをタップして数字キーボードでも入れられる(予定の編集と同じ打ち方)
struct AlarmEditSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    private enum Mode {
        case edit(AlarmEntry)
        case add
    }

    private let mode: Mode
    /// 基準の日(時刻: かけた日 / 予定前: 予定のある日)
    private let date: String

    @State private var kind: AlarmPreset.Kind
    @State private var clockMinutes: Int
    @State private var beforeMinutes: Int
    /// 予定前の基準の予定。nil は「その日いちばん早い予定」
    @State private var basisId: String?
    @State private var snoozeOn: Bool
    @State private var snooze: Int
    /// このアラームの音。nil は「設定と同じ」
    @State private var sound: AlarmSound?
    @State private var typed = ""
    @FocusState private var typing: Bool
    @State private var errorMessage: String?
    @State private var saving = false
    @State private var confirmDelete = false

    /// セット済みのアラームを直す
    init(entry: AlarmEntry) {
        mode = .edit(entry)
        date = entry.date
        _kind = State(initialValue: entry.kind)
        // もう一方のタブの初期値は、いま鳴る時刻から(タブを切り替えたときに引き継ぐ)
        let c = Calendar.current.dateComponents([.hour, .minute], from: Date(timeIntervalSince1970: entry.fireTime))
        let fireOfDay = (c.hour ?? 7) * 60 + (c.minute ?? 0)
        _clockMinutes = State(initialValue: entry.kind == .clock ? entry.minutes : fireOfDay)
        _beforeMinutes = State(initialValue: entry.kind == .beforeShift ? entry.minutes : 120)
        _basisId = State(initialValue: entry.basisEventId)
        let current = entry.snoozeMinutes ?? AlarmService.snoozeMinutes
        _snoozeOn = State(initialValue: current > 0)
        _snooze = State(initialValue: AlarmService.snoozeOptions.contains(current) ? current : 9)
        _sound = State(initialValue: entry.sound)
    }

    /// 日付 date に、新しくアラームをかける
    init(addingOn date: String) {
        mode = .add
        self.date = date
        _kind = State(initialValue: .clock)
        _clockMinutes = State(initialValue: 6 * 60 + 30)
        _beforeMinutes = State(initialValue: 120)
        _basisId = State(initialValue: nil)
        let current = AlarmService.snoozeMinutes
        _snoozeOn = State(initialValue: current > 0)
        _snooze = State(initialValue: AlarmService.snoozeOptions.contains(current) ? current : 9)
        _sound = State(initialValue: nil)
    }

    private var isAdd: Bool { if case .add = mode { return true } else { return false } }
    private var isClock: Bool { kind == .clock }
    private var maxHour: Int { isClock ? 23 : 12 }
    private var minutes: Int { isClock ? clockMinutes : beforeMinutes }
    private var spec: AlarmPreset { AlarmPreset(kind: kind, minutes: minutes) }

    /// その日に始まる、基準に選べる予定
    private var basisEvents: [ShiftEvent] { AlarmMath.basisEvents(on: date, events: store.events) }

    /// 選んだ予定が消えたり、別の日に動いたりしていたら、いちばん早い予定に戻す
    private var effectiveBasisId: String? {
        guard let id = basisId, basisEvents.contains(where: { $0.id == id }) else { return nil }
        return id
    }

    private var fireDate: Date? {
        AlarmMath.fireDate(preset: spec, on: date, events: store.events, basisEventId: effectiveBasisId)
    }

    private var canSave: Bool {
        guard !saving, let d = fireDate, d > Date() else { return false }
        return isClock || beforeMinutes > 0
    }

    var body: some View {
        NavigationStack {
            Form {
                if isAdd { addHeader }
                Section {
                    TwoWayPicker("種類", selection: kindBinding,
                                 first: ("時刻指定", AlarmPreset.Kind.clock), second: ("予定前", AlarmPreset.Kind.beforeShift))
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
                if !isClock { basisSection }
                timeSection
                Section {
                    NavigationLink {
                        AlarmSoundPicker(selection: $sound, allowsSetting: true)
                    } label: {
                        LabeledContent("音", value: sound?.title ?? "設定と同じ(\(AlarmSound.current().title))")
                    }
                }
                Section {
                    Toggle("スヌーズ", isOn: $snoozeOn)
                    if snoozeOn {
                        Picker("長さ", selection: $snooze) {
                            ForEach(AlarmService.snoozeOptions, id: \.self) { Text("\($0)分").tag($0) }
                        }
                        .pickerStyle(.segmented)
                    }
                }
                if let errorMessage {
                    Section { Text(errorMessage).foregroundStyle(.red) }
                }
                if case .edit = mode {
                    Section {
                        Button("このアラームを削除", role: .destructive) { confirmDelete = true }
                    }
                }
            }
            .navigationTitle(isAdd ? "アラームを追加" : "アラームを編集")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("キャンセル") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isAdd ? "追加" : "保存") { Task { await save() } }
                        .disabled(!canSave)
                }
            }
            .keyboardDismissBar { typing = false; typed = "" }
            // 画面の真ん中に出す確認(上に出ないように、アラートにしてある)
            .alert("このアラームを削除しますか?", isPresented: $confirmDelete) {
                Button("削除", role: .destructive) {
                    guard case .edit(let entry) = mode else { return }
                    Task {
                        await AlarmService.shared.remove(entry, store: store)
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                        dismiss()
                    }
                }
                Button("キャンセル", role: .cancel) {}
            }
        }
        .presentationDetents([.large])
        .presentationBackground(Color(.systemGroupedBackground))
    }

    // MARK: 新しくかけるときの見出し

    private var addHeader: some View {
        Section {
            HStack(spacing: 12) {
                AlarmAddIcon(size: 24)
                    .frame(width: 44, height: 44)
                    .background(Theme.alarm.opacity(0.16), in: Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(dateText)に新しくかける").font(.app(16, weight: .bold))
                    Text(existingText).font(.app(12)).foregroundStyle(.secondary)
                }
            }
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 0, trailing: 4))
    }

    /// その日にかけてあるアラーム(「アラームかけたっけ?」とならないように)
    private var existingText: String {
        let list = store.alarmEntries(on: date)
        guard !list.isEmpty else { return "この日のアラームは、まだありません" }
        let texts = list.map { e -> String in
            let t = Self.clockText(Date(timeIntervalSince1970: e.fireTime))
            return e.kind == .clock ? t : t + "(" + AlarmPreset(kind: .beforeShift, minutes: e.minutes).label + ")"
        }
        return "この日のアラーム:" + texts.joined(separator: "、")
    }

    // MARK: 基準の予定

    @ViewBuilder
    private var basisSection: some View {
        let list = basisEvents
        Section {
            if list.isEmpty {
                Text("この日に時刻のある予定がないので、予定前のアラームはかけられません")
                    .font(.app(14))
                    .foregroundStyle(.secondary)
            } else {
                basisRow(id: nil, color: Color(.systemGray3), title: "その日いちばん早い予定",
                         subtitle: "いまは " + eventSummary(list[0]))
                ForEach(list) { ev in
                    basisRow(id: ev.id, color: Color(hex: ev.color), title: ev.title.isEmpty ? "(タイトルなし)" : ev.title,
                             subtitle: timeRange(ev))
                }
            }
        } header: {
            Text("基準の予定")
        }
    }

    private func basisRow(id: String?, color: Color, title: String, subtitle: String) -> some View {
        Button {
            basisId = id
            UISelectionFeedbackGenerator().selectionChanged()
        } label: {
            HStack(spacing: 10) {
                RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 4, height: 28)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.app(15)).foregroundStyle(.primary)
                    Text(subtitle).font(.app(12)).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                if effectiveBasisId == id {
                    Image(systemName: "checkmark").font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.accent)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(effectiveBasisId == id ? .isSelected : [])
    }

    private func eventSummary(_ ev: ShiftEvent) -> String {
        let start = Rules.minutes(ev.startTime) ?? 0
        return startText(start) + " " + (ev.title.isEmpty ? "(タイトルなし)" : ev.title)
    }

    /// 「9:30〜17:00」。24時以降に始まる予定は、実際の日時も添える(「24:00(12/1 0:00)〜30:00」)
    private func timeRange(_ ev: ShiftEvent) -> String {
        let start = Rules.minutes(ev.startTime) ?? 0
        var s = startText(start)
        if start >= 24 * 60 {
            let p = Rules.ymd(Rules.addDays(date, start / (24 * 60)))
            let r = start % (24 * 60)
            s += String(format: "(%d/%d %d:%02d)", p.month, p.day, r / 60, r % 60)
        }
        if let end = Rules.minutes(ev.endTime) { s += "〜" + startText(end) }
        return s
    }

    private func startText(_ m: Int) -> String { String(format: "%d:%02d", m / 60, m % 60) }

    // MARK: 時刻

    private var timeSection: some View {
        Section {
            HStack(spacing: 6) {
                Text(isClock ? "時刻" : "予定より")
                Spacer(minLength: 0)
                Button {
                    if typing {
                        typing = false
                        typed = ""
                    } else {
                        typed = String(format: "%02d%02d", minutes / 60, minutes % 60)
                        typing = true
                    }
                } label: {
                    Text(chipText)
                        .font(.app(17).monospacedDigit())
                        .foregroundStyle(typing ? Theme.accent : Color.primary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(typing ? Theme.accent.opacity(0.14) : Color(.tertiarySystemFill),
                                    in: RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.plain)
                .accessibilityHint("タップで数字を入力")
                if !isClock { Text("前").foregroundStyle(.secondary) }
            }
            .background(alignment: .leading) {
                TextField("", text: typedBinding)
                    .keyboardType(.numberPad)
                    .focused($typing)
                    .frame(width: 1, height: 1)
                    .opacity(0.02)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            wheel
            LabeledContent("鳴る時刻") {
                Text(fireText)
                    .font(.app(15, weight: .bold).monospacedDigit())
                    .foregroundStyle(fireTextIsError ? Color.red : Color.primary)
            }
        } footer: {
            if !isClock && !basisEvents.isEmpty {
                Label(effectiveBasisId == nil
                      ? "予定の時間が変わったり、もっと早い予定が入ったりすると、アラームの時刻も自動で変わります"
                      : "選んだ予定の時間が変わると、アラームの時刻も自動で変わります",
                      systemImage: "exclamationmark.circle")
                    .font(.app(12, weight: .bold))
                    .foregroundStyle(Color.red)
            }
        }
    }

    /// チップの表示。数字キーボードで打っている途中なら、打った数字を時刻の形で見せる
    private var chipText: String {
        let h = minutes / 60, m = minutes % 60
        let partial = typing && !typed.isEmpty && typed.count < 4
        if isClock {
            guard partial else { return String(format: "%02d:%02d", h, m) }
            return typed.count <= 2 ? typed : String(typed.prefix(2)) + ":" + String(typed.dropFirst(2))
        }
        guard partial else { return String(format: "%d時間%02d分", h, m) }
        return typed.count <= 2 ? typed + "時間" : String(typed.prefix(2)) + "時間" + String(typed.dropFirst(2)) + "分"
    }

    private var fireTextIsError: Bool {
        guard let d = fireDate else { return true }
        return d <= Date() || (!isClock && beforeMinutes == 0)
    }

    private var fireText: String {
        guard let d = fireDate else { return "その日に予定がありません" }
        if !isClock && beforeMinutes == 0 { return "0分前にはかけられません" }
        let c = Calendar.current.dateComponents([.month, .day, .hour, .minute], from: d)
        let s = String(format: "%d/%d %d:%02d", c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0)
        return d <= Date() ? s + "(過ぎています)" : s
    }

    /// 出したままのドラムロール。「時刻」は時:分、「予定前」は何時間何分前。分は 1 分ずつ
    private var wheel: some View {
        let hourBinding = Binding<Int>(get: { minutes / 60 }, set: { setTime(h: $0, m: minutes % 60) })
        let minuteBinding = Binding<Int>(get: { minutes % 60 }, set: { setTime(h: minutes / 60, m: $0) })
        return HStack(spacing: 0) {
            Picker("時", selection: hourBinding) {
                ForEach(0...maxHour, id: \.self) { Text(isClock ? String(format: "%02d", $0) : "\($0)").tag($0) }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
            if isClock {
                Text(":").font(.app(22, weight: .bold))
            } else {
                Text("時間").font(.app(14)).foregroundStyle(.secondary)
            }
            Picker("分", selection: minuteBinding) {
                ForEach(0..<60, id: \.self) { Text(String(format: "%02d", $0)).tag($0) }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
            if !isClock { Text("分前").font(.app(14)).foregroundStyle(.secondary) }
        }
        .frame(height: 150)
        .compositingGroup()
        .clipped()
    }

    private func setTime(h: Int, m: Int) {
        let v = min(max(h, 0), maxHour) * 60 + min(max(m, 0), 59)
        if isClock { clockMinutes = v } else { beforeMinutes = v }
        if typing { typed = String(format: "%02d%02d", v / 60, v % 60) }
    }

    /// 予定の編集と同じ打ち方: 4 桁そろうと決まる。4 桁のあとの打鍵は、次の 4 桁の打ち始め
    private var typedBinding: Binding<String> {
        Binding(
            get: { typed },
            set: { input in
                var digits = String(input.filter { $0.isASCII && $0.isNumber })
                if digits.count > 4 { digits = String(digits.dropFirst(4).prefix(4)) }
                if digits.isEmpty {
                    setTime(h: 0, m: 0)
                    typed = ""
                } else if digits.count == 4 {
                    let v = Int(digits) ?? 0
                    let h = v / 100, m = v % 100
                    if h <= maxHour, m <= 59 {
                        setTime(h: h, m: m)
                        typed = digits
                    } else {
                        UINotificationFeedbackGenerator().notificationOccurred(.error)
                        typed = String(format: "%02d%02d", minutes / 60, minutes % 60)
                    }
                } else {
                    typed = digits
                }
            })
    }

    /// タブの切り替え。直すときは、いま鳴る時刻を、もう一方のタブへ引き継ぐ(新しくかけるときは、それぞれの初期値のまま)
    private var kindBinding: Binding<AlarmPreset.Kind> {
        Binding(
            get: { kind },
            set: { new in
                guard new != kind else { return }
                typing = false
                typed = ""
                if case .edit = mode {
                    if new == .clock, let d = fireDate {
                        let c = Calendar.current.dateComponents([.hour, .minute], from: d)
                        clockMinutes = (c.hour ?? 0) * 60 + (c.minute ?? 0)
                    } else if new == .beforeShift,
                              let start = AlarmMath.basisStartMinutes(on: date, basisEventId: effectiveBasisId, events: store.events) {
                        let b = start - clockMinutes
                        if b > 0 && b <= 12 * 60 + 59 { beforeMinutes = b }
                    }
                }
                kind = new
            })
    }

    private var dateText: String {
        let p = Rules.ymd(date)
        let wd = Rules.weekdayLabels(startMonday: false)[Rules.weekday(date)]
        return "\(p.month)月\(p.day)日(\(wd))"
    }

    private static func clockText(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.hour, .minute], from: d)
        return String(format: "%d:%02d", c.hour ?? 0, c.minute ?? 0)
    }

    private func save() async {
        saving = true
        errorMessage = nil
        let snoozeValue = snoozeOn ? snooze : 0
        let outcome: AlarmService.Outcome
        switch mode {
        case .edit(let entry):
            outcome = await AlarmService.shared.update(entry, spec: spec, basisEventId: effectiveBasisId,
                                                       snooze: snoozeValue, sound: sound, store: store)
        case .add:
            outcome = await AlarmService.shared.add(spec: spec, on: date, basisEventId: effectiveBasisId,
                                                    snooze: snoozeValue, sound: sound, store: store)
        }
        saving = false
        switch outcome {
        case .set:
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            dismiss()
        case .past: errorMessage = "過ぎた時刻には、設定できません"
        case .noShift: errorMessage = "その日に予定がないので、設定できません"
        case .denied: errorMessage = "アラームの許可が必要です。設定アプリで、許可してください"
        case .duplicate: errorMessage = "この日に、同じアラームがもうあります"
        case .removed, .unsupported, .failed:
            errorMessage = isAdd ? "アラームをかけられませんでした" : "アラームを変更できませんでした"
        }
    }
}

/// 「アラームを新しくかける」のアイコン。目覚まし時計に、右下の ＋ を重ねる
/// (セット済みのしるしの、塗りのベルと見分けられるように)
struct AlarmAddIcon: View {
    var size: CGFloat = 20

    var body: some View {
        Image(systemName: "alarm")
            .font(.system(size: size, weight: .semibold))
            .foregroundStyle(Theme.alarm)
            .overlay(alignment: .bottomTrailing) {
                Image(systemName: "plus.circle.fill")
                    .font(.system(size: size * 0.55, weight: .bold))
                    .symbolRenderingMode(.palette)
                    .foregroundStyle(.white, Theme.alarm)
                    .background(Circle().fill(Color(.systemBackground)).padding(-1.5))
                    .offset(x: size * 0.22, y: size * 0.18)
            }
            .accessibilityHidden(true)
    }
}
