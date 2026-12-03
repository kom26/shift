import { describe, expect, test } from "vitest";
import { ev } from "../../core/__tests__/fixtures";
import { encodeShiftEvent, type ShiftEvent } from "../../core/shiftEvent";
import "../../core/storeExtensions";
import { Store } from "../../core/store";
import { swiftJSON } from "../../core/swiftJSON";
import { MemoryDefaults } from "../../platform/defaults";
import { AccountSync, SyncStatus } from "../accountSync";
import type { Fetched, RemoteDoc, RemoteDocs, SyncCollection } from "../remoteDocs";

class FakeRemote implements RemoteDocs {
  docs: Partial<Record<SyncCollection, Record<string, RemoteDoc>>> = {};
  listeners: Partial<Record<SyncCollection, (d: RemoteDoc[]) => void>> = {};
  writes = 0;
  failFetch = false;
  /** true のあいだは、送った変更がアカウントに届かない(通信できない) */
  offline = false;

  delete(_uid: string, c: SyncCollection, id: string) {
    delete this.docs[c]?.[id];
  }
  async fetchAll(): Promise<Fetched> {
    if (this.failFetch) throw new Error("offline");
    const out: Fetched = {};
    for (const [c, d] of Object.entries(this.docs)) out[c as SyncCollection] = Object.values(d!);
    return out;
  }
  set(_uid: string, c: SyncCollection, doc: RemoteDoc) {
    this.writes += 1;
    (this.docs[c] ??= {})[doc.id] = doc;
  }
  listen(_uid: string, c: SyncCollection, onDocs: (d: RemoteDoc[]) => void) {
    this.listeners[c] = onDocs;
    return () => { delete this.listeners[c]; };
  }
  async deleteAll() {
    this.docs = {};
  }
  waitForPendingWrites(): Promise<boolean> {
    // 通信できないあいだは、届くまで返らない
    return this.offline ? new Promise(() => {}) : Promise.resolve(true);
  }
  /** 別の端末から届いた変更 */
  push(c: SyncCollection, doc: RemoteDoc) {
    (this.docs[c] ??= {})[doc.id] = doc;
    this.listeners[c]?.([doc]);
  }
}

/** 時計を動かせる端末 */
class Device {
  defaults = new MemoryDefaults();
  store = new Store(this.defaults);
  now = 1000;
  sync: AccountSync;
  constructor(remote: FakeRemote, tick = false) {
    this.sync = new AccountSync(this.store, remote, new SyncStatus(this.defaults), this.defaults, 0.2, () => (tick ? ++this.now : this.now));
  }
}

const day = 86400;
const doc = (e: ShiftEvent, at: number, deleted = false): RemoteDoc => ({ id: e.id, payload: deleted ? "" : swiftJSON(encodeShiftEvent(e)), updatedAt: at, deleted, order: 0 });
const ids = (s: Store) => s.events.map((e) => e.id);

