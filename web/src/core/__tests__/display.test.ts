import { describe, expect, test } from "vitest";
import { ColorMath } from "../colorMath";
import { Conflicts } from "../conflicts";
import { DropCheck } from "../dropCheck";
import { LayoutMath } from "../layoutMath";
import { Money } from "../money";
import { Rules } from "../rules";
import { defaultColors, newEvent, newUnplacedEvent, type ShiftEvent } from "../shiftEvent";
import { SpanLayout } from "../spanLayout";
import { TimedLanes } from "../timedLanes";
import { WeekMarkerLayout, type MarkerKind } from "../weekMarkerLayout";
import { ev } from "./fixtures";

describe("MoneyTests", () => {
  test("roundsHalfAwayFromZero", () => expect(Money.yen(8812.5)).toBe("¥8,813"));
  test("zero", () => expect(Money.yen(0)).toBe("¥0"));
  test("grouping", () => expect(Money.yen(1234567)).toBe("¥1,234,567"));
  test("roundsDown", () => expect(Money.yen(999.4)).toBe("¥999"));
});

describe("ColorMathTests", () => {
  test("visibleLightensTowardWhite", () => {
    expect(ColorMath.visible("#000000")).toBe("#b3b3b3");
    expect(ColorMath.visible("#ffffff")).toBe("#ffffff");
  });
  test("roundTripIsStableForPastels", () => {
    for (const base of defaultColors) {
      const again = ColorMath.baseFromVisible(ColorMath.visible(base));
      for (let i = 1; i < 7; i += 2) {
        expect(Math.abs(parseInt(base.slice(i, i + 2), 16) - parseInt(again.slice(i, i + 2), 16))).toBeLessThanOrEqual(3);
      }
    }
  });
  test("tooDarkVisibleClampsToZero", () => expect(ColorMath.baseFromVisible("#000000")).toBe("#000000"));
  test("closeColorsAreTheSameButOtherColorsAreNot", () => {
    expect(ColorMath.isClose("#8d8df2", "#8e8cf1")).toBe(true);
    expect(ColorMath.isClose("#8d8df2", "#000000")).toBe(false);
    expect(ColorMath.isClose("#8d8df2", "#8d8df8")).toBe(false);
  });
});

describe("LayoutMathTests", () => {
  const h = (w: number, a: number) => LayoutMath.monthCalendarHeight(a, w);
  test("fiveWeeksFitsExactly", () => expect(Math.abs(h(5, 659) - 494)).toBeLessThan(0.001));
  test("sixWeeksCappedByBottomArea", () => expect(Math.abs(h(6, 659) - 543)).toBeLessThan(0.001));
  test("smallScreenCapped", () => expect(Math.abs(h(5, 400) - 284)).toBeLessThan(0.001));
  test("fourWeeks", () => expect(Math.abs(h(4, 800) - 404)).toBeLessThan(0.001));
});

describe("SpanLayoutTests", () => {
  const week = Array.from({ length: 7 }, (_, i) => Rules.addDays("2026-10-18", i));
  test("singleDayEvent", () => {
    const rows = SpanLayout.rows([ev("a", "2026-10-21")], week);
    expect(rows.length).toBe(1);
    const s = rows[0][0];
    expect([s.col, s.span, s.isStart, s.isEnd]).toEqual([3, 1, true, true]);
  });
  test("multiDayEvent", () => {
    const s = SpanLayout.rows([ev("a", "2026-10-19", "2026-10-21")], week)[0][0];
    expect([s.col, s.span]).toEqual([1, 3]);
  });
  test("eventStartingBeforeWeekIsClippedAtStart", () => {
    const s = SpanLayout.rows([ev("a", "2026-10-15", "2026-10-20")], week)[0][0];
    expect([s.col, s.span, s.isStart, s.isEnd]).toEqual([0, 3, false, true]);
  });
  test("eventEndingAfterWeekIsClippedAtEnd", () => {
    const s = SpanLayout.rows([ev("a", "2026-10-23", "2026-10-27")], week)[0][0];
    expect([s.col, s.span, s.isStart, s.isEnd]).toEqual([5, 2, true, false]);
  });
  test("overlappingEventsUseSeparateRows", () => {
    expect(SpanLayout.rows([ev("a", "2026-10-19", "2026-10-21"), ev("b", "2026-10-20")], week).length).toBe(2);
  });
  test("nonOverlappingEventsShareARowSortedByColumn", () => {
    const rows = SpanLayout.rows([ev("b", "2026-10-20"), ev("a", "2026-10-19")], week);
    expect(rows.length).toBe(1);
    expect(rows[0].map((s) => s.event.id)).toEqual(["a", "b"]);
  });
  test("sameColumnKeepsInputOrder", () => {
    const rows = SpanLayout.rows([ev("first", "2026-10-20"), ev("second", "2026-10-20")], week);
    expect(rows.map((r) => r[0].event.id)).toEqual(["first", "second"]);
  });
  test("unplacedAndOutOfWeekEventsAreExcluded", () => {
    const events = [ev("u", null, null, { placed: false }), ev("x", "2026-11-01"), ev("y", "2026-10-01")];
    expect(SpanLayout.rows(events, week)).toEqual([]);
  });
  test("paddedMonthWeek", () => {
    const cells = [null, null, null, null, "2026-10-01", "2026-10-02", "2026-10-03"];
    const s = SpanLayout.rows([ev("a", "2026-09-30", "2026-10-02")], cells)[0][0];
    expect([s.col, s.span, s.isStart, s.isEnd]).toEqual([4, 2, false, true]);
  });
});

