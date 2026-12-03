import { describe, expect, test } from "vitest";
import { MemoryDefaults } from "../../platform/defaults";
import { labelNoneColor } from "../eventLabel";
import { Rules } from "../rules";
import { newEvent, type ShiftEvent } from "../shiftEvent";
import { Store } from "../store";
import { newTask, taskMarkerOf } from "../taskItem";
import { ev } from "./fixtures";
import { makeStore } from "./storeHelpers";

const unplaced = (id: string, o: { allDay?: boolean; st?: string; et?: string } = {}) => ev(id, null, null, { placed: false, ...o });

describe("StoreExtrasTests", () => {
  test("duplicatePlacedGoesAfterLastPlaced", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-05"));
    store.save(unplaced("u"));
    store.save(ev("b", "2026-10-06"));
    store.duplicate("a");
    expect(store.events.length).toBe(4);
    expect([store.events[0].id, store.events[1].id, store.events[3].id]).toEqual(["a", "b", "u"]);
    const copy = store.events[2];
    expect(["a", "b", "u"].includes(copy.id)).toBe(false);
    expect([copy.startDate, copy.title, copy.placed]).toEqual(["2026-10-05", "a", true]);
  });
  test("duplicateUnplacedGoesToEnd", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-05"));
    store.save(unplaced("u"));
    store.save(unplaced("v"));
    store.duplicate("u");
    expect(store.events.length).toBe(4);
    expect(store.events.slice(0, 3).map((e) => e.id)).toEqual(["a", "u", "v"]);
    expect(store.events[3].id).not.toBe("u");
    expect([store.events[3].title, store.events[3].placed]).toEqual(["u", false]);
  });
  test("duplicateUnknownIdIsIgnored", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-05"));
    store.duplicate("nope");
    expect(store.events.map((e) => e.id)).toEqual(["a"]);
  });
});

describe("StoreUnplacedTests", () => {
  test("daysBetween", () => {
    expect(Rules.daysBetween("2026-10-20", "2026-10-22")).toBe(2);
    expect(Rules.daysBetween("2026-10-30", "2026-11-02")).toBe(3);
    expect(Rules.daysBetween("2026-10-20", "2026-10-20")).toBe(0);
  });
  test("placeUnplacedEventSetsDatesAndPlaced", () => {
    const store = makeStore();
    store.save(unplaced("u"));
    store.place("u", "2026-10-24");
    const e = store.events[0];
    expect([e.placed, e.startDate, e.endDate]).toEqual([true, "2026-10-24", "2026-10-24"]);
  });
  test("placeKeepsMultiDayDuration", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-20", "2026-10-22"));
    store.place("a", "2026-10-25");
    expect([store.events[0].startDate, store.events[0].endDate]).toEqual(["2026-10-25", "2026-10-27"]);
  });
  test("placeOvernightEventEndsNextDay", () => {
    const store = makeStore();
    store.save(unplaced("u", { allDay: false, st: "22:00", et: "06:00" }));
    store.place("u", "2026-10-24");
    expect(store.events[0].endDate).toBe("2026-10-25");
  });
  test("placeUnknownIdIsIgnored", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-20"));
    store.place("nope", "2026-10-24");
    expect(store.events.map((e) => e.id)).toEqual(["a"]);
    expect(store.events[0].startDate).toBe("2026-10-20");
  });
  test("unplaceClearsDatesAndMovesToEndOfUnplaced", () => {
    const store = makeStore();
    store.save(ev("a", "2026-10-20"));
    store.save(unplaced("u1"));
    store.save(ev("b", "2026-10-21"));
    store.unplace("a");
    expect(store.events.map((e) => e.id)).toEqual(["b", "u1", "a"]);
    const a = store.events[2];
    expect([a.placed, a.startDate, a.endDate]).toEqual([false, undefined, undefined]);
    expect(store.unplacedEvents.map((e) => e.id)).toEqual(["u1", "a"]);
  });
  test("sortUnplacedOrdersByStartTimeThenHoursWithAllDayLast", () => {
    const store = makeStore();
    store.save(ev("p", "2026-10-20"));
    store.save(unplaced("a"));
    store.save(unplaced("b", { allDay: false, st: "15:00", et: "23:00" }));
    store.save(unplaced("c", { allDay: false, st: "07:00", et: "15:00" }));
    store.save(unplaced("d", { allDay: false, st: "15:00", et: "19:00" }));
    store.sortUnplaced();
    expect(store.events.map((e) => e.id)).toEqual(["p", "c", "d", "b", "a"]);
  });
  test("recallMonthMovesOnlyThatMonthAndSorts", () => {
    const store = makeStore();
    store.save(ev("x", "2026-10-10", null, { allDay: false, st: "09:00", et: "18:00" }));
    store.save(ev("y", "2026-11-02"));
    store.save(unplaced("u", { allDay: false, st: "20:00", et: "23:00" }));
    expect(store.recallMonth("2026-10-15")).toBe(1);
    expect(store.events.map((e) => e.id)).toEqual(["y", "x", "u"]);
    expect(store.events[1].placed).toBe(false);
    expect(store.events[1].startDate).toBeUndefined();
  });
  test("recallMonthWithNothingToRecallReturnsZero", () => {
    const store = makeStore();
    store.save(ev("y", "2026-11-02"));
    expect(store.recallMonth("2026-10-15")).toBe(0);
    expect(store.events.map((e) => e.id)).toEqual(["y"]);
  });
  test("unplacedChangesPersist", () => {
    const d = new MemoryDefaults();
    const store = new Store(d);
    store.save(ev("a", "2026-10-20"));
    store.unplace("a");
    expect(new Store(d).events[0].placed).toBe(false);
  });
});