describe("AccountSyncTests", () => {
  test("oldTombstonesArePurgedButRecentOnesAndLiveItemsStay", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.store.save(ev("keep", "2026-10-20"));
    a.store.save(ev("old", "2026-10-21"));
    a.store.save(ev("recent", "2026-10-22"));
    await a.sync.start("u1");
    a.store.delete("old");
    a.sync.pushDiff();
    a.now += 60 * day;
    a.store.delete("recent");
    a.sync.pushDiff();
    a.now += 40 * day;
    a.sync.purgeTombstones();
    expect(remote.docs.events?.old).toBeUndefined();
    expect(remote.docs.events?.recent?.deleted).toBe(true);
    expect(remote.docs.events?.keep?.deleted).toBe(false);
  });

  test("deviceOfflineForLongDropsItemsDeletedElsewhere", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.store.save(ev("a", "2026-10-20"));
    a.store.save(ev("b", "2026-10-21"));
    await a.sync.start("u1");
    const b = new Device(remote);
    await b.sync.start("u1");
    expect(ids(b.store).sort()).toEqual(["a", "b"]);
    b.sync.stop();
    a.store.delete("b");
    a.sync.pushDiff();
    a.now += 91 * day;
    a.sync.purgeTombstones();
    expect(remote.docs.events?.b).toBeUndefined();
    b.now += 91 * day;
    await b.sync.start("u1");
    expect(ids(b.store)).toEqual(["a"]);
  });

  test("longOfflineDeviceKeepsItemsItChangedLocally", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.store.save(ev("a", "2026-10-20"));
    a.store.save(ev("b", "2026-10-21"));
    await a.sync.start("u1");
    const b = new Device(remote);
    await b.sync.start("u1");
    b.sync.stop();
    a.store.delete("b");
    a.sync.pushDiff();
    a.now += 91 * day;
    a.sync.purgeTombstones();
    b.store.save({ ...b.store.events.find((e) => e.id === "b")!, title: "端末で変更" });
    b.now += 91 * day;
    await b.sync.start("u1");
    expect(ids(b.store).sort()).toEqual(["a", "b"]);
    expect(remote.docs.events?.b?.deleted).toBe(false);
  });

  test("staleDeviceSendsNothingUntilItCouldCompareWithTheAccount", async () => {
    const remote = new FakeRemote();
    const b = new Device(remote);
    b.store.save(ev("a", "2026-10-20"));
    await b.sync.start("u1");
    b.sync.stop();
    b.now += 91 * day;
    remote.failFetch = true;
    b.store.save(ev("new", "2026-10-21"));
    const writes = remote.writes;
    await b.sync.start("u1");
    b.sync.pushDiff();
    expect(remote.writes).toBe(writes);
    remote.failFetch = false;
    await b.sync.start("u1");
    expect(remote.docs.events?.new).toBeDefined();
  });

  test("localOnlyDataIsSentOnFirstLogin", async () => {
    const rig = new Device(new FakeRemote(), true);
    rig.store.save(ev("a", "2026-10-20"));
    await rig.sync.start("u1");
    const remote = (rig.sync as unknown as { backing: FakeRemote }).backing;
    expect(remote.docs.events?.a).toBeDefined();
    expect(rig.sync.status.choice).toBeNull();
  });

  test("remoteOnlyDataIsAdoptedOnFirstLogin", async () => {
    const remote = new FakeRemote();
    remote.docs.events = { r: doc(ev("r", "2026-10-21"), 500) };
    const rig = new Device(remote, true);
    await rig.sync.start("u1");
    expect(ids(rig.store)).toEqual(["r"]);
    expect(rig.sync.status.choice).toBeNull();
  });

  test("bothSidesAsksAndRemoteChoiceReplacesLocal", async () => {
    const remote = new FakeRemote();
    remote.docs.events = { r: doc(ev("r", "2026-10-21"), 500) };
    const rig = new Device(remote, true);
    rig.store.save(ev("a", "2026-10-20"));
    await rig.sync.start("u1");
    expect(rig.sync.status.choice).toEqual({ localCount: 1, remoteCount: 1 });
    expect(ids(rig.store)).toEqual(["a"]);
    rig.sync.resolve("remote");
    expect(ids(rig.store)).toEqual(["r"]);
    expect(rig.sync.status.choice).toBeNull();
  });

  test("bothSidesLocalChoiceDeletesRemoteOnly", async () => {
    const remote = new FakeRemote();
    remote.docs.events = { r: doc(ev("r", "2026-10-21"), 500) };
    const rig = new Device(remote, true);
    rig.store.save(ev("a", "2026-10-20"));
    await rig.sync.start("u1");
    rig.sync.resolve("local");
    expect(ids(rig.store)).toEqual(["a"]);
    expect(remote.docs.events?.a?.deleted).toBe(false);
    expect(remote.docs.events?.r?.deleted).toBe(true);
  });

  test("nothingIsSentUntilChoiceIsMade", async () => {
    const remote = new FakeRemote();
    remote.docs.events = { r: doc(ev("r", "2026-10-21"), 500) };
    const rig = new Device(remote, true);
    rig.store.save(ev("a", "2026-10-20"));
    await rig.sync.start("u1");
    rig.sync.pushDiff();
    expect(remote.writes).toBe(0);
  });

  test("editsAndDeletesAreSentOneByOne", async () => {
    const remote = new FakeRemote();
    const rig = new Device(remote, true);
    rig.store.save(ev("a", "2026-10-20"));
    rig.store.save(ev("b", "2026-10-21"));
    await rig.sync.start("u1");
    const before = remote.writes;
    rig.store.save({ ...rig.store.events[0], title: "変更" });
    rig.sync.pushDiff();
    expect(remote.writes).toBe(before + 1);
    rig.store.delete("b");
    rig.sync.pushDiff();
    expect(remote.docs.events?.b?.deleted).toBe(true);
    const n = remote.writes;
    rig.sync.pushDiff();
    expect(remote.writes).toBe(n);
  });

  test("newerRemoteChangeWinsAndOlderIsIgnored", async () => {
    const remote = new FakeRemote();
    const rig = new Device(remote, true);
    rig.store.save(ev("a", "2026-10-20"));
    await rig.sync.start("u1");
    const sent = remote.docs.events?.a?.updatedAt ?? 0;
    const newer = { ...rig.store.events[0], title: "他の端末" };
    remote.push("events", doc(newer, sent + 100));
    expect(rig.store.events[0].title).toBe("他の端末");
    remote.push("events", doc({ ...newer, title: "古い" }, sent + 50));
    expect(rig.store.events[0].title).toBe("他の端末");
  });

  test("remoteDeleteRemovesLocalAndDoesNotEchoBack", async () => {
    const remote = new FakeRemote();
    const rig = new Device(remote, true);
    rig.store.save(ev("a", "2026-10-20"));
    await rig.sync.start("u1");
    const sent = remote.docs.events?.a?.updatedAt ?? 0;
    let echoed = false;
    rig.store.onLocalChange = () => (echoed = true);
    remote.push("events", doc(rig.store.events[0], sent + 10, true));
    expect(rig.store.events).toEqual([]);
    expect(echoed).toBe(false);
    const writes = remote.writes;
    rig.sync.pushDiff();
    expect(remote.writes).toBe(writes);
  });

  test("iPhone から届いた予定を、送り返さない(書き方が同じなので、変わったと見なさない)", async () => {
    const remote = new FakeRemote();
    const rig = new Device(remote, true);
    await rig.sync.start("u1");
    const e = { ...ev("i", "2026-12-01", null, { allDay: false, st: "09:00", et: "17:00", wh: 7 }), url: "https://example.com/x", updatedAt: 1764652800.25 };
    remote.push("events", doc(e, 5000));
    const writes = remote.writes;
    rig.sync.pushDiff();
    expect(remote.writes).toBe(writes);
  });

  test("workplaceOrderIsKept", async () => {
    const remote = new FakeRemote();
    const rig = new Device(remote, true);
    rig.store.addWorkplaceNamed("A", "#111111");
    rig.store.addWorkplaceNamed("B", "#222222");
    await rig.sync.start("u1");
    const other = new Device(remote, true);
    await other.sync.start("u1");
    expect(other.store.workplaces.map((w) => w.name)).toEqual(["A", "B"]);
  });

  test("labelsAndEventLabelIdsAreSynced", async () => {
    const remote = new FakeRemote();
    const rig = new Device(remote, true);
    const a = rig.store.addLabel("A", "#111111")!;
    const b = rig.store.addLabel("B", "#222222")!;
    rig.store.save({ ...ev("e", "2026-10-20"), labelId: b.id });
    await rig.sync.start("u1");
    expect(Object.keys(remote.docs.labels ?? {}).length).toBe(2);
    const other = new Device(remote, true);
    await other.sync.start("u1");
    expect(other.store.labels.map((l) => l.id)).toEqual([a.id, b.id]);
    expect(other.store.events[0].labelId).toBe(b.id);
  });

  test("alarmsAreSyncedToAnotherDevice", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.store.save(ev("e", "2026-12-01"));
    a.store.alarmEntries = [{ id: "al1", kind: "clock", minutes: 390, date: "2026-12-01", fireTime: 2_000_000_000 }];
    a.store.persistAlarms();
    await a.sync.start("u1");
    expect(remote.docs.alarms?.al1?.deleted).toBe(false);
    const b = new Device(remote);
    await b.sync.start("u1");
    expect(b.store.alarmEntries.map((x) => x.id)).toEqual(["al1"]);
    a.store.alarmEntries = [];
    a.store.persistAlarms();
    a.sync.pushDiff();
    expect(remote.docs.alarms?.al1?.deleted).toBe(true);
  });

  test("settingsAreRestoredOnANewDeviceEvenWithoutEvents", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.defaults.set("startMonday", true);
    a.defaults.set("conflictGapMinutes", 15);
    a.defaults.set("profile-name", "体調不良");
    await a.sync.start("u1");
    const b = new Device(remote);
    await b.sync.start("u1");
    expect(b.defaults.get("startMonday")).toBe(true);
    expect(b.defaults.get("conflictGapMinutes")).toBe(15);
    expect(b.defaults.get("profile-name")).toBe("体調不良");
  });

  test("newDeviceWithOnlyDefaultLabelsAdoptsTheAccountWithoutAsking", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.store.save(ev("e", "2026-12-01"));
    await a.sync.start("u1");
    const b = new Device(remote);
    b.store.seedDefaultLabelsIfNeeded();
    await b.sync.start("u1");
    expect(b.sync.status.choice).toBeNull();
    expect(ids(b.store)).toEqual(["e"]);
  });

  test("logoutCheckIsReadyWhenEverythingReachedTheAccount", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.store.save(ev("e", "2026-12-01"));
    await a.sync.start("u1");
    a.store.save(ev("f", "2026-12-02"));
    expect(await a.sync.prepareLogout()).toEqual({ kind: "ready" });
    expect(remote.docs.events?.f).toBeDefined();
  });

  test("logoutCheckFailsWhileChangesCannotReachTheAccount", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.store.save(ev("e", "2026-12-01"));
    await a.sync.start("u1");
    remote.offline = true;
    a.store.save(ev("f", "2026-12-02"));
    expect((await a.sync.prepareLogout()).kind).toBe("unsent");
  });

  test("wipedDeviceGetsEverythingBackAndNeverDeletesTheAccount", async () => {
    const remote = new FakeRemote();
    const a = new Device(remote);
    a.store.save(ev("e1", "2026-12-01"));
    a.store.save(ev("e2", "2026-12-02"));
    a.defaults.set("startMonday", true);
    await a.sync.start("u1");
    expect(await a.sync.prepareLogout()).toEqual({ kind: "ready" });
    a.sync.eraseLocalMemo();
    a.store.wipeLocalData();
    expect(a.store.events).toEqual([]);
    expect(a.defaults.get("startMonday")).toBeUndefined();
    expect(a.store.isPristine).toBe(true);
    await a.sync.start("u1");
    expect(a.sync.status.choice).toBeNull();
    expect(ids(a.store).sort()).toEqual(["e1", "e2"]);
    expect(a.defaults.get("startMonday")).toBe(true);
    expect(remote.docs.events?.e1?.deleted).toBe(false);
    expect(remote.docs.events?.e2?.deleted).toBe(false);
  });

  test("eraseRemoteClearsAccountDataButKeepsLocal", async () => {
    const remote = new FakeRemote();
    const rig = new Device(remote, true);
    rig.store.save(ev("a", "2026-10-20"));
    await rig.sync.start("u1");
    await rig.sync.eraseRemote();
    expect(remote.docs).toEqual({});
    expect(ids(rig.store)).toEqual(["a"]);
  });
});
