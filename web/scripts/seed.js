// 画面の確認用の予定(scripts/shot.mjs の操作JS として使う)
(() => {
  const { store, defaults } = window.__shift;
  defaults.set("tutorialDone", true);
  if (store.events.length) return;
  store.addWorkplaceNamed("カフェ", "#8dbff2");
  store.addWorkplaceNamed("居酒屋", "#f2bf8d");
  const [cafe, izakaya] = store.workplaces;
  store.updateWorkplaceDetails({ ...cafe, hourlyWage: 1100, transport: 200, paydayDay: 25 });
  const ev = (id, d, title, st, et, w, extra = {}) => store.save({ id, title, memo: "", color: w ? w.color : "#f28dae", startDate: d, endDate: d, placed: true, allDay: !st, ...(st ? { startTime: st, endTime: et } : {}), ...(w ? { workplaceId: w.id } : {}), ...extra });
  ev("a1", "2026-12-01", "カフェ", "09:00", "15:00", cafe);
  ev("a2", "2026-12-03", "カフェ", "10:00", "18:00", cafe);
  ev("a3", "2026-12-03", "居酒屋", "18:00", "23:00", izakaya);
  ev("a4", "2026-12-04", "居酒屋", "22:00", "06:00", izakaya, { endDate: "2026-12-05" });
  ev("a5", "2026-12-08", "旅行", null, null, null, { endDate: "2026-12-10" });
  ev("a6", "2026-12-12", "カフェ", "09:00", "17:00", cafe, { barShowsTitle: true });
  ev("a7", "2026-12-15", "歯医者", "15:00", "16:00", null);
  ev("a8", "2026-12-17", "カフェ", "09:00", "15:00", cafe);
  ev("a9", "2026-12-17", "居酒屋", "17:00", "23:00", izakaya);
  ev("b1", "2026-12-17", "飲み会", "19:00", "22:00", null);
  ev("b2", "2026-12-17", "勉強", null, null, null);
  ev("b3", "2026-12-17", "買い物", "12:00", "13:00", null);
  store.saveTask({ id: "t1", title: "レポート", color: "#f28d8d", startDate: "2026-12-14", dueDate: "2026-12-18", done: false, memo: "", linkDots: true });
  store.saveTask({ id: "t2", title: "申込", color: "#8df29d", dueDate: "2026-12-22", dueTime: "17:00", done: false, memo: "" });
  store.saveAnniversary({ id: "n1", name: "母の誕生日", kind: "birthday", month: 12, day: 20, monthly: false, icon: "cake", color: "#f28d8d", memo: "" });
})();
