import { Flag, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Conflicts } from "../../core/conflicts";
import { DropCheck } from "../../core/dropCheck";
import { Rules } from "../../core/rules";
import { isTimedDrop, type ShiftEvent } from "../../core/shiftEvent";
import { SpanLayout, type BarSpan } from "../../core/spanLayout";
import { TimedLanes } from "../../core/timedLanes";
import { WeekMarkerLayout, type MarkerSlot } from "../../core/weekMarkerLayout";
import { useApp, useObserve, usePref, useStore } from "../../state/app";
import { drag, useDrag, useDropZone } from "../../state/drag";
import { useBarFont } from "../appFont";
import { PaydayCoin } from "../common/icons";
import { useSize, useTapAndLongPress } from "../common/hooks";
import { SummaryStrip } from "../sidebar/SummaryStrip";
import { dayTypeColor, eventBackground, eventText } from "../theme";
import { BarFontSize } from "./barFontSize";
import { useCalendarEnv } from "./calendarEnv";
import { DraggableBar, SpanBars } from "./EventBar";
import { Divider, type CalendarPageProps } from "./MonthView";

const timeW = 22;
const barH = 20;

/** 週表示(WeekView.swift)。24 時間を縦に並べ、時間つきの予定はその時刻に、終日の予定は上の段に出す */
export function WeekView(p: CalendarPageProps) {
  const store = useStore();
  const { holidays } = useApp();
  useObserve(holidays);
  const env = useCalendarEnv();
  const d = useDrag();
  const [conflictWarningOn] = usePref("conflictWarningOn", true);
  const [conflictGapMinutes] = usePref("conflictGapMinutes", 0);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const isHoliday = (ds: string) => holidays.name(ds) !== null;

  const start = Rules.weekStart(p.anchor, p.startMonday);
  const days = Array.from({ length: 7 }, (_, i) => Rules.addDays(start, i));
  const conflictDays = conflictWarningOn && !env.isSharedView ? Conflicts.days(store.events, conflictGapMinutes) : new Set<string>();
  const allDayRows = SpanLayout.rows([...store.visibleEvents.filter((e) => e.allDay), ...store.taskMarkers(true)], days);
  const b = Rules.monthBounds(p.anchor);
  const monthTotals = store.totals(b.first, b.last, isHoliday);

  /** ドラッグ中の予定を dropTarget に置いたときの姿(離したあとは、移動先) */
  const dropMoved: ShiftEvent | null = (() => {
    if (dropTarget && d.draggingId) return store.dropPreview(d.draggingId, dropTarget);
    if (d.pendingId && d.pendingDate) return store.dropPreview(d.pendingId, d.pendingDate);
    return null;
  })();

  const [bodyRef, size] = useSize<HTMLDivElement>();
  const colW = (size.width - timeW) / 7;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", position: "relative", background: env.background }}>
      <Watermark number={Rules.ymd(days[3]).month} />
      <div ref={bodyRef} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", position: "relative" }}>
        <div style={{ display: "flex" }}>
          <div style={{ width: timeW, flex: "none" }} />
          {days.map((ds) => <Header key={ds} ds={ds} conflict={conflictDays.has(ds)} onSelectDay={p.onSelectDay} />)}
        </div>
        {allDayRows.length > 0 && colW > 0 && (
          <AllDayRow days={days} rows={allDayRows} colW={colW} p={p} dropTarget={dropTarget} setDropTarget={setDropTarget} dropMoved={dropMoved} />
        )}
        <Divider />
        <div style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden" }}>
          {colW > 0 && <Grid days={days} colW={colW} conflictDays={conflictDays} p={p} dropTarget={dropTarget} setDropTarget={setDropTarget} dropMoved={dropMoved} />}
        </div>
        {/* 選んだ日の紫の枠は、日付から 24 時のところまで、縦長に囲む */}
        {p.selectedDate && days.includes(p.selectedDate) && (
          <div style={{ position: "absolute", top: 0, bottom: 0, left: timeW + colW * days.indexOf(p.selectedDate), width: colW, border: "1.5px solid var(--accent)", pointerEvents: "none" }} />
        )}
      </div>
      <Divider />
      {p.summaryOn && !env.isSharedView && (
        <SummaryStrip label="週計" totals={store.totals(days[0], days[6], isHoliday, monthTotals.map((t) => t.key))} emptyText="データなし" fill={env.background} height={18} />
      )}
    </div>
  );
}

