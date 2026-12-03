import { describe, expect, test } from "vitest";
import { addPay, PayCalculator } from "../payCalculator";
import { PayCycle } from "../payCycle";
import type { ShiftEvent } from "../shiftEvent";
import { newWorkplace, type Workplace } from "../workplace";
import { ev } from "./fixtures";
import { bind, makeStore } from "./storeHelpers";

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.0001);

describe("PayCalculatorTests", () => {
  const wp = (holiday = 0, sunday = 0, fromNight = true) =>
    newWorkplace({ id: "w1", name: "A", color: "#111111", hourlyWage: 1000, transport: 250, weekdayBonus: [sunday, 0, 0, 0, 0, 0, 0], holidayBonus: holiday, breakRules: [], breakFromNight: fromNight });
  const timed = (date: string, st: string, et: string) => ev("x", date, date, { allDay: false, st, et });
  const pay = (e: ShiftEvent, w: Workplace, h = false) => PayCalculator.pay(e, w, h)!;

  test("transportIsRoundTrip", () => {
    const p = pay(ev("x", "2026-10-20", "2026-10-20", { allDay: false, st: "09:00", et: "18:00", wh: 8 }), newWorkplace({ id: "w2", name: "A", color: "#111111", hourlyWage: 1000, transport: 500 }));
    close(p.transport, 1000);
    close(p.total, 9000);
  });
  test("adjustmentIsAddedToTotal", () => {
    const p = pay({ ...timed("2026-10-20", "09:00", "18:00"), adjustment: 1500 }, wp());
    close(p.adjustment, 1500);
    close(p.total, 10000);
    const sum = addPay(p, p);
    close(sum.total, 20000);
    expect(sum.netMinutes).toBe(960);
  });
  test("dailyWageIsUsedAsIs", () => {
    const w = newWorkplace({ id: "d", name: "D", color: "#111111", hourlyWage: 1000, transport: 500, payType: "daily" });
    const e = timed("2026-10-20", "09:00", "18:00");
    expect(PayCalculator.pay(e, w, false)).toBeNull();
    const p = pay({ ...e, dailyWage: 9000, adjustment: 500 }, w);
    close(p.total, 9000);
    expect(p.netMinutes).toBe(540);
  });
  test("dailyDailyPayHasNoPayday", () => {
    const w = newWorkplace({ id: "d", name: "D", color: "#111111", closingDay: 0, paydayDay: 25, payType: "daily" });
    expect(PayCycle.isPayday("2026-10-25", w)).toBe(false);
    expect(PayCycle.isPayday("2026-10-25", { ...w, dailyPaidMonthly: true })).toBe(true);
  });
  test("daytime", () => {
    const p = pay(timed("2026-10-20", "09:00", "18:00"), wp());
    close(p.base, 8000); close(p.night, 0); close(p.overtime, 0); close(p.bonus, 0); close(p.transport, 500); close(p.total, 8500);
    expect(p.netMinutes).toBe(480);
  });
  test("extendedEndSpillsIntoNight", () => {
    const p = pay(timed("2026-10-20", "22:00", "25:00"), wp());
    expect([p.netMinutes, p.nightMinutes]).toEqual([180, 180]);
    close(p.base, 3000); close(p.night, 750); close(p.total, 4250);
  });
  test("extendedStartAfterNightWindow", () => {
    const p = pay(timed("2026-10-20", "29:00", "36:00"), wp());
    expect([p.netMinutes, p.nightMinutes]).toEqual([375, 0]);
    close(p.base, 6250); close(p.night, 0); close(p.total, 6750);
  });
  test("nightBreakFromNight", () => {
    const p = pay(timed("2026-10-20", "22:00", "06:00"), wp());
    expect([p.nightMinutes, p.netMinutes]).toEqual([375, 435]);
    close(p.base, 7250); close(p.night, 1562.5); close(p.total, 9312.5);
  });
  test("nightBreakFromDay", () => {
    const p = pay({ ...timed("2026-10-20", "22:00", "06:00"), breakInNight: false }, wp());
    expect(p.nightMinutes).toBe(420);
    close(p.base, 7250); close(p.night, 1750); close(p.total, 9500);
  });
  test("eventOverridesWorkplaceDefault", () => {
    expect(pay({ ...timed("2026-10-20", "22:00", "06:00"), breakInNight: true }, wp(0, 0, false)).nightMinutes).toBe(375);
  });
  test("overtime", () => {
    const p = pay(timed("2026-10-20", "09:00", "20:00"), wp());
    expect([p.netMinutes, p.overtimeMinutes]).toEqual([600, 120]);
    close(p.base, 10000); close(p.overtime, 500); close(p.total, 11000);
  });
  test("holidayBonus", () => close(pay(timed("2026-10-20", "09:00", "18:00"), wp(100), true).bonus, 800));
  test("holidayOverridesSunday", () => {
    const e = timed("2026-10-25", "09:00", "18:00");
    close(pay(e, wp(100, 50), true).bonus, 800);
    close(pay(e, wp(100, 50), false).bonus, 400);
  });
  test("allDayIsNil", () => expect(PayCalculator.pay(ev("x", "2026-10-20"), wp(), false)).toBeNull());
  test("missingTimesIsNil", () => expect(PayCalculator.pay(ev("x", "2026-10-20", null, { allDay: false }), wp(), false)).toBeNull());
  test("zeroNetIsNil", () => expect(PayCalculator.pay(ev("x", "2026-10-20", null, { allDay: false, st: "09:00", et: "18:00", wh: 0 }), wp(), false)).toBeNull());
  test("nightMinutesHelper", () => {
    expect(PayCalculator.nightMinutes("22:00", "25:00")).toBe(180);
    expect(PayCalculator.nightMinutes("09:00", "18:00")).toBe(0);
    expect(PayCalculator.nightMinutes("22:00", "06:00")).toBe(420);
  });
  test("nightMinutesMultiDay", () => {
    const n = PayCalculator.nightMinutesOn;
    expect(n("2026-10-01", "22:00", "2026-10-03", "06:00")).toBe(840);
    expect(n("2026-10-01", "22:00", "2026-10-02", "06:00")).toBe(420);
    expect(n("2026-10-01", "09:00", "2026-10-01", "18:00")).toBe(0);
    expect(n("2026-10-01", "22:00", "2026-10-01", "25:00")).toBe(180);
  });
  test("multiDayPayCountsDates", () => {
    const p = pay(ev("x", "2026-10-01", "2026-10-03", { allDay: false, st: "09:00", et: "11:00" }), newWorkplace({ id: "w3", name: "A", color: "#111111", hourlyWage: 1000, transport: 0 }));
    expect([p.netMinutes, p.overtimeMinutes]).toEqual([2940, 2460]);
    close(p.base, 49000); close(p.overtime, 10250); close(p.total, 62500);
  });
});

