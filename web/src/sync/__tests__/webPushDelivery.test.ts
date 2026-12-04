import { describe, expect, it } from "vitest";
import { newReminder } from "../../core/eventReminder";
import { newEvent, type ShiftEvent } from "../../core/shiftEvent";
import { MemoryDefaults } from "../../platform/defaults";
import { WebPushDelivery, type PushDeviceBacking, type PushDeviceDoc, type PushEnv } from "../webPushDelivery";

const sub = { endpoint: "https://push.example/1", keys: { p256dh: "p", auth: "a" } };

function fakes(perm: NotificationPermission = "granted") {
  const writes: { uid: string; deviceId: string; doc: PushDeviceDoc }[] = [];
  const removed: string[] = [];
  const backing: PushDeviceBacking = {
    write: async (uid, deviceId, doc) => { writes.push({ uid, deviceId, doc }); },
    remove: async (uid, deviceId) => { removed.push(uid + "/" + deviceId); },
  };
  const state = { perm, supported: true };
  const env: PushEnv = {
    supported: () => state.supported,
    permission: () => state.perm,
    requestPermission: async () => { state.perm = "granted"; return state.perm; },
    subscription: async () => sub,
    unsubscribe: async () => {},
  };
  return { writes, removed, backing, env, state };
}

const cafe = (): ShiftEvent => ({
  ...newEvent("2026-11-30"), title: "カフェ", startTime: "09:30", endTime: "17:00",
  reminders: [
    newReminder({ kind: "notice", timing: "before", minutes: 60 }),
    newReminder({ kind: "alarm", timing: "before", minutes: 30 }),
  ],
});

describe("WebPushDelivery", () => {
  it("許可の状態", () => {
    const f = fakes("default");
    let uid: string | null = null;
    const d = new WebPushDelivery(f.backing, f.env, () => uid, new MemoryDefaults(), () => ({ events: [], tasks: [], shared: [] }));
    expect(d.permission()).toBe("signedOut");
    uid = "u1";
    expect(d.permission()).toBe("notAsked");
    f.state.perm = "denied";
    expect(d.permission()).toBe("denied");
    f.state.supported = false;
    expect(d.permission()).toBe("unsupported");
  });

  it("通知の種類だけを、届く時刻と文言にして預ける。同じ内容なら書き直さない", async () => {
    const f = fakes();
    const e = cafe();
    const defaults = new MemoryDefaults();
    const d = new WebPushDelivery(f.backing, f.env, () => "u1", defaults, () => ({ events: [e], tasks: [], shared: [] }), () => new Date(2026, 10, 29));
    await d.refreshOnce();
    expect(f.writes).toHaveLength(1);
    const doc = f.writes[0].doc;
    expect(doc.subscription).toEqual(sub);
    expect(doc.queue.map((q) => [q.title, q.body])).toEqual([["カフェ", "あと1時間で始まります(9:30〜17:00)"]]);
    expect(doc.nextAt).toBe(new Date(2026, 10, 30, 8, 30).getTime());
    await d.refreshOnce();
    expect(f.writes).toHaveLength(1);
    // 端末の id は、同じものを使い続ける
    e.reminders = [];
    await d.refreshOnce();
    expect(f.writes).toHaveLength(2);
    expect(f.writes[1].deviceId).toBe(f.writes[0].deviceId);
    expect(f.writes[1].doc.queue).toEqual([]);
    expect(f.writes[1].doc.nextAt).toBeNull();
  });

  it("許可がないとき・ログインしていないときは預けない", async () => {
    const f = fakes("default");
    const d = new WebPushDelivery(f.backing, f.env, () => "u1", new MemoryDefaults(), () => ({ events: [cafe()], tasks: [], shared: [] }), () => new Date(2026, 10, 29));
    await d.refreshOnce();
    expect(f.writes).toHaveLength(0);
    const g = fakes();
    const signedOut = new WebPushDelivery(g.backing, g.env, () => null, new MemoryDefaults(), () => ({ events: [cafe()], tasks: [], shared: [] }));
    await signedOut.refreshOnce();
    expect(g.writes).toHaveLength(0);
  });

  it("ログアウトの前に、この端末の宛先を消し、次のログインでは書き直す", async () => {
    const f = fakes();
    const d = new WebPushDelivery(f.backing, f.env, () => "u1", new MemoryDefaults(), () => ({ events: [cafe()], tasks: [], shared: [] }), () => new Date(2026, 10, 29));
    await d.refreshOnce();
    await d.unregister();
    expect(f.removed).toEqual([`u1/${f.writes[0].deviceId}`]);
    await d.refreshOnce();
    expect(f.writes).toHaveLength(2);
  });
});
