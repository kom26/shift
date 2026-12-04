import { Ban, ChevronDown, ChevronUp, Settings, Trash2, Inbox, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LayoutMath } from "../../core/layoutMath";
import { Money } from "../../core/money";
import { Rules } from "../../core/rules";
import type { ShiftEvent } from "../../core/shiftEvent";
import { Store } from "../../core/store";
import { DeltaFormat, type PayBasis, type Trend } from "../../core/storeExtensions";
import { haptic } from "../../platform/haptics";
import { useApp, useObserve, usePref, useStore } from "../../state/app";
import { useDrag, useDragSource, useDropZone } from "../../state/drag";
import { useBarFont } from "../appFont";
import { useCalendarEnv } from "../calendar/calendarEnv";
import { ColorDot } from "../common/icons";
import { actionSheet, confirmDialog } from "../common/Dialog";
import { eventBackground, eventText } from "../theme";
import { PayBasisSheet } from "./PayBasisSheet";

const pageTitles = ["よく使う予定", "未配置の予定", "労働時間・給料"];
const pageCount = pageTitles.length;

/** 開始・締切のタグの ID("task:<項目の ID>:start|due|link")から、項目の ID を取り出す。予定の ID なら null */
export function taskIdOf(dragId: string): string | null {
  const parts = dragId.split(":");
  return parts.length === 3 && parts[0] === "task" ? parts[1] : null;
}

/**
 * カレンダーの下の未配置エリア(UnplacedArea.swift)。「よく使う予定」「未配置の予定」「労働時間・給料」を左右に送る(端から反対側へ循環)。
 * iOS の 4 ページ目「アラームセット」は、PWA 版には無い
 */