describe("PayCycleTests", () => {
  const wp = (c: number, pay: number | undefined, offset: number) => newWorkplace({ id: "w", name: "A", color: "#111111", closingDay: c, paydayDay: pay, paydayMonthOffset: offset });
  test("monthEndClosingNextMonthPayday", () => {
    const w = wp(0, 25, 1);
    expect(PayCycle.period("2026-11-25", w)).toEqual({ start: "2026-10-01", end: "2026-10-31" });
    expect(PayCycle.period("2027-01-25", w)).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(PayCycle.period("2026-03-25", w)).toEqual({ start: "2026-02-01", end: "2026-02-28" });
  });
  test("sameMonthPayday", () => expect(PayCycle.period("2026-10-25", wp(15, 25, 0))).toEqual({ start: "2026-09-16", end: "2026-10-15" }));
  test("closingDayClampedInFebruary", () => {
    expect(PayCycle.period("2026-03-25", wp(31, 25, 1))).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(PayCycle.closeDate(2026, 2, 31)).toBe("2026-02-28");
    expect(PayCycle.closeDate(2026, 2, 0)).toBe("2026-02-28");
    expect(PayCycle.closeDate(2026, 4, 15)).toBe("2026-04-15");
  });
  test("monthEndPaydayTwoMonthsLater", () => expect(PayCycle.period("2026-11-30", wp(20, 0, 1))).toEqual({ start: "2026-09-21", end: "2026-10-20" }));
  test("isPaydayClamps", () => {
    expect(PayCycle.isPayday("2026-02-28", wp(0, 31, 1))).toBe(true);
    expect(PayCycle.isPayday("2026-02-28", wp(0, 0, 1))).toBe(true);
    expect(PayCycle.isPayday("2026-02-27", wp(0, 0, 1))).toBe(false);
  });
  test("unsetPaydayIsNever", () => {
    const w = wp(0, undefined, 1);
    expect(PayCycle.isPayday("2026-11-25", w)).toBe(false);
    expect(PayCycle.period("2026-11-25", w)).toBeNull();
  });
});

