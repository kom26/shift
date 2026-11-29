import SwiftUI

/// 絞り込み。「勤務予定」(職場ごと)と「通常予定」(ラベルごと)の 2 つのくくり。
/// くくりをタップすると中身がまとめて選ばれ、中身を 1 つずつ選ぶこともできる。何も選ばなければ全て表示する
struct FilterSheet: View {
    @Environment(Store.self) private var store
    @Environment(CalendarService.self) private var calendarService
    @Environment(SharedViewState.self) private var sharedView
    @Environment(\.dismiss) private var dismiss
    /// いつも全画面まで広げて開く
    @State private var detent: PresentationDetent = .large

    private enum Mark { case off, partial, on }

    private func mark(selected: Int, of total: Int) -> Mark {
        selected == 0 ? .off : (selected >= total ? .on : .partial)
    }

    private var workCounts: [String: Int] {
        var counts: [String: Int] = [:]
        for ev in store.events { if let w = store.workplace(for: ev) { counts[w.id, default: 0] += 1 } }
        return counts
    }

    private var labelCounts: [String: Int] {
        var counts: [String: Int] = [:]
        for ev in store.events where store.workplace(for: ev) == nil {
            counts[ev.labelId ?? Store.noLabelKey, default: 0] += 1
        }
        return counts
    }

