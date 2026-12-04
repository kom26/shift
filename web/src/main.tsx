import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./core/storeExtensions";
import { Holidays } from "./core/holidays";
import { Store } from "./core/store";
import { loadDefaults, standardDefaults } from "./platform/defaults";
import { AppProvider } from "./state/app";
import { AccountSync, SyncStatus } from "./sync/accountSync";
import { AuthService } from "./sync/authService";
import { firebase } from "./sync/firebase";
import { FirestoreBacking } from "./sync/firestoreBacking";
import { ProfileSettings } from "./sync/profileSettings";
import { CalendarService, type CalendarBacking } from "./sync/calendarService";
import { FirestoreCalendars, FirestoreSharedAnniversaries, FirestoreSharedEvents } from "./sync/firestoreCalendars";
import type { SharedEventsBacking } from "./sync/sharedEvent";
import { SharedPublisher } from "./sync/sharedPublisher";
import { SharedViewState } from "./sync/sharedViewState";
import { AttachmentCloud, Cloud, setAttachmentCloud } from "./sync/attachmentCloud";
import { StorageBacking } from "./sync/storageBacking";
import { AttachmentSession } from "./platform/attachments";
import { syncedPrefKeys } from "./core/syncedPrefs";
import type { Fetched, RemoteDocs } from "./sync/remoteDocs";
import "./styles/base.css";
import { App } from "./App";
import { BarFontSize } from "./views/calendar/barFontSize";
import { registerSW } from "virtual:pwa-register";
import { UpdateChecker } from "./sync/updateChecker";
import { UpdateNoticeOverlay } from "./views/UpdateNoticeOverlay";
import { ReminderService, setReminderDelivery } from "./sync/reminderService";
import { SharedReminders } from "./sync/sharedReminders";
import { browserPushEnv, WebPushDelivery } from "./sync/webPushDelivery";
import { FirestorePushDevices } from "./sync/firestorePushDevices";

/**
 * Web Push の公開鍵(VAPID)。秘密鍵は Functions のシークレット VAPID_PRIVATE_KEY に置く。
 * 鍵を作り直したときは、.env.local の VITE_VAPID_PUBLIC_KEY で差し替えられる
 */
const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)
  ?? "BNWcJ_4qCruVvNrVMFPGULlmmE5GOn-exde5J5MkaT1qD3UD6MZv7ZvM1Mt7SIQIH6MDfpGM02F2OZKifSdGaoI";

/** 更新のお知らせ(起動したときと、アプリに戻ったときに確かめる) */
const updater = new UpdateChecker();

/** Firebase の設定が無いときの、何もしない入れ物(ログインできないので、呼ばれない) */
const noBacking: RemoteDocs = {
  fetchAll: async (): Promise<Fetched> => ({}),
  set: () => {},
  listen: () => () => {},
  deleteAll: async () => {},
  delete: () => {},
  waitForPendingWrites: async () => true,
};

/** Firebase の設定が無いときの共有カレンダー(ログインできないので、呼ばれても失敗するだけ) */
const unavailable = () => Promise.reject(new Error("unavailable"));
const noCalendars: CalendarBacking = {
  create: unavailable, joined: unavailable, preview: unavailable, join: unavailable, currentInvite: unavailable, leave: unavailable,
  reissueInvite: unavailable, deleteCalendar: unavailable, members: unavailable, setStatus: unavailable, removeMember: unavailable,
  listenMyStatus: () => () => {}, updateMine: unavailable, updateCalendar: unavailable,
};
const noSharedEvents: SharedEventsBacking = {
  fetch: unavailable, listen: () => () => {}, set: unavailable, delete: unavailable, mineIds: unavailable,
};