function Watermark({ number }: { number: number }) {
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", overflow: "hidden" }}>
      <span style={{ fontSize: "min(240px, 60vw)", fontWeight: 700, color: "var(--label)", opacity: 0.06, lineHeight: 1 }}>{number}</span>
    </div>
  );
}

function Header({ ds, conflict, onSelectDay }: { ds: string; conflict: boolean; onSelectDay: (d: string) => void }) {
  const store = useStore();
  const { holidays } = useApp();
  const holiday = holidays.name(ds);
  const type = Rules.dayType(ds, holiday !== null);
  const isToday = ds === Rules.today();
  return (
    <div
      onClick={() => onSelectDay(ds)}
      style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 1, padding: "4px 0", position: "relative", background: conflict ? "rgb(255 59 48 / 0.16)" : isToday ? "var(--accent-soft)" : "transparent" }}
    >
      <span style={{ fontSize: 9, color: dayTypeColor(type) }}>{Rules.weekdayLabels(false)[Rules.weekday(ds)]}</span>
      <span style={{ fontSize: 13, fontWeight: 600, color: isToday ? "var(--accent)" : type === "normal" ? "var(--label)" : dayTypeColor(type) }}>{Rules.ymd(ds).day}</span>
      <span style={{ fontSize: 9, color: "var(--sunday)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>{holiday ?? " "}</span>
      {store.hasPayday(ds) && <span style={{ position: "absolute", top: 0, right: 0 }}><PaydayCoin /></span>}
    </div>
  );
}

interface GridProps {
  days: string[];
  colW: number;
  p: CalendarPageProps;
  dropTarget: string | null;
  setDropTarget: (t: string | null) => void;
  dropMoved: ShiftEvent | null;
}

/**
 * 日をまたぐ予定・24:00以降に始まる予定は、つかんだ側の列(開始日から何日目か)を基準に置く。
 * 指のある列につかんだセグメントが来るよう、保存上の開始日をその日数だけ前にずらして返す
 */
function storageDate(ds: string): string {
  const k = drag.grabOffsetDays;
  return k === 0 ? ds : Rules.addDays(ds, -k);
}

function AllDayRow({ days, rows, colW, p, dropTarget, setDropTarget, dropMoved }: GridProps & { rows: BarSpan[][] }) {
  const ref = useRef<HTMLDivElement>(null);
  const colOf = (x: number) => Math.min(6, Math.max(0, Math.floor((x - timeW) / colW)));
  useDropZone(ref, {
    resolve: (pt) => (colW > 0 ? storageDate(days[colOf(pt.x)]) : null),
    cellRect: (pt) => ({ x: timeW + colOf(pt.x) * colW, y: pt.y, width: colW, height: 0 }),
    onHover: setDropTarget,
    onDrop: p.onDropEvent,
  });
  return (
    <div ref={ref} style={{ position: "relative", height: rows.length * (barH + 2) + 4, overflow: "hidden" }}>
      <div style={{ display: "flex", height: "100%" }}>
        <div style={{ width: timeW, flex: "none" }} />
        {days.map((ds) => <AllDayCell key={ds} ds={ds} p={p} highlight={dropTarget === ds && !(dropMoved && isTimedDrop(dropMoved))} />)}
      </div>
      <SpanBars rows={rows} colW={colW} barH={barH} leading={timeW} onTap={(ev, col) => p.onTapEvent(ev, days[Math.min(6, Math.max(0, col))])} onEdit={p.onSelectEvent} />
    </div>
  );
}

function AllDayCell({ ds, p, highlight }: { ds: string; p: CalendarPageProps; highlight: boolean }) {
  const g = useTapAndLongPress(() => p.onSelectDay(ds), () => p.onLongPressDay(ds));
  return <div {...g} style={{ flex: 1, background: highlight ? "var(--accent-soft)" : "transparent", touchAction: "pan-y" }} />;
}

