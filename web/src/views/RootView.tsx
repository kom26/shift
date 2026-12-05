import { ChevronLeft, ChevronRight, CirclePlus, Images, ListFilter, Menu, Plus, Settings, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LayoutMath } from "../core/layoutMath";
import { Rules } from "../core/rules";
import { newEvent, newUnplacedEvent, type ShiftEvent } from "../core/shiftEvent";
import { haptic } from "../platform/haptics";
import { DisplayStoreProvider, useApp, useObserve, useOwnStore, usePref } from "../state/app";
import { DragLayer, drag } from "../state/drag";
import { CalendarIcon, goneText, InviteCode, type SharedCalendar } from "../sync/calendarService";
import { PendingInvites, type PendingInvite } from "../sync/pendingInvites";
import type { SharedEvent } from "../sync/sharedEvent";
import { useScheme } from "./appearance";
import { backgroundColor, personalBackgroundKey } from "./calendarBackground";
import { CalendarEnvProvider } from "./calendar/calendarEnv";
import { Divider, MonthView, type CalendarPageProps } from "./calendar/MonthView";
import { WeekView } from "./calendar/WeekView";
import { showDialog } from "./common/Dialog";
import { useSize } from "./common/hooks";
import { TwoWayPicker } from "./common/TwoWayPicker";
import { PagerView, type PagerCommand } from "./PagerView";
import { Sheet, type Detent } from "./common/Sheet";
import { EventEditor } from "./editor/EventEditor";
import { EventEditorFlow, MyCalendarIcon } from "./editor/editorFlow";
import { AddMenu } from "./AddMenu";
import { Drawer, DrawerDivider, DrawerRow, drawerIcons } from "./Drawer";
import { SettingsSheet } from "./sidebar/SettingsView";
import { AccountSection } from "./sidebar/AccountSection";
import { AnniversaryDetailSheet, AnniversaryListView } from "./sidebar/AnniversaryViews";
import { RestoringOverlay } from "./RestoringOverlay";
import { FirstTutorialView } from "./tutorial/FirstTutorialView";
import { FirstTutorial } from "./tutorial/firstTutorial";
import { LabelManageSheet } from "./sidebar/LabelViews";
import { TaskManageSheet } from "./sidebar/TaskManageView";
import { PhotoAlbumSheet } from "./sidebar/PhotoAlbumView";
import { ScreenshotImportSheet } from "./import/ScreenshotImportSheet";
import { TaskEditorSheet } from "./editor/TaskEditor";
import { newTask, taskMarkerOf, type TaskItem } from "../core/taskItem";
import { WorkplaceManageSheet } from "./sidebar/WorkplaceManageView";
import { FilterSheet } from "./sidebar/FilterSheet";
import { PaydaySheet } from "./sidebar/PaydaySheet";
import { UnplacedArea } from "./sidebar/UnplacedArea";
import { DaySheet } from "./sidebar/DaySheet";
import { DropChoiceMenu, type DropChoice } from "./DropChoiceMenu";
import { CalendarIconView } from "./shared/calendarIcons";
import { CalendarCreateSheet, CalendarDetailSheet, CalendarJoinSheet } from "./shared/SharedCalendarViews";
import { SharedEventDetailSheet } from "./shared/SharedEventDetail";
import { ShareReviewSheet } from "./shared/ShareReviewSheet";
import { Spinner } from "./shared/CalendarLookViews";

export type CalendarMode = "week" | "month";

/** 開いている予定の編集。own は自分の予定(よく使う予定を含む)、shared は共有カレンダーの中の予定 */
type EditTarget = { kind: "own"; event: ShiftEvent; isNew: boolean; favorite?: boolean } | { kind: "shared"; event: SharedEvent; isNew: boolean };

const pendingInvitesKey = "pending-invites";

