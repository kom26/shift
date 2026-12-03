import { createContext, useContext } from "react";
import type { Scheme } from "../theme";

/** カレンダー部品に渡す、まわりの状態(iOS の Environment の calendarBackground・isStamping・isSharedView) */
export interface CalendarEnv {
  /** いま表示しているカレンダーの背景色 */
  background: string;
  /** スタンプ中は予定バーを触れなくして、タップをその下の日付セルに通す */
  isStamping: boolean;
  /** 共有カレンダーを表示している間は true(重複予定の赤表示などを出さない) */
  isSharedView: boolean;
  scheme: Scheme;
}

const Ctx = createContext<CalendarEnv>({ background: "var(--system-background)", isStamping: false, isSharedView: false, scheme: "light" });

export const CalendarEnvProvider = Ctx.Provider;

export function useCalendarEnv(): CalendarEnv {
  return useContext(Ctx);
}
