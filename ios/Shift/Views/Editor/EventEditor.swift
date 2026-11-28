import SwiftUI
import UIKit

struct EventEditor: View {
    @Environment(Store.self) private var store
    @Environment(Holidays.self) private var holidays
    @Environment(\.dismiss) private var dismiss

    let original: ShiftEvent
    let isNew: Bool
    /// よく使う予定のテンプレートを編集する(日付なし。保存先はよく使う予定)
    var favoriteMode = false
    /// 指定すると、保存の代わりに、直した予定を返す(画像取り込みの確認画面から開いたとき。削除・よく使う予定の登録は出さない)
    var onCommit: ((ShiftEvent) -> Void)?
    /// 保存先を切り替えられるとき(自分のカレンダーと共有カレンダーのあいだで、予定を移せる)
    var flow: EditorFlow?

    @State private var title: String
    @State private var memo: String
    @State private var url: String
    @State private var imageId: String?
    /// フォームのどこかをタップするたびに増やす(メモ・画像・URL の空の欄を閉じる合図)
    @State private var outsideTap = 0
    @State private var attachments: AttachmentSession
    /// 画像の追加と取り外しを、この画面で持っているか(閉じたときに、この画面で片づける)
    private let ownsSession: Bool
    @State private var color: String
    @State private var start: Date
    @State private var end: Date
    @State private var allDay: Bool
    @State private var startTime: String
    @State private var endTime: String
    @State private var breakText: String
    @State private var hasDate: Bool
    @State private var confirmDelete = false
    @State private var openPanel: TimePanel?
    @State private var adjustmentText: String
    @State private var dailyWageText: String
    @State private var registerFavorite = false
    /// 付けた通知と、「通知」の欄を開いているか
    @State private var reminders: [EventReminder]
    @State private var showReminders: Bool
    @State private var reminderEditing: ReminderEditing?
    @State private var typed = ""
    @State private var workplaceId: String?
    @State private var breakInNight: Bool?
    @State private var barShowsTitle: Bool
    @State private var didSetup = false
    @State private var lastValidEndDate: Date
    @State private var lastValidEndTime: String
    @State private var endWarningVisible = false
    /// 終了を、開始の 1 時間後に付いていかせるか。新しい予定で、まだ終了を自分で触っていないあいだだけ
    @State private var endFollowsStart: Bool
    @State private var endWarningTask: Task<Void, Never>?
    @State private var labelId: String?
    /// 個別カラー。オフのときは職場やラベルの色に付いていく
    @State private var ownColor: Bool
    @State private var picking = false
    @FocusState private var focusedField: Field?
    /// キーボードが出たあとに見せたい行。出るのが遅れても、出た時点でもう一度スクロールする
    @State private var scrollTarget: String?

    /// 職場を選んだ予定が勤務予定。職場の指定なしは通常予定
    private var isWork: Bool { workplaceId != nil }

    enum Field: Hashable { case title, memo, breakMinutes, startTime, endTime, adjustment, dailyWage }
    enum TimePanel: Hashable { case start, end }

    /// session: 画像の追加と取り外しを、呼んだ側(EventEditorFlow)が持つとき。閉じたときの片づけも、呼んだ側がする
    init(original: ShiftEvent, isNew: Bool, favoriteMode: Bool = false, onCommit: ((ShiftEvent) -> Void)? = nil,
         flow: EditorFlow? = nil, session: AttachmentSession? = nil) {
        self.original = original
        self.isNew = isNew
        self.favoriteMode = favoriteMode
        self.onCommit = onCommit
        self.flow = flow
        _attachments = State(initialValue: session ?? AttachmentSession())
        ownsSession = session == nil
        _title = State(initialValue: original.title)
        _memo = State(initialValue: original.memo)
        _url = State(initialValue: original.url ?? "")
        _imageId = State(initialValue: original.imageId)
        _reminders = State(initialValue: original.reminders ?? [])
        _showReminders = State(initialValue: !(original.reminders ?? []).isEmpty)
        _color = State(initialValue: original.color)
        _start = State(initialValue: Rules.parse(original.startDate ?? "") ?? Date())
        let initialEnd = Rules.parse(original.endDate ?? original.startDate ?? "") ?? Date()
        _end = State(initialValue: initialEnd)
        _lastValidEndDate = State(initialValue: initialEnd)
        _hasDate = State(initialValue: original.startDate != nil)
        _allDay = State(initialValue: original.allDay)
        _startTime = State(initialValue: original.startTime ?? "09:00")
        _endTime = State(initialValue: original.endTime ?? "18:00")
        _lastValidEndTime = State(initialValue: original.endTime ?? "18:00")
        _endFollowsStart = State(initialValue: isNew && original.endTime == nil)
        _workplaceId = State(initialValue: original.workplaceId)
        _breakInNight = State(initialValue: original.breakInNight)
        _labelId = State(initialValue: original.labelId)
        _ownColor = State(initialValue: original.ownColor ?? false)
        _adjustmentText = State(initialValue: original.adjustment.map { $0 == 0 ? "" : String($0) } ?? "")
        _dailyWageText = State(initialValue: original.dailyWage.map { $0 == 0 ? "" : String($0) } ?? "")
        // 新しい予定は職場の指定なし(通常予定)から始まるので、バーには予定名を出す
        _barShowsTitle = State(initialValue: original.barShowsTitle ?? isNew)
        // 保存済みの休憩分(既定と同じ値は onAppear で空に戻す)
        let savedBreak: String
        if let wh = original.workHours, !original.allDay,
           let span = Rules.spanMinutes(startDate: original.startDate, startTime: original.startTime,
                                        endDate: original.endDate, endTime: original.endTime) {
            savedBreak = String(max(0, Int((Double(span) - wh * 60).rounded())))
        } else {
            savedBreak = ""
        }
        _breakText = State(initialValue: savedBreak)
    }

