import SwiftUI

/// 開いている「通知を追加・直す」画面の組
struct ReminderEditing: Identifiable {
    let id = UUID()
    let reminder: EventReminder
    let isNew: Bool
}

/// 予定・開始締切の編集画面の「通知」の欄。1 件ずつ、名前と届く時刻。タップで直し、赤の − で外す。
/// 「通知を追加」の画面は、欄の中からは開かない(一覧の中の部品から開くと、一覧を描き直したときに勝手に閉じるため)。
/// 編集画面の側で `reminderPicker(editing:reminders:target:isShared:)` を付けて開く
struct ReminderSection: View {
    @Binding var reminders: [EventReminder]
    let target: ReminderTarget
    @Binding var editing: ReminderEditing?

    var body: some View {
        Section {
            ForEach(reminders) { r in
                HStack(spacing: 12) {
                    Button {
                        withAnimation { reminders.removeAll { $0.id == r.id } }
                    } label: {
                        Image(systemName: "minus.circle.fill")
                            .font(.system(size: 20))
                            .foregroundStyle(.red)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("この通知を外す")
                    Button { editing = ReminderEditing(reminder: r, isNew: false) } label: {
                        HStack(spacing: 10) {
                            Image(systemName: r.kind == .alarm ? "alarm" : "bell")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(r.kind == .alarm ? Theme.alarm : Theme.accent)
                                .frame(width: 30, height: 30)
                                .background((r.kind == .alarm ? Theme.alarm : Theme.accent).opacity(0.14), in: Circle())
                            VStack(alignment: .leading, spacing: 1) {
                                Text(target.label(r)).foregroundStyle(.primary)
                                Text(fireLine(r))
                                    .font(.app(12))
                                    .foregroundStyle(isPast(r) ? Color.red : Color.secondary)
                            }
                            Spacer(minLength: 0)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderless)
                    .accessibilityHint("タップで変更")
                }
            }
            Button { editing = ReminderEditing(reminder: target.defaultReminder(), isNew: true) } label: {
                Label("通知を追加", systemImage: "plus.circle.fill")
            }
            .buttonStyle(.borderless)
        } header: {
            Text("通知")
        }
    }

    private func isPast(_ r: EventReminder) -> Bool {
        guard let d = target.fireDate(r) else { return false }
        return d <= Date()
    }

    private func fireLine(_ r: EventReminder) -> String {
        guard let d = target.fireDate(r) else {
            if case .task(let t) = target, t.done { return "完了しているので届きません" }
            return "届きません"
        }
        let s = ReminderText.dateText(d) + (r.kind == .alarm ? " にアラーム" : " に通知")
        return d <= Date() ? s + "(過ぎています)" : s
    }
}

extension View {
    /// 「通知を追加・直す」画面を開く。編集画面の外側(Form の外)に付ける
    func reminderPicker(editing: Binding<ReminderEditing?>, reminders: Binding<[EventReminder]>,
                        target: @escaping () -> ReminderTarget, isShared: Bool = false) -> some View {
        sheet(item: editing) { ed in
            ReminderPickerSheet(original: ed.reminder, isNew: ed.isNew, target: target(), isShared: isShared) { saved in
                if let i = reminders.wrappedValue.firstIndex(where: { $0.id == saved.id }) {
                    reminders.wrappedValue[i] = saved
                } else {
                    reminders.wrappedValue.append(saved)
                }
            }
        }
    }
}