/** アプリの外枠(RootView.swift)。ヘッダー・カレンダー・未配置エリアと、各画面の出入り口 */
export function RootView() {
  const store = useOwnStore();
  const { holidays, auth, sync, defaults, calendars, sharedView, publisher } = useApp();
  useObserve(holidays);
  useObserve(auth);
  useObserve(calendars);
  useObserve(sharedView);
  useObserve(publisher);
  const scheme = useScheme();
  const [mode, setMode] = usePref<CalendarMode>("mode", "month");
  const [startMonday] = usePref("startMonday", false);
  const [calendarBackgroundKey] = usePref(personalBackgroundKey, "");
  const [summaryOn, setSummaryOn] = usePref("summaryOn", false);
  const [unplacedCollapsed] = usePref("unplacedCollapsed", false);
  const [eventSecondTapEdits] = usePref("eventSecondTapEdits", false);
  /** アカウント登録の前に開いた招待。端末に残しておき、登録が済んだら上から順に参加の確認を開く */
  const [pendingInvitesJSON, setPendingInvitesJSON] = usePref(pendingInvitesKey, "");
  const pendingInvites = PendingInvites.decode(pendingInvitesJSON);
  const setPendingInvites = (list: PendingInvite[]) => setPendingInvitesJSON(PendingInvites.encode(list));
  const readInvites = () => PendingInvites.decode(defaults.get<string>(pendingInvitesKey) ?? "");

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
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [sharedDetail, setSharedDetail] = useState<string | null>(null);
  const [showDrawer, setShowDrawer] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showWorkplaces, setShowWorkplaces] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [showTasks, setShowTasks] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [showShotImport, setShowShotImport] = useState(false);
  const [taskEditing, setTaskEditing] = useState<{ task: TaskItem; isNew: boolean } | null>(null);
  const [showFilter, setShowFilter] = useState(false);
  const [showCreateCalendar, setShowCreateCalendar] = useState(false);
  /** 参加の確認。招待コードを持たせて開く */
  const [joinTarget, setJoinTarget] = useState<string | null>(null);
  /** 参加の確認を開く準備中(続けて 2 つ開かないための印) */
  const joinPresenting = useRef(false);
  const [calendarDetail, setCalendarDetail] = useState<SharedCalendar | null>(null);
  /** 手動共有の確認を開いている共有カレンダー */
  const [reviewCalendar, setReviewCalendar] = useState<SharedCalendar | null>(null);
  const [annivTarget, setAnnivTarget] = useState<{ id: string; asOf: string } | null>(null);
  const [paydayTarget, setPaydayTarget] = useState<string | null>(null);
  /** スタンプモード中のよく使う予定の ID */
  const [stampId, setStampIdState] = useState<string | null>(null);
  /** 日付なし予定の作成を始めたときの未配置の数。保存で増えたら未配置ページを開く */
  const unplacedCountOnCreate = useRef<number | null>(null);
  /** 共有カレンダーを開いたまま、共有に出した自分の予定を直している(保存したあとも、その共有カレンダーに残る) */
  const ownEditFromShared = useRef(false);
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

  /** カレンダー部品が読む予定の入れ物。共有カレンダーを開いている間は、参加者の予定を入れた表示用のもの(自分のデータには触れない) */
  const display = sharedView.store ?? store;
  /** カレンダーの背景(ヘッダーも含む)。共有カレンダーを開いている間は、その共有カレンダーの背景 */
  const calendarBackground = backgroundColor(sharedView.isOpen ? sharedView.background : calendarBackgroundKey, scheme);
  const [, setTutorialDone] = usePref(FirstTutorial.doneKey, false);
  const [showTutorial, setShowTutorial] = useState(false);
  /** 招待のリンクで開いたときは、この起動では紹介を出さない */
  const tutorialSkipThisLaunch = useRef(false);
  /** 紹介を閉じて、すぐ参加画面を開くとき(閉じる動きが終わるまで待つ) */
  const tutorialClosedForInvite = useRef(false);

  const showToast = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), 2200);
  };

  // MARK: 招待

  /** 名前がまだ分からない招待の名前を調べる */
  const fillInviteNames = () => {
    for (const inv of readInvites()) {
      if (inv.name) continue;
      void (async () => {
        const n = await calendars.inviteName(inv.code);
        if (!n) return;
        const list = readInvites();
        const i = list.findIndex((x) => x.code === inv.code);
        if (i < 0) return;
        list[i] = { ...list[i], name: n };
        setPendingInvites(list);
      })();
    }
  };

  /** 開いた招待を、順番待ちに入れる(同じ共有カレンダーの招待は、新しい方に置き換える) */
  const stockInvite = (code: string) => {
    // 招待から入ってきた人には、この起動では紹介を出さない(次のふつうの起動で出す)
    tutorialSkipThisLaunch.current = true;
    if (showTutorial) {
      setShowTutorial(false);
      tutorialClosedForInvite.current = true;
    }
    const cid = InviteCode.parse(code)?.calendarId;
    const list = readInvites().filter((x) => x.code !== code && !(cid !== undefined && InviteCode.parse(x.code)?.calendarId === cid));
    list.push({ code, name: "" });
    setPendingInvites(list);
    fillInviteNames();
  };

  /** 待っている招待があり、ログインしていれば、先頭から参加画面を開く(ほかのシートが開いていれば閉じてから) */
  const presentPendingJoin = () => {
    const list = readInvites();
    const next = list[0];
    if (!auth.account || joinTarget !== null || joinPresenting.current || !next) return;
    setPendingInvites(list.slice(1));
    joinPresenting.current = true;
    const open = () => setJoinTarget(next.code);
    if (showSettings || showDrawer) {
      setShowSettings(false);
      setShowDrawer(false);
      window.setTimeout(open, 500);
    } else if (tutorialClosedForInvite.current) {
      tutorialClosedForInvite.current = false;
      window.setTimeout(open, 600);
    } else open();
  };

  /** 登録をうながす案内(招待リンクから開いたが、アカウント登録がまだのとき) */
  const askToSignUp = async (inv: PendingInvite) => {
    const name = readInvites().find((x) => x.code === inv.code)?.name ?? inv.name;
    const title = name ? `「${name}」に招待されました` : "共有カレンダーに招待されました";
    const target = name ? `共有カレンダー「${name}」` : "共有カレンダー";
    const i = await showDialog({ title, message: `${target}に参加するにはアカウント登録かログインが必要です。`, buttons: [{ label: "あとで", role: "cancel" }, { label: "アカウント登録", bold: true }] });
    if (i === 1) setShowSettings(true);
  };

  // 招待リンク(https://shift-palette.web.app/join/<招待コード>)から開いたとき、join のページが /?join=<コード> へ送ってくる
  useEffect(() => {
    // 承認待ちだった共有カレンダーが承認されたら、すぐ見られることを知らせる
    calendars.onApproved = (cal) => showToast("「" + cal.name + "」に参加できました");
    calendars.onGone = (g) => showToast(goneText(g));
    const params = new URLSearchParams(window.location.search);
    const code = params.get("join");
    if (code) {
      window.history.replaceState(null, "", window.location.pathname);
      // 起動直後はログインの復元が終わっていないので、コードを覚えておき、確認できたら参加画面を開く
      stockInvite(code);
      window.setTimeout(() => {
        if (auth.account) return;
        // しばらく待ってもログインしていなければ、アカウント登録をうながす
        const inv = readInvites().find((x) => x.code === code);
        if (inv) void askToSignUp(inv);
      }, 2000);
    }
    presentPendingJoin();
    fillInviteNames();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ログインしたら、待っている招待の参加画面を開く
  useEffect(() => {
    presentPendingJoin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.account?.uid]);

  /** 紹介を出す(まだ「使い始める」を押していなければ、開くたびに)。招待のリンクで開いた人・アカウントのデータを読み込み中の人には出さない */
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (sync.status.restoring || sync.status.choice) return;
      // 招待の参加が終わるまで(参加画面が開いている間も、待っている招待があるうちも)は出さない
      const joining = readInvites().length > 0 || joinPresenting.current;
      if (!tutorialSkipThisLaunch.current && FirstTutorial.shouldShow(defaults, joining)) setShowTutorial(true);
    }, 1000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void holidays.load(Rules.ymd(anchor).year);
  }, [holidays, anchor]);

  // 開いた共有カレンダーで、まだ見ていない退会のお知らせがあれば出す。カレンダーを切り替えたら、その日の予定一覧は閉じる
  const openId = sharedView.calendar?.id ?? null;
  useEffect(() => {
    closeDaySheet();
    if (openId === null) return;
    void (async () => {
      const lines = await calendars.takeNotices(openId);
      if (lines.length) showToast(lines.join("\n"));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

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

  function closeDaySheet() {
    setDayTarget(null);
    setDayDetent("medium");
  }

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

  function createEvent(date: string) {
    if (sharedView.isOpen) {
      // 共有カレンダーの中に予定を作る(参加者全員が直せる)
      const e = sharedView.newEvent(date);
      if (e) {
        setSelectedDate(date);
        setEditing({ kind: "shared", event: e, isNew: true });
      }
      return;
    }
    setSelectedDate(date);
    setEditing({ kind: "own", event: newEvent(date), isNew: true });
  }

  /** 右上の ⊕ の「予定追加」。日付を選んでいればその日、なければ日付なし(未配置)の予定 */
  const addFromHeader = () => {
    if (selectedDate) createEvent(selectedDate);
    else if (sharedView.isOpen) {
      // 共有カレンダーの中に、日付を決めない予定(未配置)を作る。あとで、日にドラッグして置く
      const e = sharedView.newUnplacedEvent();
      if (e) setEditing({ kind: "shared", event: e, isNew: true });
    } else {
      unplacedCountOnCreate.current = store.unplacedEvents.length;
      setEditing({ kind: "own", event: newUnplacedEvent(), isNew: true });
    }
  };

  /** 右上の ⊕ を押したとき。共有カレンダーを開いているときは、そのまま追加。そうでなければメニューを開閉する */
  /** 写真の一覧を開く。自分のカレンダーでは絞り込みの左、共有カレンダーでは設定の左 */
  const photosButton = (
    <IconButton label="写真" onClick={() => closingDaySheet(() => setShowPhotos(true))}><Images size={21} /></IconButton>
  );

  const tapAdd = () => {
    if (sharedView.isOpen) addFromHeader();
    else setAddMenuOpen(!addMenuOpen);
  };

  function edit(event: ShiftEvent) {
    // 開始・締切の印は、その項目の編集を開く
    const marker = taskMarkerOf(event);
    if (marker || event.id.startsWith("task:")) {
      const t = marker ? store.task(marker.taskId) : undefined;
      if (t) setTaskEditing({ task: t, isNew: false });
      return;
    }
    ownEditFromShared.current = false;
    // 共有に出した自分の予定は、共有カレンダーを開いたままでも、自分の予定として直せる
    if (sharedView.isOpen) {
      const own = sharedView.ownEvent(event.id);
      if (own) {
        ownEditFromShared.current = true;
        setEditing({ kind: "own", event: own, isNew: false });
        return;
      }
    }
    // 共有カレンダーの予定は、詳細を見せる(直せるのは共有カレンダーの中で作った予定だけ)
    if (sharedView.event(event.id)) {
      setSharedDetail(event.id);
      return;
    }
    if (sharedView.isOpen) return;
    setEditing({ kind: "own", event, isNew: false });
  }

  /** 自分のカレンダー(null)か、その共有カレンダーを開く */
  const showCalendar = async (id: string | null) => {
    const c = id === null ? undefined : calendars.calendars.find((x) => x.id === id && x.status === "active");
    if (c) {
      if (sharedView.calendar?.id !== c.id) await sharedView.open(c);
    } else sharedView.close();
  };

  /** その日を、保存先のカレンダーで開き、選んだ状態にして、その日の予定一覧を開く */
  const openDay = async (date: string, sharedId: string | null) => {
    if (sharedId !== null) {
      for (let waited = 0; waited < 20 && !calendars.calendars.some((c) => c.id === sharedId && c.status === "active"); waited++) {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    await showCalendar(sharedId);
    selectTodayAfterMove.current = false;
    setMode("month");
    setAnchor(date);
    await new Promise((r) => setTimeout(r, 150));
    setSelectedDate(date);
    setDayTarget(date);
  };

  /** 予定を保存したあと。保存先のカレンダーで、その予定の月を開き、その日の予定一覧を開く */
  const eventSaved = (date: string | null, calendarId0: string | null) => {
    // 共有に出した自分の予定を直したときは、いま開いている共有カレンダーのまま
    let calendarId = calendarId0;
    if (ownEditFromShared.current && calendarId === null && sharedView.isOpen) calendarId = sharedView.calendar?.id ?? null;
    ownEditFromShared.current = false;
    if (date === null) {
      // 日付を決めない予定は、未配置エリアに入る。保存先のカレンダーを開いて、下の未配置エリアを出す
      setSharedDetail(null);
      closeDaySheet();
      window.setTimeout(() => void (async () => {
        await showCalendar(calendarId);
        setRevealToken((t) => t + 1);
        showToast("日付未定のため未配置エリアに保存しました");
      })(), 600);
      return;
    }
    // 予定一覧からの編集で、同じカレンダー・同じ日のままなら、一覧がそのまま残っている
    if (dayTarget === date && (sharedView.calendar?.id ?? null) === calendarId) return;
    setSharedDetail(null);
    // 編集画面が閉じきってから開く
    window.setTimeout(() => void openDay(date, calendarId), 600);
  };

  const pageProps = (k: number): CalendarPageProps => ({
    anchor: mode === "month" ? Rules.addMonths(anchor, k) : Rules.addDays(anchor, 7 * k),
    startMonday, summaryOn: mode === "month" ? summaryOn && !sharedView.isOpen : summaryOn, selectedDate,
    onSelectDay: tapDay, onSelectEvent: edit, onTapEvent: tapEvent,
    onDropEvent: dropEvent,
    onSelectPayday: setPaydayTarget, onLongPressDay: longPressDay,
  });

  /** 予定をドラッグして日付で離した。移動するか、コピーするかを選んでもらう(よく使う予定は、いつもコピーして置く) */
  function dropEvent(id: string, date: string) {
    // 開始・締切のタグ: 離した日に、その側だけを動かす(選択は出さない)
    if (id.startsWith("task:")) {
      const parts = id.split(":");
      if (sharedView.isOpen || parts.length !== 3 || !store.task(parts[1])) return;
      store.moveTask(parts[1], parts[2] === "start", date);
      haptic("medium");
      return;
    }
    if (sharedView.isOpen) {
      // 共有カレンダーでは、共有カレンダーの中で作った予定と、共有に出した自分の予定を動かせる
      if (id.startsWith("fav:") || !sharedView.canDrag(id)) return;
      // 未配置からは、選択を出さず、すぐ置く
      if (sharedView.event(id)?.placed === false) {
        haptic("medium");
        void sharedView.place(id, date);
        return;
      }
      // 元と同じ日に離したときは、何も出さずに取り消す
      if (sharedView.shownStartDate(id) === date) return;
      setDropChoice({ eventId: id, date, rect: drag.dropRect });
      drag.setPending(id, date);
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
    if (sharedView.isOpen) {
      if (sharedView.ownEventId(c.eventId) !== null) {
        // 共有に出した自分の予定は、自分のカレンダーの予定として動かす(共有カレンダーへは、あとで反映される)
        if (copy) sharedView.copyOwn(c.eventId, c.date);
        else sharedView.placeOwn(c.eventId, c.date);
      } else if (copy) void sharedView.copy(c.eventId, c.date);
      else void sharedView.place(c.eventId, c.date);
    } else if (copy) store.copy(c.eventId, [c.date]);
    else store.place(c.eventId, c.date);
  };

  /** 予定一覧の左スワイプの削除・ドラッグ。共有カレンダーでは、動かせる予定だけ */
  const canTouch = (e: ShiftEvent) => (sharedView.isOpen ? sharedView.canDrag(e.id) : !store.isOverlay(e.id));
  const deleteFromList = (e: ShiftEvent) => {
    if (sharedView.isOpen) {
      if (sharedView.ownEventId(e.id) !== null) sharedView.deleteOwn(e.id);
      else void sharedView.delete(e.id);
    } else store.delete(e.id);
  };

  const page = (k: number) => (mode === "month" ? <MonthView {...pageProps(k)} /> : <WeekView {...pageProps(k)} />);

  const [bodyRef, bodySize] = useSize<HTMLDivElement>();
  const openCal = sharedView.calendar ? (calendars.calendars.find((c) => c.id === sharedView.calendar?.id) ?? sharedView.calendar) : null;
  const addDisabled = sharedView.isOpen && !sharedView.canCreate;
  const filterOn = store.isFiltering || sharedView.isOverlaying;
  const pending = openCal ? publisher.pendingCount(openCal.id) : 0;

  return (
    <CalendarEnvProvider value={{ background: calendarBackground, isStamping: stampId !== null, isSharedView: sharedView.isOpen, scheme }}>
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
            {/* 共有カレンダーを開いているときは、メニューを出さず、共有カレンダーに予定を追加する */}
            <button type="button" aria-label={addMenuOpen ? "閉じる" : sharedView.isOpen ? "共有カレンダーに予定を追加" : "予定追加"} onClick={tapAdd} disabled={addDisabled}
              style={{ width: 36, height: 36, flex: "none", borderRadius: "50%", background: "var(--accent)", color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center", opacity: addDisabled ? 0.5 : 1 }}>
              <Plus size={20} strokeWidth={3} style={{ transform: `rotate(${addMenuOpen ? 45 : 0}deg)`, transition: "transform 200ms" }} />
            </button>
          </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <TwoWayPicker title="表示" selection={mode} onChange={changeMode} first={["週", "week"]} second={["月", "month"]} width={110} />
            <button type="button" onClick={goToday} style={{ fontSize: 15, padding: "0 6px", minHeight: 36, color: "var(--accent)" }}>今日</button>
            <span style={{ flex: 1 }} />
            {sharedView.isOpen ? (
              <>
              {photosButton}
              {/* 共有カレンダーでは、週計の代わりに、その共有カレンダーの設定を開く */}
              <IconButton label="共有カレンダーの設定" onClick={() => closingDaySheet(() => setCalendarDetail(sharedView.calendar))}>
                <Settings size={21} />
              </IconButton>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setSummaryOn(!summaryOn)}
                  style={{ fontSize: 12, fontWeight: 500, padding: "4px 8px", borderRadius: 999, background: summaryOn ? "var(--accent-soft)" : "transparent", border: `1px solid ${summaryOn ? "var(--accent)" : "rgb(from var(--secondary-label) r g b / 0.4)"}`, color: "var(--accent)" }}
                >
                  週計
                </button>
                {photosButton}
                <IconButton label="職場フィルタ" onClick={() => closingDaySheet(() => setShowFilter(true))}>
                  <span style={{ width: 22, height: 22, flex: "none", borderRadius: "50%", border: `1.6px solid ${filterOn ? "var(--accent)" : "var(--label)"}`, background: filterOn ? "var(--accent)" : "transparent", color: filterOn ? "var(--on-accent)" : "var(--label)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <ListFilter size={13} />
                  </span>
                </IconButton>
              </>
            )}
          </div>
        </header>
        <Divider />
        {/* 共有カレンダーを開いている間の帯。ほかの人の予定は見るだけで、自分の予定には触れないことを示す */}
        {sharedView.isOpen && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 34, padding: "0 12px", background: "var(--accent)", color: "var(--on-accent)" }}>
            <CalendarIconView icon={sharedView.calendar?.icon ?? CalendarIcon.defaultName} size={20} />
            <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {(sharedView.calendar?.name ?? "") + (sharedView.canCreate ? "" : " (見るだけ)")}
            </span>
            <span style={{ flex: 1 }} />
            {sharedView.loading && <Spinner size={14} />}
            {sharedView.failed && <span style={{ fontSize: 11 }}>読み込めませんでした</span>}
            <button type="button" onClick={() => sharedView.close()} style={{ fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: "rgb(255 255 255 / 0.25)", color: "inherit", whiteSpace: "nowrap" }}>
              自分のカレンダーに戻る
            </button>
          </div>
        )}
        {/* 手動共有で、まだ共有していない変更があるときだけ出る帯。タップで確認の画面へ */}
        {openCal && openCal.myShareManual && pending > 0 && (
          <button type="button" onClick={() => setReviewCalendar(openCal)} aria-label={`${pending}件の変更がまだ共有されていません。確認して共有する`}
            style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44, padding: "0 12px", background: "var(--pay-fill)", color: "var(--pay-text)", width: "100%" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: "var(--alarm)", borderRadius: 11, minWidth: 22, height: 22, padding: "0 6px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{pending}</span>
            <span style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{pending}件の変更がまだ共有されていません</span>
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--on-accent)", background: "var(--accent)", borderRadius: 999, padding: "6px 12px", whiteSpace: "nowrap" }}>確認して共有</span>
          </button>
        )}
        <DisplayStoreProvider store={display}>
          <div ref={bodyRef} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {/* 下のエリアを閉じたときは、残りの高さいっぱい(中身の高さで伸びると、カレンダーが行を広げて、際限なく伸びるため 0 から伸ばす) */}
            <div style={unplacedCollapsed ? { flex: "1 1 0", minHeight: 0, overflow: "hidden" } : { height: LayoutMath.monthCalendarHeight(bodySize.height, 5), flex: "none" }}>
              <PagerView
                prev={page(-1)} current={page(0)} next={page(1)}
                command={pagerCommand} onCommandDone={() => setPagerCommand(null)}
                onCommit={(dir) => moveAnchor(mode === "month" ? Rules.addMonths(anchor, dir) : Rules.addDays(anchor, 7 * dir))}
              />
            </div>
            {/* 共有カレンダーでも、下に未配置エリアを出す(中身は、共有カレンダーの未配置の予定だけ) */}
            <UnplacedArea anchor={anchor} selectedDate={selectedDate} startMonday={startMonday} revealUnplaced={revealToken}
              stampId={stampId} setStampId={setStampId} onSelectEvent={edit}
              onUnplacedOwn={() => { sharedView.close(); setRevealToken((t) => t + 1); }}
              onEditFavorite={(f) => setEditing({ kind: "own", event: f, isNew: false, favorite: true })}
              onNewFavorite={() => setEditing({ kind: "own", event: newUnplacedEvent(), isNew: true, favorite: true })} />
          </div>
          <DaySheet
            open={dayTarget !== null}
            date={dayTarget ?? selectedDate ?? Rules.today()}
            onClose={closeDaySheet}
            canAdd={!sharedView.isOpen || sharedView.canCreate}
            sharedOpen={sharedView.isOpen}
            onSelectPayday={(d) => window.setTimeout(() => setPaydayTarget(d), 350)}
            onAdd={createEvent}
            onEditEvent={edit}
            onAddTask={(d) => setTaskEditing({ task: newTask(undefined, d), isNew: true })}
            onEditTask={(t) => setTaskEditing({ task: t, isNew: false })}
            onOpenAnniversary={(id, date) => setAnnivTarget({ id, asOf: date })}
            onStep={stepDay}
            detent={dayDetent}
            onDetentChange={setDayDetent}
            canDelete={canTouch}
            onDelete={deleteFromList}
            canDrag={canTouch}
          />
          <AnniversaryDetailSheet target={annivTarget} onClose={() => setAnnivTarget(null)} />
        </DisplayStoreProvider>
        {toast && (
          <div style={{ position: "fixed", top: "calc(var(--safe-top) + 60px)", left: "50%", transform: "translateX(-50%)", zIndex: 3000, background: "rgb(0 0 0 / 0.8)", color: "#fff", fontSize: 13, fontWeight: 600, padding: "8px 14px", borderRadius: 999, pointerEvents: "none", whiteSpace: "pre-line", textAlign: "center" }}>
            {toast}
          </div>
        )}
        <Sheet open={editing !== null} detents={["large"]} onClose={() => {
          setEditing(null);
          const n = unplacedCountOnCreate.current;
          if (n !== null && store.unplacedEvents.length > n) setRevealToken((t) => t + 1);
          unplacedCountOnCreate.current = null;
        }}>
          {editing && (
            editing.kind === "own" && editing.favorite ? (
              // よく使う予定は、保存先を切り替えない
              <EventEditor key={editing.event.id} original={editing.event} isNew={editing.isNew} favoriteMode />
            ) : editing.kind === "own" ? (
              <EventEditorFlow key={editing.event.id} start={{ kind: "own", event: editing.event, isNew: editing.isNew }} onEventSaved={eventSaved} />
            ) : (
              <EventEditorFlow key={editing.event.id} start={{ kind: "shared", event: editing.event, calendarId: sharedView.calendar?.id ?? "", isNew: editing.isNew }} onEventSaved={eventSaved} />
            )
          )}
        </Sheet>
        <TaskEditorSheet target={taskEditing} onClose={() => setTaskEditing(null)} />
        <ScreenshotImportSheet open={showShotImport} onClose={() => setShowShotImport(false)} onMessage={showToast}
          onAddedTasks={(n) => showToast(`${n}件の開始・締切を追加しました`)} />
        <SharedEventDetailSheet eventId={sharedDetail} onClose={() => setSharedDetail(null)} onEventSaved={eventSaved} />
        <PaydaySheet date={paydayTarget} onClose={() => setPaydayTarget(null)} />
        <FilterSheet open={showFilter} onClose={() => setShowFilter(false)} />
        <WorkplaceManageSheet open={showWorkplaces} onClose={() => setShowWorkplaces(false)} />
        <LabelManageSheet open={showLabels} onClose={() => setShowLabels(false)} />
        <TaskManageSheet open={showTasks} onClose={() => setShowTasks(false)} />
        <PhotoAlbumSheet open={showPhotos} shared={sharedView.isOpen} onClose={() => setShowPhotos(false)}
          onShowDay={(date) => { setShowPhotos(false); eventSaved(date, sharedView.calendar?.id ?? null); }} />
        <SettingsSheet open={showSettings} onClose={() => setShowSettings(false)} account={<AccountSection />} anniversaries={() => <AnniversaryListView />} />
        <CalendarCreateSheet open={showCreateCalendar} onClose={() => setShowCreateCalendar(false)} />
        <CalendarJoinSheet code={joinTarget} onClose={() => {
          setJoinTarget(null);
          joinPresenting.current = false;
          // ほかに待っている招待があれば、続けて開く
          window.setTimeout(presentPendingJoin, 400);
        }} />
        <CalendarDetailSheet calendar={calendarDetail} onClose={() => setCalendarDetail(null)} />
        {reviewCalendar && <ShareReviewSheet calendar={reviewCalendar} open onClose={() => setReviewCalendar(null)} />}
        <Drawer open={showDrawer} onClose={closeDrawer} rows={
          <>
            <DrawerRow title="自分のカレンダー" icon={<MyCalendarIcon size={24} />} selected={!sharedView.isOpen} onClick={() => { sharedView.close(); closeDrawer(); }} />
            {auth.account ? (
              <>
                {/* 「共有カレンダー」の見出しの下に、中身を 1 文字ぶん右へずらして並べる */}
                <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44, paddingLeft: 12, color: "var(--secondary-label)" }}>
                  <span style={{ width: 24, display: "flex", justifyContent: "center" }}><Users size={21} fill="currentColor" /></span>
                  <span style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>共有カレンダー</span>
                  {/* 右の ⊕ で、共有カレンダーを作る画面を開く(参加は、招待の QR・リンクから) */}
                  <button type="button" aria-label="共有カレンダーを作る" onClick={() => closeDrawer(() => setShowCreateCalendar(true))}
                    style={{ width: 40, height: 44, color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <CirclePlus size={22} />
                  </button>
                </div>
                <div style={{ paddingLeft: 16, display: "flex", flexDirection: "column", gap: 4 }}>
                  {calendars.calendars.map((cal) => (
                    <div key={cal.id} style={{ display: "flex", alignItems: "center" }}>
                      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                        <DrawerRow title={cal.name} icon={<CalendarIconView icon={cal.icon} size={24} />} caption={cal.status === "pending" ? "承認待ち" : undefined}
                          selected={sharedView.calendar?.id === cal.id}
                          onClick={() => {
                            if (cal.status === "active") closeDrawer(() => void sharedView.open(cal));
                            else closeDrawer(() => setCalendarDetail(cal));
                          }} />
                      </div>
                      {/* 手動共有で、まだ共有していない変更の数 */}
                      {cal.myShareManual && publisher.pendingCount(cal.id) > 0 && (
                        <span style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: "var(--system-red)", borderRadius: 10, minWidth: 20, height: 20, padding: "0 6px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                          {publisher.pendingCount(cal.id)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                {/* 登録の前に開いた招待は、参加待ちとして並べる(押すと、登録をうながす案内をもう一度出す) */}
                {pendingInvites.map((inv) => (
                  <DrawerRow key={inv.code} title={inv.name || "共有カレンダー"} icon={<Users size={21} />} caption="参加待ち(アカウント登録が必要)"
                    onClick={() => closeDrawer(() => void askToSignUp(inv))} />
                ))}
                {auth.available && (
                  <DrawerRow title="アカウント登録かログインして共有カレンダーを使う" icon={drawerIcons.signup} onClick={() => closeDrawer(() => setShowSettings(true))} />
                )}
              </>
            )}
            <DrawerDivider />
            <DrawerRow title="職場の管理" icon={drawerIcons.briefcase} onClick={() => closeDrawer(() => setShowWorkplaces(true))} />
            <DrawerRow title="ラベルの管理" icon={drawerIcons.tag} onClick={() => closeDrawer(() => setShowLabels(true))} />
            <DrawerRow title="タスク・開始・締切管理" icon={drawerIcons.checklist} onClick={() => closeDrawer(() => setShowTasks(true))} />
            <DrawerRow title="設定" icon={drawerIcons.settings} onClick={() => closeDrawer(() => setShowSettings(true))} />
          </>
        } />
        {addMenuOpen && (
          <AddMenu title={selectedDate ? `${Rules.ymd(selectedDate).month}月${Rules.ymd(selectedDate).day}日に予定追加` : "予定追加"}
            onClose={() => setAddMenuOpen(false)} onAddEvent={() => { setAddMenuOpen(false); addFromHeader(); }}
            onAddTask={() => { setAddMenuOpen(false); setTaskEditing({ task: newTask(undefined, selectedDate ?? Rules.today()), isNew: true }); }}
            onImport={() => {
              setAddMenuOpen(false);
              // 読み取りは、サーバー経由で使うので、ログインが要る
              if (!auth.account) showToast("AIで画像から追加は、アカウント登録かログインが必要です");
              else setShowShotImport(true);
            }} />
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
