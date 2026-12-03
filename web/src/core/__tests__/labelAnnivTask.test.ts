import { describe, expect, test } from "vitest";
import { MemoryDefaults } from "../../platform/defaults";
import { dateText, elapsedText, newAnniversary, occurs, type Anniversary } from "../anniversary";
import { labelNoneColor } from "../eventLabel";
import { decodeShiftEvent, defaultColors, encodeShiftEvent, newEvent, type ShiftEvent } from "../shiftEvent";
import { Store } from "../store";
import { decodeTask, encodeTask, isPlainTask, newTask, orderedDates, orderedDueTime, taskDefaultColor, taskMarkerOf, taskRowTimeText, type TaskItem } from "../taskItem";
import { newWorkplace } from "../workplace";
import { ev } from "./fixtures";
import { makeStore } from "./storeHelpers";

const labeled = (id: string, labelId?: string): ShiftEvent => {
  const e = ev(id, "2026-10-20");
  if (labelId !== undefined) e.labelId = labelId;
  return e;
};
const work = (id: string, workplaceId: string): ShiftEvent => ({ ...ev(id, "2026-10-20"), workplaceId });

describe("LabelTests", () => {
  test("grayIsFirstInThePalette", () => {
    expect(defaultColors[0]).toBe(labelNoneColor);
    expect(defaultColors[0]).toBe("#bec1cc");
  });
  test("oldEventJSONDecodesAndNewFieldsAreOptional", () => {
    const e = decodeShiftEvent(JSON.parse(`{"id":"a","title":"t","memo":"","color":"#fff","placed":true,"allDay":true}`));
    expect(e.labelId).toBeUndefined();
    expect(e.ownColor).toBeUndefined();
    const json = JSON.stringify(encodeShiftEvent(e));
    expect(json.includes("labelId")).toBe(false);
    expect(json.includes("layerIds")).toBe(false);
  });
  test("legacyLayerBecomesTheFirstRealLabelOfANormalEvent", () => {
    expect(decodeShiftEvent(JSON.parse(`{"id":"a","title":"t","memo":"","color":"#fff","placed":true,"allDay":true,"layerIds":["mine","x","y"]}`)).labelId).toBe("x");
    expect(decodeShiftEvent(JSON.parse(`{"id":"a","title":"t","memo":"","color":"#fff","placed":true,"allDay":true,"layerIds":["mine"]}`)).labelId).toBeUndefined();
  });
  test("legacyLayerIsDroppedFromAWorkEvent", () => {
    expect(decodeShiftEvent(JSON.parse(`{"id":"a","title":"t","memo":"","color":"#fff","placed":true,"allDay":true,"workplaceId":"w1","layerIds":["x"]}`)).labelId).toBeUndefined();
  });
  test("labelAndOwnColorSurviveEncoding", () => {
    const back = decodeShiftEvent(JSON.parse(JSON.stringify(encodeShiftEvent({ ...labeled("a", "x"), ownColor: true }))));
    expect([back.labelId, back.ownColor]).toEqual(["x", true]);
  });
  test("groupFilterShowsOnlyThatGroup", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "ドンキ", color: "#ef4444" }));
    const date = store.addLabel("デート", "#111111")!;
    store.save(work("work", "w1"));
    store.save(labeled("date", date.id));
    store.save(labeled("plain"));
    expect(store.visibleEvents.length).toBe(3);
    store.setWorkplaceGroup(true);
    expect(store.visibleEvents.map((e) => e.id)).toEqual(["work"]);
    store.clearFilters();
    store.setLabelGroup(true);
    expect(new Set(store.visibleEvents.map((e) => e.id))).toEqual(new Set(["date", "plain"]));
    store.toggleLabelFilter(Store.noLabelKey);
    expect(store.visibleEvents.map((e) => e.id)).toEqual(["date"]);
  });
  test("selectingBothGroupsShowsEverything", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "ドンキ", color: "#ef4444" }));
    const date = store.addLabel("デート", "#111111")!;
    store.save(work("work", "w1"));
    store.save(labeled("date", date.id));
    store.setWorkplaceGroup(true);
    store.setLabelGroup(true);
    expect(store.visibleEvents.length).toBe(2);
  });
  test("placingAnEventHiddenByTheFilterClearsIt", () => {
    const store = makeStore();
    const date = store.addLabel("デート", "#111111")!;
    store.toggleLabelFilter(date.id);
    store.save(labeled("plain"));
    expect(store.isFiltering).toBe(false);
    expect(store.visibleEvents.map((e) => e.id)).toEqual(["plain"]);
  });
  test("deletingALabelKeepsEventsAndReturnsThemToNone", () => {
    const store = makeStore();
    const date = store.addLabel("デート", "#111111")!;
    store.save({ ...labeled("e", date.id), color: date.color, ownColor: false });
    store.toggleLabelFilter(date.id);
    store.deleteLabel(date.id);
    expect(store.labels).toEqual([]);
    expect(store.events[0].labelId).toBeUndefined();
    expect(store.events[0].color).toBe(labelNoneColor);
    expect(store.checkedLabels.size).toBe(0);
  });
  test("deletingALabelKeepsAnOwnColor", () => {
    const store = makeStore();
    const date = store.addLabel("デート", "#111111")!;
    store.save({ ...labeled("e", date.id), color: "#abcdef", ownColor: true });
    store.deleteLabel(date.id);
    expect(store.events[0].color).toBe("#abcdef");
  });
  test("labelColorChangeFollowsOnlyEventsWithoutOwnColor", () => {
    const store = makeStore();
    const date = store.addLabel("デート", "#111111")!;
    store.save({ ...labeled("follows", date.id), color: "#111111", ownColor: false });
    store.save({ ...labeled("own", date.id), color: "#abcdef", ownColor: true });
    store.save({ ...labeled("legacy", date.id), color: "#111111" });
    store.save({ ...labeled("legacyCustom", date.id), color: "#999999" });
    store.updateLabel(date.id, "デート", "#222222");
    const color = (id: string) => store.events.find((e) => e.id === id)?.color;
    expect([color("follows"), color("own"), color("legacy"), color("legacyCustom")]).toEqual(["#222222", "#abcdef", "#222222", "#999999"]);
  });
  test("workplaceColorChangeFollowsEventsWithoutOwnColor", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "ドンキ", color: "#ef4444" }));
    store.save({ ...work("follows", "w1"), color: "#ef4444", ownColor: false });
    store.save({ ...work("own", "w1"), color: "#abcdef", ownColor: true });
    store.updateWorkplace("w1", "ドンキ", "#3b82f6", false);
    expect(store.events.find((e) => e.id === "follows")?.color).toBe("#3b82f6");
    expect(store.events.find((e) => e.id === "own")?.color).toBe("#abcdef");
  });
  test("groupColorPrefersWorkplaceThenLabelThenGray", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "ドンキ", color: "#ef4444" }));
    const date = store.addLabel("デート", "#111111")!;
    expect(store.groupColor("w1", undefined)).toBe("#ef4444");
    expect(store.groupColor(undefined, date.id)).toBe("#111111");
    expect(store.groupColor(undefined, undefined)).toBe(labelNoneColor);
    expect(store.groupColor(undefined, "missing")).toBe(labelNoneColor);
  });
  test("labelsKeepTheirOrderWhenMoved", () => {
    const store = makeStore();
    const a = store.addLabel("A", "#111111")!, b = store.addLabel("B", "#222222")!, c = store.addLabel("C", "#333333")!;
    store.moveLabels([2], 0);
    expect(store.labels.map((l) => l.id)).toEqual([c.id, a.id, b.id]);
  });
  test("labelsAndFilterPersistAndLegacyLayersAreRead", () => {
    const d = new MemoryDefaults();
    const store = new Store(d);
    const l = store.addLabel("  デート ", "#111111")!;
    store.toggleLabelFilter(l.id);
    const reloaded = new Store(d);
    expect(reloaded.labels).toEqual([{ id: l.id, name: "デート", color: "#111111" }]);
    expect(reloaded.checkedLabels).toEqual(new Set([l.id]));
    const legacy = new MemoryDefaults();
    legacy.set("shift-layers", [{ id: "old", name: "サークル", color: "#222222" }]);
    expect(new Store(legacy).labels.map((x) => x.id)).toEqual(["old"]);
  });
  test("blankLabelNameIsRejected", () => {
    const store = makeStore();
    expect(store.addLabel("  ", "#111111")).toBeNull();
    expect(store.labels).toEqual([]);
  });
  test("labelEventCountIgnoresWorkEvents", () => {
    const store = makeStore();
    store.addWorkplace(newWorkplace({ id: "w1", name: "ドンキ", color: "#ef4444" }));
    const date = store.addLabel("デート", "#111111")!;
    store.save(labeled("a", date.id));
    store.save(labeled("b"));
    store.save(work("w", "w1"));
    expect(store.labelEventCount(date.id)).toBe(1);
    expect(store.labelEventCount(undefined)).toBe(1);
  });
});

