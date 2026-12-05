import PhotosUI
import SwiftUI

/// AI で画像から追加する(シフト表などのスクリーンショットから予定を、課題の一覧などの画像から開始・締切を)。
/// 画像(最大 5 枚)を選ぶ → AI が日付と時間を読み取る → 確認して、タイトルと職場・ラベルをまとめて付けて追加する
struct ScreenshotImportSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var reader: ScreenshotReading = FirebaseScreenshotReader()
    /// 予定を追加したあとに、追加した件数を知らせる(トースト用)
    var onAdded: (Int) -> Void = { _ in }
    /// 取り込んだあとの知らせ(「2件を追加・1件を差し替え・1件を削除しました」)。nil なら onAdded で件数だけ渡す
    var onMessage: ((String) -> Void)? = nil
    /// 開始・締切を追加したあとに、追加した件数を知らせる(トースト用)
    var onAddedTasks: (Int) -> Void = { _ in }

    private enum Step { case pick, reading, done, review }
    /// 読み取る内容。最初は予定
    private enum Mode: Hashable { case events, tasks }
    private static let maxImages = 5

    @State private var step = Step.pick
    @State private var mode = Mode.events
    /// 開始・締切の読み取り結果と、追加する行、直した内容(読み取った行の id から引ける)
    @State private var taskLines: [TaskLine] = []
    @State private var taskIncluded: Set<String> = []
    @State private var taskEdited: [String: TaskItem] = [:]
    @State private var taskEdit: TaskLineEdit?
    @State private var picked: [PhotosPickerItem] = []
    @State private var images: [UIImage] = []
    @State private var lines: [ShiftLine] = []
    /// 追加する日(休みの日は含めない)
    @State private var included: Set<String> = []
    /// 直した予定(読み取った日の id から引ける)。直した予定には「修正済み」が付き、まとめて設定を変えても、直した内容のまま残る
    @State private var edited: [String: ShiftEvent] = [:]
    @State private var lineEdit: LineEdit?
    @State private var title = ""
    @State private var workplaceId: String?
    @State private var labelId: String?
    @State private var choosing = false
    @State private var errorMessage: String?
    /// 24時をこえる時間の取り込み方(確認のシートで選ぶ)
    @State private var spanChoices = OvernightChoices()
    @State private var showSpanSheet = false
    /// 重複する予定の扱い(読み取った日の id から引ける)。重複のある日は、確定の前に必ず選んでもらう
    @State private var dupChoices: [String: DupChoice] = [:]
    /// 重複のある日で、最後に選んだ「取り込む」側の選び方(チェックを付け直したときに戻す)
    @State private var lastIncoming: [String: DupChoice] = [:]
    /// 休みの日に、カレンダーに残っている予定をどうするか(行ごと。未選択は残す)
    @State private var offChoices: [String: OffChoice] = [:]
    @State private var offTarget: DupTarget?
    /// 年月の指定(写真に年月の表記がないとき)
    @State private var yearMonthOn = false
    @State private var year = Calendar.current.component(.year, from: Date())
    @State private var month = Calendar.current.component(.month, from: Date())
    /// 名前の指定(表に複数の名前があるとき)
    @State private var nameOn = false
    @State private var nameText = ""
    @FocusState private var nameFocused: Bool

    private struct DupTarget: Identifiable { let id: String }

    /// 確認画面から、開始・締切の編集画面を開くための組
    private struct TaskLineEdit: Identifiable {
        let id: String
        let task: TaskItem
    }

    /// 重複のある日の選び方(まだ選んでいなければ nil)
    private func choice(_ line: ShiftLine) -> DupChoice? { dupChoices[line.id] }

    /// この行を取り込むか。重複のある日は、「取り込んだ予定」か「両方残す」を選んだとき。
    /// それ以外の日は、チェックが入っているとき
    private func isImported(_ line: ShiftLine) -> Bool {
        if line.off { return false }
        if isDupLine(line) { return choice(line) == .replace || choice(line) == .both }
        return included.contains(line.id)
    }

    /// 重複のある日か(読み取れなかった日は、時間を入れるまで数えない)
    private func isDupLine(_ line: ShiftLine) -> Bool {
        !line.off && !(line.missing && edited[line.id] == nil) && !duplicates(of: line).isEmpty
    }

    /// この行と重なる、いまの予定(同じ日に、同じ職場。職場がなければ、同じラベル)。
    /// 前の日から続く予定も、その日のセルに出るので含める(時間が違っても、同じ日なら出す)
    private func duplicates(of line: ShiftLine) -> [ShiftEvent] {
        guard !line.off, let ev = draft(line), let date = ev.startDate else { return [] }
        return sameGroupEvents(on: date, workplaceId: ev.workplaceId, labelId: ev.labelId)
    }

    /// 休みと読み取った日に、カレンダーに残っている同じ職場(職場を選んでいなければ同じラベル)の予定。
    /// どちらも選んでいないときは、どれが自分のシフトか分からないので数えない
    private func leftovers(of line: ShiftLine) -> [ShiftEvent] {
        guard line.off else { return [] }
        return sameGroupEvents(on: line.date, workplaceId: workplaceId, labelId: workplaceId == nil ? labelId : nil)
    }

    /// その日に始まる、同じ職場(なければ同じラベル)の予定。バーの開始日が同じ予定だけが対象(前の日から続く予定は数えない)
    private func sameGroupEvents(on date: String, workplaceId: String?, labelId: String?) -> [ShiftEvent] {
        store.events.filter { e in
            guard e.placed, e.startDate == date else { return false }
            // 職場は、予定の職場 ID のほか、職場 ID が無くてもタイトルが職場名と同じ予定も、その職場として数える(予定の職場の決め方と同じ)
            let w = store.workplace(for: e)
            if let id = workplaceId { return w?.id == id }
            if let l = labelId { return w == nil && e.labelId == l }
            return false
        }
    }

    /// 重複のある日
    private var dupLines: [ShiftLine] { lines.filter(isDupLine) }
    /// 重複のある日のうち、まだ選んでいない日の数(選ぶまで確定できない)
    private var undecidedCount: Int { dupLines.filter { choice($0) == nil }.count }

    /// 休みなのに、カレンダーに予定が残っている日
    private var offLines: [ShiftLine] { lines.filter { !leftovers(of: $0).isEmpty } }

    private var overnightGroups: [OvernightGroup] { ShiftLineImport.overnightGroups(of: lines) }
    private func resolved(_ line: ShiftLine) -> ShiftLine { ShiftLineImport.resolved(line, spanChoices) }
    @FocusState private var titleFocused: Bool

    /// 確認画面から、予定追加と同じ編集画面を開くための組
    private struct LineEdit: Identifiable {
        let id: String
        let event: ShiftEvent
    }

    private var workplace: Workplace? { store.workplaces.first { $0.id == workplaceId } }

    /// その日の予定(直していれば、直した内容。そうでなければ、まとめて設定から作る)
    private func draft(_ line: ShiftLine) -> ShiftEvent? {
        if let e = edited[line.id] { return e }
        return ShiftLineImport.events(from: [resolved(line)], title: title, workplace: workplace,
                                      label: store.label(for: labelId), store: store).first
    }
    private var addCount: Int { lines.filter { isImported($0) }.count }
    private var hasBulkTitle: Bool { !title.trimmingCharacters(in: .whitespaces).isEmpty }

    /// タイトルがまだ無い予定か(まとめて設定のタイトルも、1件ずつの入力も無い)
    private func needsTitle(_ line: ShiftLine) -> Bool {
        guard isImported(line) else { return false }
        if let e = edited[line.id] { return e.title.trimmingCharacters(in: .whitespaces).isEmpty }
        return !hasBulkTitle
    }

    private var missingTitleCount: Int { lines.filter(needsTitle).count }
    /// 差し替え(いまの予定を消して入れる)の件数。追加の件数(plainAddCount)には入れない
    private var replaceCount: Int { dupLines.filter { isImported($0) && choice($0) == .replace }.count }
    private var plainAddCount: Int { addCount - replaceCount }
    /// 休みの日に残っていた予定を消す件数(日の数)
    private var removeCount: Int { offLines.filter { offChoices[$0.id] == .remove }.count }
    private var canAdd: Bool { (addCount > 0 || removeCount > 0) && missingTitleCount == 0 && undecidedCount == 0 }

    /// すべて「取り込んだ予定を優先」になっているか(一括のボタンを押せなくする)
    private var allPreferIncoming: Bool {
        dupLines.allSatisfy { dupChoices[$0.id] == .replace } && offLines.allSatisfy { offChoices[$0.id] == .remove }
    }

    var body: some View {
        NavigationStack {
            Group {
                switch step {
                case .pick: pickView
                case .reading: readingView
                case .done: doneView
                case .review:
                    if mode == .tasks { taskReviewView } else { reviewView }
                }
            }
            .navigationTitle(step == .review ? "読み取り結果" : (step == .done ? "読み取り完了" : "AIで画像から追加"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(step == .review || step == .done ? "やり直す" : "キャンセル") {
                        if step == .review || step == .done { step = .pick } else { dismiss() }
                    }
                }
            }
        }
        .presentationDetents([.large])
        .presentationBackground(Color(.systemGroupedBackground))
        .interactiveDismissDisabled(step == .reading)
        // 画像を選んで読み取りを始めたら、取り込みの途中(ウィジェットから開いたとき、この画面は残す)
        .tracksUnsaved(step != .pick)
        // 文字を打ったあとに、キーボードを閉じるボタンを出す(ほかの画面と同じ)
        .keyboardDismissBar { titleFocused = false; nameFocused = false }
        .sheet(isPresented: $choosing) {
            WorkLabelSheet(workplaceId: workplaceId, labelId: labelId) { newWorkplace, newLabel in
                workplaceId = newWorkplace
                labelId = newWorkplace == nil ? newLabel : nil
                // 職場を選んだら、その名前をタイトルにする(ラベルのときは、読み取り後に、予定を開いて 1 件ずつ入力する)
                title = workplace?.name ?? ""
            }
        }
    }

    /// 読み取り完了。チェックマークを見せてから、ボタンで確認・変更の画面へ
    private var doneView: some View {
        ReadDoneView(summary: mode == .tasks ? ShiftLineImport.summary(tasks: taskLines) : ShiftLineImport.summary(lines)) {
            step = .review
            // 24時をこえる時間があれば、取り込む前に、取り込み方を確認する(予定のときだけ)
            showSpanSheet = mode == .events && !overnightGroups.isEmpty
        }
    }

    // MARK: 画像を選ぶ

    private var pickView: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                // 読み取る内容(最初は予定)
                Picker("読み取る内容", selection: $mode) {
                    Text("予定").tag(Mode.events)
                    Text("開始・締切").tag(Mode.tasks)
                }
                .pickerStyle(.segmented)

                Text(mode == .events
                     ? "シフト表などのスクリーンショットから\n予定を一括で取り込みます。"
                     : "課題の一覧や予定表、メールの画面などの画像から、\nタイトルと開始・締切を一括で取り込みます。")
                    .font(.app(14))
                    .foregroundStyle(.secondary)

                if mode == .events {
                VStack(alignment: .leading, spacing: 0) {
                    Text("まとめて設定").font(.app(13, weight: .bold)).padding(.bottom, 4)
                    Button { choosing = true } label: {
                        HStack(spacing: 8) {
                            Text("職場・ラベル").foregroundStyle(Color.primary)
                            Spacer()
                            ColorDot(hex: store.groupColor(workplaceId: workplaceId, labelId: labelId), size: 14)
                            Text(workplace?.name ?? store.label(for: labelId)?.name ?? "指定なし").foregroundStyle(.secondary)
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                        }
                        .frame(minHeight: 40)
                        .contentShape(Rectangle())
                    }
                    Text("職場・ラベルを選択すると取り込んだ予定に一括で付与できます。取り込み後に1つずつ選択することも可能です。")
                        .font(.app(12))
                        .foregroundStyle(.secondary)
                        .padding(.top, 8)
                }
                .padding(14)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
                }

                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text(mode == .events ? "スクリーンショット" : "画像").font(.app(13, weight: .bold))
                        Spacer()
                        Text("\(images.count) / \(Self.maxImages) 枚").font(.app(12)).foregroundStyle(.secondary)
                    }
                    HStack(spacing: 8) {
                        ForEach(0..<Self.maxImages, id: \.self) { i in slot(i) }
                    }
                    Text(mode == .events
                         ? "表が何枚かに分かれる場合でもまとめて取り込みできます。同じ予定が複数枚に写っていても重複せず取り込まれます。"
                         : "複数の画像でもまとめて取り込めます。同じ項目が複数枚に写っていても、重複せず取り込まれます。")
                        .font(.app(12))
                        .foregroundStyle(.secondary)
                }
                .padding(14)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))

                optionsCard

                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "lock.fill").foregroundStyle(Theme.payText)
                    Text("選んだ画像は読み取りのためにだけAI(Claude)に送られます。名前や店名など見せたくない部分があれば隠してから選択してください。")
                        .font(.app(12))
                        .foregroundStyle(Theme.payText)
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.payFill, in: RoundedRectangle(cornerRadius: 14))

                if let errorMessage {
                    Text(errorMessage).font(.app(13)).foregroundStyle(.red)
                }
            }
            .padding(16)
        }
        .safeAreaInset(edge: .bottom) {
            Button {
                Task { await read() }
            } label: {
                Text(images.isEmpty ? "画像を選んでください" : "\(images.count)枚を読み取る")
                    .font(.app(16, weight: .bold))
                    .foregroundStyle(Theme.onAccent)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(Theme.accent.opacity(images.isEmpty ? 0.4 : 1), in: RoundedRectangle(cornerRadius: 14))
            }
            .buttonStyle(.plain)
            .disabled(images.isEmpty)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Color(.systemGroupedBackground))
        }
        .onChange(of: picked) { _, items in Task { await loadImages(items) } }
    }

    /// 年月と名前の指定(どちらも、必要なときだけ、スイッチをオンにする)
    private var optionsCard: some View {
        VStack(spacing: 14) {
            VStack(spacing: 0) {
                Toggle("写真に年月の表記がない", isOn: $yearMonthOn)
                    .frame(minHeight: 40)
                if yearMonthOn {
                    Divider()
                    HStack {
                        Text("年")
                        Spacer()
                        Picker("年", selection: $year) {
                            ForEach((Calendar.current.component(.year, from: Date()) - 1)...(Calendar.current.component(.year, from: Date()) + 1), id: \.self) {
                                Text(verbatim: "\($0)年").tag($0)
                            }
                        }
                        .pickerStyle(.menu)
                        .labelsHidden()
                    }
                    .frame(minHeight: 40)
                    Divider()
                    HStack {
                        Text("月")
                        Spacer()
                        Picker("月", selection: $month) {
                            ForEach(1...12, id: \.self) { Text("\($0)月").tag($0) }
                        }
                        .pickerStyle(.menu)
                        .labelsHidden()
                    }
                    .frame(minHeight: 40)
                    Text("選んだ年月に合わせて、日付を読み取ります。")
                        .font(.app(12))
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 4)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, yearMonthOn ? 6 : 0)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))

            if mode == .events {
            VStack(spacing: 0) {
                Toggle("シフト表に複数の名前がある", isOn: $nameOn)
                    .frame(minHeight: 40)
                if nameOn {
                    Divider()
                    HStack {
                        Text("読み取る名前")
                        TextField("名前を入力", text: $nameText)
                            .multilineTextAlignment(.trailing)
                            .focused($nameFocused)
                    }
                    .frame(minHeight: 40)
                    Text("この名前のシフトだけを読み取ります。")
                        .font(.app(12))
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 4)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, nameOn ? 6 : 0)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14))
            }
        }
    }

    /// 選んだ画像のサムネイル(×で外せる)。次の空き枠は、画像を選ぶボタン
    @ViewBuilder
    private func slot(_ i: Int) -> some View {
        if i < images.count {
            Image(uiImage: images[i])
                .resizable()
                .scaledToFill()
                .frame(maxWidth: .infinity)
                .aspectRatio(3.0 / 5.0, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(alignment: .topTrailing) {
                    Button {
                        if i < picked.count { picked.remove(at: i) }
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 20))
                            .foregroundStyle(Color.white, Color.black.opacity(0.6))
                    }
                    .buttonStyle(.plain)
                    .offset(x: 6, y: -6)
                    .accessibilityLabel("この画像を外す")
                }
        } else if i == images.count {
            PhotosPicker(selection: $picked, maxSelectionCount: Self.maxImages, matching: .images) {
                RoundedRectangle(cornerRadius: 10)
                    .strokeBorder(Theme.accent.opacity(0.6), style: StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                    .frame(maxWidth: .infinity)
                    .aspectRatio(3.0 / 5.0, contentMode: .fit)
                    .overlay(Image(systemName: "plus").font(.system(size: 20, weight: .semibold)).foregroundStyle(Theme.accent))
            }
            .accessibilityLabel("画像を選ぶ")
        } else {
            RoundedRectangle(cornerRadius: 10)
                .fill(Color(.tertiarySystemFill))
                .frame(maxWidth: .infinity)
                .aspectRatio(3.0 / 5.0, contentMode: .fit)
        }
    }

    private func loadImages(_ items: [PhotosPickerItem]) async {
        var loaded: [UIImage] = []
        for item in items {
            if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                loaded.append(image)
            }
        }
        images = loaded
        errorMessage = nil
    }

    // MARK: 読み取り

    private var readingView: some View {
        VStack(spacing: 26) {
            // アップロードした画像を横に並べて、光の線が上下に往復する。文字は、線が通ると光って、認識した状態で残る
            ReadingScanView(images: images)
                .padding(.horizontal, 16)
            VStack(spacing: 6) {
                Text("読み取っています…").font(.app(15, weight: .semibold))
                Text("画像の枚数によって、数秒〜十数秒かかります。").font(.app(12)).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func read() async {
        errorMessage = nil
        step = .reading
        let datas = images.compactMap { ImageShrinker.jpeg(from: $0) }
        guard !datas.isEmpty, datas.count == images.count else {
            errorMessage = "画像を読み込めませんでした"
            step = .pick
            return
        }
        do {
            let name = nameOn && mode == .events ? nameText.trimmingCharacters(in: .whitespacesAndNewlines) : ""
            let options = ScreenshotReadOptions(name: name.isEmpty ? nil : name,
                                                yearMonth: yearMonthOn ? String(format: "%04d-%02d", year, month) : nil)
            if mode == .tasks {
                // 開始・締切: 画像にあるタイトル・開始・締切を、全部読み取る
                let found = try await reader.readTasks(images: datas, options: options)
                guard !found.isEmpty else {
                    errorMessage = "開始・締切を読み取れませんでした。別の画像で試してください"
                    step = .pick
                    return
                }
                taskLines = found
                taskIncluded = Set(found.map(\.id))
                taskEdited = [:]
                step = .done
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                return
            }
            var result = try await reader.read(images: datas, options: options)
            // 年月の表記がない写真は、選んだ年月に合わせる
            if yearMonthOn { result = ShiftLineImport.alignYearMonth(result, year: year, month: month) }
            // 読み取れなかった日も、最初の日から最後の日まで 1 日も欠けずに並べる(黙って飛ばして取り込まないため)
            result = ShiftLineImport.fillGaps(result)
            guard !result.isEmpty else {
                errorMessage = "日付と時間を読み取れませんでした。別の画像で試してください"
                step = .pick
                return
            }
            lines = result
            // 読み取れなかった日は、時間を入れるまで取り込まない
            included = Set(result.filter { !$0.off && !$0.missing }.map(\.id))
            edited = [:]
            dupChoices = [:]
            lastIncoming = [:]
            offChoices = [:]
            spanChoices = OvernightChoices()
            // すぐには進まず、読み取りが終わったことを見せてから、ボタンで確認・変更の画面へ
            step = .done
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            errorMessage = error.localizedDescription
            step = .pick
        }
    }

    // MARK: 開始・締切の確認

    /// 追加する項目(直していれば、直した内容)
    private func taskDraft(_ line: TaskLine) -> TaskItem { taskEdited[line.id] ?? line.makeTask() }

    private var taskAddCount: Int { taskLines.filter { taskIncluded.contains($0.id) }.count }

    private func shortDate(_ ds: String, _ time: String?) -> String {
        let p = Rules.ymd(ds)
        return "\(p.month)/\(p.day)" + (time.map { " " + $0 } ?? "")
    }

    /// 行の下に出す、開始と締切(どちらもなければ「タスク」)
    private func taskDetail(_ t: TaskItem) -> String {
        var parts: [String] = []
        if let s = t.startDate { parts.append("開始 " + shortDate(s, t.startTime)) }
        if let d = t.dueDate { parts.append("締切 " + shortDate(d, t.dueTime)) }
        return parts.isEmpty ? "タスク" : parts.joined(separator: "  ")
    }

    private var taskReviewView: some View {
        List {
            Section {
                Text("\(taskLines.count)件を読み取りました。")
                    .font(.app(13, weight: .semibold))
                    .foregroundStyle(Theme.deltaUp)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 0, trailing: 0))
            }
            Section {
                ForEach(taskLines) { line in taskRow(line) }
            } header: {
                Text("項目をタップすると1 件ずつ修正できます。\nチェックを外した項目は取り込まれません。")
                    .textCase(nil)
            }
        }
        .safeAreaInset(edge: .bottom) {
            Button { addTasks() } label: {
                Text(taskAddCount == 0 ? "追加する項目がありません" : "\(taskAddCount)件を追加")
                    .font(.app(16, weight: .bold))
                    .foregroundStyle(Theme.onAccent)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(Theme.accent.opacity(taskAddCount > 0 ? 1 : 0.4), in: RoundedRectangle(cornerRadius: 14))
            }
            .buttonStyle(.plain)
            .disabled(taskAddCount == 0)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Color(.systemGroupedBackground))
        }
        .sheet(item: $taskEdit) { target in
            TaskEditor(original: target.task, isNew: false, onCommit: { taskEdited[target.id] = $0 })
        }
    }

    private func taskRow(_ line: TaskLine) -> some View {
        let on = taskIncluded.contains(line.id)
        let t = taskDraft(line)
        return HStack(spacing: 4) {
            Button {
                if on { taskIncluded.remove(line.id) } else { taskIncluded.insert(line.id) }
            } label: {
                Image(systemName: on ? "checkmark.square.fill" : "square")
                    .font(.system(size: 20))
                    .foregroundStyle(on ? Theme.accent : Color.secondary)
                    .frame(width: 36, height: 40)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(on ? "追加しない" : "追加する")
            Button {
                taskEdit = TaskLineEdit(id: line.id, task: t)
            } label: {
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(t.title).font(.app(16)).strikethrough(!on)
                        Text(taskDetail(t)).font(.app(12)).foregroundStyle(.secondary)
                        // AI が読み取った、タイトルの補足(取り込むと、メモに入る)
                        if !t.memo.isEmpty {
                            Text(t.memo).font(.app(12)).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 4)
                    if taskEdited[line.id] != nil {
                        Text("修正済み")
                            .font(.app(11, weight: .bold))
                            .foregroundStyle(Theme.accent)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 2)
                            .background(Theme.accent.opacity(0.14), in: Capsule())
                    }
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                }
                .foregroundStyle(on ? Color.primary : Color.secondary)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
        }
    }

    private func addTasks() {
        let chosen = taskLines.filter { taskIncluded.contains($0.id) }
        chosen.forEach { store.saveTask(taskDraft($0)) }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        onAddedTasks(chosen.count)
        dismiss()
    }

    // MARK: 確認と一括設定

    private var reviewView: some View {
        List {
            // 枠(白い背景)なしで、文字だけ出す
            Section {
                Text("\(rangeText)の\(Set(lines.map(\.date)).count)日分を読み取りました。")
                    .font(.app(13, weight: .semibold))
                    .foregroundStyle(Theme.deltaUp)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 0, trailing: 0))
                if unreadCount > 0 {
                    Text("うち\(unreadCount)日は読み取れませんでした。赤い日をタップして時間を入力してください(休みの日はそのままで取り込まれません)。")
                        .font(.app(13, weight: .semibold))
                        .foregroundStyle(.red)
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 0))
                }
            }
            bulkSection
            if !overnightGroups.isEmpty {
                Section {
                    Button { showSpanSheet = true } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "moon.stars.fill").foregroundStyle(.orange)
                            Text(overnightBannerText)
                                .font(.app(14, weight: .semibold))
                                .foregroundStyle(Color.primary)
                            Spacer()
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                        }
                        .contentShape(Rectangle())
                    }
                }
                .listRowBackground(Color.orange.opacity(0.14))
            }
            Section {
                ForEach(lines) { line in lineRow(line) }
            } header: {
                Text("予定をタップすると1 件ずつ修正できます。\nチェックを外した予定は取り込まれません。")
                    .textCase(nil)
            }
        }
        .safeAreaInset(edge: .bottom) {
            Button { add() } label: {
                Group {
                    if undecidedCount > 0 {
                        Text("選んでいない日が\(undecidedCount)日あります")
                    } else if addCount == 0 && removeCount == 0 {
                        Text("追加する予定がありません")
                    } else if missingTitleCount > 0 {
                        Text("タイトル未入力が\(missingTitleCount)件あります")
                    } else {
                        confirmLabel
                    }
                }
                .font(.app(16, weight: .bold))
                .foregroundStyle(Theme.onAccent)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(Theme.accent.opacity(canAdd ? 1 : 0.4), in: RoundedRectangle(cornerRadius: 14))
            }
            .buttonStyle(.plain)
            .disabled(!canAdd)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Color(.systemGroupedBackground))
        }
        .sheet(isPresented: $showSpanSheet) {
            DaySpanSheet(groups: overnightGroups, choices: $spanChoices) { line in
                var e = ShiftLineImport.events(from: [line], title: title.isEmpty ? "予定" : title, workplace: workplace,
                                               label: store.label(for: labelId), store: store).first
                // 職場・ラベルを選んでいなければ、見やすい赤系の時間表示にする(選んでいれば、その職場・ラベルの表示ルール)
                if workplace == nil, store.label(for: labelId) == nil {
                    e?.color = "#f28d8d"
                    e?.barShowsTitle = nil
                }
                return e
            }
        }
        .sheet(item: $offTarget) { target in
            if let line = lines.first(where: { $0.id == target.id }) {
                OffChoiceSheet(dateText: dateText(line.date), byLabel: workplaceId == nil, existing: leftovers(of: line),
                               date: line.date,
                               choice: Binding(get: { offChoices[line.id] ?? .keep }, set: { offChoices[line.id] = $0 }))
            }
        }
        .sheet(item: $lineEdit) { target in
            EventEditor(original: target.event, isNew: false, onCommit: { e in
                edited[target.id] = e
                // 読み取れなかった日は、時間を入れたら取り込む
                if lines.contains(where: { $0.id == target.id && $0.missing }) { included.insert(target.id) }
            })
        }
    }

    /// 確認が要る予定の案内(日をまたぐ予定、24時以降に開始する予定、その両方)
    private var overnightBannerText: String {
        let kinds = Set(overnightGroups.map(\.kind))
        if kinds.count == 2 { return "日をまたぐ予定・24時以降の予定があります。" }
        return kinds.contains(.afterMidnight) ? "24時以降に開始する予定があります。" : "日をまたぐ予定があります。"
    }

    /// 読み取れなかった日のうち、まだ時間を入れていない日の数
    private var unreadCount: Int { lines.filter { $0.missing && edited[$0.id] == nil }.count }

    private var rangeText: String {
        guard let first = lines.first?.date, let last = lines.last?.date else { return "" }
        func md(_ ds: String) -> String { "\(Rules.ymd(ds).month)月\(Rules.ymd(ds).day)日" }
        return "\(md(first))〜\(md(last))"
    }

    private func dateText(_ ds: String) -> String {
        let p = Rules.ymd(ds)
        let wd = Rules.weekdayLabels(startMonday: false)[Rules.weekday(ds)]
        return "\(p.month)/\(p.day)(\(wd))"
    }

    @ViewBuilder
    private func lineRow(_ line: ShiftLine) -> some View {
        let on = included.contains(line.id)
        if line.missing && edited[line.id] == nil {
            // 読み取れなかった日。タップすると、予定追加と同じ画面で時間を入れられる
            Button {
                if let e = draft(line) { lineEdit = LineEdit(id: line.id, event: e) }
            } label: {
                HStack(spacing: 10) {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.red)
                    Text(dateText(line.date)).fontWeight(.semibold).frame(width: 84, alignment: .leading)
                    Text("読み取れませんでした").foregroundStyle(.red)
                    Spacer(minLength: 4)
                    Text("時間を入力")
                        .font(.app(11, weight: .bold))
                        .foregroundStyle(.red)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(Color.red.opacity(0.12), in: Capsule())
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                }
                .font(.app(15))
                .foregroundStyle(Color.primary)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .listRowBackground(Color.red.opacity(0.06))
        } else if line.off {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 10) {
                    Image(systemName: "minus.circle").foregroundStyle(.tertiary)
                    Text(dateText(line.date)).fontWeight(.semibold).frame(width: 84, alignment: .leading)
                    Text("休み")
                    Spacer()
                }
                .font(.app(15))
                .foregroundStyle(.secondary)
                offChip(line)
            }
        } else if isDupLine(line) {
            dupRow(line)
        } else {
            HStack(spacing: 4) {
                // 左のチェックで、追加する・しないを切り替える
                Button {
                    if on { included.remove(line.id) } else { included.insert(line.id) }
                } label: {
                    Image(systemName: on ? "checkmark.square.fill" : "square")
                        .font(.system(size: 20))
                        .foregroundStyle(on ? Theme.accent : Color.secondary)
                        .frame(width: 36, height: 40)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .accessibilityLabel(on ? "追加しない" : "追加する")
                // 予定をタップすると、予定追加と同じ画面で直せる
                Button {
                    if let e = draft(line) { lineEdit = LineEdit(id: line.id, event: e) }
                } label: {
                    HStack(spacing: 8) {
                        Text(dateText(resolved(line).date)).fontWeight(.semibold).frame(width: 84, alignment: .leading)
                        Text(timeText(line)).strikethrough(!on)
                        if let n = line.name {
                            Text(n).font(.app(11)).foregroundStyle(.secondary).lineLimit(1)
                        }
                        Spacer(minLength: 4)
                        if needsTitle(line) {
                            Text("タイトル未入力")
                                .font(.app(11, weight: .bold))
                                .foregroundStyle(.red)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 2)
                                .background(Color.red.opacity(0.12), in: Capsule())
                        }
                        if edited[line.id] != nil {
                            Text("修正済み")
                                .font(.app(11, weight: .bold))
                                .foregroundStyle(Theme.accent)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 2)
                                .background(Theme.accent.opacity(0.14), in: Capsule())
                        }
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                    .font(.app(15))
                    .foregroundStyle(on ? Color.primary : Color.secondary)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
            }
        }
    }

    /// 重複のある日の残し方を選ぶ(「取り込んだ予定」「両方残す」は、チェックを付け直したときに戻せるよう覚えておく)
    private func choose(_ c: DupChoice, for line: ShiftLine) {
        dupChoices[line.id] = c
        if c != .keep { lastIncoming[line.id] = c }
        UISelectionFeedbackGenerator().selectionChanged()
    }

    /// 同じ時間の予定か(終日どうし、または開始と終了が同じ)
    private func sameTime(_ a: ShiftEvent, _ b: ShiftEvent) -> Bool {
        a.allDay == b.allDay && (a.allDay || (a.startTime == b.startTime && a.endTime == b.endTime))
    }

    /// 予定の時間の表示(終日、または 9:00-17:00)
    private func eventTimeText(_ e: ShiftEvent) -> String {
        guard !e.allDay, let s = e.startTime, let t = e.endTime else { return "終日" }
        return s + "-" + t
    }

    /// 同じ日に、同じ職場(職場がなければ同じラベル)の予定がある行。いまの予定と取り込んだ予定を並べ、その場で残し方を選ぶ。
    /// まだ選んでいないあいだは、チェック欄の場所に注意のマークと、日付の右に黄色の案内を出す。
    /// 選ぶと注意のマークはチェック欄になる(「いまの予定」はチェックなし、「取り込んだ予定」「両方残す」はチェックあり)
    @ViewBuilder
    private func dupRow(_ line: ShiftLine) -> some View {
        let c = choice(line)
        let incoming = draft(line)
        let existing = duplicates(of: line)
        let same = incoming.map { inc in existing.contains { sameTime($0, inc) } } ?? false
        let byLabel = incoming?.workplaceId == nil
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
                if let c {
                    // チェックを外すと「いまの予定」、付けると前に選んでいた取り込み方(なければ「両方残す」)
                    Button {
                        choose(c == .keep ? (lastIncoming[line.id] ?? .both) : .keep, for: line)
                    } label: {
                        Image(systemName: c != .keep ? "checkmark.square.fill" : "square")
                            .font(.system(size: 20))
                            .foregroundStyle(c != .keep ? Theme.accent : Color.secondary)
                            .frame(width: 36, height: 40)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(c != .keep ? "追加しない" : "追加する")
                } else {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 18))
                        .foregroundStyle(.orange)
                        .frame(width: 36, height: 40)
                        .accessibilityLabel("まだ選んでいません")
                }
                // 予定をタップすると、予定追加と同じ画面で直せる
                Button {
                    if let e = incoming { lineEdit = LineEdit(id: line.id, event: e) }
                } label: {
                    HStack(spacing: 8) {
                        Text(dateText(resolved(line).date)).fontWeight(.semibold).frame(width: 84, alignment: .leading)
                        if c == nil {
                            Text(same ? "全く同じ予定があります" : byLabel ? "同じラベルの予定があります" : "同じ職場の予定があります")
                                .font(.app(12, weight: .bold))
                                .foregroundStyle(Theme.payText)
                                .lineLimit(1)
                        }
                        Spacer(minLength: 4)
                        if needsTitle(line) {
                            Text("タイトル未入力")
                                .font(.app(11, weight: .bold))
                                .foregroundStyle(.red)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 2)
                                .background(Color.red.opacity(0.12), in: Capsule())
                        }
                        if edited[line.id] != nil {
                            Text("修正済み")
                                .font(.app(11, weight: .bold))
                                .foregroundStyle(Theme.accent)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 2)
                                .background(Theme.accent.opacity(0.14), in: Capsule())
                        }
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                    .font(.app(15))
                    .foregroundStyle(Color.primary)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
            }
            VStack(alignment: .leading, spacing: 4) {
                ForEach(existing) { e in
                    // 職場名(予定名)は出さない(取り込んだ側には出ないので、選ぶと名前が変わるように見えるため)
                    pairLine(tag: "いま", incoming: false, time: eventTimeText(e), name: nil,
                             decided: c != nil, gone: c == .replace, goneText: "消す", keptText: "残す")
                }
                pairLine(tag: "取込", incoming: true, time: timeText(line), name: line.name,
                         decided: c != nil, gone: c == .keep, goneText: "追加しない", keptText: "追加する")
                dupSegmented(line, value: c)
                if c == nil {
                    Text("どちらを残すか選んでください")
                        .font(.app(11, weight: .bold))
                        .foregroundStyle(.orange)
                }
            }
            .padding(.leading, 44)
            .padding(.bottom, 6)
        }
    }

    /// 重複のある日の、いまの予定・取り込んだ予定の 1 行。選んだあとは、消える側に取り消し線と赤の案内、残る側に緑の案内を付ける
    private func pairLine(tag: String, incoming: Bool, time: String, name: String?, decided: Bool, gone: Bool,
                          goneText: String, keptText: String) -> some View {
        let tint = incoming ? Theme.accent : Color.secondary
        let struck = decided && gone
        return HStack(spacing: 8) {
            Text(tag)
                .font(.app(10, weight: .bold))
                .foregroundStyle(tint)
                .frame(width: 32)
                .padding(.vertical, 2)
                .background(tint.opacity(0.16), in: RoundedRectangle(cornerRadius: 5))
            Text(time)
                .font(.app(14).monospacedDigit())
                .strikethrough(struck)
                .foregroundStyle(struck ? Color(.tertiaryLabel) : Color.primary)
            if let name, !name.isEmpty {
                Text(name).font(.app(11)).strikethrough(struck).foregroundStyle(.secondary).lineLimit(1)
            }
            if decided {
                Text(gone ? goneText : keptText)
                    .font(.app(11, weight: .bold))
                    .foregroundStyle(gone ? Color.red : Theme.deltaUp)
            }
        }
    }

    /// 重複のある日の残し方を選ぶ分割ボタン。まだ選んでいないあいだは、オレンジの枠
    private func dupSegmented(_ line: ShiftLine, value: DupChoice?) -> some View {
        let options: [(String, DupChoice)] = [("いまの予定", .keep), ("取り込んだ予定", .replace), ("両方残す", .both)]
        return HStack(spacing: 0) {
            ForEach(options, id: \.1) { title, v in
                let on = v == value
                Button {
                    if !on { choose(v, for: line) }
                } label: {
                    Text(title)
                        .font(.app(12, weight: on ? .bold : .medium))
                        .foregroundStyle(Color.primary)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, minHeight: 30)
                        .background {
                            if on {
                                // 選んだ側は、標準の分割ボタンと同じ色(ライトは白、ダークは灰色)
                                RoundedRectangle(cornerRadius: 7)
                                    .fill(Color(UIColor { $0.userInterfaceStyle == .dark ? .systemGray2 : .white }))
                                    .shadow(color: .black.opacity(0.12), radius: 1.5, y: 1)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(2)
        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 9))
        .overlay {
            if value == nil { RoundedRectangle(cornerRadius: 9).strokeBorder(Color.orange, lineWidth: 1.5) }
        }
        .padding(.top, 4)
        .animation(.easeOut(duration: 0.2), value: value)
    }

    /// 休みの日に、カレンダーに予定が残っている行のチップ。押すと、その日だけの選択が開く
    @ViewBuilder
    private func offChip(_ line: ShiftLine) -> some View {
        if !leftovers(of: line).isEmpty {
            let c = offChoices[line.id]
            Button { offTarget = DupTarget(id: line.id) } label: {
                chipLabel(c == nil ? "カレンダーに予定が残っています" : (c == .remove ? "カレンダーの予定・消す" : "カレンダーの予定・残す"),
                          decided: c != nil)
            }
            .buttonStyle(.borderless)
            .padding(.leading, 30)
        }
    }

    /// チップの見た目。まだ決めていない(未選択・どちらも残す)ときはオレンジ、どちらかの予定を選んだら緑
    private func chipLabel(_ text: String, decided: Bool) -> some View {
        let tint = decided ? Theme.deltaUp : Color.orange
        // ボタンだと分かるように、矢印と枠を付ける
        return HStack(spacing: 4) {
            Text(text)
            Image(systemName: "chevron.right").font(.system(size: 9, weight: .bold))
        }
        .font(.app(11, weight: .bold))
        .foregroundStyle(tint)
        .padding(.leading, 9)
        .padding(.trailing, 7)
        .padding(.vertical, 4)
        .background(tint.opacity(0.15), in: Capsule())
        .overlay(Capsule().stroke(tint.opacity(0.6), lineWidth: 1))
    }

    /// 同じ職場の予定がある日の、まとめての案内。「一括で取り込んだ予定を優先する」で、重複の日は差し替え、休みの日は削除にする
    @ViewBuilder
    private var bulkSection: some View {
        let d = dupLines.count, o = offLines.count
        if d + o > 0 {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Label("\(workplaceId == nil ? "同じラベル" : "同じ職場")の予定がある日が\(d + o)日あります", systemImage: "calendar")
                        .font(.app(14, weight: .bold))
                    Text(d > 0 && o > 0 ? "重複予定が\(d)日と、休みなのにカレンダーに予定が残っている日が\(o)日あります。"
                         : d > 0 ? "重複予定が\(d)日あります。" : "休みなのにカレンダーに予定が残っている日が\(o)日あります。")
                        .font(.app(12))
                        .foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        Button {
                            dupLines.forEach { dupChoices[$0.id] = .replace; lastIncoming[$0.id] = .replace }
                            offLines.forEach { offChoices[$0.id] = .remove }
                            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                        } label: {
                            Text("一括で取り込んだ予定を優先する")
                                .font(.app(13, weight: .bold))
                                .foregroundStyle(allPreferIncoming ? Color.secondary : Theme.onAccent)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(allPreferIncoming ? Color(.tertiarySystemFill) : Theme.accent, in: Capsule())
                        }
                        .buttonStyle(.borderless)
                        .disabled(allPreferIncoming)
                        if !dupChoices.isEmpty || !offChoices.isEmpty {
                            Button {
                                dupChoices = [:]
                                offChoices = [:]
                            } label: {
                                Text("元に戻す")
                                    .font(.app(13, weight: .bold))
                                    .foregroundStyle(Theme.accent)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 7)
                                    .overlay(Capsule().stroke(Theme.accent, lineWidth: 1.5))
                            }
                            .buttonStyle(.borderless)
                        }
                    }
                    Text("※一括変更後も確定するまで修正できます。")
                        .font(.app(12))
                        .foregroundStyle(.secondary)
                }
                .padding(.vertical, 4)
            }
            .listRowBackground(Color.orange.opacity(0.12))
        }
    }

    /// 確定ボタンの中身。追加・差替え・削除の 3 つを、いつも出す(0 件は薄く)
    private var confirmLabel: some View {
        HStack(spacing: 12) {
            ForEach([("追加", plainAddCount), ("差替え", replaceCount), ("削除", removeCount)], id: \.0) { label, n in
                HStack(alignment: .firstTextBaseline, spacing: 3) {
                    Text(label).font(.app(13, weight: .bold))
                    Text("\(n)").font(.app(18, weight: .bold).monospacedDigit())
                    Text("件").font(.app(12, weight: .bold))
                }
                .opacity(n > 0 ? 1 : 0.6)
            }
            Rectangle().fill(Theme.onAccent.opacity(0.4)).frame(width: 1, height: 22)
            Text("確定")
        }
        .accessibilityElement(children: .combine)
    }

    /// 一覧に出す時間(直した予定は、直した時間)
    private func timeText(_ line: ShiftLine) -> String {
        if let e = edited[line.id] {
            guard !e.allDay, let s = e.startTime, let t = e.endTime else { return "終日" }
            return s + "-" + t
        }
        let r = resolved(line)
        guard let s = r.start, let e = r.end else { return "終日" }
        return s + "-" + e
    }

    private func add() {
        let chosen = lines.filter { isImported($0) }
        // 差し替えの件数は、いまの予定を消す前に数える(消したあとは、重なる予定が無くなって 0 件になってしまう)
        let replaced = chosen.filter { choice($0) == .replace && !duplicates(of: $0).isEmpty }.count
        // 「置き換える」を選んだ日は、先に、いまの予定を消す
        for line in chosen where choice(line) == .replace {
            // 消すのは、同じ日に始まる予定だけ(前の日から続く予定は、残す)
            let start = draft(line)?.startDate
            duplicates(of: line).filter { $0.startDate == start }.forEach { store.delete(id: $0.id) }
        }
        // 休みと読み取った日に残っていた予定は、「消す」を選んだ日だけ消す
        let removed = offLines.filter { offChoices[$0.id] == .remove }
        removed.forEach { line in leftovers(of: line).forEach { store.delete(id: $0.id) } }
        // 直した予定は、直した内容のまま。それ以外は、まとめて設定から作る
        let events = chosen.flatMap { line -> [ShiftEvent] in
            if let e = edited[line.id] { return [e] }
            return ShiftLineImport.events(from: [resolved(line)], title: title, workplace: workplace,
                                          label: store.label(for: labelId), store: store)
        }
        events.forEach { store.save($0) }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        if let onMessage {
            var parts: [String] = []
            if events.count - replaced > 0 { parts.append("\(events.count - replaced)件を追加") }
            if replaced > 0 { parts.append("\(replaced)件を差し替え") }
            if !removed.isEmpty { parts.append("\(removed.count)件を削除") }
            onMessage(parts.isEmpty ? "変更はありません" : parts.joined(separator: "・") + "しました")
        } else {
            onAdded(events.count)
        }
        dismiss()
    }
}