describe("LabelBulkTests", () => {
  const event = (id: string, date: string, label: string | undefined, color = labelNoneColor, own?: boolean): ShiftEvent => {
    const e: ShiftEvent = { ...ev(id, date), color };
    if (label !== undefined) e.labelId = label;
    if (own !== undefined) e.ownColor = own;
    return e;
  };
  test("labelEventsAreSortedByDateAndCanBeReversed", () => {
    const s = makeStore();
    const l = s.addLabel("空き", "#bcd6f7")!;
    s.save(event("b", "2026-12-20", l.id));
    s.save(event("a", "2026-12-05", l.id));
    s.save(event("c", "2026-12-10", undefined));
    expect(s.labelEvents(l.id).map((e) => e.id)).toEqual(["a", "b"]);
    expect(s.labelEvents(l.id, false).map((e) => e.id)).toEqual(["b", "a"]);
    expect(s.labelEvents(undefined).map((e) => e.id)).toEqual(["c"]);
  });
  test("movingFollowsTheNewLabelColorUnlessOwnColor", () => {
    const s = makeStore();
    const from = s.addLabel("空き", "#bcd6f7")!;
    const to = s.addLabel("医療", "#bfeee0")!;
    s.save(event("follow", "2026-12-05", from.id, from.color));
    s.save(event("own", "2026-12-06", from.id, "#ff0000", true));
    s.setLabel(new Set(["follow", "own"]), to.id);
    const a = s.events.find((e) => e.id === "follow")!, b = s.events.find((e) => e.id === "own")!;
    expect([a.labelId, a.color]).toEqual([to.id, to.color]);
    expect([b.labelId, b.color]).toEqual([to.id, "#ff0000"]);
  });
  test("movingToNoneUsesTheGrayAndOnlyTouchesTheChosenEvents", () => {
    const s = makeStore();
    const l = s.addLabel("空き", "#bcd6f7")!;
    s.save(event("x", "2026-12-05", l.id, l.color));
    s.save(event("y", "2026-12-06", l.id, l.color));
    s.setLabel(new Set(["x"]), undefined);
    const x = s.events.find((e) => e.id === "x")!;
    expect([x.labelId, x.color]).toEqual([undefined, labelNoneColor]);
    expect(s.events.find((e) => e.id === "y")!.labelId).toBe(l.id);
  });
  test("bulkDeleteRemovesOnlyTheChosenEvents", () => {
    const s = makeStore();
    for (const [id, d] of [["a", "2026-12-05"], ["b", "2026-12-06"], ["c", "2026-12-07"]]) s.save(event(id, d, undefined));
    s.deleteEvents(new Set(["a", "c"]));
    expect(s.events.map((e) => e.id)).toEqual(["b"]);
  });
  test("linkIsOffByDefaultAndOnlyChosenTasksAreLinked", () => {
    const store = makeStore();
    const a = { ...newTask("2026-12-08", "2026-12-11"), id: "a" };
    store.saveTask(a);
    store.saveTask({ ...a, id: "b", linkDots: true });
    const m = store.taskMarkers(false, true);
    expect(m.filter((e) => taskMarkerOf(e)?.taskId === "a").length).toBe(2);
    expect(m.filter((e) => taskMarkerOf(e)?.taskId === "b" && taskMarkerOf(e)?.isLink).length).toBe(1);
  });
});

