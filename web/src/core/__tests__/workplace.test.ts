import { describe, expect, test } from "vitest";
import { MemoryDefaults } from "../../platform/defaults";
import { BreakRecalc } from "../breakRecalc";
import { BreakRuleDrafts, newDraft } from "../breakRuleDraft";
import { BreakRules, type BreakRule } from "../breakRules";
import { PayCalculator } from "../payCalculator";
import { decodeShiftEvent, encodeShiftEvent, type ShiftEvent } from "../shiftEvent";
import { Store } from "../store";
import {
  decodeWorkplace, encodeWorkplace, insertEarlierRate, newPayRate, newWorkplace, payRates, rateOn, resolvedWorkplace,
  upsertRate, withPayRates, WorkplaceSummary, type PayRate,
} from "../workplace";
import { ev } from "./fixtures";
import { bind, makeStore } from "./storeHelpers";

const roundTrip = <T>(v: T, enc: (x: T) => unknown, dec: (x: unknown) => T) => dec(JSON.parse(JSON.stringify(enc(v))));

describe("WorkplaceTests", () => {
  const evt = (id: string, title: string, color: string): ShiftEvent => ({ ...ev(id, "2026-10-20", null, { color }), title });

  test("addTrimsName", () => {
    const store = makeStore();
    store.addWorkplaceNamed(" ドンキ ", "#f59e0b");
    expect(store.workplaces.length).toBe(1);
    expect(store.workplaces[0].name).toBe("ドンキ");
    expect(store.workplaces[0].color).toBe("#f59e0b");
  });
  test("addIgnoresBlankName", () => {
    const store = makeStore();
    store.addWorkplaceNamed("   ", "#f59e0b");
    expect(store.workplaces).toEqual([]);
  });
  test("updateWithoutApplyKeepsEvents", () => {
    const store = makeStore();
    store.addWorkplaceNamed("ドンキ", "#f59e0b");
    store.save(bind(store, evt("a", "ドンキ", "#f59e0b")));
    store.updateWorkplace(store.workplaces[0].id, "ドンキ新宿", "#10b981", false);
    expect(store.workplaces[0].name).toBe("ドンキ新宿");
    expect(store.workplaces[0].color).toBe("#10b981");
    expect(store.events[0].title).toBe("ドンキ");
    expect(store.events[0].color).toBe("#f59e0b");
  });
  test("updateWithApplyChangesMatchingEventsOnly", () => {
    const store = makeStore();
    store.addWorkplaceNamed("ドンキ", "#f59e0b");
    store.save(bind(store, evt("a", "ドンキ", "#111111")));
    store.save(bind(store, evt("b", "ドンキ", "#222222")));
    store.save(evt("c", "まねき", "#333333"));
    store.updateWorkplace(store.workplaces[0].id, "ドンキ新宿", "#10b981", true);
    expect([store.events[0].title, store.events[0].color]).toEqual(["ドンキ新宿", "#10b981"]);
    expect([store.events[1].title, store.events[1].color]).toEqual(["ドンキ新宿", "#10b981"]);
    expect([store.events[2].title, store.events[2].color]).toEqual(["まねき", "#333333"]);
  });
  test("eventCountIsTheWorkplacesOwnEventsWithTheSameTitle", () => {
    const store = makeStore();
    store.addWorkplaceNamed("ドンキ", "#f59e0b");
    store.save(bind(store, evt("a", "ドンキ", "#111111")));
    store.save(bind(store, evt("b", "ドンキ", "#222222")));
    store.save(evt("c", "ドンキ", "#333333"));
    store.save(evt("d", "ドンキ新宿", "#444444"));
    expect(store.eventCountForWorkplace(store.workplaces[0].id)).toBe(2);
  });
  test("titleAloneNeverMakesAWorkplaceEvent", () => {
    const store = makeStore();
    store.addWorkplaceNamed("ドンキ", "#f59e0b");
    const e = evt("a", "ドンキ", "#f59e0b");
    store.save(e);
    expect(store.workplace(e)).toBeUndefined();
  });
  test("migrationBindsOldTitleOnlyEventsOnce", () => {
    const store = makeStore();
    store.addWorkplaceNamed("ドンキ", "#f59e0b");
    store.save(evt("a", "ドンキ", "#f59e0b"));
    store.save({ ...evt("b", "ドンキ", "#f59e0b"), labelId: "l1" });
    store.migrateTitleWorkplacesIfNeeded();
    expect(store.events.find((e) => e.id === "a")?.workplaceId).toBe(store.workplaces[0].id);
    expect(store.events.find((e) => e.id === "b")?.workplaceId).toBeUndefined();
    store.save(evt("c", "ドンキ", "#f59e0b"));
    store.migrateTitleWorkplacesIfNeeded();
    expect(store.events.find((e) => e.id === "c")?.workplaceId).toBeUndefined();
  });
  test("deleteKeepsEvents", () => {
    const store = makeStore();
    store.addWorkplaceNamed("ドンキ", "#f59e0b");
    store.save(bind(store, evt("a", "ドンキ", "#f59e0b")));
    store.deleteWorkplace(store.workplaces[0].id);
    expect(store.workplaces).toEqual([]);
    expect(store.events.length).toBe(1);
    expect(store.events[0].title).toBe("ドンキ");
  });
  test("moveReorders", () => {
    const store = makeStore();
    for (const [n, c] of [["A", "#111111"], ["B", "#222222"], ["C", "#333333"]]) store.addWorkplaceNamed(n, c);
    store.moveWorkplaces([0], 3);
    expect(store.workplaces.map((w) => w.name)).toEqual(["B", "C", "A"]);
  });
  test("workplacesPersist", () => {
    const d = new MemoryDefaults();
    const store = new Store(d);
    store.addWorkplaceNamed("ドンキ", "#f59e0b");
    const reloaded = new Store(d);
    expect(reloaded.workplaces).toEqual(store.workplaces);
    expect(reloaded.workplaces.length).toBe(1);
  });
});