    private var canSave: Bool { !title.trimmingCharacters(in: .whitespaces).isEmpty }
    /// 通知を付けられるか(日付のある予定だけ。よく使う予定・画像取り込みの確認では付けない)
    private var canRemind: Bool { !favoriteMode && onCommit == nil && hasDate }
    private var startDateText: String? { hasDate ? Rules.format(start) : nil }
    private var endDateText: String? { hasDate ? Rules.format(end) : nil }
    private var total: Int? {
        allDay ? nil : Rules.spanMinutes(startDate: startDateText, startTime: startTime,
                                         endDate: endDateText, endTime: endTime)
    }
    private var selectedWorkplace: Workplace? {
        guard let id = workplaceId else { return nil }
        return store.workplaces.first { $0.id == id }
    }
    private var defaultBreak: Int {
        total.map { BreakRules.minutes(span: $0, rules: selectedWorkplace?.breakRules ?? []) } ?? 0
    }
    /// 日給の職場。休憩・実労働・時給計算は使わない
    private var isDaily: Bool { selectedWorkplace?.isDaily ?? false }
    private var effectiveBreak: Int { isDaily ? 0 : (Int(breakText) ?? defaultBreak) }
    private var hours: Double? {
        Rules.workHours(startDate: startDateText, startTime: startTime, endDate: endDateText, endTime: endTime,
                        allDay: allDay, breakMinutes: effectiveBreak)
    }
    private var showsNightPicker: Bool {
        !allDay && effectiveBreak >= 1
            && PayCalculator.nightMinutes(startDate: startDateText, startTime: startTime,
                                          endDate: endDateText, endTime: endTime) > 0
    }
    private var breakInNightNoWorkplace: Binding<Bool> {
        Binding(get: { breakInNight ?? true }, set: { breakInNight = $0 })
    }
    private var payBreakdown: PayBreakdown? {
        guard let w = selectedWorkplace, !allDay else { return nil }
        let holiday = hasDate && holidays.name(on: Rules.format(start)) != nil
        return PayCalculator.pay(event: build(), workplace: w, isHoliday: holiday)
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
            Form {
                if let flow { DestinationSection(flow: flow, draft: { .own(build()) }) }
                Section {
                    TextField("タイトル(必須)", text: $title)
                        .focused($focusedField, equals: .title)
                        .id(Self.titleRowId)
                    choiceRow(name: selectedWorkplace?.name ?? store.label(for: labelId)?.name ?? "指定なし",
                              color: currentGroupColor) { picking = true }
                    if noGroup {
                        // 職場もラベルも指定しないときは、色をそのまま選べる
                        ColorRow(color: $color, recent: store.customColors, onDeleteRecent: { store.removeCustomColor($0) })
                    } else {
                        Toggle("個別カラー指定", isOn: ownColorBinding)
                        if ownColor {
                            ColorRow(color: $color, recent: store.customColors, onDeleteRecent: { store.removeCustomColor($0) })
                        }
                    }
                    // 予定バーの見た目。個別カラー指定のオン・オフに関係なく、色の下に出す
                    barLookRow
                }
                Section {
                    Toggle("終日", isOn: $allDay)
                    if allDay {
                        HStack(spacing: 8) {
                            Text("開始日")
                            Spacer()
                            startDateControl
                        }
                        HStack(spacing: 8) {
                            Text("終了日")
                            Spacer()
                            endDateControl
                        }
                    } else {
                        timeRows
                        HStack {
                            Text("カレンダー上の表記")
                            Spacer()
                            TwoWayPicker("カレンダー上の表記", selection: $barShowsTitle, first: ("予定名", true), second: ("時間", false))
                            .fixedSize()
                        }
                    }
                }
                // 時間を入力している間は計算が重く、キーボードの下で見えないので出さない
                if openPanel == nil, focusedField != .breakMinutes, !allDay {
                    if isDaily {
                        dailySection
                    } else if let p = payBreakdown {
                        paySection(p)
                    }
                }
                AttachmentFields(memo: $memo, url: $url, imageId: $imageId, outsideTap: outsideTap, session: attachments,
                                 onFieldFocus: { scrollToBottom($0, proxy: proxy) },
                                 reminderChip: canRemind && !showReminders ? { withAnimation { showReminders = true } } : nil)
                if canRemind && showReminders {
                    ReminderSection(reminders: $reminders, target: .event(build()), editing: $reminderEditing)
                }
                if !favoriteMode && onCommit == nil {
                    Section {
                        Toggle("よく使う予定にも登録", isOn: $registerFavorite)
                    }
                }
                // 最後に変えた人と時刻(画像取り込みで作った予定には、その印も)は、削除の見出しにして、行を取らないようにする。
                // 削除を出さない画面(画像取り込みの確認)では、見出しだけの区切りにする
                if !isNew, flow?.isAtOrigin ?? true {
                    if onCommit == nil {
                        Section {
                            Button("削除", role: .destructive) { confirmDelete = true }
                        } header: {
                            LastModifiedHeader(line: original.lastModifiedText())
                        }
                    } else if original.lastModifiedText() != nil {
                        Section {} header: { LastModifiedHeader(line: original.lastModifiedText()) }
                    }
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: openPanel) { _, new in
                guard let new else { return }
                scrollToBottom(panelBottomId(new), proxy: proxy)
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
                guard let id = scrollTarget else { return }
                withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo(id, anchor: .bottom) }
                scrollTarget = nil
            }
            .onChange(of: focusedField) { _, new in
                if new == nil { scrollTarget = nil }
                if new == .breakMinutes { scrollToBottom(Self.breakRowId, proxy: proxy) }
                if new == .adjustment { scrollToBottom(Self.adjustmentRowId, proxy: proxy) }
                if new == .dailyWage { scrollToBottom(Self.dailyWageRowId, proxy: proxy) }
                if new == .title { scrollToBottom(Self.titleRowId, proxy: proxy) }
            }
            }
            .reminderPicker(editing: $reminderEditing, reminders: $reminders, target: { .event(build()) })
            .navigationTitle(favoriteMode ? (isNew ? "よく使う予定を追加" : "よく使う予定を編集") : (isNew ? "予定を追加" : "予定を編集"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("キャンセル") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isNew ? "追加" : "保存") { commit() }.disabled(!canSave)
                }
            }
            .keyboardDismissBar { closeTimePanel() }
            .onDisappear { if ownsSession { attachments.discardIfUncommitted() } }
            // 入力の途中か(ウィジェットから開いたとき、途中の画面は残す)
            .tracksUnsaved(build())
            .onAppear {
                guard !didSetup else { return }
                didSetup = true
                registerFavorite = !favoriteMode && store.isFavorite(original)
                if selectedWorkplace == nil {
                    workplaceId = store.workplace(for: original)?.id
                }
                if original.ownColor == nil, !isNew {
                    ownColor = original.color != currentGroupColor
                }
                if let b = Int(breakText), b == defaultBreak { breakText = "" }
            }
            .onChange(of: focusedField) { old, new in
                guard let old, let oldPanel = panel(for: old), openPanel == oldPanel else { return }
                if new == nil || panel(for: new!) == nil { closeTimePanel() }
            }
            .onChange(of: start) { normalizeEnd() }
            .onChange(of: end) { validateEndEdit() }
            .onChange(of: startTime) { breakText = ""; startTimeChanged() }
            .onChange(of: endTime) { validateEndEdit() }
            .onChange(of: hasDate) { normalizeEnd() }
            .onChange(of: allDay) { normalizeEnd() }
            .alert("この予定を削除しますか?", isPresented: $confirmDelete) {
                Button("キャンセル", role: .cancel) {}
                Button("削除", role: .destructive) {
                    if favoriteMode { store.removeFavorite(id: original.id) } else { store.delete(id: original.id) }
                    dismiss()
                }
            }
        }
        .presentationDetents([.large])
        .sheet(isPresented: $picking) {
            WorkLabelSheet(workplaceId: workplaceId, labelId: labelId, onSelect: select)
        }
    }

    // MARK: 職場・ラベル・色

    /// 職場もラベルも指定していない(指定なし)
    private var noGroup: Bool { workplaceId == nil && labelId == nil }

    private var currentGroupColor: String {
        store.groupColor(workplaceId: workplaceId, labelId: labelId)
    }

    /// 個別カラーのトグル。オンにしたときは、いま付いている色から選び始める
    private var ownColorBinding: Binding<Bool> {
        Binding(
            get: { ownColor },
            set: { on in
                if on && !ownColor { color = currentGroupColor }
                ownColor = on
            })
    }

    private func choiceRow(name: String, color: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Text("職場・ラベル")
                Spacer()
                ColorDot(hex: color, size: 14)
                Text(name).foregroundStyle(.secondary)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
            }
            .contentShape(Rectangle())
        }
        .foregroundStyle(.primary)
        .accessibilityLabel("職場・ラベル \(name)")
    }

    /// 職場かラベルを選ぶ。職場を選ぶと勤務予定になり、ラベル・指定なしを選ぶと通常予定になる。
    /// タイトルが空か前の職場名のままなら、新しい職場名に合わせる。バーの表記は、予定の種類が変わったときだけ既定に合わせる
    private func select(workplaceId newWorkplace: String?, labelId newLabel: String?) {
        let old = selectedWorkplace
        let wasWork = isWork
        workplaceId = newWorkplace
        labelId = newWorkplace == nil ? newLabel : nil
        let new = selectedWorkplace
        if let new, title.isEmpty || title == old?.name {
            title = new.name
        } else if new == nil, title == old?.name {
            title = ""
        }
        if wasWork != isWork { barShowsTitle = !isWork }
        // 職場・ラベルを選んだら個別カラーはオフ。指定なしに戻したら、色は選び直せる(個別の色がなければグレーから)
        if newWorkplace != nil || labelId != nil {
            ownColor = false
        } else if !ownColor {
            color = EventLabel.noneColor
        }
    }

    // MARK: 時刻入力

    private func maxMinutes(_ p: TimePanel) -> Int { p == .start ? Rules.maxStartMinutes : Rules.maxEndMinutes }
    private func timeValue(_ p: TimePanel) -> String { p == .start ? startTime : endTime }

    private func setTime(_ p: TimePanel, _ t: String) {
        if p == .start { startTime = t } else { endTime = t }
        typed = Self.digits(of: t)
    }

    private static func digits(of time: String) -> String { time.filter { $0.isASCII && $0.isNumber } }

    /// Form の行の出入りをアニメーションさせるとキーボードの表示と重なってカクつくので、即時に切り替える
    private func noAnimation(_ body: () -> Void) {
        var t = Transaction()
        t.disablesAnimations = true
        withTransaction(t, body)
    }

    private func closeTimePanel() {
        scrollTarget = nil
        typed = ""
        focusedField = nil
        noAnimation { openPanel = nil }
    }

    private func toggleTimePanel(_ p: TimePanel) {
        let next: TimePanel? = openPanel == p ? nil : p
        typed = next == nil ? "" : Self.digits(of: timeValue(p))
        noAnimation { openPanel = next }
        focusedField = next.map(field(for:))
    }

    private func field(for p: TimePanel) -> Field { p == .start ? .startTime : .endTime }

    private func panel(for f: Field) -> TimePanel? {
        switch f {
        case .startTime: return .start
        case .endTime: return .end
        default: return nil
        }
    }

    private func panelBottomId(_ p: TimePanel) -> String { p == .start ? "startPanelBottom" : "endPanelBottom" }

    private static let breakRowId = "breakRow"
    private static let adjustmentRowId = "adjustmentRow"
    private static let dailyWageRowId = "dailyWageRow"
    private static let memoRowId = "memoRow"
    private static let titleRowId = "titleRow"

    /// 行の展開とキーボードの表示が落ち着いてから、1回だけスクロールして下端を見せる
    /// (展開・キーボード・スクロールのアニメーションが重なるとカクつく)
    private func scrollToBottom(_ id: String, proxy: ScrollViewProxy) {
        scrollTarget = id
        // キーボードの出る早さは一定でないので、少し間をおいて数回合わせる(すでに見えていれば動かない)
        for (n, delay) in [0.25, 0.6].enumerated() {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                guard scrollTarget == id else { return }
                withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo(id, anchor: .bottom) }
                // 最後の 1 回のあとは、ユーザーが自由にスクロールできるよう、見せたい行の指定を外す
                if n == 1 { scrollTarget = nil }
            }
        }
    }

    /// チップの表示。入力途中なら打鍵中の数字を時刻の形で見せる
    private func chipText(_ p: TimePanel) -> String {
        guard openPanel == p, !typed.isEmpty, typed.count < 4 else { return timeValue(p) }
        return typed.count <= 2 ? typed : String(typed.prefix(2)) + ":" + String(typed.dropFirst(2))
    }

    private var typedBinding: Binding<String> {
        Binding(
            get: { typed },
            set: { input in
                guard let p = openPanel else { return }
                var digits = Self.digits(of: input)
                // 4桁そろった後の打鍵は、次の4桁の入力開始として受け付ける
                if digits.count > 4 { digits = String(digits.dropFirst(4).prefix(4)) }
                if digits.isEmpty {
                    setTime(p, "00:00")
                    typed = ""
                } else if digits.count == 4 {
                    if let t = Rules.parseTimeDigits(digits, maxMinutes: maxMinutes(p)) {
                        setTime(p, t)
                    } else {
                        UINotificationFeedbackGenerator().notificationOccurred(.error)
                        typed = Self.digits(of: timeValue(p))
                    }
                } else {
                    typed = digits
                }
            }
        )
    }

    private func timeChip(_ p: TimePanel) -> some View {
        let open = openPanel == p
        return Button { toggleTimePanel(p) } label: {
            Text(chipText(p))
                .font(.app(17).monospacedDigit())
                .foregroundStyle(open ? Theme.onAccent : Color.primary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(RoundedRectangle(cornerRadius: 8).fill(open ? Theme.accent : Color(.secondarySystemFill)))
        }
        .buttonStyle(.borderless)
    }

    private func datePlaceholderChip(enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text("日付未定")
                .font(.app(17))
                .foregroundStyle(.secondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(RoundedRectangle(cornerRadius: 8).fill(Color(.secondarySystemFill)))
        }
        .buttonStyle(.borderless)
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.4)
    }

    @ViewBuilder
    private var startDateControl: some View {
        if favoriteMode {
            EmptyView()
        } else if hasDate {
            DatePicker("", selection: $start, displayedComponents: .date).labelsHidden()
        } else {
            datePlaceholderChip(enabled: true) {
                let d = Rules.parse(Rules.today()) ?? Date()
                lastValidEndDate = d
                start = d
                end = d
                hasDate = true
            }
        }
    }

    @ViewBuilder
    private var endDateControl: some View {
        if favoriteMode {
            EmptyView()
        } else if hasDate {
            DatePicker("", selection: $end, in: start..., displayedComponents: .date).labelsHidden()
        } else {
            datePlaceholderChip(enabled: false) {}
        }
    }

    @ViewBuilder
    private func timeRow(_ p: TimePanel) -> some View {
        HStack(spacing: 8) {
            Text(p == .start ? "開始" : "終了")
            Spacer()
            if p == .start { startDateControl } else { endDateControl }
            timeChip(p)
        }
        if p == .end, endWarningVisible {
            HStack(spacing: 6) {
                Image(systemName: "exclamationmark.triangle")
                Text("終了は開始より前には設定できません")
            }
            .font(.app(12))
            .foregroundStyle(Color.orange)
        }
        if openPanel == p {
            VStack(spacing: 0) {
                wheelPanel(p)
                TextField("", text: typedBinding)
                    .keyboardType(.numberPad)
                    .focused($focusedField, equals: field(for: p))
                    .frame(width: 1, height: 1)
                    .opacity(0.02)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            .id(panelBottomId(p))
        }
    }

    private func wheelPanel(_ p: TimePanel) -> some View {
        let maxHour = maxMinutes(p) / 60
        let cur = Rules.minutes(timeValue(p)) ?? 0
        let curH = min(cur / 60, maxHour), curM = cur % 60
        var minuteItems = Rules.minuteOptions
        if !minuteItems.contains(curM) { minuteItems.append(curM); minuteItems.sort() }
        if curH >= maxHour { minuteItems = [0] }
        let hourBinding = Binding<Int>(
            get: { curH },
            set: { h in
                let m = h >= maxHour ? 0 : curM
                setTime(p, String(format: "%02d:%02d", h, m))
            })
        let minuteBinding = Binding<Int>(
            get: { curH >= maxHour ? 0 : curM },
            set: { m in setTime(p, String(format: "%02d:%02d", curH, m)) })
        return HStack(spacing: 0) {
            Picker("時", selection: hourBinding) {
                ForEach(Rules.hourOptions(maxHour: maxHour), id: \.self) { h in
                    Text(String(format: "%02d", h)).frame(maxWidth: .infinity, alignment: .trailing)
                        .tag(h)
                }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
            Text(":").font(.app(20).monospacedDigit())
            Picker("分", selection: minuteBinding) {
                ForEach(minuteItems, id: \.self) { m in
                    Text(String(format: "%02d", m)).frame(maxWidth: .infinity, alignment: .leading)
                        .tag(m)
                }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
        }
        .frame(height: 140)
        .clipped()
    }

    @ViewBuilder
    private var timeRows: some View {
        timeRow(.start)
        timeRow(.end)
        endNotationHints
        // 通常予定(職場なし)には休憩・シフト時間・実労働は出さない
        if selectedWorkplace != nil { workRows }
    }

    /// 「予定バーの見た目」: 月カレンダーでのバーを、この予定の日付で見せる
    private var barLookRow: some View {
        // プレビューは最大3マスぶんの幅なので、名前の右に右詰めで並べて縦幅を節約する
        HStack(alignment: .center, spacing: 8) {
            Text("予定バーの見た目").lineLimit(1).fixedSize()
            Spacer(minLength: 0)
            BarLookPreview(event: previewEvent)
        }
    }

    private var previewEvent: ShiftEvent {
        var e = build()
        if e.title.isEmpty { e.title = "タイトル" }
        return e
    }

    @ViewBuilder
    private var workRows: some View {
        if let total { LabeledContent("シフト時間", value: Rules.formatHours(Double(total) / 60)) }
        if !isDaily { breakAndActualRows }
    }

    @ViewBuilder
    private var breakAndActualRows: some View {
        HStack {
            Text("休憩")
            Spacer()
            TextField("\(defaultBreak)", text: $breakText)
                .keyboardType(.numberPad)
                .multilineTextAlignment(.trailing)
                .frame(width: 60)
                .focused($focusedField, equals: .breakMinutes)
            Text("分")
            if !breakText.isEmpty && breakText != String(defaultBreak) {
                Button("リセット") { breakText = "" }
                    .font(.app(13))
                    .buttonStyle(.borderless)
            }
        }
        .id(Self.breakRowId)
        if showsNightPicker {
            if let w = selectedWorkplace {
                Picker("休憩を引く時間帯", selection: $breakInNight) {
                    Text("職場設定に従う").tag(Bool?.none)
                    Text("深夜帯から").tag(Bool?.some(true))
                    Text("深夜帯以外から").tag(Bool?.some(false))
                }
                .pickerStyle(.menu)
            } else {
                Picker("休憩を引く時間帯", selection: breakInNightNoWorkplace) {
                    Text("深夜帯から").tag(true)
                    Text("深夜帯以外から").tag(false)
                }
                .pickerStyle(.menu)
            }
        }
        if let hours {
            LabeledContent("実労働", value: Rules.formatHours(hours))
        }
    }

    // MARK: 終了の表記切り替え

    private var endDaysFromStart: Int {
        hasDate ? Rules.daysBetween(Rules.format(start), Rules.format(end)) : 1
    }

    /// 終了を一括で置き換える。lastValid を先に揃えて、終了の検証(validateEndEdit)を発火させない
    private func applyEnd(date: Date, time: String) {
        lastValidEndDate = date
        lastValidEndTime = time
        end = date
        endTime = time
        breakText = ""
    }

    @ViewBuilder
    private var endNotationHints: some View {
        if let sm = Rules.minutes(startTime), let em = Rules.minutes(endTime) {
            if em <= sm, em < 1440, endDaysFromStart == 1, let ext = Rules.extendedEndText(endTime) {
                notationHint("\(ext)とすると同日の予定として表記") {
                    applyEnd(date: start, time: ext)
                }
            } else if em >= 1440 {
                let normal = String(format: "%02d:%02d", (em - 1440) / 60, (em - 1440) % 60)
                notationHint("\(normal)とすると日跨ぎ予定として表記") {
                    let next = hasDate ? (Rules.parse(Rules.addDays(Rules.format(end), 1)) ?? end) : end
                    applyEnd(date: next, time: normal)
                }
            }
        }
    }

    private func notationHint(_ text: String, change: @escaping () -> Void) -> some View {
        HStack(spacing: 6) {
            Image(systemName: "questionmark.circle")
            Text(text)
            Spacer()
            Button("変更", action: change)
                .buttonStyle(.borderless)
                .foregroundStyle(Theme.accent)
        }
        .font(.app(13))
        .foregroundStyle(.secondary)
    }

    /// 日給の職場: 日給(手入力)と、日給÷シフト時間の時給換算
    private var dailySection: some View {
        let wage = Int(dailyWageText) ?? 0
        return Section {
            HStack {
                Text("日給")
                Spacer()
                TextField("0", text: Binding(
                    get: { dailyWageText },
                    set: { dailyWageText = String($0.filter { $0.isASCII && $0.isNumber }.prefix(7)) }))
                    .keyboardType(.numberPad)
                    .multilineTextAlignment(.trailing)
                    .frame(width: 100)
                    .focused($focusedField, equals: .dailyWage)
                Text("円")
            }
            .id(Self.dailyWageRowId)
            if wage > 0, let t = total, t > 0 {
                LabeledContent("時給換算", value: Money.yen(Double(wage) * 60 / Double(t)) + "/時")
                    .font(.app(13))
            }
        }
    }

    private func paySection(_ p: PayBreakdown) -> some View {
        Section {
            PayBreakdownRows(p: p) { adjustmentRow }
        }
    }

    /// 一律加給・調整給の手入力(0 のときはグレーの「0」を見せる)
    private var adjustmentRow: some View {
        HStack {
            Text("一律加給・調整給").font(.app(13))
            Spacer()
            TextField("0", text: Binding(
                get: { adjustmentText },
                set: { adjustmentText = String($0.filter { $0.isASCII && $0.isNumber }.prefix(7)) }))
                .keyboardType(.numberPad)
                .multilineTextAlignment(.trailing)
                .font(.app(13).monospacedDigit())
                .frame(width: 100)
                .focused($focusedField, equals: .adjustment)
            Text("円").font(.app(13))
        }
        .id(Self.adjustmentRowId)
    }

    /// 開始側の編集で終了が開始より前になったら終了日を進める(終日は 終了日 >= 開始日)。
    /// 開始時刻を変えたとき。新しい予定で終了をまだ触っていなければ、終了を開始の 1 時間後にする。
    /// 開始が終了より後になったときも、終了を翌日に回さず、開始の 1 時間後にする
    private func startTimeChanged() {
        guard !allDay else { return normalizeEnd() }
        let endBeforeStart = hasDate && Rules.isEndBeforeStart(
            startDate: Rules.format(start), startTime: startTime,
            endDate: Rules.format(end), endTime: endTime)
        if endFollowsStart || endBeforeStart {
            setEndOneHourAfterStart()
        } else {
            normalizeEnd()
        }
    }

    /// 終了を、開始の 1 時間後にする。23:30 開始なら翌日の 0:30。24 時以降の開始(24:30 など)は、同じ日の 25:30 の表記
    private func setEndOneHourAfterStart() {
        guard let sm = Rules.minutes(startTime) else { return normalizeEnd() }
        let e = sm + 60
        let format = { (m: Int) in String(format: "%02d:%02d", m / 60, m % 60) }
        if sm < 1440 && e >= 1440 {
            let next = hasDate ? (Rules.parse(Rules.addDays(Rules.format(start), 1)) ?? start) : end
            applyEnd(date: next, time: format(e - 1440))
        } else {
            applyEnd(date: hasDate ? start : end, time: format(min(e, Rules.maxEndMinutes)))
        }
    }

    /// 終了側の最後の有効値も更新するので、終了の検証(validateEndEdit)は何もしない
    private func normalizeEnd() {
        guard hasDate else { return }
        if allDay {
            if end < start { end = start }
            syncLastValidEnd()
            return
        }
        let next = Rules.normalizedEndDate(
            startDate: Rules.format(start), startTime: startTime,
            endDate: Rules.format(end), endTime: endTime)
        if next != Rules.format(end), let d = Rules.parse(next) {
            lastValidEndDate = d
            lastValidEndTime = endTime
            end = d
        } else {
            syncLastValidEnd()
        }
    }

    private func syncLastValidEnd() {
        lastValidEndDate = end
        lastValidEndTime = endTime
    }

    /// 終了側の編集の検証。
    /// 終了時刻の編集: 開始より前になるなら通知なしで終了日を進める。
    /// 終了日の編集: 開始より前になるなら直前の日付へ戻して警告する。
    /// いずれも lastValid を先に更新/一致させるため、再度のonChangeでは何もしない(ループしない)
    private func validateEndEdit() {
        guard hasDate, !allDay else { syncLastValidEnd(); return }
        let dateChanged = Rules.format(end) != Rules.format(lastValidEndDate)
        let timeChanged = endTime != lastValidEndTime
        guard dateChanged || timeChanged else { return }
        // 自分で終了を変えたら、もう開始には付いていかない
        endFollowsStart = false
        if timeChanged {
            breakText = ""
            let next = Rules.normalizedEndDate(
                startDate: Rules.format(start), startTime: startTime,
                endDate: Rules.format(end), endTime: endTime)
            if next != Rules.format(end), let d = Rules.parse(next) {
                lastValidEndDate = d
                lastValidEndTime = endTime
                end = d
            } else {
                syncLastValidEnd()
            }
        } else if Rules.isEndBeforeStart(
            startDate: Rules.format(start), startTime: startTime,
            endDate: Rules.format(end), endTime: endTime) {
            end = lastValidEndDate
            typed = ""
            showEndWarning()
        } else {
            syncLastValidEnd()
        }
    }

    private func showEndWarning() {
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
        endWarningTask?.cancel()
        withAnimation { endWarningVisible = true }
        endWarningTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            guard !Task.isCancelled else { return }
            withAnimation { endWarningVisible = false }
        }
    }

    private func build() -> ShiftEvent {
        var e = original
        let st = allDay ? nil : startTime
        let et = allDay ? nil : endTime
        let sd = Rules.format(start)
        e.title = title.trimmingCharacters(in: .whitespaces)
        e.memo = memo
        e.url = Optional(url.trimmingCharacters(in: .whitespacesAndNewlines)).nonEmpty
        e.imageId = imageId
        e.color = (noGroup || ownColor) ? color : currentGroupColor
        e.ownColor = noGroup ? (color != EventLabel.noneColor) : ownColor
        if hasDate {
            e.startDate = sd
            e.endDate = Rules.resolveEndDate(start: sd, end: Rules.format(end), allDay: allDay, startTime: st, endTime: et)
            e.placed = true
        } else {
            e.startDate = nil
            e.endDate = nil
            e.placed = false
        }
        e.allDay = allDay
        e.startTime = st
        e.endTime = et
        e.workHours = Rules.workHours(startDate: e.startDate, startTime: st, endDate: e.endDate, endTime: et,
                                      allDay: allDay, breakMinutes: effectiveBreak)
        e.workplaceId = workplaceId
        e.labelId = isWork ? nil : labelId
        e.breakInNight = breakInNight
        e.barShowsTitle = barShowsTitle ? true : nil
        e.adjustment = Int(adjustmentText).flatMap { $0 == 0 ? nil : $0 }
        e.dailyWage = Int(dailyWageText).flatMap { $0 == 0 ? nil : $0 }
        e.reminders = (favoriteMode || reminders.isEmpty) ? nil : reminders
        return e
    }

    private func commit() {
        let e = build()
        attachments.commit(keeping: e.imageId)
        store.rememberColor(e.color)
        if let onCommit {
            // 画像取り込みの確認画面へ、直した予定を返す(まだ保存しない)
            onCommit(e)
        } else if favoriteMode {
            store.saveFavorite(e)
        } else {
            store.save(e)
            if registerFavorite && !store.isFavorite(e) { store.addFavorite(from: e) }
        }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        dismiss()
        flow?.saved(e.placed ? e.startDate : nil)
    }
}

struct ColorRow: View {
    @Binding var color: String
    let recent: [String]
    var onDeleteRecent: (String) -> Void = { _ in }
    /// アイコンの色を選ぶときの、そのアイコンの記号の名前(カスタム色の下のプレビューが、アイコンになる)
    var iconName: String?
    /// 開始・締切の色を選ぶとき(カスタム色の下のプレビューが、矢印形のタグになる)
    var taskLook = false
    /// 最近の色でタップした色。右にゴミ箱を出す
    @State private var trashColor: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            swatches(Store.defaultColors)
            if !recent.isEmpty {
                HStack {
                    Text("最近").font(.app(11)).foregroundStyle(.secondary)
                    swatches(recent, isRecent: true)
                    if let t = trashColor, recent.contains(t) {
                        Button {
                            onDeleteRecent(t)
                            trashColor = nil
                        } label: {
                            Image(systemName: "trash")
                                .font(.app(15))
                                .foregroundStyle(Theme.deltaDown)
                                .padding(6)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("この色を削除")
                    }
                }
            }
            CustomColorButton(color: $color, iconName: iconName, taskLook: taskLook)
        }
    }

    private func swatches(_ list: [String], isRecent: Bool = false) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                ForEach(list, id: \.self) { c in
                ColorDot(hex: c, size: 24)
                    .overlay(Circle().stroke(Color.primary, lineWidth: color == c ? 2 : 0).padding(-3))
                    .onTapGesture {
                        color = c
                        trashColor = isRecent ? c : nil
                    }
                }
            }
            .padding(.horizontal, 5)
            .padding(.vertical, 5)
        }
    }
}
