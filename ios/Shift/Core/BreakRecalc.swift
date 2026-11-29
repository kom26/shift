import Foundation

/// 職場の休憩ルールを変えたときに、すでにある予定の実労働時間を、新しいルールで計算し直す。
/// 変えるのは、休憩を手で直していない予定だけ(保存した休憩が、前のルールの休憩と同じ予定)。
/// 手で直した予定は、そのまま
enum BreakRecalc {
    enum Scope: Equatable {
        /// これから作る予定だけ(すでにある予定は変えない)
        case none
        /// 開始日がこの日以降の予定(日付のない予定も入れる)
        case from(String)
        /// すべての予定
        case all
    }

    struct Plan: Equatable {
        /// 予定 ID → 書き込む実労働時間
        var updates: [String: Double] = [:]
        /// 実労働時間が変わる予定の数
        var changed = 0
        /// 休憩を手で直しているので、変えない予定の数(範囲の中の分)
        var manual = 0
    }

    /// ルールの中身が同じか(行の ID は見ない)
    static func sameRules(_ a: [BreakRule], _ b: [BreakRule]) -> Bool {
        a.count == b.count && zip(a, b).allSatisfy {
            $0.hours == $1.hours && $0.comparison == $1.comparison && $0.minutes == $1.minutes
        }
    }

    /// 拘束時間(分)。終日・時刻なしは nil
    static func span(_ ev: ShiftEvent) -> Int? {
        guard !ev.allDay else { return nil }
        return Rules.spanMinutes(startDate: ev.startDate, startTime: ev.startTime,
                                 endDate: ev.endDate, endTime: ev.endTime)
    }

    static func hours(_ ev: ShiftEvent, breakMinutes: Int) -> Double? {
        Rules.workHours(startDate: ev.startDate, startTime: ev.startTime, endDate: ev.endDate, endTime: ev.endTime,
                        allDay: ev.allDay, breakMinutes: breakMinutes)
    }

    /// 休憩を手で直していないか(実労働時間が保存されていない予定も、手で直していない)
    static func untouched(_ ev: ShiftEvent, rules: [BreakRule]) -> Bool {
        guard let wh = ev.workHours else { return true }
        guard let span = span(ev) else { return false }
        return Int((Double(span) - wh * 60).rounded()) == BreakRules.minutes(span: span, rules: rules)
    }

    static func inScope(_ ev: ShiftEvent, _ scope: Scope) -> Bool {
        switch scope {
        case .none: return false
        case .all: return true
        case .from(let day):
            guard ev.placed, let sd = ev.startDate.nonEmpty else { return true }
            return sd >= day
        }
    }

    static func plan(events: [ShiftEvent], workplaceId: String, old: [BreakRule], new: [BreakRule],
                     scope: Scope) -> Plan {
        var p = Plan()
        for ev in events where ev.workplaceId == workplaceId {
            guard let span = span(ev) else { continue }
            let oldBreak = BreakRules.minutes(span: span, rules: old)
            guard untouched(ev, rules: old) else {
                if inScope(ev, scope) { p.manual += 1 }
                continue
            }
            if inScope(ev, scope) {
                guard let h = hours(ev, breakMinutes: BreakRules.minutes(span: span, rules: new)) else { continue }
                let before = ev.workHours ?? hours(ev, breakMinutes: oldBreak)
                if h != before {
                    p.updates[ev.id] = h
                    p.changed += 1
                }
            } else if ev.workHours == nil, let h = hours(ev, breakMinutes: oldBreak) {
                // 実労働時間が保存されていない予定は、いつも今のルールで計算されるので、
                // 範囲の外の予定は前のルールの値を書き込んで、変わらないようにする
                p.updates[ev.id] = h
            }
        }
        return p
    }
}
