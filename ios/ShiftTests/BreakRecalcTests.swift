import Foundation
import Testing
@testable import Shift

struct BreakRecalcTests {
    /// 前のルール: 6時間以上で45分。新しいルール: 6時間以上で60分
    private let old = [BreakRule(id: "a", hours: 6, comparison: .atLeast, minutes: 45)]
    private let new = [BreakRule(id: "b", hours: 6, comparison: .atLeast, minutes: 60)]

    /// 9:00〜17:00(拘束8時間)の職場の予定。休憩 brk 分で保存したもの(nil は実労働時間なし)
    private func shift(_ id: String, _ date: String, brk: Int?) -> ShiftEvent {
        var e = ev(id, date, allDay: false, st: "09:00", et: "17:00",
                   wh: brk.map { Double(480 - $0) / 60 })
        e.workplaceId = "w"
        return e
    }

    @Test func untouchedMeansSameBreakAsOldRule() {
        #expect(BreakRecalc.untouched(shift("1", "2026-11-01", brk: 45), rules: old))
        #expect(BreakRecalc.untouched(shift("1", "2026-11-01", brk: nil), rules: old))
        #expect(!BreakRecalc.untouched(shift("1", "2026-11-01", brk: 30), rules: old))
    }

    @Test func allChangesOnlyUntouchedEvents() {
        let events = [shift("a", "2026-11-01", brk: 45), shift("b", "2026-12-01", brk: 45),
                      shift("m", "2026-12-02", brk: 30)]
        let p = BreakRecalc.plan(events: events, workplaceId: "w", old: old, new: new, scope: .all)
        #expect(p.changed == 2)
        #expect(p.manual == 1)
        #expect(p.updates == ["a": 7, "b": 7])
    }

    @Test func fromTodayKeepsPastEvents() {
        let events = [shift("past", "2026-11-28", brk: 45), shift("today", "2026-11-29", brk: 45),
                      shift("future", "2026-12-01", brk: 45)]
        let p = BreakRecalc.plan(events: events, workplaceId: "w", old: old, new: new, scope: .from("2026-11-29"))
        #expect(p.updates == ["today": 7, "future": 7])
        #expect(p.changed == 2)
    }

    @Test func unsavedHoursOutsideScopeAreFrozenWithOldRule() {
        let events = [shift("past", "2026-11-01", brk: nil), shift("future", "2026-12-01", brk: nil)]
        let p = BreakRecalc.plan(events: events, workplaceId: "w", old: old, new: new, scope: .from("2026-11-29"))
        #expect(p.updates == ["past": 7.25, "future": 7])
        #expect(p.changed == 1)
        let none = BreakRecalc.plan(events: events, workplaceId: "w", old: old, new: new, scope: .none)
        #expect(none.updates == ["past": 7.25, "future": 7.25])
        #expect(none.changed == 0)
    }

    @Test func otherWorkplacesAndAllDayAreIgnored() {
        var other = shift("o", "2026-12-01", brk: 45)
        other.workplaceId = "x"
        var allDay = ev("d", "2026-12-01")
        allDay.workplaceId = "w"
        let p = BreakRecalc.plan(events: [other, allDay], workplaceId: "w", old: old, new: new, scope: .all)
        #expect(p.updates.isEmpty)
        #expect(p.changed == 0)
    }

    @Test func sameRulesIgnoresIds() {
        let a = [BreakRule(id: "1", hours: 6, comparison: .atLeast, minutes: 45)]
        let b = [BreakRule(id: "2", hours: 6, comparison: .atLeast, minutes: 45)]
        #expect(BreakRecalc.sameRules(a, b))
        #expect(!BreakRecalc.sameRules(a, new))
    }

    @Test func storeWritesPlan() throws {
        let name = "BreakRecalcTests-\(UUID().uuidString)"
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name + ".json")
        let store = Store(fileURL: url, defaults: UserDefaults(suiteName: name)!)
        store.save(shift("a", "2026-12-01", brk: 45))
        store.applyBreakRecalc(BreakRecalc.Plan(updates: ["a": 7], changed: 1, manual: 0))
        #expect(store.events.first { $0.id == "a" }?.workHours == 7)
    }
}
