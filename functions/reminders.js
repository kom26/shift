// 予定の通知(Web Push)の、送る分の決め方。Firestore や Web Push を使わない計算だけ(テストしやすいように分けてある)

/** 時刻からこれ以上たった通知は、遅れて届けても意味がないので送らない(サーバーが止まっていたときなど) */
export const STALE_MS = 30 * 60 * 1000;
/** 「送った印」を残す長さ(同じ通知を、端末が預け直しても二重に送らないように) */
export const SENT_KEEP_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * 端末 1 台ぶん(users/{uid}/pushDevices/{id})から、いま送る通知と、残す通知を決める。
 * queue: [{ id, at, title, body }]、sent: { 通知の id: 送った通知の時刻 }
 */
export function takeDue(doc, now) {
  const sent = { ...(doc.sent ?? {}) };
  const due = [];
  const rest = [];
  for (const q of Array.isArray(doc.queue) ? doc.queue : []) {
    if (!q || typeof q.at !== "number" || typeof q.id !== "string") continue;
    if (q.at > now) {
      rest.push(q);
      continue;
    }
    // 時刻が来た。送ったことがなく、遅れすぎていなければ送る
    if (sent[q.id] !== q.at && q.at > now - STALE_MS) due.push(q);
    sent[q.id] = q.at;
  }
  for (const [id, at] of Object.entries(sent)) {
    if (typeof at !== "number" || at < now - SENT_KEEP_MS) delete sent[id];
  }
  rest.sort((a, b) => a.at - b.at);
  return { due, queue: rest, nextAt: rest.length ? rest[0].at : null, sent };
}

/** 送る中身(端末の Service Worker の push-sw.js が受けて出す) */
export function payload(q) {
  return JSON.stringify({ id: q.id, title: String(q.title ?? ""), body: String(q.body ?? "") });
}
