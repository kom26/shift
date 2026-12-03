import { describe, expect, test } from "vitest";
import { MemoryDefaults } from "../../platform/defaults";
import type { ShiftEvent } from "../shiftEvent";
import { Store } from "../store";
import { DeltaFormat } from "../storeExtensions";
import { newWorkplace } from "../workplace";
import { ev } from "./fixtures";
import { attachWorkplaces, bind, makeStore } from "./storeHelpers";

const T = (st: string, et: string, wh?: number) => ({ allDay: false, st, et, wh });

describe("DaySummaryTests", () => {
  test("ordering", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-01", null, T("18:00", "23:00")));
    store.save(ev("b", "2026-10-01", null, T("09:00", "12:00")));
    store.save(ev("c", "2026-10-01"));
    expect(store.daySummary("2026-10-01").events.map((r) => r.event.id)).toEqual(["c", "b", "a"]);
  });
  test("overnight", () => {
    const store = makeStore();
    store.save(ev("n", "2026-10-01", "2026-10-02", T("22:00", "06:30")));
    const d1 = store.daySummary("2026-10-01").events;
    const d2 = store.daySummary("2026-10-02").events;
    expect(d1.length === 1 && !d1[0].isContinuation).toBe(true);
    expect(d2.length === 1 && d2[0].isContinuation).toBe(true);
    expect(store.daySummary("2026-10-03").events).toEqual([]);
  });
  test("extendedTime", () => {
    const store = makeStore();
    store.save(ev("x", "2026-10-01", null, T("29:00", "36:00")));
    const d1 = store.daySummary("2026-10-01").events;
    expect(d1.length === 1 && !d1[0].isContinuation).toBe(true);
    expect(store.daySummary("2026-10-02").events).toEqual([]);
  });
  test("lateEndFitInOneDayIsNotShownOnTheNextDay", () => {
    const store = makeStore();
    store.save(ev("f", "2026-10-03", null, T("22:00", "25:00")));
    expect(store.daySummary("2026-10-03").events.length).toBe(1);
    expect(store.daySummary("2026-10-04").events).toEqual([]);
  });
  test("midnightStartShowsOnStartDay", () => {
    const store = makeStore();
    store.save(ev("m", "2026-11-22", "2026-11-23", T("24:00", "07:00")));
    const d1 = store.daySummary("2026-11-22").events;
    expect(d1.length === 1 && !d1[0].isContinuation).toBe(true);
  });
  test("unplacedExcluded", () => {
    const store = makeStore();
    store.save(ev("u", "2026-10-01", null, { placed: false }));
    expect(store.daySummary("2026-10-01").events).toEqual([]);
  });
  test("paydays", () => {
    const store = makeStore();
    store.addWorkplaceNamed("A", "#111111");
    store.updateWorkplaceDetails({ ...store.workplaces[0], hourlyWage: 1000, transport: 250, closingDay: 0, paydayDay: 25, paydayMonthOffset: 1 });
    store.save(bind(store, { ...ev("e1", "2026-09-05", null, T("09:00", "18:00", 8)), title: "A" }));
    const rows = store.daySummary("2026-10-25").paydays;
    expect(rows.length).toBe(1);
    expect(Math.abs(rows[0].amount - 8500)).toBeLessThan(0.0001);
    expect(store.daySummary("2026-10-24").paydays).toEqual([]);
  });
});

describe("SummaryCardsTests", () => {
  test("hoursDelta", () => {
    expect(DeltaFormat.hours(2.5)).toEqual({ text: "+2.5h ↑", trend: "up" });
    expect(DeltaFormat.hours(-1)).toEqual({ text: "-1h ↓", trend: "down" });
    expect(DeltaFormat.hours(0)).toEqual({ text: "±0h", trend: "flat" });
    expect(DeltaFormat.hours(0.04).text).toBe("±0h");
    expect(DeltaFormat.hours(3.04).text).toBe("+3h ↑");
  });
  test("yenDelta", () => {
    expect(DeltaFormat.yen(12000).text).toBe("+¥12,000 ↑");
    expect(DeltaFormat.yen(-3000).text).toBe("-¥3,000 ↓");
    expect(DeltaFormat.yen(0)).toEqual({ text: "±¥0", trend: "flat" });
  });
  const seeded = () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-20", null, T("09:00", "13:00", 4)));
    store.save(ev("b", "2026-10-20", null, T("14:00", "17:00", 3)));
    store.save(ev("c", "2026-10-14", null, T("09:00", "14:00", 5)));
    store.save(ev("d", "2026-09-10", null, T("09:00", "15:00", 6)));
    attachWorkplaces(store);
    return store;
  };
  const cards = (selectedDate: string | null, startMonday = false) => seeded().summaryCards({ selectedDate, today: "2026-10-14", anchor: "2026-10-15", startMonday });
  test("summaryCardsWithSelectedDate", () => {
    const s = cards("2026-10-21");
    expect([s.weekStart, s.weekEnd, s.weekHours, s.prevWeekHours, s.monthHours, s.prevMonthHours]).toEqual(["2026-10-18", "2026-10-24", 7, 5, 12, 6]);
  });
  test("summaryCardsFallsBackToToday", () => {
    const s = cards(null);
    expect([s.weekStart, s.weekEnd, s.weekHours]).toEqual(["2026-10-11", "2026-10-17", 5]);
  });
  test("weekLabelSundayStart", () => {
    const s = cards("2026-10-21");
    expect([s.weekLabel, s.monthLabel, s.payLabel]).toEqual(["10月18日(日)〜24日(土)", "2026年10月", "2026年10月勤務分"]);
  });
  test("weekLabelMondayStart", () => expect(cards("2026-10-21", true).weekLabel).toBe("10月19日(月)〜25日(日)"));
  test("weekLabelCrossMonth", () => expect(cards("2026-09-30").weekLabel).toBe("9月27日(日)〜10月3日(土)"));
});

