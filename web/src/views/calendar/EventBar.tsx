import type { CSSProperties, ReactNode } from "react";
import { Rules } from "../../core/rules";
import { barShowsTime, type ShiftEvent } from "../../core/shiftEvent";
import type { BarSpan } from "../../core/spanLayout";
import { taskMarkerOf } from "../../core/taskItem";
import { useDrag, useDragSource } from "../../state/drag";
import { usePref, useStore } from "../../state/app";
import { useBarFont } from "../appFont";
import { eventBackground, eventText } from "../theme";
import { BarFontSize } from "./barFontSize";
import { useCalendarEnv } from "./calendarEnv";
import { FixedWidthTimeText } from "./FixedWidthTimeText";
import { fitSize } from "./fixedWidthTime";

/** 予定バー 1 本(EventBar.swift) */
export function EventBar({ span, height, fontSize = 10, titleSize, width }: { span: BarSpan; height: number; fontSize?: number; titleSize?: number; width: number }) {
  const m = taskMarkerOf(span.event);
  if (m) {
    if (m.isLink) {
      return <TaskLinkBar taskId={m.taskId} title={span.event.title} color={span.event.color} span={span.span} showsStart={span.isStart} showsDue={span.isEnd} height={height} width={width} fontSize={titleSize ?? fontSize} />;
    }
    return <TaskTagBar title={span.event.title} color={span.event.color} isStart={m.isStart} height={height} width={width} fontSize={titleSize ?? fontSize} />;
  }
  return <PlainBar span={span} height={height} fontSize={fontSize} titleSize={titleSize} width={width} />;
}