const shift = (id: string, title: string, date: string): ShiftEvent => ({ ...ev(id, date, null, { allDay: false, st: "09:00", et: "18:00", wh: 8 }), title });

function paydayStore() {
  const store = makeStore();
  store.addWorkplaceNamed("A", "#111111");
  store.updateWorkplaceDetails({ ...store.workplaces[0], hourlyWage: 1000, transport: 250, closingDay: 0, paydayDay: 25, paydayMonthOffset: 1 });
  return store;
}

describe("MonthlyPayTests", () => {
  const seeded = () => {
    const store = paydayStore();
    for (const [id, d] of [["e1", "2026-09-05"], ["e2", "2026-09-20"], ["e3", "2026-10-05"]]) store.save(bind(store, shift(id, "A", d)));
    return store;
  };
  test("workBasis", () => {
    const m = seeded().monthlyPay("2026-10-15", "work");
    close(m.amount, 8500);
    expect(m.label).toBe("2026年10月勤務分");
  });
  test("paydayBasis", () => {
    const m = seeded().monthlyPay("2026-10-15", "payday");
    close(m.amount, 17000);
    expect(m.label).toBe("2026年9月勤務分");
  });
  test("septemberAnchor", () => {
    const store = seeded();
    const p = store.monthlyPay("2026-09-15", "payday");
    expect(p.amount).toBe(0);
    expect(p.label).toBe("2026年8月勤務分");
    const w = store.monthlyPay("2026-09-15", "work");
    close(w.amount, 17000);
    expect(w.label).toBe("2026年9月勤務分");
  });
  test("noPaydayWorkplace", () => {
    const store = makeStore();
    store.addWorkplaceNamed("A", "#111111");
    expect(store.monthlyPay("2026-10-15", "payday")).toEqual({ amount: 0, label: "給料日なし" });
  });
  test("workplaceFilterApplies", () => {
    const store = seeded();
    store.addWorkplaceNamed("B", "#222222");
    store.updateWorkplaceDetails({ ...store.workplaces[1], hourlyWage: 2000, transport: 0, closingDay: 0, paydayDay: 25, paydayMonthOffset: 1 });
    store.save(bind(store, shift("b1", "B", "2026-09-10")));
    close(store.monthlyPay("2026-10-15", "payday").amount, 33000);
    store.toggleWorkplaceFilter(store.workplaces[0].id);
    close(store.monthlyPay("2026-10-15", "payday").amount, 17000);
  });
});

