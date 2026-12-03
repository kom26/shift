import { describe, expect, test } from "vitest";
import { ev } from "../../core/__tests__/fixtures";
import { Overnight } from "../../core/overnightDisplay";
import { barShowsTime, type ShiftEvent } from "../../core/shiftEvent";
import { Store } from "../../core/store";
import "../../core/storeExtensions";
import { newWorkplace } from "../../core/workplace";
import { MemoryDefaults } from "../../platform/defaults";
import { canPublish, makeCalendar, type CalendarKind, type MemberStatus, type SharedCalendar } from "../calendarService";
import { makeShared, Shared, type SharedEvent } from "../sharedEvent";
import { SharedPublisher } from "../sharedPublisher";
import { SharedViewState } from "../sharedViewState";
import { FakeSharedEvents } from "./calendarFakes";

/** SharedEventsTests.swift */

const makeStore = () => new Store(new MemoryDefaults());

function calendar(keys: string[], kind: CalendarKind = "mutual", owner = "me", status: MemberStatus = "active"): SharedCalendar {
  return makeCalendar({ id: "c1", name: "家族", ownerUid: owner, kind, requireApproval: false, status, mySharedKeys: keys });
}

function event(id: string, o: { title?: string; label?: string; workplace?: string } = {}): ShiftEvent {
  const e: ShiftEvent = { ...ev(id, "2026-11-10"), title: o.title ?? "t", memo: "秘密のメモ", adjustment: 5000 };
  if (o.label !== undefined) e.labelId = o.label;
  if (o.workplace !== undefined) e.workplaceId = o.workplace;
  return e;
}

const keysOf = (b: FakeSharedEvents) => new Set(Object.keys(b.docs["c1"] ?? {}));

