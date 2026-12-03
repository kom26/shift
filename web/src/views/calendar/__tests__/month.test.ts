import { describe, expect, test } from "vitest";
import { Rules } from "../../../core/rules";
import { MemoryDefaults } from "../../../platform/defaults";
import { barFontChoices, barFontFamily } from "../../appFont";
import { BarFontSize } from "../barFontSize";
import { levelingHeight } from "../monthLayout";

describe("MonthGridTests", () => {
  test("octoberSundayStart", () => {
    const g = Rules.monthGrid(2026, 10, false);
    expect([g.length, g[0][0], g[0][4], g[4][6]]).toEqual([5, "2026-09-27", "2026-10-01", "2026-10-31"]);
  });
  test("octoberMondayStart", () => {
    const g = Rules.monthGrid(2026, 10, true);
    expect([g.length, g[0][0], g[4][6]]).toEqual([5, "2026-09-28", "2026-11-01"]);
  });
  test("februaryIsExactlyFourWeeks", () => {
    const g = Rules.monthGrid(2026, 2, false);
    expect([g.length, g[0][0], g[3][6]]).toEqual([4, "2026-02-01", "2026-02-28"]);
  });
  test("rowCountMatchesMonthWeeksAndCellsAreDates", () => {
    for (const [y, m] of [[2026, 10], [2026, 2], [2026, 3], [2025, 6]]) {
      for (const mon of [false, true]) {
        const g = Rules.monthGrid(y, m, mon);
        expect(g.length).toBe(Rules.monthWeeks(y, m, mon).length);
        for (const week of g) {
          expect(week.length).toBe(7);
          for (const c of week) expect(Rules.parse(c) !== null && c.length === 10).toBe(true);
        }
      }
    }
  });
  test("isSameMonth", () => {
    expect(Rules.isSameMonth("2026-10-31", "2026-10-01")).toBe(true);
    expect(Rules.isSameMonth("2026-11-01", "2026-10-15")).toBe(false);
  });
});

describe("MonthLevelingTests", () => {
  const heights = (need: number[], avail: number) => {
    const level = levelingHeight(need, avail);
    return need.map((h) => Math.max(h, level));
  };
  test("weeksThatFitAreAllTheSameHeight", () => {
    expect(heights([40, 45, 40, 40, 40], 250).every((h) => Math.abs(h - 50) < 0.01)).toBe(true);
  });
  test("onlyTheWeekThatNeedsMoreGrows", () => {
    const h = heights([40, 90, 40], 200);
    expect(Math.abs(h[0] - 55)).toBeLessThan(0.01);
    expect(Math.abs(h[2] - 55)).toBeLessThan(0.01);
    expect(h[1]).toBe(90);
    expect(Math.abs(h.reduce((a, b) => a + b, 0) - 200)).toBeLessThan(0.01);
  });
  test("noLevelingWhenNothingIsLeft", () => {
    expect(levelingHeight([100, 100], 200)).toBe(0);
    expect(levelingHeight([120, 100], 200)).toBe(0);
  });
});

describe("BarFontTests", () => {
  test("thereAreFiveChoicesAndTheDefaultIsTheBundledRoundGothic", () => {
    expect(barFontChoices.length).toBe(5);
    expect(barFontFamily.zen.startsWith(`"ZenMaruGothic"`)).toBe(true);
  });
  test("everyChoiceHasADistinctFamily", () => {
    expect(new Set(barFontChoices.map((c) => barFontFamily[c])).size).toBe(5);
  });
  test("theThinnestBarIsTwoPointsAboveTheText", () => {
    expect(BarFontSize.minBar(7.6)).toBe(10);
    expect(BarFontSize.minBar(10)).toBe(12);
  });
  test("titleSizeStartsFromTheOldSingleValueOnce", () => {
    const d = new MemoryDefaults();
    d.set(BarFontSize.monthKey, 1.5);
    d.set(BarFontSize.weekKey, -1.0);
    BarFontSize.migrate(d);
    expect(d.get(BarFontSize.monthTitleKey)).toBe(1.5);
    expect(d.get(BarFontSize.weekTitleKey)).toBe(-1.0);
    d.set(BarFontSize.monthKey, 2.0);
    BarFontSize.migrate(d);
    expect(d.get(BarFontSize.monthTitleKey)).toBe(1.5);
  });
});
