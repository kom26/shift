import assert from "node:assert/strict";
import { test } from "node:test";
import { STALE_MS, payload, takeDue } from "./reminders.js";

const now = Date.UTC(2026, 11, 4, 0, 0);
const item = (id, at) => ({ id, at, title: "カフェ", body: "あと1時間で始まります(9:30〜17:00)" });

test("時刻の来た通知を送り、先の通知は残す", () => {
  const r = takeDue({ queue: [item("b", now + 60_000), item("a", now - 1000)] }, now);
  assert.deepEqual(r.due.map((q) => q.id), ["a"]);
  assert.deepEqual(r.queue.map((q) => q.id), ["b"]);
  assert.equal(r.nextAt, now + 60_000);
  assert.equal(r.sent.a, now - 1000);
});

test("送った通知を端末が預け直しても、二重に送らない", () => {
  const first = takeDue({ queue: [item("a", now)] }, now);
  const again = takeDue({ queue: [item("a", now)], sent: first.sent }, now + 60_000);
  assert.deepEqual(again.due, []);
  // 時刻を変えて預け直したもの(予定を動かした)は、また送る
  const moved = takeDue({ queue: [item("a", now + 30_000)], sent: first.sent }, now + 60_000);
  assert.deepEqual(moved.due.map((q) => q.id), ["a"]);
});

test("遅れすぎた通知は送らない。古い印は消す", () => {
  const r = takeDue({ queue: [item("old", now - STALE_MS - 1)], sent: { gone: now - 3 * 86_400_000 } }, now);
  assert.deepEqual(r.due, []);
  assert.equal(r.nextAt, null);
  assert.equal(r.sent.gone, undefined);
});

test("中身", () => {
  assert.deepEqual(JSON.parse(payload(item("a", now))), { id: "a", title: "カフェ", body: "あと1時間で始まります(9:30〜17:00)" });
});
