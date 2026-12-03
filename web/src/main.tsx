import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./core/storeExtensions";
import { Holidays } from "./core/holidays";
import { Store } from "./core/store";
import { loadDefaults, standardDefaults } from "./platform/defaults";
import { AppProvider } from "./state/app";
import "./styles/base.css";
import { App } from "./App";
import { BarFontSize } from "./views/calendar/barFontSize";

/** 起動: 端末の保存を読み込んでから、iOS の ShiftApp と同じ順に入れ物を作る */
async function start() {
  await loadDefaults();
  const defaults = standardDefaults();
  BarFontSize.migrate(defaults);
  const store = new Store(defaults);
  store.seedDefaultLabelsIfNeeded();
  store.migrateTitleWorkplacesIfNeeded();
  const holidays = new Holidays(defaults);
  // 開発中だけ、画面の確認用に入れ物を触れるようにする(本番のビルドには入らない)
  if (import.meta.env.DEV) Object.assign(window, { __shift: { store, defaults } });
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AppProvider env={{ store, holidays, defaults }}>
        <App />
      </AppProvider>
    </StrictMode>,
  );
}

void start();