export function UnplacedArea({ anchor, selectedDate, startMonday, revealUnplaced, stampId, setStampId, onSelectEvent, onEditFavorite, onNewFavorite, onUnplacedOwn }: {
  anchor: string; selectedDate: string | null; startMonday: boolean;
  /** 値が変わるたびに、折りたたみを開いて未配置ページを表示する */
  revealUnplaced: number;
  stampId: string | null; setStampId: (id: string | null) => void;
  onSelectEvent: (e: ShiftEvent) => void;
  onEditFavorite: (e: ShiftEvent) => void;
  onNewFavorite: () => void;
  /** 共有カレンダーで、共有に出した自分の予定を、自分のカレンダーの未配置に入れたとき */
  onUnplacedOwn: () => void;
}) {
  const store = useStore();
  const { sharedView } = useApp();
  useObserve(sharedView);
  /** 共有カレンダーを開いているとき。未配置の予定だけの 1 ページで、動かせるのは共有カレンダーの中で作った予定 */
  const inShared = sharedView.isOpen;
  const d = useDrag();
  const [collapsed, setCollapsed] = usePref("unplacedCollapsed", false);
  const [page, setPage] = useState(1);
  const [showPayBasis, setShowPayBasis] = useState(false);
  const [overUnplaced, setOverUnplaced] = useState(false);
  const [overTrash, setOverTrash] = useState(false);
  const items = store.unplacedEvents;
  const dragging = d.isDragging;
  const anchorMonthShort = `${Rules.ymd(anchor).month}月`;
  const anchorMonthText = `${Rules.ymd(anchor).year}年${Rules.ymd(anchor).month}月`;

  const go = (p: number) => {
    const next = ((p % pageCount) + pageCount) % pageCount;
    // 該当ページ以外へ移ったらスタンプモードを解除
    if (next !== 0) setStampId(null);
    setPage(next);
  };

  // ドラッグを始めたら、折りたたんであっても、未配置・削除エリアを開く
  useEffect(() => {
    if (dragging && collapsed) {
      setCollapsed(false);
      if (!inShared) setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);
  useEffect(() => {
    if (revealUnplaced === 0) return;
    setCollapsed(false);
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealUnplaced]);

  const unplaceRef = useRef<HTMLDivElement>(null);
  const trashRef = useRef<HTMLDivElement>(null);
  // 開始・締切のタグは、未配置エリアには置けない(削除エリアには落とせる)
  useDropZone(unplaceRef, {
    resolve: (_p, id) => (id.startsWith("task:") || id.startsWith(Store.favoritePrefix) ? null : id),
    onHover: (t) => setOverUnplaced(t !== null),
    onDrop: async (id) => {
      if (inShared) {
        if (!sharedView.canDrag(id)) return;
        // 共有に出した自分の予定は、自分のカレンダーの未配置に入るので、確認してから入れる
        if (sharedView.ownEventId(id) !== null) {
          const title = sharedView.event(id)?.title ?? "";
          if (!(await confirmDialog({ title: "自分のカレンダーの未配置エリアに入りますがよろしいですか?", message: `「${title}」`, confirm: "入れる" }))) return;
          sharedView.unplaceOwn(id);
          haptic("medium");
          onUnplacedOwn();
          return;
        }
        void sharedView.unplace(id);
      } else {
        store.unplace(id);
        // 未配置に入れたら、下のエリアを「未配置の予定」のページに切り替える
        setCollapsed(false);
        setPage(1);
      }
      haptic("medium");
    },
  });
  useDropZone(trashRef, {
    resolve: (_p, id) => (id.startsWith(Store.favoritePrefix) ? null : id),
    onHover: (t) => setOverTrash(t !== null),
    priority: 1,
    onDrop: async (id) => {
      if (inShared && !sharedView.canDrag(id)) return;
      const taskId = taskIdOf(id);
      // 開始・締切のタグは、開始も締切もまとめて、その項目を消す
      const title = taskId ? store.task(taskId)?.title : store.events.find((e) => e.id === id)?.title;
      if (title === undefined) return;
      if (!(await confirmDialog({ title: `「${title}」を削除しますか?`, confirm: "削除", destructive: true }))) return;
      if (taskId) store.deleteTask(taskId);
      else if (inShared) {
        if (sharedView.ownEventId(id) !== null) sharedView.deleteOwn(id);
        else void sharedView.delete(id);
      } else store.delete(id);
      haptic("medium");
    },
  });

  const header = (
    <div
      onPointerDown={(e) => ((e.currentTarget as HTMLElement).dataset.x = String(e.clientX))}
      onPointerUp={(e) => {
        const x0 = Number((e.currentTarget as HTMLElement).dataset.x);
        if (collapsed || inShared || Number.isNaN(x0)) return;
        if (e.clientX - x0 < -30) go(page + 1);
        else if (e.clientX - x0 > 30) go(page - 1);
      }}
      style={{ position: "relative", minHeight: LayoutMath.unplacedHeaderH, padding: "4px 12px", display: "flex", alignItems: "center", touchAction: "pan-y" }}
    >
      {!collapsed && !inShared && (
        <span style={{ position: "absolute", left: 0, right: 0, display: "flex", justifyContent: "center", gap: 4, pointerEvents: "none" }}>
          {pageTitles.map((_, i) => <span key={i} style={{ width: 6, height: 6, flex: "none", borderRadius: 3, background: i === page ? "var(--accent)" : "rgb(from var(--secondary-label) r g b / 0.35)" }} />)}
        </span>
      )}
      {!collapsed && <span style={{ fontSize: 12, fontWeight: 600, color: "var(--secondary-label)" }}>{inShared ? "未配置の予定" : pageTitles[page]}</span>}
      <span style={{ flex: 1 }} />
      <button type="button" aria-label={collapsed ? "開く" : "閉じる"} onClick={() => setCollapsed(!collapsed)} style={{ padding: 4, color: "var(--accent)", display: "flex" }}>
        {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
    </div>
  );

  return (
    <div style={{ background: "var(--secondary-system-background)", display: "flex", flexDirection: "column", flex: collapsed ? "none" : 1, minHeight: 0, paddingBottom: "var(--safe-bottom)" }}>
      {header}
      {!collapsed && (
        <>
          <div style={{ height: 0.5, background: "var(--separator)" }} />
          <div ref={unplaceRef} style={{ position: "relative", flex: 1, minHeight: LayoutMath.minUnplacedBody, overflow: "hidden" }}>
            {inShared ? (
              <ChipsPage items={items} hidden={dragging} anchorMonthShort={anchorMonthShort} anchorMonthText={anchorMonthText} anchor={anchor} onSelectEvent={onSelectEvent} inShared />
            ) : (
            <PageSwiper page={page} onPage={go} pages={[
              <FavoritesPage key="fav" stampId={stampId} setStampId={setStampId} onEditFavorite={onEditFavorite} onNewFavorite={onNewFavorite} />,
              <ChipsPage key="chips" items={items} hidden={dragging} anchorMonthShort={anchorMonthShort} anchorMonthText={anchorMonthText} anchor={anchor} onSelectEvent={onSelectEvent} />,
              <CardsPage key="cards" anchor={anchor} selectedDate={selectedDate} startMonday={startMonday} onGear={() => setShowPayBasis(true)} />,
            ]} />
            )}
            {dragging && !d.draggingId?.startsWith(Store.favoritePrefix) && (
              <div style={{ position: "absolute", inset: 0, display: "flex" }}>
                <div style={{ width: "75%", position: "relative", background: overUnplaced ? "linear-gradient(var(--accent-soft), var(--accent-soft)), var(--secondary-system-background)" : "var(--secondary-system-background)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, color: "var(--secondary-label)" }}>
                  {d.draggingId?.startsWith("task:") ? <Ban size={24} /> : <Inbox size={24} />}
                  <span style={{ fontSize: 15 }}>{d.draggingId?.startsWith("task:") ? "開始・締切は置けません" : "未配置予定に入れる"}</span>
                  {overUnplaced && <span style={{ position: "absolute", inset: 4, borderRadius: 10, border: "2px dashed var(--accent)" }} />}
                </div>
                <div ref={trashRef} style={{ width: "25%", position: "relative", background: `linear-gradient(rgb(from var(--delta-down) r g b / ${overTrash ? 0.28 : 0.12}), rgb(from var(--delta-down) r g b / ${overTrash ? 0.28 : 0.12})), var(--secondary-system-background)`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, color: "var(--delta-down)" }}>
                  <Trash2 size={24} fill={overTrash ? "currentColor" : "none"} />
                  <span style={{ fontSize: 15 }}>削除</span>
                  {overTrash && <span style={{ position: "absolute", inset: 4, borderRadius: 10, border: "2px dashed var(--delta-down)" }} />}
                </div>
              </div>
            )}
          </div>
        </>
      )}
      <PayBasisSheet open={showPayBasis} onClose={() => setShowPayBasis(false)} />
    </div>
  );
}

/** 左右にスワイプしてページを送る(端から反対側へ循環。TabView の page の代わり) */
function PageSwiper({ page, onPage, pages }: { page: number; onPage: (p: number) => void; pages: React.ReactNode[] }) {
  const [dx, setDx] = useState(0);
  const g = useRef<{ x: number; y: number; active: boolean; dead: boolean } | null>(null);
  /** 前に描いたときの、ページごとの位置(左右の端を回り込んだページを、動かさずに置き直すため) */
  const lastOffsets = useRef<number[]>([]);
  const offsets = pages.map((_, i) => {
    let offset = i - page;
    if (offset > pageCount / 2) offset -= pageCount;
    if (offset < -pageCount / 2) offset += pageCount;
    return offset;
  });
  // 右端から左端(またはその逆)へ回り込んだページは、画面を横切らないよう、アニメーションなしで置き直す
  const jumped = offsets.map((o, i) => lastOffsets.current[i] !== undefined && Math.abs(o - lastOffsets.current[i]) > 1);
  useEffect(() => {
    lastOffsets.current = offsets;
  });
  return (
    <div
      onPointerDown={(e) => (g.current = { x: e.clientX, y: e.clientY, active: false, dead: false })}
      onPointerMove={(e) => {
        const s = g.current;
        if (!s || s.dead) return;
        const ddx = e.clientX - s.x, ddy = e.clientY - s.y;
        if (!s.active) {
          if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) return void (s.dead = true);
          if (Math.abs(ddx) < 12) return;
          s.active = true;
        }
        setDx(ddx);
      }}
      onPointerUp={(e) => {
        const s = g.current;
        g.current = null;
        if (!s?.active) return;
        const ddx = e.clientX - s.x;
        setDx(0);
        if (ddx < -50) onPage(page + 1);
        else if (ddx > 50) onPage(page - 1);
      }}
      onPointerCancel={() => { g.current = null; setDx(0); }}
      style={{ position: "absolute", inset: 0, overflow: "hidden", touchAction: "pan-y" }}
    >
      {pages.map((p, i) => {
        const offset = offsets[i];
        return (
          <div key={i} style={{ position: "absolute", inset: 0, transform: `translateX(calc(${offset * 100}% + ${dx}px))`, transition: g.current?.active || jumped[i] ? "none" : "transform 250ms cubic-bezier(0.2, 0.9, 0.3, 1)", visibility: Math.abs(offset) > 1 || jumped[i] ? "hidden" : "visible" }}>
            {p}
          </div>
        );
      })}
    </div>
  );
}

// MARK: よく使う予定

function FavoritesPage({ stampId, setStampId, onEditFavorite, onNewFavorite }: { stampId: string | null; setStampId: (id: string | null) => void; onEditFavorite: (e: ShiftEvent) => void; onNewFavorite: () => void }) {
  const store = useStore();
  const { family } = useBarFont();
  const [favFilter, setFavFilter] = useState<string | null>(null);
  const list = Rules.sortUnplaced(store.favoritesFiltered(favFilter));
  const suggestions = favFilter === null ? store.favoriteSuggestions() : [];
  const chip = (title: string, color: string | null, key: string | null) => {
    const on = favFilter === key;
    return (
      <button key={String(key)} type="button" onClick={() => setFavFilter(key)}
        style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: on ? 600 : 400, whiteSpace: "nowrap", color: on ? "var(--accent)" : "var(--secondary-label)", background: on ? "var(--accent-soft)" : "var(--secondary-system-fill)", boxShadow: on ? "inset 0 0 0 1px var(--accent)" : "none" }}>
        {color && <ColorDot hex={color} size={8} />}{title}
      </button>
    );
  };
  const tag = (t: string) => <span style={{ fontSize: 9.5, fontWeight: 600, color: "var(--month-text)", background: "var(--month-fill)", borderRadius: 4, padding: "1px 5px" }}>{t}</span>;
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", gap: 4, padding: "4px 8px 0" }}>
      {store.workplaces.length > 0 && (
        <div data-pager-lock style={{ display: "flex", gap: 6, overflowX: "auto", padding: 3, scrollbarWidth: "none", touchAction: "pan-x" }}>
          {chip("すべて", null, null)}
          {store.workplaces.map((w) => chip(w.name, w.color, w.id))}
          {chip("通常予定", null, Store.noWorkplaceKey)}
        </div>
      )}
      <div style={{ display: "flex", gap: 12, fontSize: 10, color: "var(--secondary-label)", padding: "0 3px" }}>
        {stampId === null ? (
          // 選ぶ前の案内。予定を選ぶと、下のタップの案内に入れ替わる
          <span>作成した予定を選択して日付タップで配置</span>
        ) : (
          <>
            <span style={{ display: "flex", gap: 4, alignItems: "center" }}>{tag("タップ")}配置</span>
            <span style={{ display: "flex", gap: 4, alignItems: "center" }}>{tag("もう一度タップ")}削除</span>
          </>
        )}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "10px 4px 8px" }}>
          <button type="button" onClick={onNewFavorite}
            style={{ fontFamily: family, fontWeight: 700, fontSize: 11, color: "var(--accent)", padding: "5px 10px", borderRadius: 6, border: "1.5px dashed var(--accent)" }}>＋ 新規</button>
          {list.map((f) => <FavoriteBar key={f.id} f={f} stampId={stampId} setStampId={setStampId} onEdit={onEditFavorite} />)}
          {suggestions.map((e) => {
            const time = Rules.timeLabel(e);
            return (
              <span key={Store.favoriteKey(e)} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 9px", borderRadius: 6, border: "1.2px dashed var(--secondary-label)", color: "var(--secondary-label)" }}>
                <button type="button" onClick={() => store.addFavorite(e)} style={{ fontFamily: family, fontSize: 11, color: "inherit", whiteSpace: "nowrap" }}>＋ {e.title}{time ? " " + time : ""}</button>
                <button type="button" aria-label="候補を非表示" onClick={() => store.hideSuggestion(e)} style={{ color: "inherit", display: "flex" }}><X size={10} strokeWidth={3} /></button>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function FavoriteBar({ f, stampId, setStampId, onEdit }: { f: ShiftEvent; stampId: string | null; setStampId: (id: string | null) => void; onEdit: (e: ShiftEvent) => void }) {
  const store = useStore();
  const env = useCalendarEnv();
  const { family } = useBarFont();
  const selected = stampId === f.id;
  const time = Rules.timeLabel(f);
  const body = (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 9px", borderRadius: 6, whiteSpace: "nowrap", fontFamily: family, fontWeight: 700, color: eventText(f.color, env.scheme), background: eventBackground(f.color) }}>
      <span style={{ fontSize: 11 }}>{f.title}</span>
      {time && <span style={{ fontSize: 10 }}>{time}</span>}
    </span>
  );
  const handlers = useDragSource({
    id: Store.favoritePrefix + f.id,
    preview: () => body,
    onTap: () => setStampId(selected ? null : f.id),
    // よく使う予定には、長押しメニュー(編集・削除)を残す
    onLongPressRelease: async () => {
      const i = await actionSheet({ buttons: [{ label: "編集" }, { label: "削除", role: "destructive" }, { label: "キャンセル", role: "cancel" }] });
      if (i === 0) onEdit(f);
      if (i === 1) {
        if (stampId === f.id) setStampId(null);
        store.removeFavorite(f.id);
      }
    },
  });
  return (
    <span {...handlers} style={{ position: "relative", display: "inline-flex", opacity: stampId !== null && !selected ? 0.45 : 1, outline: selected ? "2px solid var(--accent)" : "none", outlineOffset: 1, borderRadius: 7, touchAction: "none" }}>
      {body}
      {selected && <span style={{ position: "absolute", top: -8, right: -2, fontSize: 8, fontWeight: 700, color: "var(--on-accent)", background: "var(--accent)", borderRadius: 999, padding: "0 5px" }}>選択中</span>}
    </span>
  );
}

// MARK: 未配置の予定

function ChipsPage({ items, hidden, anchorMonthShort, anchorMonthText, anchor, onSelectEvent, inShared = false }: { items: ShiftEvent[]; hidden: boolean; anchorMonthShort: string; anchorMonthText: string; anchor: string; onSelectEvent: (e: ShiftEvent) => void; inShared?: boolean }) {
  const store = useStore();
  const side = (title: string, onClick: () => void) => (
    <button type="button" onClick={onClick} style={{ fontSize: 12, padding: "4px 10px", borderRadius: 999, background: "var(--secondary-system-fill)", whiteSpace: "nowrap" }}>{title}</button>
  );
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", opacity: hidden ? 0 : 1, pointerEvents: hidden ? "none" : undefined }}>
      {/* 件数と「回収」「並べ替え」 */}
      <div style={{ height: LayoutMath.unplacedToolbarH, display: "flex", alignItems: "center", gap: 8, padding: "0 12px" }}>
        <span style={{ fontSize: 12, color: "var(--secondary-label)", whiteSpace: "nowrap" }}>未配置 {items.length}件</span>
        {!inShared && side(`${anchorMonthShort}の予定を全て回収`, async () => {
          const i = await actionSheet({ title: `${anchorMonthText}の配置済み予定をすべて未配置予定に入れますか?`, buttons: [{ label: "未配置予定に入れる", role: "destructive" }, { label: "キャンセル", role: "cancel" }] });
          if (i === 0) {
            store.recallMonth(anchor);
            haptic("medium");
          }
        })}
        {!inShared && side("並べ替え", () => store.sortUnplaced())}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }}>
        {items.length === 0 ? (
          <div style={{ textAlign: "center", fontSize: 12, color: "var(--secondary-label)", paddingTop: 24 }}>すべて配置済みです 🎉</div>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: 8 }}>
            {items.map((e) => <Chip key={e.id} ev={e} onSelect={onSelectEvent} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({ ev, onSelect }: { ev: ShiftEvent; onSelect: (e: ShiftEvent) => void }) {
  const env = useCalendarEnv();
  const d = useDrag();
  const { family } = useBarFont();
  const time = Rules.timeLabel(ev);
  const body = (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "5px 8px", borderRadius: 6, whiteSpace: "nowrap", fontFamily: family, color: eventText(ev.color, env.scheme), background: eventBackground(ev.color) }}>
      <span style={{ fontSize: 11, fontWeight: 600 }}>{ev.title}</span>
      {time && <span style={{ fontSize: 10, fontWeight: 700 }}>{time}</span>}
    </span>
  );
  const handlers = useDragSource({ id: ev.id, preview: () => body, onTap: () => onSelect(ev) });
  return (
    <span {...handlers} style={{ display: "inline-flex", touchAction: "none", opacity: (d.isDragging && d.draggingId === ev.id) || d.pendingId === ev.id ? 0.35 : 1 }}>
      {body}
    </span>
  );
}

// MARK: 労働時間・給料

function CardsPage({ anchor, selectedDate, startMonday, onGear }: { anchor: string; selectedDate: string | null; startMonday: boolean; onGear: () => void }) {
  const store = useStore();
  const { holidays } = useApp();
  const [payBasis] = usePref<PayBasis>("payBasis", "work");
  const d = store.summaryCards({ selectedDate, today: Rules.today(), anchor, startMonday, payBasis, isHoliday: (x) => holidays.name(x) !== null });
  const wd = DeltaFormat.hours(d.weekHours - d.prevWeekHours);
  const md = DeltaFormat.hours(d.monthHours - d.prevMonthHours);
  const pd = DeltaFormat.yen(d.monthPay - d.prevMonthPay);
  const trendColor = (t: Trend) => (t === "up" ? "var(--delta-up)" : t === "down" ? "var(--delta-down)" : "var(--secondary-label)");
  const card = (title: string, titleColor: string, period: string, value: string, delta: string, trend: Trend, fill: string, gear?: () => void) => (
    <div style={{ flex: 1, minWidth: 0, position: "relative", padding: "8px 10px", borderRadius: 12, background: fill, display: "flex", flexDirection: "column", gap: 3, overflow: "hidden" }}>
      <span style={{ fontSize: 13, fontWeight: 600, color: titleColor, whiteSpace: "nowrap" }}>{title}</span>
      <span style={{ fontSize: 10, color: "var(--secondary-label)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{period}</span>
      <span style={{ fontSize: 22, fontWeight: 700, whiteSpace: "nowrap" }}>{value}</span>
      <span style={{ fontSize: 11, color: trendColor(trend), whiteSpace: "nowrap" }}>{delta}</span>
      {gear && (
        <button type="button" aria-label="見込み給料の設定" onClick={gear} style={{ position: "absolute", top: 0, right: 0, padding: 8, color: titleColor, display: "flex" }}>
          <Settings size={15} />
        </button>
      )}
    </div>
  );
  return (
    <div style={{ height: "100%", display: "flex", gap: 8, padding: 8 }}>
      {card("週の労働時間", "var(--week-text)", d.weekLabel, Rules.formatHours(d.weekHours), "先週比 " + wd.text, wd.trend, "var(--week-fill)")}
      {card("月の労働時間", "var(--month-text)", d.monthLabel, Rules.formatHours(d.monthHours), "先月比 " + md.text, md.trend, "var(--month-fill)")}
      {card("見込み給料", "var(--pay-text)", d.payLabel, Money.yen(d.monthPay), "先月比 " + pd.text, pd.trend, "var(--pay-fill)", onGear)}
    </div>
  );
}