function Grid({ days, colW, conflictDays, p, dropTarget, setDropTarget, dropMoved }: GridProps & { conflictDays: Set<string> }) {
  const [ref, size] = useSize<HTMLDivElement>();
  const H = size.height;
  const store = useStore();
  const timed = store.visibleEvents.filter((e) => !e.allDay);
  return (
    <div ref={ref} style={{ position: "absolute", inset: 0 }}>
      {Array.from({ length: 48 }, (_, k) => (
        <div key={k} style={{ position: "absolute", left: timeW, right: 0, top: (H * k) / 48, height: 0.5, background: `rgb(from var(--separator) r g b / calc(alpha * ${k % 2 === 0 ? 0.5 : 0.2}))` }} />
      ))}
      {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
        <span key={h} style={{ position: "absolute", left: 0, width: timeW - 2, top: (H * h) / 24 - 5, fontSize: 8, lineHeight: "10px", textAlign: "right", color: "var(--secondary-label)", fontVariantNumeric: "tabular-nums" }}>{h}</span>
      ))}
      {H > 0 && days.map((ds, i) => (
        <Column key={ds} ds={ds} events={timed} colW={colW} H={H} left={timeW + colW * i} p={p}
          background={dropTarget === ds && !(dropMoved && isTimedDrop(dropMoved)) ? "var(--accent-soft)" : conflictDays.has(ds) ? "rgb(255 59 48 / 0.10)" : "transparent"}
          setDropTarget={setDropTarget} dropMoved={dropMoved} />
      ))}
    </div>
  );
}

function Column({ ds, events, colW, H, left, p, background, setDropTarget, dropMoved }: { ds: string; events: ShiftEvent[]; colW: number; H: number; left: number; p: CalendarPageProps; background: string; setDropTarget: (t: string | null) => void; dropMoved: ShiftEvent | null }) {
  const store = useStore();
  const env = useCalendarEnv();
  const ref = useRef<HTMLDivElement>(null);
  useDropZone(ref, {
    resolve: () => storageDate(ds),
    cellRect: (pt) => ({ x: 0, y: pt.y, width: colW, height: 0 }),
    onHover: setDropTarget,
    onDrop: p.onDropEvent,
  });
  const g = useTapAndLongPress(() => p.onSelectDay(ds), () => p.onLongPressDay(ds));
  // 時間が重なる予定は、横に分けて、どちらも見えるようにする
  const segs = events.map((ev) => ({ ev, seg: Rules.timedSegment(ev, ds) })).filter((x): x is { ev: ShiftEvent; seg: { top: number; height: number } } => x.seg !== null);
  const slots = TimedLanes.assign(segs.map(({ ev, seg }) => ({ id: ev.id, top: seg.top, bottom: seg.top + seg.height })));
  // 開始・締切の印は、その時刻に線で出す。近い印は、通常の予定と同じように、列の幅を分け合う
  const markers = WeekMarkerLayout.layout(store.taskLines(ds).map((l) => ({ kind: l.isStart ? "start" : "due", minutes: l.minutes, color: l.task.color })));
  // 予定がハマる時間帯だけを点線と塗りで示す(他の予定と重なるなら赤)
  const dropSeg = dropMoved && isTimedDrop(dropMoved) ? Rules.timedSegment(dropMoved, ds) : null;
  const dropBad = dropSeg && dropMoved ? DropCheck.overlaps(dropMoved, store.events) : false;
  return (
    <div ref={ref} style={{ position: "absolute", left, top: 0, width: colW, height: H, background, borderLeft: "0.5px solid rgb(from var(--separator) r g b / calc(alpha * 0.5))" }}>
      <div {...g} style={{ position: "absolute", inset: 0, touchAction: "pan-y" }} />
      {segs.map(({ ev, seg }) => {
        const h = Math.max(14, H * seg.height);
        const slot = slots[ev.id] ?? { lane: 0, count: 1 };
        const laneW = Math.max(0, colW - 2) / slot.count;
        return (
          <DraggableBar
            key={ev.id}
            event={ev}
            canDrag={env.isSharedView ? (store.sharedCanDrag?.(ev.id) ?? false) : !store.isOverlay(ev.id)}
            grabOffsetDays={Rules.daysBetween(ev.startDate ?? ds, ds)}
            onOpen={p.onSelectEvent}
            onTap={() => p.onTapEvent(ev, ds)}
            preview={() => <BlockPreview ev={ev} w={laneW} h={h} />}
            style={{ position: "absolute", left: 1 + laneW * slot.lane, top: H * seg.top, width: laneW, height: h, pointerEvents: env.isStamping ? "none" : undefined }}
          >
            <Block ev={ev} h={h} />
          </DraggableBar>
        );
      })}
      {markers.map((m, i) => <MarkerLine key={i} slot={m} colW={colW} H={H} />)}
      {ds === Rules.today() && <NowLine colW={colW} H={H} />}
      {dropSeg && (
        <div style={{ position: "absolute", left: 1, top: H * dropSeg.top, width: Math.max(0, colW - 2), height: H * dropSeg.height, borderRadius: 3, background: dropBad ? "rgb(255 59 48 / 0.22)" : "var(--accent-soft)", border: `2px dashed ${dropBad ? "var(--system-red)" : "var(--accent)"}`, pointerEvents: "none" }} />
      )}
    </div>
  );
}