    var body: some View {
        let wCounts = workCounts
        let lCounts = labelCounts
        let labelKeys = store.labels.map(\.id) + [Store.noLabelKey]
        let sharedCals = calendarService.calendars.filter { $0.status == .active }
        let overlaid = sharedCals.filter { sharedView.isOverlaid($0.id) }.count
        NavigationStack {
            List {
                if !store.workplaces.isEmpty {
                    Section {
                        groupRow("勤務予定",
                                 mark: mark(selected: store.checkedWorkplaces.count, of: store.workplaces.count)) {
                            store.setWorkplaceGroup(store.checkedWorkplaces.count < store.workplaces.count)
                        }
                        ForEach(store.workplaces) { w in
                            childRow(name: w.name, color: w.color, count: wCounts[w.id] ?? 0,
                                     checked: store.checkedWorkplaces.contains(w.id)) {
                                store.toggleWorkplaceFilter(w.id)
                            }
                        }
                    }
                }
                Section {
                    groupRow("通常予定",
                             mark: mark(selected: store.checkedLabels.count, of: labelKeys.count)) {
                        store.setLabelGroup(store.checkedLabels.count < labelKeys.count)
                    }
                    ForEach(store.labels) { l in
                        childRow(name: l.name, color: l.color, count: lCounts[l.id] ?? 0,
                                 checked: store.checkedLabels.contains(l.id)) {
                            store.toggleLabelFilter(l.id)
                        }
                    }
                    childRow(name: "指定なし", color: EventLabel.noneColor, count: lCounts[Store.noLabelKey] ?? 0,
                             checked: store.checkedLabels.contains(Store.noLabelKey)) {
                        store.toggleLabelFilter(Store.noLabelKey)
                    }
                }
                if !sharedCals.isEmpty {
                    Section {
                        groupRow("共有カレンダー", mark: mark(selected: overlaid, of: sharedCals.count)) {
                            sharedView.setOverlay(sharedCals.map(\.id), on: overlaid < sharedCals.count)
                        }
                        ForEach(sharedCals) { c in
                            calendarRow(c)
                            // 重ねている共有カレンダーは、下に「共有予定」と参加者を出して、項目ごとに選べる
                            if sharedView.isOverlaid(c.id) {
                                overlayItemRows(c)
                            }
                        }
                    } footer: {
                        Text("チェックした共有カレンダーの予定を、自分のカレンダーに重ねて表示します。共有予定や参加者ごとに選べます。")
                    }
                }
            }
            .navigationTitle("絞り込み")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("すべて表示") { store.clearFilters() }.disabled(!store.isFiltering)
                }
                ToolbarItem(placement: .confirmationAction) { Button("完了") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large], selection: $detent)
        .presentationBackground(Color(.systemGroupedBackground))
    }

    private func box(_ mark: Mark) -> some View {
        Image(systemName: mark == .on ? "checkmark.square.fill" : mark == .partial ? "minus.square.fill" : "square")
            .foregroundStyle(mark == .off ? Color.secondary : Theme.accent)
            .font(.title3)
    }

    private func groupRow(_ title: String, mark: Mark, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                box(mark)
                Text(title).font(.app(16, weight: .semibold))
                Spacer()
            }
            .contentShape(Rectangle())
        }
        .foregroundStyle(.primary)
    }

    /// 共有カレンダーの「共有予定」と参加者のキー(重ねる・重ねないの項目)
    private func overlayKeys(_ c: SharedCalendar) -> [String] {
        [SharedEvent.calendarKey] + sharedView.overlayMemberList(c.id).map(\.id)
    }

    private func calendarMark(_ c: SharedCalendar) -> Mark {
        guard sharedView.isOverlaid(c.id) else { return .off }
        return overlayKeys(c).allSatisfy { sharedView.isOverlayItemShown($0, in: c.id) } ? .on : .partial
    }

    private func calendarRow(_ c: SharedCalendar) -> some View {
        Button {
            // 一部だけ重ねているときは、すべて重ねる。それ以外は、重ねる・外すを切り替える
            let mark = calendarMark(c)
            withAnimation(.snappy) { sharedView.setOverlay([c.id], on: mark != .on) }
        } label: {
            HStack(spacing: 12) {
                box(calendarMark(c))
                CalendarIconView(icon: c.icon.isEmpty ? CalendarIcon.defaultName : c.icon, size: 20)
                Text(c.name)
                Spacer()
            }
            .padding(.leading, 20)
            .contentShape(Rectangle())
        }
        .foregroundStyle(.primary)
    }

    @ViewBuilder
    private func overlayItemRows(_ c: SharedCalendar) -> some View {
        let counts = sharedView.overlayCounts[c.id] ?? [:]
        let keys = overlayKeys(c)
        overlayItemRow(key: SharedEvent.calendarKey, in: c, keys: keys, count: counts[SharedEvent.calendarKey] ?? 0) {
            CalendarIconView(icon: c.icon.isEmpty ? CalendarIcon.defaultName : c.icon, size: 18)
            Text("共有予定")
        }
        ForEach(sharedView.overlayMemberList(c.id)) { m in
            overlayItemRow(key: m.id, in: c, keys: keys, count: counts[m.id] ?? 0) {
                UserAvatar(uid: m.id, name: m.displayName, avatar: m.avatar, size: 20)
                Text(m.displayName.isEmpty ? "名前なし" : m.displayName)
            }
        }
    }

    private func overlayItemRow<Label: View>(key: String, in c: SharedCalendar, keys: [String], count: Int,
                                              @ViewBuilder label: () -> Label) -> some View {
        let shown = sharedView.isOverlayItemShown(key, in: c.id)
        return Button {
            withAnimation(.snappy) { sharedView.setOverlayItem(key, in: c.id, shown: !shown, allKeys: keys) }
        } label: {
            HStack(spacing: 12) {
                box(shown ? .on : .off)
                label()
                Text("\(count)件").foregroundStyle(.secondary)
                Spacer()
            }
            .padding(.leading, 44)
            .contentShape(Rectangle())
        }
        .foregroundStyle(.primary)
    }

    private func childRow(name: String, color: String, count: Int, checked: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                box(checked ? .on : .off)
                ColorDot(hex: color, size: 14)
                Text(name)
                Text("\(count)件").foregroundStyle(.secondary)
                Spacer()
            }
            .padding(.leading, 20)
            .contentShape(Rectangle())
        }
        .foregroundStyle(.primary)
    }
}