/** 起動: 端末の保存を読み込んでから、iOS の ShiftApp と同じ順に入れ物を作る */
async function start() {
  await loadDefaults();
  const defaults = standardDefaults();
  BarFontSize.migrate(defaults);
  const store = new Store(defaults);
  store.seedDefaultLabelsIfNeeded();
  store.migrateTitleWorkplacesIfNeeded();
  const fb = firebase();
  // 開発中だけ: ?mock で、Firebase なしの共有カレンダーの見本を使う(本番のビルドには入らない)
  const mock = import.meta.env.DEV && new URLSearchParams(location.search).has("mock") ? (await import("./dev/mockShared")).makeMock() : null;
  const sync = new AccountSync(store, fb ? new FirestoreBacking(fb.db) : noBacking, new SyncStatus(defaults), defaults);
  const auth = new AuthService(fb?.auth ?? null);
  const profile = new ProfileSettings(defaults);
  const calendars = new CalendarService(mock?.calendars ?? (fb ? new FirestoreCalendars(fb.db) : noCalendars), defaults);
  const eventsBacking = mock?.events ?? (fb ? new FirestoreSharedEvents(fb.db) : noSharedEvents);
  const publisher = new SharedPublisher(eventsBacking, store, () => calendars.calendars, () => calendars.myUid);
  const sharedView = new SharedViewState(eventsBacking, calendars, defaults);
  if (mock) sharedView.anniversaryBacking = mock.anniversaries;
  else if (fb) sharedView.anniversaryBacking = new FirestoreSharedAnniversaries(fb.db);
  sharedView.attach(store);
  // 付けた画像のクラウドの置き場(ログインしている間だけ送受信する)
  if (fb) setAttachmentCloud(new AttachmentCloud(new StorageBacking(fb.app), () => fb.auth.currentUser?.uid ?? null, defaults));
  AttachmentSession.remove = Cloud.remove;
  sharedView.imageCopier = { duplicate: Cloud.duplicate, remove: Cloud.remove };
  calendars.onChange = () => {
    publisher.schedule();
    sharedView.syncOverlay();
  };
  calendars.onInfoChange = (c) => sharedView.calendarInfoChanged(c);
  // 予定に付けた通知(Web Push)。届ける時刻と文言をアカウントに預け、サーバーが時刻に送る
  if (fb) {
    const delivery = new WebPushDelivery(new FirestorePushDevices(fb.db), browserPushEnv(vapidPublicKey), () => fb.auth.currentUser?.uid ?? null, defaults,
      () => ({ events: store.events, tasks: store.tasks, shared: Object.values(SharedReminders.all(defaults)) }));
    setReminderDelivery(delivery);
    auth.beforeSignOut = () => delivery.unregister();
  }
  // 共有カレンダーの予定を読んだら、通知の予定の写しを新しくする(時間が変わっていれば入れ直す)
  sharedView.onEventsArrived = (cid, list) => { if (SharedReminders.sync(cid, list, defaults)) ReminderService.refresh(); };
  sync.onApplied = () => ReminderService.refresh();
  store.onLocalChange = () => {
    sync.localChanged();
    publisher.schedule();
    ReminderService.refresh();
  };
  // 端末の設定(表示・給料など)を変えたら、アカウントにも送る
  defaults.subscribe((k) => { if (syncedPrefKeys.includes(k)) sync.localChanged(); });
  // ログインしている間だけ同期する。ログアウトや別のアカウントへの切り替えでやり直す
  let currentUid: string | null = null;
  auth.subscribe(() => {
    const uid = auth.account?.uid ?? null;
    store.editorName = profile.displayName(auth.account);
    if (uid === currentUid) return;
    currentUid = uid;
    if (uid) {
      ReminderService.refresh();
      void Promise.all([calendars.start(uid), sync.start(uid)]).then(() => {
        // 付けた画像の片づけ(使われていない古い画像を消し、送れていない画像を送る)
        if (currentUid !== uid) return;
        const used = [...store.events, ...store.favorites].map((e) => e.imageId).concat(store.tasks.map((t) => t.imageId));
        return Cloud.sweep(new Set(used.filter((x): x is string => !!x)));
      });
    } else {
      sync.stop();
      sharedView.close();
      calendars.stop();
    }
  });
  profile.subscribe(() => (store.editorName = profile.displayName(auth.account)));
  if (mock) {
    mock.signIn(auth);
    // 開発中の見本では、通知を受け取れることにする(画面の確認用。実際には届かない)
    setReminderDelivery({ permission: () => "allowed", request: async () => true, refresh: () => {} });
  }
  // アプリに戻ってきたとき、最初の取り込みが済んでいなければやり直す
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    sync.retryIfNeeded();
    void updater.check();
    // 予定の通知を入れ直す(過ぎたものを外し、先の分を繰り上げる)
    ReminderService.refresh();
    // 共有の予定に付けた画像で、送れていなかったものを送り直す
    void Cloud.retryPending();
    // 承認や参加者の変更など、閉じている間に変わった参加の状態を取り直す
    void calendars.refresh();
    publisher.schedule();
    if (sharedView.isOpen) void sharedView.refresh();
  });
  const holidays = new Holidays(defaults);
  // 開発中だけ、画面の確認用に入れ物を触れるようにする(本番のビルドには入らない)
  if (import.meta.env.DEV) Object.assign(window, { __shift: { store, defaults, calendars, sharedView, updater } });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AppProvider env={{ store, holidays, defaults, auth, sync, profile, calendars, sharedView, publisher }}>
        <App />
        <UpdateNoticeOverlay checker={updater} />
      </AppProvider>
    </StrictMode>,
  );
}

void start();

// 画面をオフラインでも開けるようにする。新しい版が届いたら、更新のお知らせを出す
const updateSW = registerSW({
  onNeedRefresh() {
    updater.newVersionReady(() => void updateSW(true));
  },
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    // 開いたままでも新しい版に気づけるよう、1 時間ごとと、アプリに戻ったときに確かめる
    window.setInterval(() => void registration.update(), 60 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void registration.update(); });
  },
});
void updater.check();
