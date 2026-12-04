import { ChevronRight, Flag, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { elapsedText } from "../../core/anniversary";
import { Money } from "../../core/money";
import { Rules } from "../../core/rules";
import type { ShiftEvent } from "../../core/shiftEvent";
import type { TaskItem } from "../../core/taskItem";
import type { DayEventRow } from "../../core/storeExtensions";
import { haptic } from "../../platform/haptics";
import { useApp, useObserve, useStore } from "../../state/app";
import { useDrag } from "../../state/drag";
import { useCalendarEnv } from "../calendar/calendarEnv";
import { DraggableBar, EventBarPreview, TaskTagBar } from "../calendar/EventBar";
import { AnniversaryIcon } from "../common/icons";
import { SwipeRow } from "../common/Form";
import { NavBar, Sheet, type Detent } from "../common/Sheet";
import { dayTypeColor, eventFill } from "../theme";
import { AttachmentIcons, TaskRowView } from "./TaskRowView";
import { Shared } from "../../sync/sharedEvent";
import { UserAvatar } from "../common/UserAvatar";
import { CalendarBadge } from "../shared/calendarIcons";

/** 1 行の高さの目安(予定は、時刻とタイトルの 2 段ぶん。記念日・開始締切は 1 段) */
const eventRowHeight = 56;
const smallRowHeight = 48;

export interface DaySheetProps {
  date: string;
  open: boolean;
  onClose: () => void;
  /** 共有カレンダーなど、見るだけのときは false(予定追加のボタンを出さない) */
  canAdd: boolean;
  /** 共有カレンダーを開いているか(開始・締切の旗を出さない) */
  sharedOpen: boolean;
  onSelectPayday: (date: string) => void;
  /** 「この日に予定を追加」。一覧は閉じずに、その上に重ねて開く */
  onAdd: (date: string) => void;
  onEditEvent: (e: ShiftEvent) => void;
  onAddTask: (date: string) => void;
  onEditTask: (t: TaskItem) => void;
  onOpenAnniversary: (id: string, date: string) => void;
  /** 隣の日へ(-1: 前の日 / 1: 次の日) */
  onStep: (delta: number) => void;
  detent: Detent;
  onDetentChange: (d: Detent) => void;
  /** 左へスワイプして出す「削除」を出せる予定か */
  canDelete: (e: ShiftEvent) => boolean;
  onDelete: (e: ShiftEvent) => void;
  canDrag: (e: ShiftEvent) => boolean;
}

/** その日の予定一覧(DaySheet.swift)。半分の高さのあいだは、後ろのカレンダーにも触れる */
export function DaySheet(p: DaySheetProps) {
  return (
    <Sheet open={p.open} onClose={p.onClose} detents={["medium", "large"]} detent={p.detent} onDetentChange={p.onDetentChange}
      backgroundInteraction dragIndicator background="var(--system-background)">
      <DayContent key={p.date} {...p} />
    </Sheet>
  );
}

/** 左へスワイプで次の日、右へスワイプで前の日(横に大きく動かしたときだけ) */
function useDaySwipe(step: (d: number) => void) {
  const s = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent) => (s.current = { x: e.clientX, y: e.clientY }),
    onPointerUp: (e: React.PointerEvent) => {
      const st = s.current;
      s.current = null;
      if (!st) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    },
  };
}

