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
import { syncedPrefKeys } from "./core/syncedPrefs";
import type { Fetched, RemoteDocs } from "./sync/remoteDocs";
import "./styles/base.css";
import { App } from "./App";
import { BarFontSize } from "./views/calendar/barFontSize";
import { registerSW } from "virtual:pwa-register";
import { showDialog } from "./views/common/Dialog";

/** Firebase の設定が無いときの、何もしない入れ物(ログインできないので、呼ばれない) */
const noBacking: RemoteDocs = {
  fetchAll: async (): Promise<Fetched> => ({}),
  set: () => {},
  listen: () => () => {},
  deleteAll: async () => {},
  delete: () => {},
  waitForPendingWrites: async () => true,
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
  const sync = new AccountSync(store, fb ? new FirestoreBacking(fb.db) : noBacking, new SyncStatus(defaults), defaults);
  const auth = new AuthService(fb?.auth ?? null);
  const profile = new ProfileSettings(defaults);
  store.onLocalChange = () => sync.localChanged();
  // 端末の設定(表示・給料など)を変えたら、アカウントにも送る
  defaults.subscribe((k) => { if (syncedPrefKeys.includes(k)) sync.localChanged(); });
  // ログインしている間だけ同期する。ログアウトや別のアカウントへの切り替えでやり直す
  let currentUid: string | null = null;
  auth.subscribe(() => {
    const uid = auth.account?.uid ?? null;
    store.editorName = profile.displayName(auth.account);
    if (uid === currentUid) return;
    currentUid = uid;
    if (uid) void sync.start(uid);
    else sync.stop();
  });
  profile.subscribe(() => (store.editorName = profile.displayName(auth.account)));
  // アプリに戻ってきたとき、最初の取り込みが済んでいなければやり直す
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sync.retryIfNeeded();
  });
  const holidays = new Holidays(defaults);
  // 開発中だけ、画面の確認用に入れ物を触れるようにする(本番のビルドには入らない)
  if (import.meta.env.DEV) Object.assign(window, { __shift: { store, defaults } });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AppProvider env={{ store, holidays, defaults, auth, sync, profile }}>
        <App />
      </AppProvider>
    </StrictMode>,
  );
}

void start();

// 画面をオフラインでも開けるようにする。新しい版が届いたら、読み込み直すか聞く
const updateSW = registerSW({
  onNeedRefresh() {
    void showDialog({
      title: "新しいバージョンがあります",
      message: "読み込み直すと、新しいバージョンになります。",
      buttons: [{ label: "あとで", role: "cancel" }, { label: "読み込み直す", bold: true }],
    }).then((i) => { if (i === 1) void updateSW(true); });
  },
});
