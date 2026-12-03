import { expect, test } from "vitest";
import { MemoryDefaults } from "../../platform/defaults";
import { decodeSnapshot, encodeSnapshot } from "../syncSnapshot";
import { readJSONData, SyncedPrefs, writeJSONData } from "../syncedPrefs";
import { makeStore } from "./storeHelpers";

/** iPhone が書く形(SyncedPrefs.swift の encode)と同じ文字になること */
test("iOS と同じ印で書き出す", () => {
  const d = new MemoryDefaults();
  d.set("startMonday", true);
  d.set("appearance", "dark");
  d.set("conflictGapMinutes", 30);
  d.set("monthBarFontDelta", 1);
  d.set("weekBarFontDelta", -0.5);
  d.set("shared-overlay-ids", ["a", "b"]);
  writeJSONData(d, "shared-color-overrides", { c1: { k: "#ffffff" } });
  d.set("not-synced", "x");
  const p = SyncedPrefs.read(d);
  expect(p.startMonday).toBe("b:1");
  expect(p.appearance).toBe("s:dark");
  expect(p.conflictGapMinutes).toBe("i:30");
  expect(p.monthBarFontDelta).toBe("f:1.0");
  expect(p.weekBarFontDelta).toBe("f:-0.5");
  expect(p["shared-overlay-ids"]).toBe(`a:["a","b"]`);
  expect(p["shared-color-overrides"].startsWith("d:")).toBe(true);
  expect(p["not-synced"]).toBeUndefined();
});

test("iPhone の設定を読み込み、無いキーは外す(tutorialDone は残す)", () => {
  const d = new MemoryDefaults();
  d.set("summaryOn", true);
  d.set("tutorialDone", true);
  // iPhone の JSONEncoder が書いた {"c1":{"k":"#fff"}} の base64
  const data = btoa(`{"c1":{"k":"#fff"}}`);
  SyncedPrefs.write({ startMonday: "b:0", monthBarThickness: "f:2.5", "shared-color-overrides": "d:" + data, "widget-prefs-small": "d:AAEC" }, d);
  expect(d.get("startMonday")).toBe(false);
  expect(d.get("monthBarThickness")).toBe(2.5);
  expect(readJSONData(d, "shared-color-overrides")).toEqual({ c1: { k: "#fff" } });
  expect(d.get("summaryOn")).toBeUndefined();
  expect(d.get("tutorialDone")).toBe(true);
  // PWA で使わない設定(ウィジェット)も、そのまま書き戻す
  expect(SyncedPrefs.read(d)["widget-prefs-small"]).toBe("d:AAEC");
});

test("同期の入れ物は、書いて読むと同じになる(アラームの記録もそのまま)", () => {
  const store = makeStore();
  store.save({ id: "a", title: "t", memo: "", color: "#fff", startDate: "2026-12-01", endDate: "2026-12-01", placed: true, allDay: true });
  store.addWorkplaceNamed("A", "#111111");
  store.alarmEntries = [{ id: "x", kind: "clock", minutes: 390, date: "2026-12-01", fireTime: 1 }];
  const snap = store.syncSnapshot();
  const back = decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(snap))));
  expect(back.events).toEqual(snap.events);
  expect(back.workplaces).toEqual(snap.workplaces);
  expect(back.alarms).toEqual(snap.alarms);
  expect(back.labels).toEqual(snap.labels);
});