describe("SharedEventsTests", () => {
  test("sharedCopyKeepsOnlyPublicFields", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "ドンキ", color: "#ef4444", hourlyWage: 1500 }));
    const shared = Shared.make(event("e1", { title: "早番", workplace: "w1" }), "me", store);
    expect(shared?.id).toBe("me_e1");
    expect(shared?.sourceKey).toBe("w:w1");
    expect(shared?.name).toBe("ドンキ");
    expect(shared?.title).toBe("早番");
    const dump = JSON.stringify(shared);
    expect(dump).not.toContain("秘密のメモ");
    expect(dump).not.toContain("5000");
    expect(dump).not.toContain("1500");
  });

  test("labelAndUnspecifiedEventsAreKeyedByLabel", () => {
    const store = makeStore();
    const date = store.addLabel("デート", "#111111")!;
    expect(Shared.make(event("a", { label: date.id }), "me", store)?.sourceKey).toBe(`l:${date.id}`);
    expect(Shared.make(event("b"), "me", store)?.sourceKey).toBe("l:");
    expect(Shared.make(event("b"), "me", store)?.name).toBe("");
  });

  test("unplacedEventsAreNotShared", () => {
    expect(Shared.make(ev("u", null, null, { placed: false }), "me", makeStore())).toBeNull();
  });

  test("onlyEventsOfTheSharedItemsAreUploaded", async () => {
    const store = makeStore();
    const date = store.addLabel("デート", "#111111")!;
    store.save(event("a", { label: date.id }));
    store.save(event("b"));
    const backing = new FakeSharedEvents();
    const cal = calendar([`l:${date.id}`]);
    const publisher = new SharedPublisher(backing, store, () => [cal], () => "me");
    await publisher.syncNow();
    expect(keysOf(backing)).toEqual(new Set(["me_a"]));
  });

  test("unchangedEventsAreNotSentAgainAndChangesAreDiffed", async () => {
    const store = makeStore();
    store.save(event("a", { title: "一つ目" }));
    const backing = new FakeSharedEvents();
    const cal = calendar(["l:"]);
    const publisher = new SharedPublisher(backing, store, () => [cal], () => "me");
    await publisher.syncNow();
    await publisher.syncNow();
    expect(backing.sets).toBe(1);
    store.save(event("a", { title: "直した" }));
    store.save(event("b"));
    await publisher.syncNow();
    expect(backing.sets).toBe(3);
    expect(backing.docs["c1"]["me_a"].title).toBe("直した");
  });

  test("deletedOrUnsharedEventsAreRemovedFromTheCalendar", async () => {
    const store = makeStore();
    store.save(event("a"));
    store.save(event("b"));
    const backing = new FakeSharedEvents();
    const cal = calendar(["l:"]);
    const publisher = new SharedPublisher(backing, store, () => [cal], () => "me");
    await publisher.syncNow();
    store.delete("a");
    await publisher.syncNow();
    expect(keysOf(backing)).toEqual(new Set(["me_b"]));

    const off = calendar([]);
    const stopped = new SharedPublisher(backing, store, () => [off], () => "me");
    await stopped.syncNow();
    expect(keysOf(backing).size).toBe(0);
  });

  test("leftoverDocsFromAnEarlierSessionAreCleanedOnTheFirstSync", async () => {
    const store = makeStore();
    store.save(event("keep"));
    const backing = new FakeSharedEvents();
    backing.docs["c1"] = {
      me_old: makeShared({ id: "me_old", ownerUid: "me", sourceKey: "l:", title: "古い", startDate: "2026-11-01", endDate: "2026-11-01", allDay: true, name: "", color: "#bec1cc" }),
      you_x: makeShared({ id: "you_x", ownerUid: "you", sourceKey: "l:", title: "他人", startDate: "2026-11-01", endDate: "2026-11-01", allDay: true, name: "", color: "#bec1cc" }),
    };
    const cal = calendar(["l:"]);
    const publisher = new SharedPublisher(backing, store, () => [cal], () => "me");
    await publisher.syncNow();
    expect(keysOf(backing)).toEqual(new Set(["me_keep", "you_x"]));
  });

  test("manualCalendarHoldsChangesUntilConfirmedAndOnlyAllowedOnesAreShared", async () => {
    const store = makeStore();
    store.save(event("a", { title: "共有済み" }));
    store.save(event("gone", { title: "消す予定" }));
    const backing = new FakeSharedEvents();
    let current = calendar(["l:"]);
    const publisher = new SharedPublisher(backing, store, () => [current], () => "me");
    await publisher.syncNow();
    expect(backing.sets).toBe(2);

    const cal = { ...current, myShareManual: true };
    current = cal;
    store.save(event("a", { title: "直した" }));
    store.save(event("new", { title: "新しい予定" }));
    store.delete("gone");
    await publisher.syncNow();
    expect(backing.sets).toBe(2);
    expect(backing.deletes).toBe(0);
    const changes = publisher.pending["c1"] ?? [];
    expect(new Set(changes.map((c) => c.event.id))).toEqual(new Set(["me_a", "me_new", "me_gone"]));
    expect(changes.find((c) => c.event.id === "me_a")?.kind).toBe("changed");
    expect(changes.find((c) => c.event.id === "me_new")?.kind).toBe("added");
    expect(changes.find((c) => c.event.id === "me_gone")?.kind).toBe("removed");
    expect(publisher.pendingCount("c1")).toBe(3);

    const ok = await publisher.share(changes.filter((c) => c.kind !== "removed"), cal);
    expect(ok).toBe(true);
    expect(backing.docs["c1"]["me_a"].title).toBe("直した");
    expect(backing.docs["c1"]["me_new"].title).toBe("新しい予定");
    expect(backing.docs["c1"]["me_gone"]).toBeDefined();
    expect(publisher.pending["c1"].map((c) => c.event.id)).toEqual(["me_gone"]);

    await publisher.share(publisher.pending["c1"], cal);
    expect(backing.docs["c1"]["me_gone"]).toBeUndefined();
    expect(publisher.pendingCount("c1")).toBe(0);
  });

  test("switchingBackToAutoSharesWhatWasPending", async () => {
    const store = makeStore();
    store.save(event("a"));
    const backing = new FakeSharedEvents();
    let current = { ...calendar(["l:"]), myShareManual: true };
    const publisher = new SharedPublisher(backing, store, () => [current], () => "me");
    await publisher.syncNow();
    expect(backing.sets).toBe(0);
    expect(publisher.pendingCount("c1")).toBe(1);
    current = { ...current, myShareManual: false };
    await publisher.syncNow();
    expect(backing.docs["c1"]["me_a"]).toBeDefined();
    expect(publisher.pendingCount("c1")).toBe(0);
  });

  test("guestsOfAOnewayCalendarAndPendingMembersPublishNothing", async () => {
    const store = makeStore();
    store.save(event("a"));
    const backing = new FakeSharedEvents();
    const guest = calendar(["l:"], "oneway", "owner");
    const pending = calendar(["l:"], "mutual", "me", "pending");
    const publisher = new SharedPublisher(backing, store, () => [guest, pending], () => "me");
    await publisher.syncNow();
    expect(backing.sets).toBe(0);
    expect(canPublish(guest, "me")).toBe(false);
    expect(canPublish(pending, "me")).toBe(false);
    expect(canPublish(calendar([], "oneway", "me"), "me")).toBe(true);
  });

  function shared(id: string, owner: string, key: string, title: string, name = "", color = "#bec1cc"): SharedEvent {
    return makeShared({ id, ownerUid: owner, sourceKey: key, title, startDate: "2026-11-10", endDate: "2026-11-10", allDay: true, name, color });
  }

  test("sharedViewStoreShowsEveryMembersEventsWithPlainTitles", () => {
    const store = SharedViewState.makeStore([shared("me_a", "me", "l:", "ランチ"), shared("you_b", "you", "w:w1", "早番", "ドンキ", "#ef4444")], {});
    expect(new Set(store.events.map((e) => e.title))).toEqual(new Set(["ランチ", "早番"]));
    expect(store.events.every((e) => e.placed && e.barShowsTitle === true)).toBe(true);
  });

  test("colorOverridesApplyPerOwnerAndSourceNotToOthers", () => {
    const mine = shared("me_a", "me", "w:w1", "早番", "", "#ef4444");
    const yours = shared("you_a", "you", "w:w1", "早番", "", "#ef4444");
    const calendarOwned = Shared.newInCalendar("me", "2026-11-10");
    const overrides = { [SharedViewState.colorKey(mine)]: "#111111", [SharedViewState.colorKey(calendarOwned)]: "#222222" };
    expect(SharedViewState.colorKey(mine)).not.toBe(SharedViewState.colorKey(yours));
    const store = SharedViewState.makeStore([mine, yours, calendarOwned], overrides);
    const color = (id: string) => store.events.find((e) => e.id === id)?.color;
    expect(color("me_a")).toBe("#111111");
    expect(color("you_a")).toBe("#ef4444");
    expect(color(calendarOwned.id)).toBe("#222222");
  });

  test("barFollowsTheSharersDisplayUnlessPickedHere", () => {
    const timed = (id: string, owner: string, key: string, barTime: boolean) =>
      makeShared({ id, ownerUid: owner, sourceKey: key, title: "早番", startDate: "2026-11-10", endDate: "2026-11-10", startTime: "09:00", endTime: "17:00", allDay: false, name: "", color: "#ef4444", barTime });
    const mine = timed("me_a", "me", "w:w1", false);
    const yours = timed("you_a", "you", "w:w1", true);
    const other = timed("you_c", "you", "w:w2", true);
    const allDay = shared("me_b", "me", "w:w1", "休み");
    const modes = { [SharedViewState.colorKey(mine)]: true, [SharedViewState.colorKey(other)]: false };
    const store = SharedViewState.makeStore([mine, yours, other, allDay], {}, modes);
    const shows = (id: string) => {
      const e = store.events.find((x) => x.id === id);
      return e ? barShowsTime(e) : undefined;
    };
    expect(shows("me_a")).toBe(true);
    expect(shows("you_a")).toBe(true);
    expect(shows("you_c")).toBe(false);
    expect(shows("me_b")).toBe(false);
  });
});