describe("AnniversaryTests", () => {
  const anniv = (p: Partial<Anniversary>): Anniversary => ({ ...newAnniversary(), ...p });
  test("birthdayAge", () => {
    const a = anniv({ name: "A", kind: "birthday", year: 2000, month: 5, day: 3 });
    expect(occurs(a, "2026-05-03")).toBe(true);
    expect(occurs(a, "2026-05-04")).toBe(false);
    expect(elapsedText(a, "2026-05-02")).toBe("25歳");
    expect(elapsedText(a, "2026-05-03")).toBe("26歳");
    expect(dateText(a)).toBe("2000年5月3日");
  });
  test("unknownYearHasNoAge", () => {
    const a = anniv({ name: "A", kind: "birthday", month: 5, day: 3 });
    expect(occurs(a, "2030-05-03")).toBe(true);
    expect(elapsedText(a, "2030-05-03")).toBeNull();
    expect(dateText(a)).toBe("5月3日");
  });
  test("monthlyAnniversary", () => {
    const a = anniv({ name: "B", kind: "anniversary", year: 2024, month: 3, day: 31, monthly: true });
    expect(occurs(a, "2026-04-30")).toBe(true);
    expect(occurs(a, "2024-02-29")).toBe(false);
    expect(elapsedText(a, "2026-05-31")).toBe("2年2ヶ月");
    expect(elapsedText(a, "2026-03-31")).toBe("2年");
    expect(elapsedText(a, "2024-04-30")).toBe("1ヶ月");
  });
  test("yearlyAnniversary", () => {
    const a = anniv({ name: "C", kind: "anniversary", year: 2020, month: 2, day: 29 });
    expect(occurs(a, "2027-02-28")).toBe(true);
    expect(elapsedText(a, "2027-02-28")).toBe("7周年");
  });
});

