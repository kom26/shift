/*
 * 予定・開始締切の通知(Web Push)を受けて出す。Service Worker(Workbox が作るもの)に読み込ませる。
 * 中身は、サーバー(Functions の sendDueReminders)が送る { id, title, body }
 */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "シフトパレット", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "シフトパレット";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      // 同じ通知が二重に届いても、1 つにまとめる
      tag: data.id ? "reminder-" + data.id : undefined,
      icon: "/icons/icon-192.png",
      lang: "ja",
      data: { url: "/" },
    }),
  );
});

/** 通知をタップしたら、開いているアプリを前に出す(開いていなければ開く) */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) return c.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
