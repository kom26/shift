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
import { Sheet, type Detent } from "./common/Sheet";
import { EventEditor } from "./editor/EventEditor";
import { AddMenu } from "./AddMenu";
import { Drawer, DrawerDivider, DrawerRow, drawerIcons } from "./Drawer";
import { SettingsSheet } from "./sidebar/SettingsView";
import { AccountSection } from "./sidebar/AccountSection";
import { RestoringOverlay } from "./RestoringOverlay";
import { FirstTutorialView } from "./tutorial/FirstTutorialView";
import { FirstTutorial } from "./tutorial/firstTutorial";
import { WorkplaceManageSheet } from "./sidebar/WorkplaceManageView";
import { FilterSheet } from "./sidebar/FilterSheet";
import { PaydaySheet } from "./sidebar/PaydaySheet";
import { UnplacedArea } from "./sidebar/UnplacedArea";
import { newEvent, newUnplacedEvent } from "../core/shiftEvent";
import { DaySheet } from "./sidebar/DaySheet";
import { DropChoiceMenu, type DropChoice } from "./DropChoiceMenu";
import { barShowsTime } from "../core/shiftEvent";

export type CalendarMode = "week" | "month";

/** アプリの外枠(RootView.swift)。ヘッダー・カレンダー・未配置エリアと、各画面の出入り口 */
export function RootView() {
  const store = useStore();
  const { holidays, auth, sync, defaults } = useApp();
  useObserve(holidays);
  useObserve(auth);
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
  /** その日の予定一覧。日が変わっても、同じシートのまま中身だけ差し替える */
  const [dayTarget, setDayTarget] = useState<string | null>(null);
  /** 予定一覧の高さ。開くときは半分(出しきれない日は、一覧の側で全画面に広げる)。日を移っても、そのまま */
  const [dayDetent, setDayDetent] = useState<Detent>("medium");
  /** 開いている予定の編集 */
  const [editing, setEditing] = useState<{ event: ShiftEvent; isNew: boolean; favorite?: boolean } | null>(null);
  const [showDrawer, setShowDrawer] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showWorkplaces, setShowWorkplaces] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [paydayTarget, setPaydayTarget] = useState<string | null>(null);
  /** スタンプモード中のよく使う予定の ID */
  const [stampId, setStampIdState] = useState<string | null>(null);
  /** 日付なし予定の作成を始めたときの未配置の数。保存で増えたら未配置ページを開く */
  const unplacedCountOnCreate = useRef<number | null>(null);
  const [revealToken, setRevealToken] = useState(0);
  // スタンプで置いた予定が、絞り込みで隠れて消えたように見えないよう、スタンプを始めるときは全部表示にする
  const setStampId = (id: string | null) => {
    if (id !== null) store.clearFilters();
    setStampIdState(id);
  };
  const stampFavorite = stampId ? store.favorite(stampId) : undefined;
  /** 右上の ⊕ を押して開くメニュー(開いている間、ボタンは ⊗) */
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  /** 予定をドラッグして日付で離したときの「移動 / コピー」の選択 */
  const [dropChoice, setDropChoice] = useState<DropChoice | null>(null);

  const calendarBackground = backgroundColor(calendarBackgroundKey, scheme);
  const [tutorialDone, setTutorialDone] = usePref(FirstTutorial.doneKey, false);
  const [showTutorial, setShowTutorial] = useState(false);

  /** 紹介を出す(まだ「使い始める」を押していなければ、開くたびに)。アカウントのデータを読み込み中の人には出さない */
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (sync.status.restoring || sync.status.choice) return;
      // 招待のリンクで開いたときの判断は、段階 2 で招待を移したときに足す
      if (FirstTutorial.shouldShow(defaults, false)) setShowTutorial(true);
    }, 1000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  void tutorialDone;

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
    // 週表示にしたら、その日の予定一覧は閉じる
    if (next === "week") closeDaySheet();
    setMode(next);
  };

  /** ドロワーを閉じる。開く画面があれば、閉じ終わってから開く */
  const closeDrawer = (then?: () => void) => {
    setShowDrawer(false);
    if (then) window.setTimeout(then, 250);
  };

  /** 予定一覧(半分の高さ)を開いたまま、後ろの上のボタンを押したとき。予定一覧を閉じてから開く */
  const closingDaySheet = (open: () => void) => {
    if (dayTarget === null) return open();
    closeDaySheet();
    window.setTimeout(open, 350);
  };

  const closeDaySheet = () => {
    setDayTarget(null);
    setDayDetent("medium");
  };

  /**
   * 予定一覧で、隣の日へ(左右のスワイプ)。一覧はそのまま中身を差し替え、カレンダーの選択もその日に移す。
   * 見ている月(週表示では週)の外に出たら、カレンダーもその月(週)へ動かす
   */
  const stepDay = (delta: number) => {
    if (!dayTarget) return;
    const d = Rules.addDays(dayTarget, delta);
    setDayTarget(d);
    const outside = mode === "month"
      ? d.slice(0, 7) !== anchor.slice(0, 7)
      : Rules.weekStart(d, startMonday) !== Rules.weekStart(anchor, startMonday);
    if (!outside) {
      setSelectedDate(d);
      return;
    }
    selectTodayAfterMove.current = false;
    setAnchor(d);
    setSelectedDate(d);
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

  /** 日付セルのタップ: スタンプ中は配置、そうでなければ選択。選択中の日をもう一度タップで一覧 */
  const tapDay = (date: string) => {
    if (stampId !== null) {
      // スタンプモード: 日付のタップで配置、同じ日にもう一度タップで削除
      const r = store.stampToggle(stampId, date);
      if (r) haptic(r === "placed" ? "medium" : "light");
      else setStampIdState(null);
    } else if (dayTarget !== null) {
      // 予定一覧を開いたまま別の日を選んだら、一覧もその日の中身に差し替える
      setSelectedDate(date);
      setDayTarget(date);
      haptic("selection");
    } else if (selectedDate === date) {
      setDayTarget(date);
    } else {
      setSelectedDate(date);
      haptic("selection");
    }
  };

  /**
   * 予定バーのタップ: 最初のタップは、バーに触れていても日付セルの選択。
   * その日が選択済みなら、設定に合わせて予定一覧(初期設定)か、予定の編集を開く。
   * その日の予定一覧を開いているときは、一覧の上に予定の編集を開く
   */
  const tapEvent = (event: ShiftEvent, date: string) => {
    if (stampId !== null || selectedDate !== date) return tapDay(date);
    if (dayTarget === date) edit(event);
    else if (eventSecondTapEdits) edit(event);
    else tapDay(date);
  };

  /** 日付セルの長押し: その日の予定を追加(スタンプ中は何もしない) */
  const longPressDay = (date: string) => {
    if (stampId === null) createEvent(date);
  };

  const createEvent = (date: string) => {
    setSelectedDate(date);
    setEditing({ event: newEvent(date), isNew: true });
  };

  /** 右上の ⊕ の「予定追加」。日付を選んでいればその日、なければ日付なし(未配置)の予定 */
  const addFromHeader = () => {
    if (selectedDate) createEvent(selectedDate);
    else {
      unplacedCountOnCreate.current = store.unplacedEvents.length;
      setEditing({ event: newUnplacedEvent(), isNew: true });
    }
  };

  const edit = (event: ShiftEvent) => {
    // 開始・締切の印は、その項目の編集を開く(TaskEditor を移したらつなぐ)
    if (event.id.startsWith("task:")) return;
    if (store.isOverlay(event.id)) return;
    setEditing({ event, isNew: false });
  };

  const pageProps = (k: number): CalendarPageProps => ({
    anchor: mode === "month" ? Rules.addMonths(anchor, k) : Rules.addDays(anchor, 7 * k),
    startMonday, summaryOn, selectedDate,
    onSelectDay: tapDay, onSelectEvent: edit, onTapEvent: tapEvent,
    onDropEvent: dropEvent,
    onSelectPayday: setPaydayTarget, onLongPressDay: longPressDay,
  });

  /** 予定をドラッグして日付で離した。移動するか、コピーするかを選んでもらう(よく使う予定は、いつもコピーして置く) */
  function dropEvent(id: string, date: string) {
    // 開始・締切のタグ: 離した日に、その側だけを動かす(選択は出さない)
    if (id.startsWith("task:")) {
      const parts = id.split(":");
      if (parts.length !== 3 || !store.task(parts[1])) return;
      store.moveTask(parts[1], parts[2] === "start", date);
      haptic("medium");
      return;
    }
    if (store.isOverlay(id)) return;
    if (id.startsWith("fav:")) {
      store.stampCopy(id.slice(4), date);
      haptic("medium");
      return;
    }
    const event = store.events.find((e) => e.id === id);
    if (!event) return;
    // 未配置からは、選択を出さず、すぐ置く
    if (!event.placed) {
      store.place(id, date);
      haptic("medium");
      return;
    }
    // 元と同じ日に離したときは、何も出さずに取り消す
    if (event.startDate === date) return;
    setDropChoice({ eventId: id, date, rect: drag.dropRect });
    drag.setPending(id, date);
  }

  const applyDrop = (copy: boolean) => {
    const c = dropChoice;
    if (!c) return;
    setDropChoice(null);
    // 選んだ時点で、薄い表示をすぐ解く
    drag.setPending(null, null);
    haptic("medium");
    if (copy) store.copy(c.eventId, [c.date]);
    else store.place(c.eventId, c.date);
  };
  void barShowsTime;

  const page = (k: number) => (mode === "month" ? <MonthView {...pageProps(k)} /> : <WeekView {...pageProps(k)} />);

  const [bodyRef, bodySize] = useSize<HTMLDivElement>();

  return (
    <CalendarEnvProvider value={{ background: calendarBackground, isStamping: stampId !== null, isSharedView: false, scheme }}>
      <div className="app-root" style={{ background: calendarBackground, paddingTop: "var(--safe-top)", paddingLeft: "var(--safe-left)", paddingRight: "var(--safe-right)" }}>
        <header style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          {stampFavorite ? (
            // スタンプモード中、ヘッダー1行目(メニュー・年月・予定追加)の代わりに出す帯
            <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 36, padding: "0 12px", borderRadius: 10, background: "var(--accent)", color: "var(--on-accent)" }}>
              <span style={{ flex: 1, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                「{stampFavorite.title}{Rules.timeLabel(stampFavorite) ? " " + Rules.timeLabel(stampFavorite) : ""}」を置く日をタップ
              </span>
              <button type="button" onClick={() => setStampId(null)} style={{ fontSize: 12, fontWeight: 700, padding: "3px 12px", borderRadius: 999, background: "rgb(255 255 255 / 0.25)", color: "inherit" }}>完了</button>
            </div>
          ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <IconButton label="メニュー" onClick={() => { closeDaySheet(); setShowDrawer(true); }}><Menu size={22} /></IconButton>
            <span style={{ flex: 1 }} />
            <IconButton label="前へ" onClick={() => setPagerCommand({ direction: -1, id: Date.now() })}><ChevronLeft size={20} color="var(--accent)" /></IconButton>
            <span style={{ fontSize: 17, fontWeight: 700, whiteSpace: "nowrap" }}>{title}</span>
            <IconButton label="次へ" onClick={() => setPagerCommand({ direction: 1, id: Date.now() })}><ChevronRight size={20} color="var(--accent)" /></IconButton>
            <span style={{ flex: 1 }} />
            <button type="button" aria-label={addMenuOpen ? "閉じる" : "予定追加"} onClick={() => setAddMenuOpen(!addMenuOpen)}
              style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--accent)", color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Plus size={20} strokeWidth={3} style={{ transform: `rotate(${addMenuOpen ? 45 : 0}deg)`, transition: "transform 200ms" }} />
            </button>
          </div>
          )}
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
            <IconButton label="職場フィルタ" onClick={() => closingDaySheet(() => setShowFilter(true))}>
              <span style={{ width: 22, height: 22, borderRadius: "50%", border: `1.6px solid ${store.isFiltering ? "var(--accent)" : "var(--label)"}`, background: store.isFiltering ? "var(--accent)" : "transparent", color: store.isFiltering ? "var(--on-accent)" : "var(--label)", display: "flex", alignItems: "center", justifyContent: "center" }}>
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
          <UnplacedArea anchor={anchor} selectedDate={selectedDate} startMonday={startMonday} revealUnplaced={revealToken}
            stampId={stampId} setStampId={setStampId} onSelectEvent={edit}
            onEditFavorite={(f) => setEditing({ event: f, isNew: false, favorite: true })}
            onNewFavorite={() => setEditing({ event: newUnplacedEvent(), isNew: true, favorite: true })} />
        </div>
        {toast && (
          <div style={{ position: "fixed", top: "calc(var(--safe-top) + 60px)", left: "50%", transform: "translateX(-50%)", background: "rgb(0 0 0 / 0.8)", color: "#fff", fontSize: 13, fontWeight: 600, padding: "8px 14px", borderRadius: 999, pointerEvents: "none", whiteSpace: "pre-line", textAlign: "center" }}>
            {toast}
          </div>
        )}
        <DaySheet
          open={dayTarget !== null}
          date={dayTarget ?? selectedDate ?? Rules.today()}
          onClose={closeDaySheet}
          canAdd
          sharedOpen={false}
          onSelectPayday={(d) => window.setTimeout(() => setPaydayTarget(d), 350)}
          onAdd={(d) => { setSelectedDate(d); setEditing({ event: newEvent(d), isNew: true }); }}
          onEditEvent={edit}
          onAddTask={() => {}}
          onEditTask={() => {}}
          onOpenAnniversary={() => {}}
          onStep={stepDay}
          detent={dayDetent}
          onDetentChange={setDayDetent}
          canDelete={(e) => !store.isOverlay(e.id)}
          onDelete={(e) => store.delete(e.id)}
          canDrag={(e) => !store.isOverlay(e.id)}
        />
        <Sheet open={editing !== null} detents={["large"]} onClose={() => {
          setEditing(null);
          const n = unplacedCountOnCreate.current;
          if (n !== null && store.unplacedEvents.length > n) setRevealToken((t) => t + 1);
          unplacedCountOnCreate.current = null;
        }}>
          {editing && (
            <EventEditor key={editing.event.id} original={editing.event} isNew={editing.isNew} favoriteMode={editing.favorite} />
          )}
        </Sheet>
        <PaydaySheet date={paydayTarget} onClose={() => setPaydayTarget(null)} />
        <FilterSheet open={showFilter} onClose={() => setShowFilter(false)} />
        <WorkplaceManageSheet open={showWorkplaces} onClose={() => setShowWorkplaces(false)} />
        <SettingsSheet open={showSettings} onClose={() => setShowSettings(false)} account={<AccountSection />} />
        <Drawer open={showDrawer} onClose={closeDrawer} rows={
          <>
            <DrawerRow title="自分のカレンダー" icon={drawerIcons.calendar} selected onClick={() => closeDrawer()} />
            {/* 共有カレンダーの一覧は、段階 2 で足す。ログインしていなければ、アカウント登録への入り口 */}
            {auth.available && !auth.account && (
              <DrawerRow title="アカウント登録かログインして共有カレンダーを使う" icon={drawerIcons.signup} onClick={() => closeDrawer(() => setShowSettings(true))} />
            )}
            <DrawerDivider />
            <DrawerRow title="職場の管理" icon={drawerIcons.briefcase} onClick={() => closeDrawer(() => setShowWorkplaces(true))} />
            <DrawerRow title="設定" icon={drawerIcons.settings} onClick={() => closeDrawer(() => setShowSettings(true))} />
          </>
        } />
        {addMenuOpen && (
          <AddMenu title={selectedDate ? `${Rules.ymd(selectedDate).month}月${Rules.ymd(selectedDate).day}日に予定追加` : "予定追加"}
            onClose={() => setAddMenuOpen(false)} onAddEvent={() => { setAddMenuOpen(false); addFromHeader(); }} />
        )}
        {dropChoice && (
          <DropChoiceMenu choice={dropChoice} onMove={() => applyDrop(false)} onCopy={() => applyDrop(true)}
            onCancel={() => { setDropChoice(null); drag.setPending(null, null); }} />
        )}
        <DragLayer />
        <RestoringOverlay />
        {showTutorial && <FirstTutorialView onStart={() => { setTutorialDone(true); setShowTutorial(false); }} onLater={() => setShowTutorial(false)} />}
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
