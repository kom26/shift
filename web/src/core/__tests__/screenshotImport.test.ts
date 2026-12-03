import { describe, expect, it } from "vitest";
import { labelNoneColor } from "../eventLabel";
import { defaultOvernightChoices, groupDayCount, groupRepresentative, overnightKind, patternId, ShiftLineImport, ShiftLines, shiftLineId, TaskLines, type ShiftLine } from "../shiftLineImport";
import type { ShiftEvent } from "../shiftEvent";
import { taskDefaultColor } from "../taskItem";
import { makeStore } from "./storeHelpers";

const line = (date: string, start: string | null, end: string | null, off = false): ShiftLine => ({ date, start, end, off });

describe("ScreenshotImportTests", () => {
  // MARK: サーバーの返事
  it("parsingKeepsGoodLinesSortedOneADayAndDropsBrokenOnes", () => {
    const raw = [
      { date: "2026-11-11", start: "16:00", end: "24:00", off: false },
      { date: "2026-11-08", start: "17:00", end: "21:00", off: false },
      { date: "2026-11-08", start: "17:00", end: "21:00", off: false },
      { date: "2026-11-10", start: "09:00", end: "10:00", off: true },
      { date: "2026-11-12", start: "9:00", end: null, off: false },
      { date: "いつか", start: "09:00", end: "10:00", off: false },
    ];
    const lines = ShiftLines.parse(raw);
    expect(lines.map((l) => l.date)).toEqual(["2026-11-08", "2026-11-10", "2026-11-11"]);
    expect(lines[0].start).toBe("17:00");
    expect(lines[1].off && lines[1].start === null && lines[1].end === null).toBe(true);
    expect(lines[2].end).toBe("24:00");
    expect(ShiftLines.parse(null)).toEqual([]);
    expect(ShiftLines.parse("x")).toEqual([]);
  });

  it("parsingKeepsLateNightTimesUpTo36", () => {
    const lines = ShiftLines.parse([
      { date: "2026-11-02", start: "22:00", end: "31:00", off: false },
      { date: "2026-11-06", start: "24:30", end: "31:00", off: false },
      { date: "2026-11-07", start: "24:30", end: "37:00", off: false },
    ]);
    expect(lines.map((l) => l.date)).toEqual(["2026-11-02", "2026-11-06"]);
    expect(lines[0].end === "31:00" && lines[1].start === "24:30" && lines[1].end === "31:00").toBe(true);
  });

  it("gapsBetweenFirstAndLastDayAreListedAsMissing", () => {
    const filled = ShiftLineImport.fillGaps([line("2026-11-22", null, null, true), line("2026-11-25", null, null, true), line("2026-11-27", "24:30", "31:00")]);
    expect(filled.map((l) => l.date)).toEqual(["2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
    expect(filled.filter((l) => l.missing).map((l) => l.date)).toEqual(["2026-11-23", "2026-11-24", "2026-11-26"]);
    expect(filled.filter((l) => l.missing).every((l) => !l.off && l.start === null && l.end === null)).toBe(true);
    // 2 日分しか読めなかったときは、埋めない
    expect(ShiftLineImport.fillGaps([line("2026-11-01", null, null, true), line("2026-11-05", null, null, true)]).length).toBe(2);
  });

  it("doneScreenCountsWorkOffAndUnreadDaysInTheRange", () => {
    const lines = ShiftLineImport.fillGaps([line("2026-11-22", null, null, true), line("2026-11-25", null, null, true), line("2026-11-27", "10:00", "15:00"), line("2026-11-27", "18:00", "22:00")]);
    const s = ShiftLineImport.summary(lines);
    expect([s.first, s.last, s.days]).toEqual(["2026-11-22", "2026-11-27", 6]);
    expect([s.work, s.off, s.missing]).toEqual([1, 2, 3]);
    expect(s.tasks).toBeNull();
  });

  it("doneScreenForTasksShowsTheRangeAndCount", () => {
    const t = (title: string, startDate: string | null, dueDate: string | null) => ({ title, startDate, startTime: null, dueDate, dueTime: null, note: "" });
    const s = ShiftLineImport.taskSummary([t("レポート", null, "2026-11-20"), t("申込", "2026-11-02", "2026-11-05")]);
    expect([s.first, s.last, s.days, s.tasks]).toEqual(["2026-11-02", "2026-11-20", 19, 2]);
  });

  it("sameDayWithDifferentTimesOrNamesKeepsEveryLine", () => {
    const lines = ShiftLines.parse([
      { date: "2026-11-08", start: "18:00", end: "22:00", off: false },
      { date: "2026-11-08", start: "09:00", end: "12:00", off: false },
      { date: "2026-11-09", start: "17:00", end: "21:00", off: false, name: "山田花子" },
      { date: "2026-11-09", start: "17:00", end: "21:00", off: false, name: "山田太郎" },
      { date: "2026-11-09", start: "17:00", end: "21:00", off: false, name: "山田太郎" },
    ]);
    expect(lines.length).toBe(4);
    expect(lines.map((l) => l.start)).toEqual(["09:00", "18:00", "17:00", "17:00"]);
    expect(lines.slice(2).map((l) => l.name)).toEqual(["山田太郎", "山田花子"]);
    expect(new Set(lines.map(shiftLineId)).size).toBe(4);
  });

  it("alignYearMonthMovesTheTableToTheChosenMonthKeepingTheMonthGaps", () => {
    const moved = ShiftLineImport.alignYearMonth([line("2026-11-28", "17:00", "21:00"), line("2026-11-30", "17:00", "21:00"), line("2026-12-02", "17:00", "21:00")], 2027, 1);
    expect(moved.map((l) => l.date)).toEqual(["2027-01-28", "2027-01-30", "2027-02-02"]);
    // その月に無い日は捨てる(2/30)
    expect(ShiftLineImport.alignYearMonth([line("2026-03-30", "17:00", "21:00")], 2027, 2)).toEqual([]);
    expect(ShiftLineImport.alignYearMonth([], 2027, 1)).toEqual([]);
  });

  // MARK: 予定にする
  it("offDaysAreSkippedAndWorkplaceEventsGetHoursAndTheWorkplaceColor", () => {
    const store = makeStore();
    store.addWorkplaceNamed("ドンキ", "#ef4444");
    const wp = store.workplaces[0];
    const events = ShiftLineImport.events([line("2026-11-08", "17:00", "21:00"), line("2026-11-10", null, null, true), line("2026-11-11", "16:00", "24:00")], "バイト", wp, null, store);
    expect(events.length).toBe(2);
    expect(events.every((e) => e.title === "バイト" && e.placed && e.workplaceId === wp.id && e.labelId === undefined)).toBe(true);
    expect(events.every((e) => e.color === "#ef4444" && e.barShowsTitle === undefined)).toBe(true);
    expect([events[0].startTime, events[0].endTime, events[0].endDate]).toEqual(["17:00", "21:00", "2026-11-08"]);
    expect(events[0].workHours).toBe(4);
    // 24:00 は、同じ日のまま
    expect([events[1].endTime, events[1].endDate]).toEqual(["24:00", "2026-11-11"]);
  });

  it("overnightShiftsEndTheNextDayAndLabelEventsShowTheirTitle", () => {
    const store = makeStore();
    const date = store.addLabel("デート", "#f28dae")!;
    const events = ShiftLineImport.events([line("2026-11-30", "22:00", "06:30")], "夜勤", null, date, store);
    expect(events.length).toBe(1);
    expect(events[0].endDate).toBe("2026-12-01");
    expect(events[0].labelId === date.id && events[0].workplaceId === undefined).toBe(true);
    expect(events[0].color).toBe("#f28dae");
    expect(events[0].barShowsTitle).toBe(true);
  });

  it("lineWithoutTimesBecomesAnAllDayEvent", () => {
    const store = makeStore();
    const events = ShiftLineImport.events([line("2026-11-14", null, null)], "予定", null, null, store);
    expect(events.length).toBe(1);
    expect(events[0].allDay && events[0].startTime === undefined && events[0].workHours === undefined).toBe(true);
    expect(events[0].color).toBe(labelNoneColor);
  });

  // MARK: 24時をこえる時間
  it("overnightGroupsSplitByKindAndGatherTheSameTimes", () => {
    const lines = [line("2026-11-03", "22:00", "30:00"), line("2026-11-05", "21:00", "30:00"), line("2026-11-10", "22:00", "30:00"),
      line("2026-11-12", "24:00", "30:00"), line("2026-11-13", "17:00", "24:00"), line("2026-11-14", "22:00", "06:30")];
    const groups = ShiftLineImport.overnightGroups(lines);
    expect(groups.map((g) => g.kind)).toEqual(["lateEnd", "afterMidnight"]);
    expect(groupDayCount(groups[0])).toBe(3);
    expect(groups[0].patterns.map(patternId)).toEqual(["22:00-30:00", "21:00-30:00"]);
    expect(patternId(groupRepresentative(groups[0])!)).toBe("22:00-30:00");
    expect(groups[1].patterns[0].dates).toEqual(["2026-11-12"]);
    // 24:00 ちょうどまでと、普通の日またぎ(22:00〜06:30)は、確認の対象にしない
    expect(overnightKind(lines[4])).toBeNull();
    expect(overnightKind(lines[5])).toBeNull();
  });

  it("lateEndCanFitInOneDayOrCrossMidnight", () => {
    const store = makeStore();
    const l = line("2026-11-03", "22:00", "30:00");
    const fit = ShiftLineImport.events([ShiftLineImport.resolved(l, defaultOvernightChoices())], "夜", null, null, store);
    expect([fit[0].endTime, fit[0].endDate]).toEqual(["30:00", "2026-11-03"]);
    const cross = ShiftLineImport.events([ShiftLineImport.resolved(l, { ...defaultOvernightChoices(), lateEnd: "cross" })], "夜", null, null, store);
    expect([cross[0].startTime, cross[0].endTime, cross[0].endDate]).toEqual(["22:00", "06:00", "2026-11-04"]);
  });

  it("afterMidnightKeepsCrossesOrMovesToTheNextDay", () => {
    const store = makeStore();
    const l = line("2026-11-12", "24:00", "30:00");
    const make = (afterMidnight: "keep" | "cross" | "next"): ShiftEvent =>
      ShiftLineImport.events([ShiftLineImport.resolved(l, { ...defaultOvernightChoices(), afterMidnight })], "夜", null, null, store)[0];
    const keep = make("keep");
    expect([keep.startDate, keep.startTime, keep.endTime, keep.endDate]).toEqual(["2026-11-12", "24:00", "30:00", "2026-11-12"]);
    const cross = make("cross");
    expect([cross.startTime, cross.endTime, cross.endDate]).toEqual(["24:00", "06:00", "2026-11-13"]);
    const next = make("next");
    expect([next.startDate, next.startTime, next.endTime, next.endDate]).toEqual(["2026-11-13", "00:00", "06:00", "2026-11-13"]);
    // どれを選んでも、時間の長さは同じ
    expect(keep.workHours === cross.workHours && cross.workHours === next.workHours).toBe(true);
  });
});

describe("TaskLineTests", () => {
  it("parsesTitlesDatesAndTimes", () => {
    const lines = TaskLines.parse([
      { title: "発表資料", startDate: "2026-12-08", startTime: "14:00", dueDate: "2026-12-11", dueTime: "17:00" },
      { title: "本を返す", startDate: null, dueDate: null },
    ]);
    expect(lines.length).toBe(2);
    expect([lines[0].startTime, lines[0].dueTime]).toEqual(["14:00", "17:00"]);
    expect([lines[1].startDate, lines[1].dueDate]).toEqual([null, null]);
  });

  it("dropsEmptyTitlesBadDatesAndTimesWithoutDates", () => {
    const lines = TaskLines.parse([
      { title: " ", dueDate: "2026-12-11" },
      { title: "A", startDate: "2026-13-40", startTime: "09:00", dueDate: "2026-12-11", dueTime: "99:00" },
    ]);
    expect(lines.length).toBe(1);
    expect([lines[0].startDate, lines[0].startTime, lines[0].dueDate, lines[0].dueTime]).toEqual([null, null, "2026-12-11", null]);
  });

  it("dueBeforeStartDropsStartAndDuplicatesMerge", () => {
    const lines = TaskLines.parse([
      { title: "B", startDate: "2026-12-20", dueDate: "2026-12-10" },
      { title: "C", dueDate: "2026-12-11" },
      { title: "C", dueDate: "2026-12-11" },
    ]);
    expect(lines.length).toBe(2);
    expect(lines[0].startDate).toBeNull();
  });

  it("makesATaskWithTheDefaultColor", () => {
    const t = TaskLines.makeTask({ title: "X", startDate: null, startTime: null, dueDate: "2026-12-11", dueTime: "17:00", note: "" });
    expect(t.title === "X" && t.color === taskDefaultColor && !t.done).toBe(true);
    expect([t.dueDate, t.dueTime]).toEqual(["2026-12-11", "17:00"]);
  });

  it("noteBecomesTheMemoAndIsTrimmed", () => {
    const lines = TaskLines.parse([{ title: "予習教材#02", note: "  #02 倒産処理手続の開始要件 ", dueDate: "2026-10-13" }]);
    expect(lines[0].note).toBe("#02 倒産処理手続の開始要件");
    expect(TaskLines.makeTask(lines[0]).memo).toBe("#02 倒産処理手続の開始要件");
  });
});
