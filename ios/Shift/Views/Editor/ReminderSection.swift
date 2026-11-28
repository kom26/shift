import SwiftUI

/// 予定・開始締切の編集画面の「通知」の欄。1 件ずつ、名前と届く時刻。タップで直し、赤の − で外す
struct ReminderSection: View {
    @Binding var reminders: [EventReminder]
    let target: ReminderTarget
    var isShared = false

    private struct Editing: Identifiable {
        let id = UUID()
        let reminder: EventReminder
        let isNew: Bool
    }

    @State private var editing: Editing?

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
                    Button { editing = Editing(reminder: r, isNew: false) } label: {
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
                    .buttonStyle(.plain)
                    .accessibilityHint("タップで変更")
                }
            }
            Button { editing = Editing(reminder: target.defaultReminder(), isNew: true) } label: {
                Label("通知を追加", systemImage: "plus.circle.fill")
            }
        } header: {
            Text("通知")
        } footer: {
            Text(target.isTask
                 ? "開始・締切の時間を変えると、「○分前」の通知も付いていきます。完了にすると届きません。"
                 : "予定の時間を変えると、「○分前」の通知も付いていきます。")
        }
        .sheet(item: $editing) { ed in
            ReminderPickerSheet(original: ed.reminder, isNew: ed.isNew, target: target, isShared: isShared) { saved in
                if let i = reminders.firstIndex(where: { $0.id == saved.id }) {
                    reminders[i] = saved
                } else {
                    reminders.append(saved)
                }
            }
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