function DayContent(p: DaySheetProps) {
  const store = useStore();
  const { holidays } = useApp();
  useObserve(holidays);
  const env = useCalendarEnv();
  const d = useDrag();
  const { date } = p;
  const summary = store.daySummary(date, (x) => holidays.name(x) !== null);
  const annivs = store.anniversariesOn(date);
  const taskRows = store.taskRowsOn(date);
  const step = (delta: number) => {
    haptic("selection");
    p.onStep(delta);
  };
  const swipe = useDaySwipe(step);

  // 予定をつかんでシートの外(カレンダー)へ出したら、シートを閉じて、いつものドラッグの流れに続ける
  useEffect(() => {
    if (d.isDragging) p.onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.isDragging]);

  // 開いたとき(日を移ったときも)、半分の高さで予定が出しきれなければ、全画面に広げる
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const h = listRef.current?.getBoundingClientRect().height ?? 0;
    if (h <= 0 || p.detent !== "medium") return;
    const needed = summary.events.length * eventRowHeight + (annivs.length + taskRows.length) * smallRowHeight;
    if (needed > h) p.onDetentChange("large");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pt = Rules.ymd(date);
  const holiday = holidays.name(date);
  const type = Rules.dayType(date, holiday !== null);
  const wd = Rules.weekdayLabels(false)[Rules.weekday(date)];
  const empty = summary.events.length === 0 && annivs.length === 0 && taskRows.length === 0;

  return (
    <>
      <NavBar
        trailing={p.canAdd && (
          <>
            {/* その左の旗で、この日を締切にした開始・締切予定を追加する(自分のカレンダーだけ) */}
            {!p.sharedOpen && (
              <button type="button" aria-label="この日に開始・締切予定を追加" onClick={() => p.onAddTask(date)}
                style={{ width: 36, height: 36, flex: "none", borderRadius: "50%", background: "var(--secondary-system-fill)", color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Flag size={17} strokeWidth={2.4} />
              </button>
            )}
            <button type="button" aria-label="この日に予定を追加" onClick={() => p.onAdd(date)}
              style={{ width: 36, height: 36, flex: "none", borderRadius: "50%", background: "var(--accent)", color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Plus size={20} strokeWidth={3} />
            </button>
          </>
        )}
      />
      {/* 日付の見出し。月日を大きく、曜日は土日祝の色で。その上に、年(真ん中)と「今日」(月日の左端にそろえる)。祝日名は下に小さく */}
      <div {...swipe} style={{ display: "flex", justifyContent: "center", padding: "4px 6px", minHeight: 44, marginTop: -44, touchAction: "pan-y" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
          <div style={{ position: "relative", paddingTop: 16, display: "flex", alignItems: "baseline", gap: 6 }}>
            <span style={{ position: "absolute", top: 0, left: 0, right: 0, textAlign: "center", fontSize: 11, color: "var(--secondary-label)" }}>{pt.year}年</span>
            {date === Rules.today() && (
              <span style={{ position: "absolute", top: 0, left: 0, fontSize: 10, fontWeight: 700, color: "var(--on-accent)", background: "var(--accent)", borderRadius: 999, padding: "1px 6px" }}>今日</span>
            )}
            <span style={{ fontSize: 24, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{pt.month}月{pt.day}日</span>
            <span style={{ fontSize: 17, fontWeight: 600, color: type === "normal" ? "var(--secondary-label)" : dayTypeColor(type) }}>({wd})</span>
          </div>
          {holiday && <span style={{ fontSize: 11, fontWeight: 600, color: dayTypeColor(type) }}>{holiday}</span>}
        </div>
      </div>
      {summary.paydays.length > 0 && (
        <div {...swipe} style={{ display: "flex", gap: 6, padding: "8px 16px" }}>
          {summary.paydays.map((r) => (
            <button key={r.workplace.id} type="button" onClick={() => { p.onClose(); p.onSelectPayday(date); }}
              style={{ fontSize: 11, fontWeight: 600, color: "var(--pay-text)", background: "var(--pay-fill)", borderRadius: 999, padding: "2px 8px" }}>
              給料日 {Money.yen(r.amount)}
            </button>
          ))}
        </div>
      )}
      {empty ? (
        // 予定のない日は、どこを左右にスワイプしても、隣の日へ
        <div {...swipe} ref={listRef} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--secondary-label)", touchAction: "pan-y" }}>
          予定はありません
        </div>
      ) : (
        <div ref={listRef} style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          {annivs.map((a) => (
            <ListRow key={a.id} onClick={() => p.onOpenAnniversary(a.id, date)}>
              <AnniversaryIcon icon={a.icon} color={a.color} size={24} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 17 }}>{a.name}</div>
                {a.memo && <div style={{ fontSize: 12, color: "var(--secondary-label)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.memo}</div>}
              </div>
              {elapsedText(a, date) && <span style={{ fontSize: 15, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: a.color }}>{elapsedText(a, date)}</span>}
              <ChevronRight size={14} strokeWidth={3} color="var(--tertiary-label)" />
            </ListRow>
          ))}
          {summary.events.map((row) => (
            <SwipeRow key={row.event.id} enabled={p.canDelete(row.event)} onDelete={() => p.onDelete(row.event)}>
              <DraggableBar event={row.event} canDrag={p.canDrag(row.event)} onOpen={p.onEditEvent} onTap={() => p.onEditEvent(row.event)}
                preview={() => <EventBarPreview event={row.event} height={18} minWidth={window.innerWidth / 7 - 2} scheme={env.scheme} />}
                style={{ touchAction: "pan-y" }}>
                <ListRow>
                  <EventRow row={row} />
                </ListRow>
              </DraggableBar>
            </SwipeRow>
          ))}
          {/* 開始・締切(チェックを付けたものは、取消線のまま残る) */}
          {taskRows.map((row) => {
            const marker = row.isStart === null ? null : store.taskMarkerEvent(row.task.id, row.isStart);
            return (
              <SwipeRow key={row.task.id + String(row.isStart)} onDelete={() => store.deleteTask(row.task.id)}>
                <DraggableBar event={marker ?? { id: "task:none", title: "", memo: "", color: "", placed: false, allDay: true }} canDrag={!!marker && !p.sharedOpen}
                  onOpen={() => p.onEditTask(row.task)} onTap={() => p.onEditTask(row.task)}
                  preview={() => <TaskTagBar title={row.task.title} color={row.task.color} isStart={row.isStart === true} height={18} width={window.innerWidth / 7 - 2} />}
                  style={{ touchAction: "pan-y" }}>
                  <ListRow>
                    <div style={{ flex: 1, minWidth: 0 }}><TaskRowView row={row} onToggle={() => store.toggleTaskDone(row.task.id)} /></div>
                  </ListRow>
                </DraggableBar>
              </SwipeRow>
            );
          })}
          {/* 予定の下の余白。左右にスワイプで、隣の日へ */}
          <div {...swipe} style={{ height: 160, touchAction: "pan-y" }} />
        </div>
      )}
    </>
  );
}

function ListRow({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return (
    <div onClick={onClick} role={onClick ? "button" : undefined}
      style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 16px", minHeight: 52, background: "var(--system-background)", borderBottom: "0.5px solid var(--separator)", marginLeft: 0 }}>
      {children}
    </div>
  );
}

function EventRow({ row }: { row: DayEventRow }) {
  const ev = row.event;
  return (
    <>
      <div style={{ width: 64, flex: "none", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
        {row.isAllDay ? (
          <span style={{ fontSize: 16 }}>終日</span>
        ) : row.isContinuation ? (
          <>
            <span style={{ fontSize: 11, color: "var(--secondary-label)" }}>前日から</span>
            {ev.endTime && <span style={{ fontSize: 14, fontVariantNumeric: "tabular-nums", color: "var(--secondary-label)" }}>{ev.endTime}</span>}
          </>
        ) : (
          <>
            <span style={{ fontSize: 16, fontVariantNumeric: "tabular-nums" }}>{ev.startTime ?? ""}</span>
            {ev.endTime && <span style={{ fontSize: 14, fontVariantNumeric: "tabular-nums", color: "var(--secondary-label)" }}>{ev.endTime}</span>}
          </>
        )}
      </div>
      <span style={{ width: 4, alignSelf: "stretch", borderRadius: 2, background: eventFill(ev.color), flex: "none", margin: "4px 0" }} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontSize: 17 }}>{ev.title}</span>
        {ev.memo && <span style={{ fontSize: 12, color: "var(--secondary-label)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{ev.memo}</span>}
      </div>
      <AttachmentIcons imageId={ev.imageId} url={ev.url} />
      <SharedMark id={ev.id} />
    </>
  );
}

/**
 * 共有カレンダーの予定(開いている共有カレンダーと、自分のカレンダーに重ねた予定)には、
 * 共有に出した予定は共有した人のアバター、共有カレンダーの中で作った予定は、そのカレンダーのアイコンをつける
 */
function SharedMark({ id }: { id: string }) {
  const store = useStore();
  const { sharedView } = useApp();
  useObserve(sharedView);
  if (!sharedView.isOpen && !store.isOverlay(id)) return null;
  const e = sharedView.event(id);
  if (e && Shared.isCalendarOwned(e)) {
    const cal = sharedView.calendarOf(id);
    return cal ? <CalendarBadge icon={cal.icon} size={28} /> : null;
  }
  const o = sharedView.owner(id);
  return o ? <UserAvatar uid={o.uid} name={o.name} avatar={o.avatar} size={28} /> : null;
}