describe("TimedLanesTests", () => {
  const item = (id: string, top: number, bottom: number) => ({ id, top, bottom });
  test("nonOverlappingStayFullWidth", () => {
    const r = TimedLanes.assign([item("a", 0.1, 0.2), item("b", 0.3, 0.4)]);
    expect(r.a).toEqual({ lane: 0, count: 1 });
    expect(r.b).toEqual({ lane: 0, count: 1 });
  });
  test("overlappingSplitSideBySide", () => {
    const r = TimedLanes.assign([item("a", 0.1, 0.3), item("b", 0.2, 0.4)]);
    expect(r.a).toEqual({ lane: 0, count: 2 });
    expect(r.b).toEqual({ lane: 1, count: 2 });
  });
  test("laterEventReusesFreeLaneInSameCluster", () => {
    const r = TimedLanes.assign([item("a", 0.1, 0.6), item("b", 0.1, 0.3), item("c", 0.35, 0.5)]);
    expect(r.b.lane).toBe(0);
    expect(r.a.lane).toBe(1);
    expect(r.c.lane).toBe(0);
    expect(r.c.count).toBe(2);
  });
  test("separateClustersAreIndependent", () => {
    const r = TimedLanes.assign([item("a", 0.1, 0.3), item("b", 0.2, 0.4), item("c", 0.5, 0.6)]);
    expect(r.c).toEqual({ lane: 0, count: 1 });
  });
});

describe("WeekMarkerLayoutTests", () => {
  const item = (k: MarkerKind, h: number, m: number) => ({ kind: k, minutes: h * 60 + m, color: k === "bell" ? null : "#df3226" });
  const L = WeekMarkerLayout;
  test("farApartMarkersAreNotSplit", () => {
    const s = L.layout([item("bell", 16, 30), item("start", 17, 45), item("due", 19, 0)]);
    expect(s.length === 3 && s.every((x) => x.count === 1 && x.slot === 0 && x.extra === 0)).toBe(true);
  });
  test("nearMarkersSplitInOrderBellStartDue", () => {
    const s = L.layout([item("due", 17, 20), item("bell", 17, 0), item("start", 17, 10)]);
    expect(s.map((x) => x.kind)).toEqual(["bell", "start", "due"]);
    expect(s.map((x) => x.slot)).toEqual([0, 1, 2]);
    expect(s.every((x) => x.count === 3)).toBe(true);
  });
  test("exactlyOneHourIsNearAndOneHourOneMinuteIsNot", () => {
    expect(L.layout([item("bell", 17, 0), item("due", 18, 0)]).every((x) => x.count === 2)).toBe(true);
    expect(L.layout([item("bell", 17, 0), item("due", 18, 1)]).every((x) => x.count === 1)).toBe(true);
  });
  test("chainedNeighboursFormOneGroup", () => {
    expect(L.layout([item("bell", 17, 0), item("start", 17, 50), item("due", 18, 40)]).every((x) => x.count === 3)).toBe(true);
  });
  test("sameKindIsMergedWithAPlusCount", () => {
    const s = L.layout([item("bell", 17, 0), item("bell", 17, 0), item("start", 17, 10)]);
    expect(s.length).toBe(2);
    expect(s.find((x) => x.kind === "bell")?.extra).toBe(1);
    expect(s.every((x) => x.count === 2)).toBe(true);
  });
  test("sixAtTheSameTimeSplitInThreeWithPlusOneEach", () => {
    const s = L.layout([item("bell", 17, 0), item("bell", 17, 0), item("start", 17, 0), item("start", 17, 0), item("due", 17, 0), item("due", 17, 0)]);
    expect(s.length === 3 && s.every((x) => x.count === 3 && x.extra === 1)).toBe(true);
  });
});

