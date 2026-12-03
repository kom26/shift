import { describe, expect, test } from "vitest";
import { Rules, effectiveHours } from "../rules";
import { barLabel, decodeShiftEvent } from "../shiftEvent";
import { ev } from "./fixtures";

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.0001);

describe("Rules(RulesTests.swift)", () => {
  test("weekdayMatchesJS", () => {
    expect(Rules.weekday("2026-10-18")).toBe(0);
    expect(Rules.weekday("2026-10-24")).toBe(6);
  });
  test("addDaysCrossesMonthAndYear", () => {
    expect(Rules.addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(Rules.addDays("2026-01-01", -1)).toBe("2025-12-31");
  });
  test("addMonthsClampsDay", () => {
    expect(Rules.addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(Rules.addMonths("2026-01-15", -1)).toBe("2025-12-15");
  });
  test("weekStartSundayAndMonday", () => {
    expect(Rules.weekStart("2026-10-21", false)).toBe("2026-10-18");
    expect(Rules.weekStart("2026-10-21", true)).toBe("2026-10-19");
    expect(Rules.weekStart("2026-10-18", true)).toBe("2026-10-12");
  });
  test("monthWeeksSundayStart", () => {
    const w = Rules.monthWeeks(2026, 10, false);
    expect(w.length).toBe(5);
    expect(w[0][3]).toBeNull();
    expect(w[0][4]).toBe("2026-10-01");
    expect(w[4][6]).toBe("2026-10-31");
  });
  test("monthWeeksMondayStart", () => {
    const w = Rules.monthWeeks(2026, 10, true);
    expect(w.length).toBe(5);
    expect(w[0][3]).toBe("2026-10-01");
    expect(w[4][5]).toBe("2026-10-31");
    expect(w[4][6]).toBeNull();
  });
  test("monthBounds", () => {
    const b = Rules.monthBounds("2026-02-10");
    expect(b.first).toBe("2026-02-01");
    expect(b.last).toBe("2026-02-28");
  });
  test("resolveEndDateOvernightGoesToNextDay", () => {
    expect(Rules.resolveEndDate("2026-10-24", null, false, "22:00", "06:00")).toBe("2026-10-25");
  });
  test("resolveEndDateSameDayAndMissingEnd", () => {
    expect(Rules.resolveEndDate("2026-10-24", "2026-10-24", false, "09:00", "18:00")).toBe("2026-10-24");
    expect(Rules.resolveEndDate("2026-10-24", null, false, "09:00", "18:00")).toBe("2026-10-24");
  });
  test("resolveEndDateTwentyFourIsSameDay", () => {
    expect(Rules.resolveEndDate("2026-10-24", null, false, "09:00", "24:00")).toBe("2026-10-24");
  });
  test("resolveEndDateAllDayKeepsEnd", () => {
    expect(Rules.resolveEndDate("2026-10-24", "2026-10-26", true, null, null)).toBe("2026-10-26");
    expect(Rules.resolveEndDate("2026-10-24", null, true, null, null)).toBe("2026-10-24");
  });
  test("resolveEndDateKeepsMultiDayAndShiftsExtendedStart", () => {
    expect(Rules.resolveEndDate("2026-09-22", null, false, "24:00", "06:30")).toBe("2026-09-23");
    expect(Rules.resolveEndDate("2026-10-01", "2026-10-03", false, "22:00", "06:00")).toBe("2026-10-03");
  });
  test("resolveEndDateEndBeforeStartFallsBackToStart", () => {
    expect(Rules.resolveEndDate("2026-10-24", "2026-10-20", false, "09:00", "18:00")).toBe("2026-10-24");
  });
  test("workHoursDefaultBreaks", () => {
    expect(Rules.workHours("09:00", "18:00", false)).toBe(8.0);
    expect(Rules.workHours("07:00", "15:00", false)).toBe(7.25);
    expect(Rules.workHours("22:00", "06:00", false)).toBe(7.25);
    expect(Rules.workHours("10:00", "14:00", false)).toBe(4.0);
    expect(Rules.workHours("09:00", "24:00", false)).toBe(14.0);
  });
  test("defaultBreakFollowsLaborStandardsAct", () => {
    expect(Rules.defaultBreak(360)).toBe(0);
    expect(Rules.defaultBreak(361)).toBe(45);
    expect(Rules.defaultBreak(481)).toBe(45);
    expect(Rules.defaultBreak(525)).toBe(45);
    expect(Rules.defaultBreak(526)).toBe(60);
    expect(Rules.workHours("09:00", "17:45", false)).toBe(8.0);
    expect(Rules.workHours("09:00", "17:46", false)).toBe(7.77);
  });
  test("barLabelShowsTimeUnlessTitleChosen", () => {
    const timed = ev("a", "2026-10-24", null, { allDay: false, st: "09:00", et: "13:00" });
    timed.title = "カフェ";
    expect(barLabel(timed)).toBe("09:00-13:00");
    timed.barShowsTitle = true;
    expect(barLabel(timed)).toBe("カフェ");
    const allDay = ev("b", "2026-10-24", null, { allDay: true });
    allDay.title = "合宿";
    expect(barLabel(allDay)).toBe("合宿");
    const old = decodeShiftEvent(JSON.parse(`{"id":"x","title":"t","allDay":false,"startTime":"09:00","endTime":"10:00"}`));
    expect(old.barShowsTitle).toBeUndefined();
    expect(barLabel(old)).toBe("09:00-10:00");
  });
  test("workHoursNilForAllDayOrMissingTimes", () => {
    expect(Rules.workHours("09:00", "18:00", true)).toBeNull();
    expect(Rules.workHours(null, "18:00", false)).toBeNull();
  });
  test("workHoursWithBreakOverride", () => {
    expect(Rules.workHours("09:00", "18:00", false, 30)).toBe(8.5);
  });
  test("breakOverrideDetectsNonDefault", () => {
    expect(Rules.breakOverride(ev("a", "2026-10-24", null, { allDay: false, st: "09:00", et: "18:00", wh: 8.5 }))).toBe(30);
    expect(Rules.breakOverride(ev("a", "2026-10-24", null, { allDay: false, st: "09:00", et: "18:00", wh: 8.0 }))).toBeNull();
    expect(Rules.breakOverride(ev("a", "2026-10-24", null, { allDay: false, st: "09:00", et: "18:00" }))).toBeNull();
  });
  test("effectiveHoursPrefersStoredValue", () => {
    expect(effectiveHours(ev("a", "2026-10-24", null, { allDay: false, st: "09:00", et: "18:00", wh: 6 }))).toBe(6);
    expect(effectiveHours(ev("a", "2026-10-24", null, { allDay: false, st: "09:00", et: "18:00" }))).toBe(8);
  });
  test("formatHours", () => {
    expect(Rules.formatHours(8)).toBe("8h");
    expect(Rules.formatHours(7.25)).toBe("7h15m");
    expect(Rules.formatHours(null)).toBe("-");
  });
  test("timeLabel", () => {
    expect(Rules.timeLabel(ev("a", "2026-10-24"))).toBe("終日");
    expect(Rules.timeLabel(ev("a", "2026-10-24", null, { allDay: false, st: "09:00", et: "18:00" }))).toBe("09:00-18:00");
    expect(Rules.timeLabel(ev("a", "2026-10-24", null, { allDay: false, st: "09:00" }))).toBe("09:00-");
    expect(Rules.timeLabel(ev("a", "2026-10-24", null, { allDay: false }))).toBe("");
  });
  test("dateInRange", () => {
    expect(Rules.dateInRange("2026-10-20", "2026-10-19", "2026-10-21")).toBe(true);
    expect(Rules.dateInRange("2026-10-22", "2026-10-19", "2026-10-21")).toBe(false);
    expect(Rules.dateInRange("2026-10-19", "2026-10-19", null)).toBe(true);
  });
  test("dayTypePriority", () => {
    expect(Rules.dayType("2026-10-24", false)).toBe("saturday");
    expect(Rules.dayType("2026-10-18", false)).toBe("sunday");
    expect(Rules.dayType("2026-10-21", false)).toBe("normal");
    expect(Rules.dayType("2026-10-24", true)).toBe("holiday");
  });
  test("timedSegmentSameDay", () => {
    const seg = Rules.timedSegment(ev("a", "2026-10-24", null, { allDay: false, st: "09:00", et: "18:00" }), "2026-10-24")!;
    near(seg.top, 0.375);
    near(seg.height, 0.375);
  });
  test("timedSegmentOvernightSplitsAcrossDays", () => {
    const e = ev("a", "2026-10-24", "2026-10-25", { allDay: false, st: "22:00", et: "06:00" });
    const first = Rules.timedSegment(e, "2026-10-24")!;
    near(first.top, 22 / 24);
    near(first.height, 2 / 24);
    const second = Rules.timedSegment(e, "2026-10-25")!;
    expect(second.top).toBe(0);
    near(second.height, 6 / 24);
    expect(Rules.timedSegment(e, "2026-10-26")).toBeNull();
  });
  test("resolveEndDateExtendedTimesStayOnStartDate", () => {
    expect(Rules.resolveEndDate("2026-10-01", null, false, "22:00", "25:00")).toBe("2026-10-01");
    expect(Rules.resolveEndDate("2026-10-01", null, false, "29:00", "36:00")).toBe("2026-10-01");
    expect(Rules.resolveEndDate("2026-10-01", "2026-10-02", false, "22:00", "06:00")).toBe("2026-10-02");
  });
  test("timedSegmentExtendedStartNextDay", () => {
    const e = ev("a", "2026-10-01", null, { allDay: false, st: "29:00", et: "36:00" });
    expect(Rules.timedSegment(e, "2026-10-01")).toBeNull();
    const seg = Rules.timedSegment(e, "2026-10-02")!;
    near(seg.top, 300 / 1440);
    near(seg.height, 420 / 1440);
  });
  test("timedSegmentExtendedEndSpillsToNextDay", () => {
    const e = ev("b", "2026-10-01", null, { allDay: false, st: "22:00", et: "25:00" });
    const first = Rules.timedSegment(e, "2026-10-01")!;
    near(first.top, 1320 / 1440);
    near(first.height, 120 / 1440);
    const second = Rules.timedSegment(e, "2026-10-02")!;
    expect(second.top).toBe(0);
    near(second.height, 60 / 1440);
    expect(Rules.timedSegment(e, "2026-10-03")).toBeNull();
  });
  test("totalMinutesExtended", () => {
    expect(Rules.totalMinutes("29:00", "36:00")).toBe(420);
    expect(Rules.totalMinutes("22:00", "25:00")).toBe(180);
  });
  test("timedSegmentIgnoresAllDay", () => {
    expect(Rules.timedSegment(ev("a", "2026-10-24"), "2026-10-24")).toBeNull();
  });
  test("eventDecodesWebJSONWithMissingFields", () => {
    const json = `{"id":"s1","title":"夜勤","color":"#6366f1","startDate":null,"endDate":null,"placed":false,"allDay":false,"startTime":"22:00","endTime":"06:00","workHours":null,"_new":null}`;
    const e = decodeShiftEvent(JSON.parse(json));
    expect(e.id).toBe("s1");
    expect(e.memo).toBe("");
    expect(e.startDate).toBeUndefined();
    expect(e.placed).toBe(false);
    expect(e.startTime).toBe("22:00");
  });
  test("extendedEndTextShiftsBy24h", () => {
    expect(Rules.extendedEndText("02:00")).toBe("26:00");
    expect(Rules.extendedEndText("05:30")).toBe("29:30");
    expect(Rules.extendedEndText("12:00")).toBe("36:00");
    expect(Rules.extendedEndText("12:05")).toBeNull();
    expect(Rules.extendedEndText("25:00")).toBeNull();
    expect(Rules.extendedEndText("abc")).toBeNull();
    expect(Rules.extendedEndText("")).toBeNull();
  });
  test("normalizedEndDateAddsDaysWhenEndBeforeStart", () => {
    const n = (sd: string, st: string, ed: string, et: string) => Rules.normalizedEndDate(sd, st, ed, et);
    expect(n("2026-10-01", "22:00", "2026-10-01", "06:00")).toBe("2026-10-02");
    expect(n("2026-10-01", "09:00", "2026-10-01", "18:00")).toBe("2026-10-01");
    expect(n("2026-10-01", "09:00", "2026-10-01", "09:00")).toBe("2026-10-01");
    expect(n("2026-10-03", "09:00", "2026-10-01", "18:00")).toBe("2026-10-03");
    expect(n("2026-10-01", "22:00", "2026-10-01", "25:00")).toBe("2026-10-01");
    expect(n("2026-10-01", "29:00", "2026-10-01", "25:00")).toBe("2026-10-02");
    expect(n("2026-10-01", "22:00", "2026-10-02", "01:00")).toBe("2026-10-02");
    expect(n("bad", "22:00", "2026-10-01", "06:00")).toBe("2026-10-01");
    expect(n("2026-10-01", "xx", "2026-10-01", "06:00")).toBe("2026-10-01");
  });
  test("normalizedEndDateSilentTimeEditCase", () => {
    expect(Rules.normalizedEndDate("2026-09-21", "22:00", "2026-09-21", "06:00")).toBe("2026-09-22");
  });
  test("spanMinutesIncludesDates", () => {
    const s = (sd: string | null, st: string | null, ed: string | null, et: string | null) => Rules.spanMinutes(sd, st, ed, et);
    expect(s("2026-10-21", "22:00", "2026-10-22", "06:00")).toBe(480);
    expect(s("2026-10-01", "09:00", "2026-10-03", "11:00")).toBe(3000);
    expect(s("2026-10-01", "22:00", "2026-10-01", "25:00")).toBe(180);
    expect(s("2026-10-01", "29:00", "2026-10-01", "36:00")).toBe(420);
    expect(s("2026-10-01", "22:00", "2026-10-01", "06:00")).toBe(480);
    expect(s("2026-10-01", "09:00", null, "18:00")).toBe(540);
    expect(s("2026-10-01", null, null, "18:00")).toBeNull();
    expect(s(null, "22:00", null, "06:00")).toBe(480);
  });
  test("workHoursUsesDates", () => {
    expect(Rules.workHoursOn("2026-10-01", "09:00", "2026-10-03", "11:00", false)).toBe(49.0);
    expect(Rules.workHoursOn("2026-10-01", "09:00", "2026-10-03", "11:00", true)).toBeNull();
    const e = ev("m", "2026-10-01", "2026-10-03", { allDay: false, st: "09:00", et: "11:00" });
    expect(effectiveHours(e)).toBe(49.0);
    const f = { ...e, workHours: 48 };
    expect(Rules.breakOverride(f)).toBe(120);
  });
  test("isEndBeforeStartComparesAbsoluteMinutes", () => {
    const b = (sd: string, st: string, ed: string, et: string) => Rules.isEndBeforeStart(sd, st, ed, et);
    expect(b("2026-10-01", "22:00", "2026-10-01", "06:00")).toBe(true);
    expect(b("2026-10-01", "22:00", "2026-10-02", "06:00")).toBe(false);
    expect(b("2026-10-01", "09:00", "2026-10-01", "09:00")).toBe(false);
    expect(b("2026-10-01", "09:00", "2026-10-01", "18:00")).toBe(false);
    expect(b("2026-10-01", "22:00", "2026-10-01", "25:00")).toBe(false);
    expect(b("2026-10-01", "29:00", "2026-10-01", "25:00")).toBe(true);
    expect(b("2026-10-03", "09:00", "2026-10-01", "18:00")).toBe(true);
    expect(b("2026-10-01", "09:00", "2026-10-01", "abc")).toBe(false);
  });
});

describe("TimeInputTests.swift", () => {
  test("parseValid", () => {
    expect(Rules.parseTimeDigits("0930", 1620)).toBe("09:30");
    expect(Rules.parseTimeDigits("2700", 1620)).toBe("27:00");
    expect(Rules.parseTimeDigits("3600", 2160)).toBe("36:00");
    expect(Rules.parseTimeDigits("09:30", 1620)).toBe("09:30");
  });
  test("parseInvalid", () => {
    for (const [t, m] of [["2701", 1620], ["3601", 2160], ["2575", 1620], ["930", 1620], ["12345", 1620], ["", 1620], ["abcd", 1620]] as const) {
      expect(Rules.parseTimeDigits(t, m)).toBeNull();
    }
  });
  test("wheelOptions", () => {
    expect(Rules.hourOptions(27).length).toBe(28);
    expect(Rules.minuteOptions.length).toBe(12);
    expect(Rules.minuteOptions[0]).toBe(0);
    expect(Rules.minuteOptions[11]).toBe(55);
  });
});