describe("SummaryTests", () => {
  test("totalsCarryFirstTitlePerColor", () => {
    const store = makeStore();
    store.save(ev("first", "2026-10-05", null, { color: "#111111", ...T("09:00", "13:00") }));
    store.save(ev("second", "2026-10-06", null, { color: "#111111", ...T("09:00", "13:00") }));
    attachWorkplaces(store);
    const t = store.totals("2026-10-01", "2026-10-31");
    expect([t.length, t[0].title, t[0].count]).toEqual([1, "wp#111111", 2]);
  });
  test("totalsSortedByHoursDescending", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-05", null, { color: "#aaaaaa", ...T("09:00", "14:00", 4) }));
    store.save(ev("b", "2026-10-06", null, { color: "#bbbbbb", ...T("09:00", "18:00", 8) }));
    attachWorkplaces(store);
    expect(store.totals("2026-10-01", "2026-10-31").map((t) => t.color)).toEqual(["#bbbbbb", "#aaaaaa"]);
  });
  test("totalsFollowOrderByThenHours", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-05", null, { color: "#aaaaaa", ...T("09:00", "14:00", 4) }));
    store.save(ev("b", "2026-10-06", null, { color: "#bbbbbb", ...T("09:00", "10:00", 1) }));
    attachWorkplaces(store);
    expect(store.totals("2026-10-04", "2026-10-10", undefined, ["#bbbbbb", "#aaaaaa"]).map((t) => t.color)).toEqual(["#bbbbbb", "#aaaaaa"]);
    store.save(ev("c", "2026-10-07", null, { color: "#cccccc", ...T("09:00", "20:00", 10) }));
    attachWorkplaces(store);
    expect(store.totals("2026-10-04", "2026-10-10", undefined, ["#bbbbbb", "#aaaaaa"]).map((t) => t.color)).toEqual(["#bbbbbb", "#aaaaaa", "#cccccc"]);
  });
  test("totalsGroupByWorkplaceEvenWithSameColor", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "A店", color: "#111111" }));
    store.addWorkplace(newWorkplace({ id: "w2", name: "B店", color: "#111111" }));
    store.save({ ...ev("x", "2026-10-05", null, { color: "#111111", ...T("09:00", "12:00") }), workplaceId: "w1" });
    store.save({ ...ev("y", "2026-10-06", null, { color: "#111111", ...T("09:00", "14:00") }), workplaceId: "w2" });
    const t = store.totals("2026-10-01", "2026-10-31");
    expect(t.map((x) => x.title)).toEqual(["B店", "A店"]);
    expect(t.map((x) => x.key)).toEqual(["w2", "w1"]);
    expect(t[0].color).toBe("#111111");
    expect(store.totals("2026-10-01", "2026-10-31", undefined, ["w1", "w2"]).map((x) => x.key)).toEqual(["w1", "w2"]);
  });
  test("unlinkedEventsAreNotCounted", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "A店", color: "#111111" }));
    store.save({ ...ev("x", "2026-10-05", null, { color: "#111111", ...T("09:00", "12:00") }), workplaceId: "w1" });
    store.save(ev("p", "2026-10-06", null, { color: "#222222", ...T("09:00", "10:00") }));
    store.save(ev("q", "2026-10-07", null, { color: "#333333", ...T("09:00", "10:00") }));
    const t = store.totals("2026-10-01", "2026-10-31");
    expect([t.length, t[0].title]).toEqual([1, "A店"]);
  });
});