describe("FavoritesTests", () => {
  const timed = (id: string, date: string, title = "居酒屋"): ShiftEvent => ({ ...newEvent(date), id, title, startTime: "18:00", endTime: "24:00", allDay: false });
  test("addFromEventStripsDatesAndDeduplicates", () => {
    const store = makeStore();
    expect(store.addFavorite(timed("a", "2026-10-20"))).toBe(true);
    expect(store.addFavorite(timed("b", "2026-10-21"))).toBe(false);
    expect(store.favorites.length).toBe(1);
    expect([store.favorites[0].startDate, store.favorites[0].placed]).toEqual([undefined, false]);
    expect(store.favorites[0].id).not.toBe("a");
  });
  test("favoritesPersistAcrossInstances", () => {
    const d = new MemoryDefaults();
    new Store(d).addFavorite(timed("a", "2026-10-20"));
    expect(new Store(d).favorites.map((f) => f.title)).toEqual(["居酒屋"]);
  });
  test("stampToggleAddsThenRemoves", () => {
    const store = makeStore();
    store.addFavorite(timed("a", "2026-10-20"));
    const fid = store.favorites[0].id;
    expect(store.stampToggle(fid, "2026-10-22")).toBe("placed");
    expect(store.events.length).toBe(1);
    expect([store.events[0].startDate, store.events[0].placed]).toEqual(["2026-10-22", true]);
    expect(store.stampToggle(fid, "2026-10-22")).toBe("removed");
    expect(store.events).toEqual([]);
  });
  test("stampCopyAlwaysAdds", () => {
    const store = makeStore();
    store.addFavorite(timed("a", "2026-10-20"));
    const fid = store.favorites[0].id;
    store.stampCopy(fid, "2026-10-22");
    store.stampCopy(fid, "2026-10-22");
    expect(store.events.length).toBe(2);
  });
  test("dropPreviewResolvesFavoriteIds", () => {
    const store = makeStore();
    store.addFavorite(timed("a", "2026-10-20"));
    expect(store.dropPreview(Store.favoritePrefix + store.favorites[0].id, "2026-10-23")?.startDate).toBe("2026-10-23");
  });
  test("suggestionsNeedThreeAndSkipRegisteredOrHidden", () => {
    const store = makeStore();
    store.save(timed("1", "2026-10-01"));
    store.save(timed("2", "2026-10-02"));
    expect(store.favoriteSuggestions()).toEqual([]);
    store.save(timed("3", "2026-10-03"));
    expect(store.favoriteSuggestions().length).toBe(1);
    store.hideSuggestion(store.favoriteSuggestions()[0]);
    expect(store.favoriteSuggestions()).toEqual([]);
  });
  test("removeAndMoveToFront", () => {
    const store = makeStore();
    store.addFavorite(timed("a", "2026-10-20", "A"));
    store.addFavorite(timed("b", "2026-10-20", "B"));
    store.moveFavoriteToFront(store.favorites[1].id);
    expect(store.favorites.map((f) => f.title)).toEqual(["B", "A"]);
    store.removeFavorite(store.favorites[0].id);
    expect(store.favorites.map((f) => f.title)).toEqual(["A"]);
  });
});
