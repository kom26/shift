import SwiftUI

/// 読み取った予定と、同じ日・同じ職場(職場がなければ同じラベル)のいまの予定が重なるときの扱い
enum DupChoice: String, CaseIterable {
    /// いまの予定を残す(読み取った予定は追加しない)
    case keep
    /// 読み取った予定に置き換える(いまの予定は消す)
    case replace
    /// どちらも残す
    case both
}

/// 読み取った表では休みなのに、カレンダーに同じ職場(なければ同じラベル)の予定が残っている日の扱い
enum OffChoice: String, CaseIterable {
    /// カレンダーの予定を残す
    case keep
    /// カレンダーの予定を消す(シフトから外れた)
    case remove
}

/// その日だけの重複の確認。「どちらの予定を残しますか?」に、いまの予定と読み取った予定を、カレンダーのマスの見え方で並べて選ぶ
struct DupChoiceSheet: View {
    let dateText: String
    /// 職場がなくラベルでの重複か
    let byLabel: Bool
    let existing: [ShiftEvent]
    let incoming: ShiftEvent
    @Binding var choice: DupChoice
    @Environment(\.dismiss) private var dismiss

    private var sameTime: Bool {
        existing.contains { $0.allDay == incoming.allDay && $0.startTime == incoming.startTime && $0.endTime == incoming.endTime }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(byLabel ? "同じ日に同じラベルの予定が既にあります。" : "同じ日に同じ職場の予定が既にあります。")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .listRowBackground(Color.clear)
                }
                Section {
                    ChoiceRow(title: "いまの予定", sub: "読み取った予定は追加しません", on: choice == .keep) {
                        ForEach(existing) { e in ChoicePreview(event: e) }
                    } action: { choice = .keep }
                    ChoiceRow(title: "取り込んだ予定", sub: "いまの予定を消して、読み取った予定を入れます", on: choice == .replace) {
                        ChoicePreview(event: incoming)
                    } action: { choice = .replace }
                    ChoiceRow(title: "どちらの予定も残す", sub: "両方とも、カレンダーに入ります", on: choice == .both) {
                        EmptyView()
                    } action: { choice = .both }
                } header: {
                    Text("どちらの予定を残しますか?")
                        .font(.app(15, weight: .bold))
                        .foregroundStyle(.primary)
                        .textCase(nil)
                } footer: {
                    if sameTime {
                        Text("時間も同じです").font(.app(11, weight: .bold)).foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle(dateText + "の重複")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("完了") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .presentationBackground(Color(.systemGroupedBackground))
    }
}

/// 読み取った表では休みなのに、カレンダーに予定が残っている日の確認。いまの予定(残す)か、取り込んだ予定(休み = 消す)かを選ぶ
struct OffChoiceSheet: View {
    let dateText: String
    /// 職場がなくラベルで比べたか
    let byLabel: Bool
    let existing: [ShiftEvent]
    /// その日(休みのマスに日付を出す)
    let date: String
    @Binding var choice: OffChoice
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(byLabel
                         ? "読み取った表では休みですが、カレンダーには同じラベルの予定が残っています。シフトから外れた可能性があります。"
                         : "読み取った表では休みですが、カレンダーには同じ職場の予定が残っています。シフトから外れた可能性があります。")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .listRowBackground(Color.clear)
                }
                Section {
                    ChoiceRow(title: "いまの予定", sub: "カレンダーの予定を残します", on: choice == .keep) {
                        ForEach(existing) { e in ChoicePreview(event: e) }
                    } action: { choice = .keep }
                    ChoiceRow(title: "取り込んだ予定", sub: "カレンダーの予定を消します", on: choice == .remove) {
                        OffDayCell(date: date)
                    } action: { choice = .remove }
                } header: {
                    Text("どちらの予定を残しますか?")
                        .font(.app(15, weight: .bold))
                        .foregroundStyle(.primary)
                        .textCase(nil)
                } footer: {
                    Text("選ばないままだと、カレンダーの予定はそのまま残ります。")
                }
            }
            .navigationTitle(dateText + "の予定")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("完了") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .presentationBackground(Color(.systemGroupedBackground))
    }
}

/// 選択肢の 1 行。名前・カレンダーのマスの見え方・説明と、右のチェック
private struct ChoiceRow<Preview: View>: View {
    let title: String
    let sub: String
    let on: Bool
    @ViewBuilder let preview: () -> Preview
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(title).font(.app(15, weight: .bold)).foregroundStyle(.primary)
                    preview()
                    Text(sub).font(.app(11)).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 22))
                    .foregroundStyle(on ? Theme.accent : Color.secondary.opacity(0.5))
            }
            .padding(.vertical, 4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .listRowBackground(on ? Theme.accent.opacity(0.07) : nil)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// 予定のカレンダーでの見え方(月カレンダーのマス)。タイトルのない予定は「予定」と出す
private struct ChoicePreview: View {
    let event: ShiftEvent

    var body: some View {
        var e = event
        if e.title.isEmpty { e.title = "予定" }
        return BarLookPreview(event: e)
    }
}

/// 休みの日のマス(日付だけで、予定のバーはなく、薄い字で「休み」)。BarLookPreview と同じ幅と枠
private struct OffDayCell: View {
    let date: String

    var body: some View {
        let colW = floor(UIScreen.main.bounds.width / 7)
        VStack(alignment: .leading, spacing: 2) {
            Text("\(Rules.ymd(date).day)")
                .font(.app(10, weight: .medium))
                .foregroundStyle(.secondary)
                .padding(.leading, 4)
                .frame(height: 15)
            Text("休み")
                .font(.app(9))
                .foregroundStyle(.tertiary)
                .frame(maxWidth: .infinity, minHeight: 18)
        }
        .padding(.bottom, 4)
        .frame(width: colW, alignment: .leading)
        .background(Color(.systemBackground))
        .overlay(Rectangle().strokeBorder(Color(.separator).opacity(0.5), lineWidth: 0.5))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("休み")
    }
}