describe("StoreTests", () => {
  test("savePersistsAcrossInstances", () => {
    const d = new MemoryDefaults();
    new Store(d).save(ev("a", "2026-10-20"));
    expect(new Store(d).events.map((e) => e.id)).toEqual(["a"]);
  });
  test("saveWithSameIdUpdates", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-20"));
    store.save({ ...ev("a", "2026-10-21"), title: "changed" });
    expect(store.events.length).toBe(1);
    expect([store.events[0].title, store.events[0].startDate]).toEqual(["changed", "2026-10-21"]);
  });
  test("deleteRemovesEvent", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-20"));
    store.delete("a");
    expect(store.events).toEqual([]);
  });
  test("visibleEventsExcludeUnplacedAndFilteredWorkplaces", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "A", color: "#ef4444" }));
    store.addWorkplace(newWorkplace({ id: "w2", name: "B", color: "#3b82f6" }));
    store.save({ ...ev("a", "2026-10-20"), workplaceId: "w1" });
    store.save({ ...ev("b", "2026-10-20"), workplaceId: "w2" });
    store.save(ev("loose", "2026-10-20"));
    store.save(ev("un", null, null, { placed: false }));
    const ids = () => store.visibleEvents.map((e) => e.id);
    expect(ids()).toEqual(["a", "b", "loose"]);
    store.toggleWorkplaceFilter("w1");
    expect(ids()).toEqual(["a"]);
    store.toggleWorkplaceFilter(Store.noWorkplaceKey);
    expect(ids()).toEqual(["a", "loose"]);
    store.toggleWorkplaceFilter("w1");
    expect(ids()).toEqual(["loose"]);
    store.clearWorkplaceFilter();
    expect(ids().length).toBe(3);
  });
  test("checkedWorkplacesPersist", () => {
    const d = new MemoryDefaults();
    const store = new Store(d);
    store.toggleWorkplaceFilter("w1");
    store.toggleWorkplaceFilter(Store.noWorkplaceKey);
    expect(new Store(d).checkedWorkplaces).toEqual(new Set(["w1", ""]));
  });
  test("rememberColorSkipsPresetsAndKeepsSevenMostRecent", () => {
    const store = makeStore();
    store.rememberColor(Store.defaultColors[0]);
    expect(store.customColors).toEqual([]);
    for (let i = 0; i < 10; i++) store.rememberColor("#0000" + i.toString(16).padStart(2, "0"));
    expect(store.customColors.length).toBe(7);
    expect(store.customColors[0]).toBe("#000009");
    store.rememberColor("#000005");
    expect(store.customColors[0]).toBe("#000005");
    expect(store.customColors.filter((c) => c === "#000005").length).toBe(1);
    store.removeCustomColor("#000005");
    expect(store.customColors.includes("#000005")).toBe(false);
  });
  test("totalsGroupByColorAndFilterByStartDate", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-19", null, { color: "#111111", ...T("09:00", "18:00") }));
    store.save(ev("b", "2026-10-20", null, { color: "#111111", ...T("10:00", "14:00") }));
    store.save(ev("c", "2026-10-21", null, { color: "#222222", ...T("07:00", "15:00", 7) }));
    store.save(ev("out", "2026-10-30", null, { color: "#111111", ...T("09:00", "18:00") }));
    store.save(ev("allday", "2026-10-20", null, { color: "#111111" }));
    attachWorkplaces(store);
    const t = store.totals("2026-10-18", "2026-10-24");
    expect(t.map((x) => [x.color, x.hours, x.count])).toEqual([["#111111", 12, 2], ["#222222", 7, 1]]);
  });
  test("corruptFileIsPreservedAndStoreStartsEmpty", () => {
    const d = new MemoryDefaults();
    d.set("file:events.json", "not json");
    const store = new Store(d);
    expect(store.events).toEqual([]);
    store.save(ev("a", "2026-10-20"));
    expect(d.keys().some((k) => k.startsWith("file:events.corrupt-"))).toBe(true);
  });
  test("savingHiddenPlacedEventClearsFilter", () => {
    const store = makeStore();
    store.toggleWorkplaceFilter("w-visible");
    store.save(ev("a", "2026-10-20"));
    expect(store.checkedWorkplaces.size).toBe(0);
  });
  test("savingUnplacedEventKeepsFilter", () => {
    const store = makeStore();
    store.toggleWorkplaceFilter("w-visible");
    store.save(ev("a", null, null, { placed: false }));
    expect(store.checkedWorkplaces).toEqual(new Set(["w-visible"]));
  });
  test("placingHiddenEventClearsFilter", () => {
    const store = makeStore();
    store.save(ev("a", null, null, { placed: false }));
    store.toggleWorkplaceFilter("w-visible");
    store.place("a", "2026-10-21");
    expect(store.checkedWorkplaces.size).toBe(0);
  });
  test("copyToDatesAddsPlacedCopiesWithNewIds", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-20"));
    store.copy("a", ["2026-10-22", "2026-10-25"]);
    expect(store.events.length).toBe(3);
    expect(new Set(store.events.map((e: ShiftEvent) => e.id)).size).toBe(3);
    expect(store.events.map((e) => e.startDate)).toEqual(["2026-10-20", "2026-10-22", "2026-10-25"]);
    expect(store.events.every((e) => e.placed)).toBe(true);
  });
});
