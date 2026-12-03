import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { Holidays } from "../core/holidays";
import type { Observable } from "../core/observable";
import type { Store } from "../core/store";
import type { Defaults } from "../platform/defaults";
import type { AccountSync } from "../sync/accountSync";
import type { AuthService } from "../sync/authService";
import type { CalendarService } from "../sync/calendarService";
import type { SharedPublisher } from "../sync/sharedPublisher";
import type { SharedViewState } from "../sync/sharedViewState";
import type { ProfileSettings } from "../sync/profileSettings";

/** アプリ全体で使うもの(iOS の @Environment に入れていたもの) */
export interface AppEnv {
  store: Store;
  holidays: Holidays;
  defaults: Defaults;
  auth: AuthService;
  sync: AccountSync;
  profile: ProfileSettings;
  calendars: CalendarService;
  sharedView: SharedViewState;
  publisher: SharedPublisher;
}

const AppContext = createContext<AppEnv | null>(null);

export function AppProvider({ env, children }: { env: AppEnv; children: ReactNode }) {
  return <AppContext.Provider value={env}>{children}</AppContext.Provider>;
}

export function useApp(): AppEnv {
  const env = useContext(AppContext);
  if (!env) throw new Error("AppProvider の外では使えません");
  return env;
}

/** @Observable の代わり。変わったら、この画面を描き直す */
export function useObserve<T extends Observable>(obj: T): T {
  useSyncExternalStore(obj.subscribe, () => obj.version);
  return obj;
}

/** 表示に使う Store(共有カレンダーを開いている間は、その表示用の Store)。iOS の @Environment(Store.self) */
const DisplayStoreContext = createContext<Store | null>(null);

export function DisplayStoreProvider({ store, children }: { store: Store; children: ReactNode }) {
  return <DisplayStoreContext.Provider value={store}>{children}</DisplayStoreContext.Provider>;
}

/** カレンダー部品が読む Store。DisplayStoreProvider があればそれ、なければ自分の Store */
export function useStore(): Store {
  const display = useContext(DisplayStoreContext);
  const { store } = useApp();
  return useObserve(display ?? store);
}

/** 本物の(自分の)Store。編集画面など、表示用ではない Store が要るとき */
export function useOwnStore(): Store {
  return useObserve(useApp().store);
}

/** @AppStorage の代わり。値が無いときは初期値 */
export function usePref<T>(key: string, initial: T): [T, (v: T) => void] {
  const { defaults } = useApp();
  const subscribe = useCallback((fn: () => void) => defaults.subscribe((k) => { if (k === key) fn(); }), [defaults, key]);
  const value = useSyncExternalStore(subscribe, () => defaults.get<T>(key));
  const set = useCallback((v: T) => defaults.set(key, v), [defaults, key]);
  return [value === undefined ? initial : value, set];
}