/** いまの時刻の赤い線(1 分ごとに動く) */
function NowLine({ colW, H }: { colW: number; H: number }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const mins = now.getHours() * 60 + now.getMinutes();
  return (
    <div style={{ position: "absolute", left: 0, top: (H * mins) / 1440 - 1, width: colW, height: 2, background: "var(--system-red)", pointerEvents: "none" }}>
      <span style={{ position: "absolute", left: -4, top: -3, width: 8, height: 8, borderRadius: "50%", background: "var(--system-red)" }} />
    </div>
  );
}

/** 時刻の印 1 つ。線の上に、印(再生・旗)だけを出す。印と「+n」は、分け合った幅に収まるように、幅に合わせて小さくする */
function MarkerLine({ slot, colW, H }: { slot: MarkerSlot; colW: number; H: number }) {
  const w = colW / slot.count;
  const size = Math.max(5, Math.min(9, Math.floor(w * 0.42)));
  const plusSize = Math.max(5, Math.min(8, Math.floor(w * 0.34)));
  // 線と印の色は、種類で決まる(開始: 青系、締切: 赤系)。開始・締切に付けた色は、使わない
  const tint = slot.kind === "start" ? "var(--task-start)" : "var(--task-due)";
  const Icon = slot.kind === "start" ? Play : Flag;
  const name = slot.kind === "start" ? "開始" : "締切";
  return (
    <div aria-label={slot.extra > 0 ? `${name} ほか${slot.extra}件` : name} style={{ position: "absolute", left: w * slot.slot, top: (H * slot.minutes) / 1440 - 1, width: w, pointerEvents: "none" }}>
      <div style={{ height: 2, background: tint }} />
      <div style={{ position: "absolute", left: 1, top: -(size + 3), display: "flex", alignItems: "center", gap: 1, color: tint, whiteSpace: "nowrap" }}>
        <Icon size={size} fill="currentColor" strokeWidth={0} />
        {slot.extra > 0 && <span style={{ fontSize: plusSize, fontWeight: 700, lineHeight: 1 }}>+{slot.extra}</span>}
      </div>
    </div>
  );
}

function Block({ ev, h }: { ev: ShiftEvent; h: number }) {
  const env = useCalendarEnv();
  const { family } = useBarFont();
  const [fontDelta] = usePref(BarFontSize.weekKey, 0);
  const [titleDelta] = usePref(BarFontSize.weekTitleKey, 0);
  return (
    <div
      style={{
        width: "100%", height: "100%", padding: 2, borderRadius: 3, overflow: "hidden", color: eventText(ev.color, env.scheme),
        background: eventBackground(ev.color), boxShadow: `inset 0 0 0 1px rgb(from ${ev.color} r g b / 0.55)`,
      }}
    >
      <div style={{ fontFamily: family, fontWeight: 700, fontSize: 10 + titleDelta, lineHeight: 1.2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", wordBreak: "break-all" }}>{ev.title}</div>
      {h > 30 && <div style={{ fontFamily: family, fontSize: 9 + fontDelta, whiteSpace: "nowrap", overflow: "hidden" }}>{Rules.timeLabel(ev)}</div>}
    </div>
  );
}

function BlockPreview({ ev, w, h }: { ev: ShiftEvent; w: number; h: number }) {
  const env = useCalendarEnv();
  const { family } = useBarFont();
  const [fontDelta] = usePref(BarFontSize.weekKey, 0);
  const [titleDelta] = usePref(BarFontSize.weekTitleKey, 0);
  const time = Rules.timeLabel(ev);
  return (
    <div style={{ minWidth: w, minHeight: h, padding: "4px 6px", borderRadius: 3, color: eventText(ev.color, env.scheme), background: eventBackground(ev.color), whiteSpace: "nowrap", display: "inline-block" }}>
      <div style={{ fontFamily: family, fontWeight: 700, fontSize: 10 + titleDelta }}>{ev.title}</div>
      {time && <div style={{ fontFamily: family, fontWeight: 700, fontSize: 9 + fontDelta }}>{time}</div>}
    </div>
  );
}