describe("StorePayTests", () => {
  const make = (holidayBonus = 0) => {
    const store = makeStore();
    store.addWorkplaceNamed("A", "#111111");
    store.updateWorkplaceDetails({ ...store.workplaces[0], hourlyWage: 1000, transport: 250, holidayBonus });
    return store;
  };
  test("oneWayTransportIsDoubledInStorePay", () => {
    const store = make();
    store.save(bind(store, shift("e1", "A", "2026-10-20")));
    close(store.totals("2026-10-18", "2026-10-24")[0].pay, 8500);
  });
  test("totalsIncludePay", () => {
    const store = make();
    store.save(bind(store, shift("e1", "A", "2026-10-20")));
    store.save(bind(store, shift("e2", "A", "2026-10-21")));
    const t = store.totals("2026-10-18", "2026-10-24");
    expect(t.length).toBe(1);
    close(t[0].pay, 17000);
    expect(t[0].count).toBe(2);
  });
  test("eventWithoutWorkplaceAddsNoPay", () => {
    const store = make();
    store.save(bind(store, shift("e1", "A", "2026-10-20")));
    store.save(bind(store, shift("e2", "B", "2026-10-21")));
    const t = store.totals("2026-10-18", "2026-10-24");
    expect(t.length).toBe(1);
    close(t.find((x) => x.title === "A")!.pay, 8500);
    expect(t.find((x) => x.title === "A")!.count).toBe(1);
    expect(t.find((x) => x.title !== "A")).toBeUndefined();
  });
  test("workplaceIsDecidedByIdNotByTitle", () => {
    const store = make();
    expect(store.workplace({ ...shift("e1", "something", "2026-10-20"), workplaceId: store.workplaces[0].id })?.name).toBe("A");
    expect(store.workplace(shift("e2", "A", "2026-10-20"))).toBeUndefined();
    expect(store.workplace(shift("e3", "Z", "2026-10-20"))).toBeUndefined();
  });
  test("holidayClosureAppliesBonus", () => {
    const store = make(100);
    store.save(bind(store, shift("e1", "A", "2026-10-20")));
    close(store.totals("2026-10-20", "2026-10-20", (d) => d === "2026-10-20")[0].pay, 9300);
  });
  test("addWorkplaceWithDetails", () => {
    const store = make();
    store.addWorkplace(newWorkplace({ id: "n1", name: "B", color: "#222222", hourlyWage: 1200 }));
    expect(store.workplaces[store.workplaces.length - 1].hourlyWage).toBe(1200);
  });
  test("hoursWithoutSavedWorkHoursUseTheWorkplaceBreakRules", () => {
    const store = make();
    const w = { ...store.workplaces[0], breakRules: [{ id: "r1", hours: 6, comparison: "over" as const, minutes: 30 }] };
    store.updateWorkplaceDetails(w);
    const e = { ...ev("e1", "2026-10-20", null, { allDay: false, st: "22:00", et: "06:30" }), workplaceId: w.id, endDate: "2026-10-21" };
    expect(store.effectiveHours(e)).toBe(8);
  });
});

describe("StorePayCycleTests", () => {
  test("paymentsSumPeriodEvents", () => {
    const store = paydayStore();
    for (const [id, d] of [["e1", "2026-10-05"], ["e2", "2026-10-20"], ["e3", "2026-11-02"]]) store.save(bind(store, shift(id, "A", d)));
    const rows = store.payments("2026-11-25");
    expect(rows.length).toBe(1);
    close(rows[0].amount, 17000);
    expect([rows[0].start, rows[0].end]).toEqual(["2026-10-01", "2026-10-31"]);
    expect(store.payments("2026-11-24")).toEqual([]);
    expect(store.hasPayday("2026-11-25")).toBe(true);
    expect(store.hasPayday("2026-11-24")).toBe(false);
  });
  test("workplaceWithoutPaydayNeverAppears", () => {
    const store = paydayStore();
    store.addWorkplaceNamed("B", "#222222");
    const rows = store.payments("2026-11-25");
    expect(rows.length).toBe(1);
    expect(rows[0].workplace.name).toBe("A");
  });
  test("otherWorkplaceEventsNotCounted", () => {
    const store = paydayStore();
    store.addWorkplaceNamed("B", "#222222");
    store.save(bind(store, shift("e1", "A", "2026-10-05")));
    store.save({ ...shift("e2", "B", "2026-10-06"), workplaceId: store.workplaces[1].id });
    const rows = store.payments("2026-11-25");
    expect(rows.length).toBe(1);
    close(rows[0].amount, 8500);
  });
  test("emptyPeriodGivesZero", () => {
    const rows = paydayStore().payments("2026-11-25");
    expect(rows.length).toBe(1);
    expect(rows[0].amount).toBe(0);
  });
});
