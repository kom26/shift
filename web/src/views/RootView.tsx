import { ChevronLeft, ChevronRight, ListFilter, Menu, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LayoutMath } from "../core/layoutMath";
import { Rules } from "../core/rules";
import type { ShiftEvent } from "../core/shiftEvent";
import { haptic } from "../platform/haptics";
import { useApp, useObserve, usePref, useStore } from "../state/app";
import { DragLayer, drag } from "../state/drag";
import { useScheme } from "./appearance";
import { backgroundColor, personalBackgroundKey } from "./calendarBackground";
import { CalendarEnvProvider } from "./calendar/calendarEnv";
import { Divider, MonthView, type CalendarPageProps } from "./calendar/MonthView";
import { WeekView } from "./calendar/WeekView";
import { useSize } from "./common/hooks";
import { TwoWayPicker } from "./common/TwoWayPicker";
import { PagerView, type PagerCommand } from "./PagerView";

export type CalendarMode = "week" | "month";

/** アプリの外枠(RootView.swift)。ヘッダー・カレンダー・未配置エリアと、各画面の出入り口 */
export function RootView() {
  const store = useStore();
  const { holidays } = useApp();
  useObserve(holidays);
  const scheme = useScheme();
  const [mode, setMode] = usePref<CalendarMode>("mode", "month");
  const [startMonday] = usePref("startMonday", false);
  const [calendarBackgroundKey] = usePref(personalBackgroundKey, "");
  const [summaryOn, setSummaryOn] = usePref("summaryOn", false);
  const [unplacedCollapsed] = usePref("unplacedCollapsed", false);
  const [eventSecondTapEdits] = usePref("eventSecondTapEdits", false);

  const [anchor, setAnchor] = useState(Rules.today());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const selectTodayAfterMove = useRef(false);
  const [pagerCommand, setPagerCommand] = useState<PagerCommand | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const calendarBackground = backgroundColor(calendarBackgroundKey, scheme);

  useEffect(() => {
    void holidays.load(Rules.ymd(anchor).year);
  }, [holidays, anchor]);

  // 「今日」ボタンで動いたときだけ、今日を選んだ状態にする
  const moveAnchor = (next: string) => {
    setAnchor(next);
    setSelectedDate(selectTodayAfterMove.current ? Rules.today() : null);
    selectTodayAfterMove.current = false;
  };

  const changeMode = (next: CalendarMode) => {
    // 日付を選んだまま週表示にしたら、その日を含む週を出す
    if (next === "week" && selectedDate) setAnchor(selectedDate);
    setSelectedDate(null);
    setMode(next);
  };

  const goToday = () => {
    const today = Rules.today();
    if (anchor === today) setSelectedDate(today);
    else {
      selectTodayAfterMove.current = true;
      moveAnchor(today);
    }
  };

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 2200);
  };
  void showToast;

  const title = (() => {
    if (mode === "month") {
      const p = Rules.ymd(anchor);
      return `${p.year}年${p.month}月`;
    }
    const s = Rules.weekStart(anchor, startMonday);
    const sp = Rules.ymd(s), ep = Rules.ymd(Rules.addDays(s, 6));
    return sp.month === ep.month ? `${sp.year}年${sp.month}月${sp.day}〜${ep.day}日` : `${sp.month}月${sp.day}日〜${ep.month}月${ep.day}日`;
  })();

  /** 日付セルのタップ: 選択。選択中の日をもう一度タップで一覧 */
  const tapDay = (date: string) => {
    if (selectedDate === date) {
      // 段階 1 の続きで、その日の予定一覧(DaySheet)を開く
    } else {
      setSelectedDate(date);
      haptic("selection");
    }
  };

  /** 予定バーのタップ: 最初のタップは、バーに触れていても日付セルの選択 */
  const tapEvent = (_event: ShiftEvent, date: string) => {
    if (selectedDate !== date) return tapDay(date);
    if (eventSecondTapEdits) {
      // 予定の編集を開く(EventEditor を移したらつなぐ)
    } else tapDay(date);
  };

  const pageProps = (k: number): CalendarPageProps => ({
    anchor: mode === "month" ? Rules.addMonths(anchor, k) : Rules.addDays(anchor, 7 * k),
    startMonday, summaryOn, selectedDate,
    onSelectDay: tapDay, onSelectEvent: () => {}, onTapEvent: tapEvent,
    onDropEvent: (id, date) => {
      const ev = store.events.find((e) => e.id === id);
      if (!ev) return;
      if (!ev.placed) {
        store.place(id, date);
        haptic("medium");
      } else if (ev.startDate !== date) {
        drag.setPending(id, date);
      }
    },
    onSelectPayday: () => {}, onLongPressDay: () => {},
  });

  const page = (k: number) => (mode === "month" ? <MonthView {...pageProps(k)} /> : <WeekView {...pageProps(k)} />);

  const [bodyRef, bodySize] = useSize<HTMLDivElement>();

  return (
    <CalendarEnvProvider value={{ background: calendarBackground, isStamping: false, isSharedView: false, scheme }}>
      <div className="app-root" style={{ background: calendarBackground, paddingTop: "var(--safe-top)", paddingLeft: "var(--safe-left)", paddingRight: "var(--safe-right)" }}>
        <header style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <IconButton label="メニュー" onClick={() => {}}><Menu size={22} /></IconButton>
            <span style={{ flex: 1 }} />
            <IconButton label="前へ" onClick={() => setPagerCommand({ direction: -1, id: Date.now() })}><ChevronLeft size={20} color="var(--accent)" /></IconButton>
            <span style={{ fontSize: 17, fontWeight: 700, whiteSpace: "nowrap" }}>{title}</span>
            <IconButton label="次へ" onClick={() => setPagerCommand({ direction: 1, id: Date.now() })}><ChevronRight size={20} color="var(--accent)" /></IconButton>
            <span style={{ flex: 1 }} />
            <button type="button" aria-label="予定追加" style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--accent)", color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Plus size={20} strokeWidth={3} />
            </button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <TwoWayPicker title="表示" selection={mode} onChange={changeMode} first={["週", "week"]} second={["月", "month"]} width={110} />
            <button type="button" onClick={goToday} style={{ fontSize: 15, padding: "0 6px", minHeight: 36, color: "var(--accent)" }}>今日</button>
            <span style={{ flex: 1 }} />
            <button
              type="button"
              onClick={() => setSummaryOn(!summaryOn)}
              style={{ fontSize: 12, fontWeight: 500, padding: "4px 8px", borderRadius: 999, background: summaryOn ? "var(--accent-soft)" : "transparent", border: `1px solid ${summaryOn ? "var(--accent)" : "rgb(from var(--secondary-label) r g b / 0.4)"}`, color: summaryOn ? "var(--accent)" : "var(--accent)" }}
            >
              週計
            </button>
            <IconButton label="職場フィルタ" onClick={() => {}}>
              <span style={{ width: 22, height: 22, borderRadius: "50%", border: "1.6px solid var(--label)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <ListFilter size={13} />
              </span>
            </IconButton>
          </div>
        </header>
        <Divider />
        <div ref={bodyRef} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ height: unplacedCollapsed ? "auto" : LayoutMath.monthCalendarHeight(bodySize.height, 5), flex: unplacedCollapsed ? 1 : "none" }}>
            <PagerView
              prev={page(-1)} current={page(0)} next={page(1)}
              command={pagerCommand} onCommandDone={() => setPagerCommand(null)}
              onCommit={(dir) => moveAnchor(mode === "month" ? Rules.addMonths(anchor, dir) : Rules.addDays(anchor, 7 * dir))}
            />
          </div>
          {/* 未配置エリア(UnplacedArea)は、段階 3 の Task で移す。iOS と同じく、カレンダーの下の残りの高さに出す */}
          <div style={{ flex: 1, paddingBottom: "var(--safe-bottom)" }} />
        </div>
        {toast && (
          <div style={{ position: "fixed", top: "calc(var(--safe-top) + 60px)", left: "50%", transform: "translateX(-50%)", background: "rgb(0 0 0 / 0.8)", color: "#fff", fontSize: 13, fontWeight: 600, padding: "8px 14px", borderRadius: 999, pointerEvents: "none", whiteSpace: "pre-line", textAlign: "center" }}>
            {toast}
          </div>
        )}
        <DragLayer />
      </div>
    </CalendarEnvProvider>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} style={{ minWidth: 36, minHeight: 36, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--label)" }}>
      {children}
    </button>
  );
}