describe("TaskItemTests", () => {
  const task = (id: string, o: { start?: string; startTime?: string; due?: string; dueTime?: string; done?: boolean } = {}): TaskItem => {
    const t: TaskItem = { id, title: id, color: "#bf8df2", done: o.done ?? false, memo: "" };
    if (o.start) t.startDate = o.start;
    if (o.startTime) t.startTime = o.startTime;
    if (o.due) t.dueDate = o.due;
    if (o.dueTime) t.dueTime = o.dueTime;
    return t;
  };
  test("kindsFollowDates", () => {
    expect(isPlainTask(task("a"))).toBe(true);
    expect(isPlainTask(task("a", { start: "2026-12-08" }))).toBe(false);
    expect(task("a", { due: "2026-12-11" }).dueDate !== undefined).toBe(true);
  });
  test("markersSkipDoneAndSplitStartAndDue", () => {
    const store = makeStore();
    store.saveTask(task("a", { start: "2026-12-08", due: "2026-12-11" }));
    store.saveTask(task("b", { due: "2026-12-12", done: true }));
    store.saveTask(task("c"));
    const m = store.taskMarkers();
    expect(m.length).toBe(2);
    expect(taskMarkerOf(m[0])).toEqual({ taskId: "a", isStart: true, isLink: false });
    expect(taskMarkerOf(m[1])).toEqual({ taskId: "a", isStart: false, isLink: false });
    expect([m[0].startDate, m[0].endDate]).toEqual(["2026-12-08", "2026-12-08"]);
  });
  test("monthLinksStartAndDueIntoOneBar", () => {
    const store = makeStore();
    store.saveTask({ ...task("a", { start: "2026-12-08", due: "2026-12-11" }), linkDots: true });
    store.saveTask(task("b", { start: "2026-12-08", due: "2026-12-08" }));
    const m = store.taskMarkers(false, true);
    const link = m.find((e) => taskMarkerOf(e)?.taskId === "a");
    expect(m.filter((e) => taskMarkerOf(e)?.taskId === "a").length).toBe(1);
    expect(taskMarkerOf(link!)?.isLink).toBe(true);
    expect([link?.startDate, link?.endDate]).toEqual(["2026-12-08", "2026-12-11"]);
    expect(m.filter((e) => taskMarkerOf(e)?.taskId === "b").length).toBe(2);
  });
  test("movingOneEndKeepsTheOtherAndPushesWhenCrossing", () => {
    const store = makeStore();
    store.saveTask(task("a", { start: "2026-12-08", due: "2026-12-11" }));
    const dates = () => [store.task("a")?.startDate, store.task("a")?.dueDate];
    store.moveTask("a", false, "2026-12-15");
    expect(dates()).toEqual(["2026-12-08", "2026-12-15"]);
    store.moveTask("a", true, "2026-12-05");
    expect(dates()).toEqual(["2026-12-05", "2026-12-15"]);
    store.moveTask("a", true, "2026-12-20");
    expect(dates()).toEqual(["2026-12-20", "2026-12-20"]);
  });
  test("timelessMarkersGoToAllDayAndTimedBecomeLines", () => {
    const store = makeStore();
    store.saveTask(task("a", { start: "2026-12-08", startTime: "14:00", due: "2026-12-08" }));
    expect(store.taskMarkers(true).length).toBe(1);
    expect(taskMarkerOf(store.taskMarkers(true)[0])?.isStart).toBe(false);
    const lines = store.taskLines("2026-12-08");
    expect(lines.length).toBe(1);
    expect([lines[0].minutes, lines[0].isStart]).toEqual([14 * 60, true]);
  });
  test("dayRowsKeepDoneItemsAndPutTimedFirst", () => {
    const store = makeStore();
    store.saveTask(task("a", { due: "2026-12-08", done: true }));
    store.saveTask(task("b", { due: "2026-12-08", dueTime: "18:00" }));
    const rows = store.taskRowsOn("2026-12-08");
    expect(rows.map((r) => r.task.id)).toEqual(["b", "a"]);
    expect(taskRowTimeText(rows[1])).toBe("締切");
    expect(taskRowTimeText(rows[0])).toBe("18:00");
  });
  test("manageTabsAndBadges", () => {
    const store = makeStore();
    store.saveTask(task("p"));
    store.saveTask(task("s", { start: "2026-12-02" }));
    store.saveTask(task("d1", { due: "2026-12-19", done: true }));
    store.saveTask(task("d2", { start: "2026-12-08", due: "2026-12-11" }));
    expect(store.taskRowsOfKind("plain").map((r) => r.task.id)).toEqual(["p"]);
    expect(store.taskRowsOfKind("start").map((r) => r.task.id)).toEqual(["s", "d2"]);
    expect(store.taskRowsOfKind("due").map((r) => r.task.id)).toEqual(["d2", "d1"]);
    expect(store.openTaskCount("due")).toBe(1);
    store.toggleTaskDone("d1");
    expect(store.openTaskCount("due")).toBe(2);
  });
  test("tasksSurviveSnapshotAndWipe", () => {
    const store = makeStore();
    store.saveTask(task("a", { due: "2026-12-11" }));
    const snap = store.syncSnapshot();
    expect(snap.tasks?.length).toBe(1);
    expect(store.isPristine).toBe(false);
    store.wipeLocalData();
    expect(store.tasks).toEqual([]);
    store.applySnapshot(snap);
    expect(store.tasks.length).toBe(1);
  });
  test("decodesOldJSONWithoutDone", () => {
    const t = decodeTask(JSON.parse(`{"id":"x","title":"t","color":"#fff","dueDate":"2026-12-11"}`));
    expect([t.done, t.dueDate, t.startDate]).toEqual([false, "2026-12-11", undefined]);
  });
  test("dueBeforeStartIsPulledToTheStartDay", () => expect(orderedDates("2026-11-11", "2026-11-10")).toEqual({ start: "2026-11-11", due: "2026-11-11" }));
  test("orderedOrMissingDatesAreKept", () => {
    expect(orderedDates("2026-11-10", "2026-11-11").due).toBe("2026-11-11");
    expect(orderedDates(undefined, "2026-11-10").due).toBe("2026-11-10");
    expect(orderedDates("2026-11-10", undefined).start).toBe("2026-11-10");
  });
  test("sameDayDueTimeBeforeStartIsAlignedToStart", () => expect(orderedDueTime("2026-11-11", "14:00", "2026-11-11", "10:00")).toBe("14:00"));
  test("otherCasesKeepTheDueTime", () => {
    expect(orderedDueTime("2026-11-10", "14:00", "2026-11-11", "10:00")).toBe("10:00");
    expect(orderedDueTime("2026-11-11", "14:00", "2026-11-11", "14:00")).toBe("14:00");
    expect(orderedDueTime("2026-11-11", "14:00", "2026-11-11", "18:00")).toBe("18:00");
    expect(orderedDueTime("2026-11-11", undefined, "2026-11-11", "10:00")).toBe("10:00");
    expect(orderedDueTime("2026-11-11", "14:00", "2026-11-11", undefined)).toBeUndefined();
  });
  test("taskDefaultColorIsTheFifthSwatchAndEventsKeepTheGray", () => {
    expect(taskDefaultColor).toBe(defaultColors[4]);
    expect(taskDefaultColor).toBe("#f28d8d");
    expect(newEvent("2026-12-08").color).toBe(defaultColors[0]);
  });
  test("markerEventForAListRowMatchesTheCalendarTag", () => {
    const store = makeStore();
    store.saveTask({ ...newTask("2026-12-08", "2026-12-11"), id: "x" });
    expect(store.taskMarkerEvent("x", true)?.id).toBe("task:x:start");
    expect(store.taskMarkerEvent("x", false)?.startDate).toBe("2026-12-11");
    expect(store.taskMarkerEvent("none", true)).toBeNull();
  });
  test("oldTasksAndEventsDecodeWithoutTheNewFields", () => {
    const t = decodeTask(JSON.parse(`{"id":"a","title":"x","color":"#fff","done":false}`));
    expect([t.memo, t.url, t.imageId]).toEqual(["", undefined, undefined]);
    const e = decodeShiftEvent(JSON.parse(`{"id":"a","title":"x"}`));
    expect([e.url, e.imageId]).toEqual([undefined, undefined]);
  });
  test("urlAndImageRoundTrip", () => {
    const t = { ...newTask(undefined, "2026-12-11"), url: "https://example.com", imageId: "img1", memo: "m" };
    expect(decodeTask(JSON.parse(JSON.stringify(encodeTask(t))))).toEqual(t);
  });
});