function PlainBar({ span, height, fontSize, titleSize, width }: { span: BarSpan; height: number; fontSize: number; titleSize?: number; width: number }) {
  const { scheme } = useCalendarEnv();
  const { family } = useBarFont();
  const ev = span.event;
  const r = 4;
  const lead = span.isStart ? 5 : 3;
  const avail = Math.max(0, width - lead - 3);
  const radius = `${span.isStart ? r : 0}px ${span.isEnd ? r : 0}px ${span.isEnd ? r : 0}px ${span.isStart ? r : 0}px`;
  let label: ReactNode;
  if (!span.isStart) label = <span style={{ fontFamily: family, fontWeight: 700, fontSize: titleSize ?? fontSize }}>…</span>;
  else if (barShowsTime(ev)) label = <FixedWidthTimeText text={Rules.timeLabel(ev)} size={fontSize} family={family} maxWidth={avail} />;
  else label = <span style={{ fontFamily: family, fontWeight: 700, fontSize: titleSize ?? fontSize, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block", width: avail }}>{ev.title}</span>;
  return (
    <div
      style={{
        width, height, borderRadius: radius, overflow: "hidden", display: "flex", alignItems: "center",
        paddingLeft: lead, color: eventText(ev.color, scheme),
        // 半透明の色の下地は、カレンダー背景ではなく、いつも標準の背景(背景を変えても、バーの色が変わらないように)
        background: eventBackground(ev.color),
      }}
    >
      {label}
    </div>
  );
}

/** 長押しプレビュー用: 省略なしの全文ラベル(EventBarPreview) */
export function EventBarPreview({ event, height, fontSize = 10, titleSize, minWidth = 0, scheme }: { event: ShiftEvent; height: number; fontSize?: number; titleSize?: number; minWidth?: number; scheme: "light" | "dark" }) {
  const { family } = useBarFont();
  return (
    <div
      style={{
        height, minWidth, padding: "0 8px", display: "inline-flex", alignItems: "center", borderRadius: 4,
        color: eventText(event.color, scheme), background: eventBackground(event.color), whiteSpace: "nowrap",
      }}
    >
      {barShowsTime(event) ? (
        <FixedWidthTimeText text={Rules.timeLabel(event)} size={fontSize} family={family} />
      ) : (
        <span style={{ fontFamily: family, fontWeight: 700, fontSize: titleSize ?? fontSize }}>{event.title}</span>
      )}
    </div>
  );
}

/** 開始・締切の矢印形のタグの輪郭(ArrowTagShape)。開始は右向き、締切は左向き */
function arrowClip(pointsRight: boolean, notch = 5): string {
  return pointsRight
    ? `polygon(0 0, calc(100% - ${notch}px) 0, 100% 50%, calc(100% - ${notch}px) 100%, 0 100%)`
    : `polygon(${notch}px 0, 100% 0, 100% 100%, ${notch}px 100%, 0 50%)`;
}

function arrowPath(w: number, h: number, pointsRight: boolean, notch = 5): string {
  const n = Math.min(notch, w / 2);
  return pointsRight
    ? `M0 0 L${w - n} 0 L${w} ${h / 2} L${w - n} ${h} L0 ${h} Z`
    : `M${n} 0 L${w} 0 L${w} ${h} L${n} ${h} L0 ${h / 2} Z`;
}

/** 月表示・週表示(終日の場所)の、開始・締切のタグ。開始は白抜きの右向き、締切は塗りの左向き(TaskTagBar) */
export function TaskTagBar({ title, color, isStart, height, width, fontSize = 10, style }: { title: string; color: string; isStart: boolean; height: number; width: number; fontSize?: number; style?: CSSProperties }) {
  const { scheme, background } = useCalendarEnv();
  const { family } = useBarFont();
  return (
    <div style={{ position: "relative", width, height, ...style }}>
      <div
        style={{
          position: "absolute", inset: 0, clipPath: arrowClip(isStart),
          background: isStart ? `linear-gradient(${background}, ${background}), var(--system-background)` : eventBackground(color),
        }}
      />
      {isStart && (
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, overflow: "visible" }} aria-hidden>
          <path d={arrowPath(width, height, true)} fill="none" stroke={color} strokeWidth={1.2} />
        </svg>
      )}
      <span
        style={{
          position: "absolute", inset: 0, display: "flex", alignItems: "center",
          paddingLeft: isStart ? 4 : 8, paddingRight: isStart ? 8 : 3, color: eventText(color, scheme),
          fontFamily: family, fontWeight: 700, fontSize, whiteSpace: "nowrap", overflow: "hidden",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span>
      </span>
    </div>
  );
}

/** 開始と締切をつなぐ点線。長さに合わせて点の間隔を決めて、両端に点が来るようにする(TaskDots) */
export const TaskDots = {
  radius: 0.75,
  targetSpacing: 3.6,
  centers(x1: number, x2: number): number[] {
    const length = x2 - x1;
    if (length <= 0) return [];
    const n = Math.max(1, Math.round(length / TaskDots.targetSpacing));
    const step = length / n;
    return Array.from({ length: n + 1 }, (_, i) => x1 + i * step);
  },
};

/** 月表示で、開始から締切までを 1 本につないだもの(TaskLinkBar)。両端が矢印のタグで、間は点線 */
function TaskLinkBar({ taskId, title, color, span, showsStart, showsDue, height, width, fontSize }: { taskId: string; title: string; color: string; span: number; showsStart: boolean; showsDue: boolean; height: number; width: number; fontSize: number }) {
  const cellW = Math.max(1, (width + 2) / Math.max(1, span));
  const tagW = Math.max(0, cellW - 2);
  // 点線は、両側のタグの先(矢印の先)から、同じだけ離す
  const gap = 4;
  const x1 = showsStart ? tagW + gap : 2;
  const x2 = showsDue ? width - tagW - gap : width - 2;
  return (
    <div style={{ position: "relative", width, height }}>
      {x2 > x1 && (
        <svg width={width} height={height} style={{ position: "absolute", inset: 0 }} aria-hidden>
          {TaskDots.centers(x1, x2).map((x, i) => <circle key={i} cx={x} cy={height / 2} r={TaskDots.radius} fill={color} />)}
        </svg>
      )}
      {/* 開始のタグ・締切のタグを、それぞれ長押しでつかんで、その日だけを動かせる */}
      {showsStart && <DraggableTag id={`task:${taskId}:start`} title={title} color={color} isStart height={height} width={tagW} fontSize={fontSize} left={0} />}
      {showsDue && <DraggableTag id={`task:${taskId}:due`} title={title} color={color} isStart={false} height={height} width={tagW} fontSize={fontSize} left={width - tagW} />}
    </div>
  );
}

function DraggableTag({ id, title, color, isStart, height, width, fontSize, left }: { id: string; title: string; color: string; isStart: boolean; height: number; width: number; fontSize: number; left: number }) {
  const handlers = useDragSource({ id, preview: () => <TaskTagBar title={title} color={color} isStart={isStart} height={height} width={width} fontSize={fontSize} /> });
  const d = useDrag();
  return (
    <div {...handlers} style={{ position: "absolute", left, top: 0, touchAction: "none", opacity: d.isDragging && d.draggingId === id ? 0.35 : 1 }}>
      <TaskTagBar title={title} color={color} isStart={isStart} height={height} width={width} fontSize={fontSize} />
    </div>
  );
}

/** 予定バーのドラッグ元(EventDragSource)。動かせない予定は、長押しで詳細を開く */
export function DraggableBar({ event, canDrag, grabOffsetDays = 0, onOpen, onTap, preview, children, style }: {
  event: ShiftEvent; canDrag: boolean; grabOffsetDays?: number; onOpen: (e: ShiftEvent) => void;
  onTap?: (e: React.PointerEvent) => void; preview: () => ReactNode; children: ReactNode; style?: CSSProperties;
}) {
  const d = useDrag();
  const isLink = taskMarkerOf(event)?.isLink === true;
  const handlers = useDragSource({ id: event.id, preview, grabOffsetDays, disabled: !canDrag || isLink, onLongPressDisabled: isLink ? undefined : () => onOpen(event), onTap });
  const faded = canDrag && !isLink && ((d.isDragging && d.draggingId === event.id) || d.pendingId === event.id);
  return (
    <div {...handlers} style={{ touchAction: "none", opacity: faded ? 0.35 : 1, ...style }}>
      {children}
    </div>
  );
}

/** 標準は、1日分の幅のバーに「00:00-00:00」が収まる大きさ。そこからユーザーが増減する */
export function useBarSizes(colW: number, compact: boolean): { fontSize: number; titleSize: number } {
  const { family } = useBarFont();
  const [monthDelta] = usePref(BarFontSize.monthKey, 0);
  const [weekDelta] = usePref(BarFontSize.weekKey, 0);
  const [monthTitleDelta] = usePref(BarFontSize.monthTitleKey, 0);
  const [weekTitleDelta] = usePref(BarFontSize.weekTitleKey, 0);
  const base = fitSize(colW - 2 - BarFontSize.sidePadding, family);
  return {
    fontSize: Math.max(5, base + (compact ? monthDelta : weekDelta)),
    titleSize: Math.max(5, base + (compact ? monthTitleDelta : weekTitleDelta)),
  };
}

/** 月/週ビュー共用: SpanLayout の行を上から積んで描画する(SpanBars) */
export function SpanBars({ rows, colW, barH, compactFont = false, leading, gap = 2, onTap, onEdit, top = 0 }: {
  rows: BarSpan[][]; colW: number; barH: number; compactFont?: boolean; leading: number; gap?: number;
  /** バーをタップしたとき(タップした日の列の番号つき) */
  onTap: (e: ShiftEvent, col: number) => void;
  /** 動かせない予定の長押し */
  onEdit: (e: ShiftEvent) => void;
  top?: number;
}) {
  const store = useStore();
  const env = useCalendarEnv();
  const { fontSize, titleSize } = useBarSizes(colW, compactFont);
  const [monthDelta] = usePref(BarFontSize.monthKey, 0);
  const [monthTitleDelta] = usePref(BarFontSize.monthTitleKey, 0);
  const [thickness] = usePref(BarFontSize.thicknessKey, 0);
  const { family } = useBarFont();
  // ドラッグ中の見た目は、カレンダー上のバーと同じ見た目・長さ(1 週に入るぶんの日数 × 1 マスの幅。太さと文字は月表示と同じ)
  const preview = (ev: ShiftEvent) => () => {
    const cw = window.innerWidth / 7;
    const days = ev.startDate ? Math.max(1, Rules.daysBetween(ev.startDate, ev.endDate ?? ev.startDate) + 1) : 1;
    const base = fitSize(cw - 2 - BarFontSize.sidePadding, family);
    const f = Math.max(5, base + monthDelta), tf = Math.max(5, base + monthTitleDelta);
    const h = Math.max(thickness > 0 ? thickness : 18, BarFontSize.minBar(Math.max(f, tf)));
    const m = taskMarkerOf(ev);
    if (m && !m.isLink) return <TaskTagBar title={ev.title} color={ev.color} isStart={m.isStart} height={h} width={Math.max(0, cw - 2)} fontSize={tf} />;
    return <EventBarPreview event={ev} height={h} fontSize={f} titleSize={tf} minWidth={cw * Math.min(days, 7) - 2} scheme={env.scheme} />;
  };
  // 開始・締切のタグは、自分のカレンダーでだけ動かせる(つないだ 1 本は、中のタグが、それぞれつかまれる)
  const canDrag = (ev: ShiftEvent) => {
    const m = taskMarkerOf(ev);
    if (m) return !m.isLink && !env.isSharedView;
    return env.isSharedView ? (store.sharedCanDrag?.(ev.id) ?? false) : !store.isOverlay(ev.id);
  };
  return (
    <div style={{ position: "absolute", left: 0, top, right: 0, height: rows.length * (barH + gap), pointerEvents: env.isStamping ? "none" : undefined }}>
      {rows.map((row, r) =>
        row.map((s) => {
          const w = Math.max(0, colW * s.span - 2);
          return (
            <DraggableBar
              key={s.event.id + ":" + r}
              event={s.event}
              canDrag={canDrag(s.event)}
              onOpen={onEdit}
              preview={preview(s.event)}
              onTap={(e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const inBar = colW > 0 ? Math.floor((e.clientX - rect.left) / colW) : 0;
                onTap(s.event, s.col + Math.min(s.span - 1, Math.max(0, inBar)));
              }}
              style={{ position: "absolute", left: leading + colW * s.col + 1, top: r * (barH + gap), width: w, height: barH }}
            >
              <EventBar span={s} height={barH} fontSize={fontSize} titleSize={titleSize} width={w} />
            </DraggableBar>
          );
        }),
      )}
    </div>
  );
}