describe("SharedCalendarEventTests", () => {
  test("newEventInACalendarIsCalendarOwnedAndHasNoPayFields", () => {
    const e = Shared.newInCalendar("me", "2026-11-10");
    expect(Shared.isCalendarOwned(e)).toBe(true);
    expect(e.id.startsWith("cal_")).toBe(true);
    expect(e.allDay).toBe(true);
    expect([e.startDate, e.endDate]).toEqual(["2026-11-10", "2026-11-10"]);
    expect(e.name).toBe("");
  });

  test("myPublishedCopiesAreCleanedButCalendarEventsAreKept", async () => {
    const backing = new FakeSharedEvents();
    backing.docs["c1"] = {
      cal_x: Shared.newInCalendar("me", "2026-11-10"),
      me_old: makeShared({ id: "me_old", ownerUid: "me", sourceKey: "l:", title: "古い", startDate: "2026-11-01", endDate: "2026-11-01", allDay: true, name: "", color: "#bec1cc" }),
    };
    const cal = calendar(["l:"]);
    const publisher = new SharedPublisher(backing, makeStore(), () => [cal], () => "me");
    await publisher.syncNow();
    expect(keysOf(backing)).toEqual(new Set(["cal_x"]));
  });
});

/** OvernightDisplayTests.swift */
describe("OvernightDisplayTests", () => {
  const timed = (start: string, end: string, st: string, et: string) => ev("e", start, end, { allDay: false, st, et });
  const shape = (e: ShiftEvent) => [e.startDate, e.startTime, e.endDate, e.endTime];

  test("defaultKeepsTheEventAsIs", () => {
    const e = timed("2026-11-03", "2026-11-03", "22:00", "30:00");
    expect(Overnight.apply({}, e)).toEqual(e);
  });

  test("lateEndCrossAndFit", () => {
    const fit = timed("2026-11-03", "2026-11-03", "22:00", "30:00");
    const cross = timed("2026-11-03", "2026-11-04", "22:00", "06:00");
    expect(shape(Overnight.apply({ lateEnd: "cross" }, fit))).toEqual(["2026-11-03", "22:00", "2026-11-04", "06:00"]);
    expect(shape(Overnight.apply({ lateEnd: "fit" }, cross))).toEqual(["2026-11-03", "22:00", "2026-11-03", "30:00"]);
    const day = timed("2026-11-03", "2026-11-03", "09:00", "17:00");
    expect(Overnight.apply({ lateEnd: "cross" }, day)).toEqual(day);
  });

  test("afterMidnightChoices", () => {
    const keep = timed("2026-11-03", "2026-11-03", "24:00", "30:00");
    const cross = timed("2026-11-03", "2026-11-04", "24:00", "06:00");
    expect(shape(Overnight.apply({ afterMidnight: "cross" }, keep))).toEqual(["2026-11-03", "24:00", "2026-11-04", "06:00"]);
    expect(shape(Overnight.apply({ afterMidnight: "keep" }, cross))).toEqual(["2026-11-03", "24:00", "2026-11-03", "30:00"]);
    expect(shape(Overnight.apply({ afterMidnight: "next" }, keep))).toEqual(["2026-11-04", "00:00", "2026-11-04", "06:00"]);
    expect(Overnight.apply({ lateEnd: "fit" }, cross)).toEqual(cross);
  });

  test("allDayAndLongEventsAreUnchanged", () => {
    const allDay = ev("a", "2026-11-03", "2026-11-04");
    expect(Overnight.apply({ lateEnd: "fit" }, allDay)).toEqual(allDay);
    const long = timed("2026-11-03", "2026-11-05", "22:00", "06:00");
    expect(Overnight.apply({ lateEnd: "fit" }, long)).toEqual(long);
  });

  test("savedPerCalendar", () => {
    const d = new MemoryDefaults();
    Overnight.save({ lateEnd: "fit" }, "a", d);
    expect(Overnight.load("a", d)).toEqual({ lateEnd: "fit" });
    expect(Overnight.isDefault(Overnight.load("b", d))).toBe(true);
    Overnight.save({}, "a", d);
    expect(Overnight.loadAll(d)).toEqual({});
  });
});