describe("WorkplaceCompatTests", () => {
  test("oldWorkplaceJSONGetsDefaults", () => {
    const w = decodeWorkplace(JSON.parse(`{"id":"w","name":"ドンキ","color":"#f59e0b"}`));
    expect([w.id, w.name, w.hourlyWage, w.transport, w.holidayBonus, w.breakFromNight]).toEqual(["w", "ドンキ", 0, 0, 0, true]);
    expect(w.weekdayBonus).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(w.breakRules).toEqual([]);
  });
  test("weekdayBonusIsPaddedAndTruncated", () => {
    expect(decodeWorkplace(JSON.parse(`{"id":"w","name":"A","color":"#111","weekdayBonus":[1,2]}`)).weekdayBonus).toEqual([1, 2, 0, 0, 0, 0, 0]);
    expect(decodeWorkplace(JSON.parse(`{"id":"w","name":"A","color":"#111","weekdayBonus":[1,2,3,4,5,6,7,8,9]}`)).weekdayBonus).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  test("oldEventJSONHasNilNewFields", () => {
    const e = decodeShiftEvent(JSON.parse(`{"id":"e","title":"A","memo":"","color":"#111","startDate":"2026-10-20","endDate":"2026-10-20","placed":true,"allDay":true}`));
    expect(e.workplaceId).toBeUndefined();
    expect(e.breakInNight).toBeUndefined();
  });
  test("eventNewFieldsRoundTrip", () => {
    const e = { ...ev("a", "2026-10-20"), workplaceId: "w1", breakInNight: false };
    const back = roundTrip(e, encodeShiftEvent, decodeShiftEvent);
    expect(back).toEqual(e);
  });
  test("fullWorkplaceRoundTrip", () => {
    const w = newWorkplace({
      id: "w", name: "A", color: "#111111", hourlyWage: 1200, transport: 400, weekdayBonus: [50, 0, 0, 0, 0, 0, 100], holidayBonus: 150,
      breakRules: [{ id: "r", hours: 6, comparison: "atLeast", minutes: 30 }, { id: "s", hours: 8, comparison: "over", minutes: 60 }],
      breakFromNight: false,
    });
    expect(roundTrip(w, encodeWorkplace, decodeWorkplace)).toEqual(w);
  });
  test("storePersistsDetails", () => {
    const d = new MemoryDefaults();
    const store = new Store(d);
    store.addWorkplaceNamed("A", "#111111");
    const w = { ...store.workplaces[0], hourlyWage: 1100, breakFromNight: false };
    store.updateWorkplaceDetails(w);
    expect(new Store(d).workplaces).toEqual([w]);
  });
  test("oldJSONGetsPayCycleDefaults", () => {
    const w = decodeWorkplace(JSON.parse(`{"id":"w","name":"A","color":"#111"}`));
    expect(w.closingDay).toBe(0);
    expect(w.paydayDay).toBeUndefined();
    expect(w.paydayMonthOffset).toBe(1);
  });
  test("payCycleRoundTripsAndClampsOffset", () => {
    const w = newWorkplace({ id: "w", name: "A", color: "#111", closingDay: 15, paydayDay: 25, paydayMonthOffset: 2 });
    expect(roundTrip(w, encodeWorkplace, decodeWorkplace)).toEqual(w);
    expect(decodeWorkplace(JSON.parse(`{"id":"w","name":"A","color":"#111","paydayMonthOffset":9}`)).paydayMonthOffset).toBe(2);
  });
});

describe("WorkplaceRateTests", () => {
  const close = (a: number, b: number) => Math.abs(a - b) < 0.0001;
  const rate = (from: string, wage: number, transport = 0, sunday = 0): PayRate =>
    newPayRate({ from, hourlyWage: wage, transport, weekdayBonus: [sunday, 0, 0, 0, 0, 0, 0], holidayBonus: 0 });
  const wp = () => newWorkplace({ id: "w", name: "A", color: "#111111", hourlyWage: 1000, transport: 100, rateChanges: [rate("2026-10-01", 1100, 200), rate("2027-04-01", 1200, 200, 50)] });

  test("rateIsPickedByStartDate", () => {
    const w = wp();
    expect(rateOn(w, "2026-09-30").hourlyWage).toBe(1000);
    expect(rateOn(w, "2026-10-01").hourlyWage).toBe(1100);
    expect(rateOn(w, "2027-03-31").hourlyWage).toBe(1100);
    expect(rateOn(w, "2027-04-01").hourlyWage).toBe(1200);
    expect(resolvedWorkplace(w, "2026-10-15").transport).toBe(200);
    expect(resolvedWorkplace(w, "2026-09-15").transport).toBe(100);
  });
  test("payUsesRateOfStartDate", () => {
    const w = wp();
    const p1 = PayCalculator.pay(ev("a", "2026-09-29", "2026-09-29", { allDay: false, st: "09:00", et: "17:00", wh: 8 }), w, false)!;
    const p2 = PayCalculator.pay(ev("b", "2026-10-06", "2026-10-06", { allDay: false, st: "09:00", et: "17:00", wh: 8 }), w, false)!;
    expect(close(p1.total, 8200)).toBe(true);
    expect(close(p2.total, 9200)).toBe(true);
  });
  test("overnightShiftUsesStartDate", () => {
    const p = PayCalculator.pay(ev("n", "2026-09-30", "2026-10-01", { allDay: false, st: "22:00", et: "06:00", wh: 8 }), wp(), false)!;
    expect(close(p.base, 8000)).toBe(true);
  });
  test("noChangesKeepsOldBehavior", () => {
    const w = newWorkplace({ id: "w", name: "A", color: "#111", hourlyWage: 1000 });
    expect(resolvedWorkplace(w, "2030-01-01")).toEqual(w);
    expect(payRates(w).length).toBe(1);
  });
  test("payRatesRoundTrip", () => {
    let w = wp();
    const rates = payRates(w);
    expect(rates.map((r) => r.from)).toEqual(["", "2026-10-01", "2027-04-01"]);
    rates[0] = { ...rates[0], hourlyWage: 950 };
    rates.splice(2, 1);
    w = withPayRates(w, rates);
    expect(w.hourlyWage).toBe(950);
    expect(w.rateChanges.map((r) => r.from)).toEqual(["2026-10-01"]);
  });
  test("upsertReplacesSameDate", () => {
    const a = payRates(wp());
    const out = upsertRate(rate("2026-10-01", 1150), a);
    expect(out.length).toBe(3);
    expect(out[1].hourlyWage).toBe(1150);
    expect(upsertRate(rate("2026-12-01", 1130), a).map((r) => r.from)).toEqual(["", "2026-10-01", "2026-12-01", "2027-04-01"]);
  });
  test("codableKeepsChangesAndOldJSONHasNone", () => {
    const w = wp();
    expect(roundTrip(w, encodeWorkplace, decodeWorkplace)).toEqual(w);
    expect(decodeWorkplace(JSON.parse(`{"id":"w","name":"A","color":"#111","hourlyWage":1000}`)).rateChanges).toEqual([]);
  });
  test("insertEarlierMovesBaseAfterEnd", () => {
    const a = payRates(newWorkplace({ id: "w", name: "A", color: "#111", hourlyWage: 1100 }));
    const out = insertEarlierRate(rate("2026-09-30", 1050), "2026-09-30", a);
    expect(out.map((r) => r.from)).toEqual(["", "2026-10-01"]);
    expect(out.map((r) => r.hourlyWage)).toEqual([1050, 1100]);
    expect(out[0].id).toBe("base");
  });
  test("insertEarlierRightBeforeNextChangeReplacesBase", () => {
    const out = insertEarlierRate(rate("2026-09-30", 1050), "2026-09-30", payRates(wp()));
    expect(out.map((r) => r.from)).toEqual(["", "2026-10-01", "2027-04-01"]);
    expect(out.map((r) => r.hourlyWage)).toEqual([1050, 1100, 1200]);
  });
  test("insertEarlierWellBeforeNextChangeKeepsBaseInBetween", () => {
    const out = insertEarlierRate(rate("2026-03-31", 950), "2026-03-31", payRates(wp()));
    expect(out.map((r) => r.from)).toEqual(["", "2026-04-01", "2026-10-01", "2027-04-01"]);
    expect(out.map((r) => r.hourlyWage)).toEqual([950, 1000, 1100, 1200]);
  });
  test("summaries", () => {
    expect(WorkplaceSummary.bonus([100, 0, 0, 0, 0, 0, 100], 150)).toBe("土日 +100円/時 ・ 祝日 +150円/時");
    expect(WorkplaceSummary.bonus([0, 50, 50, 50, 50, 50, 0], 0)).toBe("平日 +50円/時");
    expect(WorkplaceSummary.bonus([0, 0, 0, 0, 0, 0, 0], 0)).toBe("なし");
    expect(WorkplaceSummary.bonus([0, 30, 0, 30, 0, 0, 0], 0)).toBe("月水 +30円/時");
    expect(WorkplaceSummary.payday(false, false, 0, 25, 1)).toBe("末日締め・翌月25日払い");
    expect(WorkplaceSummary.payday(false, false, 15, undefined, 1)).toBe("15日締め");
    expect(WorkplaceSummary.payday(true, false, 0, undefined, 1)).toBe("日払い");
    expect(WorkplaceSummary.date("2027-04-01")).toBe("2027年4月1日");
    expect(WorkplaceSummary.yen(1150)).toBe("1,150円");
  });
});

describe("BreakRulesTests", () => {
  const rules: BreakRule[] = [{ id: "a", hours: 6, comparison: "atLeast", minutes: 30 }, { id: "b", hours: 8, comparison: "over", minutes: 90 }];
  test("customRules", () => {
    expect([360, 361, 480, 481, 359].map((s) => BreakRules.minutes(s, rules))).toEqual([30, 30, 30, 90, 0]);
  });
  test("statutoryWhenEmpty", () => {
    expect([480, 481, 360, 361].map((s) => BreakRules.minutes(s, []))).toEqual([45, 60, 0, 45]);
  });
  test("sameThresholdUsesLater", () => {
    const r: BreakRule[] = [{ id: "a", hours: 6, comparison: "atLeast", minutes: 30 }, { id: "b", hours: 6, comparison: "over", minutes: 50 }];
    expect(BreakRules.minutes(361, r)).toBe(50);
    expect(BreakRules.minutes(360, r)).toBe(30);
  });
});

describe("BreakRuleDraftTests", () => {
  test("emptyFieldsCountAsZeroAndNoopRowsAreDropped", () => {
    const rules = BreakRuleDrafts.cleanRows([{ hours: "", minutes: "45" }, { hours: "6", minutes: "" }, { hours: "8", minutes: "60" }, { hours: "", minutes: "" }], "over");
    expect(rules.map((r) => [r.hours, r.minutes, r.comparison])).toEqual([[0, 45, "over"], [6, 0, "over"], [8, 60, "over"]]);
  });
  test("allZeroRowsAreDropped", () => {
    expect(BreakRuleDrafts.cleanRows([{ hours: "", minutes: "" }, { hours: "0", minutes: "0" }], "over")).toEqual([]);
  });
  test("duplicateThresholdDetected", () => {
    const a = newDraft({ hours: "6", minutes: "60", comparison: "atLeast" });
    const b = newDraft({ hours: "6", minutes: "75", comparison: "atLeast" });
    const c = newDraft({ hours: "8", minutes: "90", comparison: "over" });
    expect(BreakRuleDrafts.hasDuplicateThreshold([a, b])).toBe(true);
    expect(BreakRuleDrafts.hasDuplicateThreshold([a, c])).toBe(false);
    expect(BreakRuleDrafts.hasDuplicateThreshold([newDraft(), newDraft()])).toBe(false);
  });
});

describe("BreakRecalcTests", () => {
  const old: BreakRule[] = [{ id: "a", hours: 6, comparison: "atLeast", minutes: 45 }];
  const next: BreakRule[] = [{ id: "b", hours: 6, comparison: "atLeast", minutes: 60 }];
  const shift = (id: string, date: string, brk: number | null): ShiftEvent => ({
    ...ev(id, date, null, { allDay: false, st: "09:00", et: "17:00", wh: brk === null ? undefined : (480 - brk) / 60 }), workplaceId: "w",
  });
  test("untouchedMeansSameBreakAsOldRule", () => {
    expect(BreakRecalc.untouched(shift("1", "2026-11-01", 45), old)).toBe(true);
    expect(BreakRecalc.untouched(shift("1", "2026-11-01", null), old)).toBe(true);
    expect(BreakRecalc.untouched(shift("1", "2026-11-01", 30), old)).toBe(false);
  });
  test("allChangesOnlyUntouchedEvents", () => {
    const p = BreakRecalc.plan([shift("a", "2026-11-01", 45), shift("b", "2026-12-01", 45), shift("m", "2026-12-02", 30)], "w", old, next, { kind: "all" });
    expect(p.changed).toBe(2);
    expect(p.manual).toBe(1);
    expect(p.updates).toEqual({ a: 7, b: 7 });
  });
  test("fromTodayKeepsPastEvents", () => {
    const p = BreakRecalc.plan([shift("past", "2026-11-28", 45), shift("today", "2026-11-29", 45), shift("future", "2026-12-01", 45)], "w", old, next, { kind: "from", day: "2026-11-29" });
    expect(p.updates).toEqual({ today: 7, future: 7 });
    expect(p.changed).toBe(2);
  });
  test("unsavedHoursOutsideScopeAreFrozenWithOldRule", () => {
    const events = [shift("past", "2026-11-01", null), shift("future", "2026-12-01", null)];
    const p = BreakRecalc.plan(events, "w", old, next, { kind: "from", day: "2026-11-29" });
    expect(p.updates).toEqual({ past: 7.25, future: 7 });
    expect(p.changed).toBe(1);
    const none = BreakRecalc.plan(events, "w", old, next, { kind: "none" });
    expect(none.updates).toEqual({ past: 7.25, future: 7.25 });
    expect(none.changed).toBe(0);
  });
  test("otherWorkplacesAndAllDayAreIgnored", () => {
    const other = { ...shift("o", "2026-12-01", 45), workplaceId: "x" };
    const allDay = { ...ev("d", "2026-12-01"), workplaceId: "w" };
    const p = BreakRecalc.plan([other, allDay], "w", old, next, { kind: "all" });
    expect(p.updates).toEqual({});
    expect(p.changed).toBe(0);
  });
  test("sameRulesIgnoresIds", () => {
    expect(BreakRecalc.sameRules([{ id: "1", hours: 6, comparison: "atLeast", minutes: 45 }], [{ id: "2", hours: 6, comparison: "atLeast", minutes: 45 }])).toBe(true);
    expect(BreakRecalc.sameRules(old, next)).toBe(false);
  });
  test("storeWritesPlan", () => {
    const store = makeStore();
    store.save(shift("a", "2026-12-01", 45));
    store.applyBreakRecalc({ updates: { a: 7 }, changed: 1, manual: 0 });
    expect(store.events.find((e) => e.id === "a")?.workHours).toBe(7);
  });
});
