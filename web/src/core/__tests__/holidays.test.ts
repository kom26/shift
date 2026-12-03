import { expect, test } from "vitest";
import { MemoryDefaults } from "../../platform/defaults";
import { builtinHolidays } from "../builtinHolidays";
import { Holidays } from "../holidays";

test("builtinTableHasKnownEntries", () => {
  expect(Object.keys(builtinHolidays).length).toBe(68);
  expect(builtinHolidays["2026-01-01"]).toBe("元日");
});

test("nameLooksUpBuiltin", () => {
  const h = new Holidays(new MemoryDefaults());
  expect(h.name("2026-01-01")).toBe("元日");
  expect(h.name("2026-10-21")).toBeNull();
});

test("cachedEntriesAreMergedOnInit", () => {
  const d = new MemoryDefaults();
  d.set("shift-holidays", { "2030-01-01": "元日" });
  const h = new Holidays(d);
  expect(h.name("2030-01-01")).toBe("元日");
  expect(h.name("2026-01-01")).toBe("元日");
});