describe("ConflictsTests", () => {
  const t = (id: string, sd: string, st: string, et: string, end?: string) => ev(id, sd, end ?? sd, { allDay: false, st, et });
  const set = (...d: string[]) => new Set(d);
  test("overlapOnSameDay", () => expect(Conflicts.days([t("a", "2026-10-01", "09:00", "18:00"), t("b", "2026-10-01", "17:00", "20:00")])).toEqual(set("2026-10-01")));
  test("touchingEndsDoNotConflict", () => expect(Conflicts.days([t("a", "2026-10-01", "09:00", "12:00"), t("b", "2026-10-01", "12:00", "15:00")]).size).toBe(0));
  test("extendedEndSameDateReachesNextDay", () => expect(Conflicts.days([t("a", "2026-10-01", "22:00", "25:00"), t("b", "2026-10-02", "00:30", "02:00")])).toEqual(set("2026-10-02")));
  test("overnightEventOverlapsNextMorning", () => expect(Conflicts.days([t("a", "2026-10-01", "22:00", "06:00", "2026-10-02"), t("b", "2026-10-02", "05:00", "09:00")])).toEqual(set("2026-10-02")));
  test("overlapSpanningMidnightMarksBothDays", () => expect(Conflicts.days([t("a", "2026-10-01", "22:00", "06:00", "2026-10-02"), t("b", "2026-10-01", "23:00", "02:00", "2026-10-02")])).toEqual(set("2026-10-01", "2026-10-02")));
  test("allDayNeverConflicts", () => expect(Conflicts.days([ev("a", "2026-10-01"), t("b", "2026-10-01", "09:00", "18:00")]).size).toBe(0));
  test("unplacedNeverConflicts", () => expect(Conflicts.days([t("a", "2026-10-01", "09:00", "18:00"), ev("b", null, null, { allDay: false, placed: false, st: "09:00", et: "18:00" })]).size).toBe(0));
  test("identicalDuplicatesConflict", () => expect(Conflicts.days([t("a", "2026-10-01", "09:00", "18:00"), t("b", "2026-10-01", "09:00", "18:00")])).toEqual(set("2026-10-01")));
  test("gapShorterThanThresholdConflicts", () => {
    const evs = [t("a", "2026-10-01", "09:00", "12:00"), t("b", "2026-10-01", "12:20", "15:00")];
    expect(Conflicts.days(evs, 30)).toEqual(set("2026-10-01"));
    expect(Conflicts.days(evs, 20).size).toBe(0);
    expect(Conflicts.days(evs, 0).size).toBe(0);
  });
  test("touchingConflictsOnlyWithPositiveThreshold", () => {
    const evs = [t("a", "2026-10-01", "09:00", "12:00"), t("b", "2026-10-01", "12:00", "15:00")];
    expect(Conflicts.days(evs, 0).size).toBe(0);
    expect(Conflicts.days(evs, 1)).toEqual(set("2026-10-01"));
  });
  test("gapAcrossMidnightMarksBothDays", () => {
    const evs = [t("a", "2026-10-01", "22:00", "23:30"), t("b", "2026-10-02", "00:10", "03:00")];
    expect(Conflicts.days(evs, 60)).toEqual(set("2026-10-01", "2026-10-02"));
    expect(Conflicts.days(evs, 30).size).toBe(0);
  });
});

describe("DropCheckTests", () => {
  const timed = (id: string, d: string, s: string, e: string, allDay = false): ShiftEvent => {
    const x = { ...newEvent(d), id, startDate: d, endDate: d, allDay, placed: true };
    if (!allDay) { x.startTime = s; x.endTime = e; }
    return x;
  };
  test("overlapDetected", () => expect(DropCheck.overlaps(timed("a", "2026-10-01", "09:00", "12:00"), [timed("b", "2026-10-01", "11:00", "15:00")])).toBe(true));
  test("touchingEdgesDoNotOverlap", () => expect(DropCheck.overlaps(timed("a", "2026-10-01", "09:00", "12:00"), [timed("b", "2026-10-01", "12:00", "15:00")])).toBe(false));
  test("allDayAndSelfAreIgnored", () => {
    const a = timed("a", "2026-10-01", "09:00", "12:00");
    const allDay = timed("c", "2026-10-01", "", "", true);
    expect(DropCheck.overlaps(a, [allDay, a])).toBe(false);
    expect(DropCheck.overlaps(allDay, [a])).toBe(false);
  });
  test("overnightEventOverlapsNextMorning", () => {
    const night = { ...timed("n", "2026-10-01", "22:00", "06:00"), endDate: "2026-10-02" };
    expect(DropCheck.overlaps(night, [timed("m", "2026-10-02", "05:00", "08:00")])).toBe(true);
  });
});

describe("PaletteTests", () => {
  test("defaultPaletteShape", () => {
    expect(defaultColors.length).toBe(14);
    expect(new Set(defaultColors).size).toBe(14);
    for (const c of defaultColors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(defaultColors[0]).toBe("#bec1cc");
  });
  test("newEventsUseFirstColor", () => {
    expect(newUnplacedEvent().color).toBe(defaultColors[0]);
    expect(newEvent("2026-10-01").color).toBe(defaultColors[0]);
  });
});
