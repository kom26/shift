import { useMemo, useRef, useState } from "react";
import { Conflicts } from "../../core/conflicts";
import { DropCheck } from "../../core/dropCheck";
import { LayoutMath } from "../../core/layoutMath";
import { Rules } from "../../core/rules";
import { barShowsTime, type ShiftEvent } from "../../core/shiftEvent";
import { SpanLayout, type BarSpan } from "../../core/spanLayout";
import type { Anniversary } from "../../core/anniversary";
import { useApp, useObserve, usePref, useStore } from "../../state/app";
import { useDrag, useDropZone } from "../../state/drag";
import { useBarFont } from "../appFont";
import { AnniversaryIcon, PaydayCoin } from "../common/icons";
import { useSize, useTapAndLongPress } from "../common/hooks";
import { SummaryStrip } from "../sidebar/SummaryStrip";
import { dayTypeColor, eventText } from "../theme";
import { BarFontSize } from "./barFontSize";
import { useCalendarEnv } from "./calendarEnv";
import { SpanBars } from "./EventBar";
import { fitSize } from "./fixedWidthTime";
import { levelingHeight } from "./monthLayout";

export interface CalendarPageProps {
  anchor: string;
  startMonday: boolean;
  summaryOn: boolean;
  selectedDate: string | null;
  onSelectDay: (ds: string) => void;
  onSelectEvent: (e: ShiftEvent) => void;
  /** 予定バーのタップ(タップした日つき) */
  onTapEvent: (e: ShiftEvent, ds: string) => void;
  onDropEvent: (id: string, ds: string) => void;
  onSelectPayday: (ds: string) => void;
  onLongPressDay: (ds: string) => void;
}

const { numH, barGap, bottomPad, weekStripH: stripH, monthStripH } = LayoutMath;

/** 月表示(MonthView.swift) */
export function MonthView(p: CalendarPageProps) {
  const store = useStore();
  const { holidays } = useApp();
  useObserve(holidays);
  const env = useCalendarEnv();
  const [conflictWarningOn] = usePref("conflictWarningOn", true);
  const [conflictGapMinutes] = usePref("conflictGapMinutes", 0);
  const isHoliday = (d: string) => holidays.name(d) !== null;

  const ym = Rules.ymd(p.anchor);
  const weeks = Rules.monthGrid(ym.year, ym.month, p.startMonday);
  const mb = Rules.monthBounds(p.anchor);
  const monthTotals = store.totals(mb.first, mb.last, isHoliday);
  const monthOrder = monthTotals.map((t) => t.key);
  // 記念日・誕生日のアイコンは、週計を出すときは競合するので出さない
  const annivMap = useMemo(() => {
    const m: Record<string, Anniversary[]> = {};
    if (p.summaryOn) return m;
    for (const d of weeks.flat()) {
      const list = store.anniversariesOn(d);
      if (list.length) m[d] = list;
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.version, p.anchor, p.startMonday, p.summaryOn]);
  const conflictDays = conflictWarningOn && !env.isSharedView ? Conflicts.days(store.events, conflictGapMinutes) : new Set<string>();

  const [gridRef, gridSize] = useSize<HTMLDivElement>();
  // 開始・締切の印も、予定と同じ決まりで行に詰める
  const calEvents = [...store.visibleEvents, ...store.taskMarkers(false, true)];
  const fullRows = weeks.map((w) => SpanLayout.rows(calEvents, w));
  const lay = useMonthLayout(weeks, fullRows, gridSize, annivMap, p.summaryOn);
  const labels = Rules.weekdayLabels(p.startMonday);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", position: "relative", background: env.background }}>
      <MonthWatermark number={ym.month} />
      <div style={{ display: "flex", height: LayoutMath.weekdayHeaderH - 1, position: "relative" }}>
        {labels.map((label, i) => {
          const dow = p.startMonday ? (i + 1) % 7 : i;
          return (
            <span key={i} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 500, color: dow === 0 ? "var(--sunday)" : dow === 6 ? "var(--saturday)" : "var(--secondary-label)" }}>
              {label}
            </span>
          );
        })}
      </div>
      <Divider />
      <div ref={gridRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", scrollbarWidth: "none", position: "relative" }}>
        {gridSize.width > 0 &&
          weeks.map((cells, i) => (
            <div key={cells[0]}>
              <WeekBlock {...p} cells={cells} rows={lay.rows[i]} hidden={lay.hidden[i]} rowH={lay.heights[i]} barH={lay.barH} monthOrder={monthOrder} conflictDays={conflictDays} annivMap={annivMap} width={gridSize.width} isHoliday={isHoliday} />
              {i < weeks.length - 1 && <Divider />}
            </div>
          ))}
      </div>
      {/* 共有カレンダーには、月計も週計も出さない */}
      {!env.isSharedView && (
        <div style={{ borderTop: "0.5px solid var(--separator)", position: "relative" }}>
          <SummaryStrip label="月計" totals={monthTotals} emptyText="データなし" fill="var(--accent-soft)" fontSize={10} height={monthStripH} />
        </div>
      )}
    </div>
  );
}

export function Divider({ vertical }: { vertical?: boolean }) {
  return vertical
    ? <div style={{ width: 0.5, alignSelf: "stretch", background: "var(--separator)" }} />
    : <div style={{ height: 1, transform: "scaleY(0.5)", background: "var(--separator)", flex: "none" }} />;
}

/** 背面に敷く巨大な月数字(薄く、タップを通す) */
function MonthWatermark({ number }: { number: number }) {
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", overflow: "hidden" }}>
      <span style={{ fontSize: "min(240px, 60vw)", fontWeight: 700, color: "var(--label)", opacity: 0.06, lineHeight: 1 }}>{number}</span>
    </div>
  );
}

interface Layout {
  barH: number;
  /** 週ごとに、表示するバーの行 */
  rows: BarSpan[][][];
  /** 週ごとの、日ごとの「入りきらない」件数 */
  hidden: number[][];
  heights: number[];
}

/**
 * 月の週ごとの高さとバー。予定の少ない週は必要なぶんだけにして、浮いた高さを多い週に回す。
 * それでも収まらないとき、「+件数」なら、出す本数を全部の週でそろえて減らす。「縦にスクロール」なら、全部出す
 */
function useMonthLayout(weeks: string[][], fullRows: BarSpan[][][], size: { width: number; height: number }, annivMap: Record<string, Anniversary[]>, summaryOn: boolean): Layout {
  const { family } = useBarFont();
  const [monthDelta] = usePref(BarFontSize.monthKey, 0);
  const [monthTitleDelta] = usePref(BarFontSize.monthTitleKey, 0);
  const [thickness] = usePref(BarFontSize.thicknessKey, 0);
  const [scrollOnOverflow] = usePref(BarFontSize.scrollKey, false);
  const n = Math.max(1, weeks.length);
  const strip = summaryOn ? stripH : 0;
  // 週の間の区切り線の太さは 1px ぶん
  const divH = 1 / (window.devicePixelRatio || 1);
  const avail = size.height - (n - 1) * divH;
  const colW = size.width / 7;
  // バーの太さ: 設定があればそれ。なければ、予定3本ぶんが入る太さ。どちらも、文字が入る太さより細くはしない
  const baseFit = fitSize(colW - 2 - BarFontSize.sidePadding, family);
  const fontPx = Math.max(5, baseFit + Math.max(monthDelta, monthTitleDelta));
  const minBar = BarFontSize.minBar(fontPx);
  const minRow = avail / n;
  const autoBar = Math.min(20, Math.max(11, Math.floor((minRow - stripH - numH - bottomPad) / 3) - 1));
  const barH = Math.max(thickness > 0 ? thickness : autoBar, minBar);
  const moreH = 10;
  const floorH = numH + bottomPad + strip;

  const shown = (i: number, cap: number | null) => (cap === null ? fullRows[i] : fullRows[i].slice(0, cap));
  const heights = (cap: number | null) =>
    weeks.map((_, i) => {
      const rows = shown(i, cap);
      const hasHidden = cap !== null && fullRows[i].length > cap;
      return Math.max(floorH, neededHeight(weeks[i], rows, barH, strip, annivMap)) + (hasHidden ? moreH : 0);
    });
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

  let cap: number | null = null;
  let base = heights(null);
  if (!scrollOnOverflow && sum(base) > avail) {
    let c = Math.max(1, Math.max(1, ...fullRows.map((r) => r.length)));
    while (c > 1 && sum(heights(c)) > avail) c -= 1;
    cap = c;
    base = heights(c);
  }
  // 余った高さは、少ない週から順にそろえて配る
  const level = levelingHeight(base, avail);
  const rows = weeks.map((_, i) => shown(i, cap));
  const covering = (list: BarSpan[][], col: number) => list.reduce((s, row) => s + row.filter((x) => x.col <= col && col < x.col + x.span).length, 0);
  const hidden = weeks.map((_, i) => Array.from({ length: 7 }, (_, col) => covering(fullRows[i], col) - covering(rows[i], col)));
  return { barH, rows, hidden, heights: base.map((h) => Math.max(h, level)) };
}

/** 1週ぶんに必要な高さ。記念日のアイコンがある日は、その日のバーの下にもう1本ぶん確保する */
function neededHeight(cells: string[], rows: BarSpan[][], barH: number, strip: number, annivMap: Record<string, Anniversary[]>): number {
  const lane = barH + barGap;
  let h = numH + rows.length * lane + bottomPad + strip;
  cells.forEach((d, col) => {
    if (!annivMap[d]) return;
    const used = usedLanes(rows, col);
    if (used > 0) h = Math.max(h, numH + used * lane + stripH);
  });
  return h;
}

function usedLanes(rows: BarSpan[][], col: number): number {
  let used = 0;
  rows.forEach((row, r) => {
    if (row.some((x) => x.col <= col && col < x.col + x.span)) used = Math.max(used, r + 1);
  });
  return used;
}

function WeekBlock(p: CalendarPageProps & { cells: string[]; rows: BarSpan[][]; hidden: number[]; rowH: number; barH: number; monthOrder: string[]; conflictDays: Set<string>; annivMap: Record<string, Anniversary[]>; width: number; isHoliday: (d: string) => boolean }) {
  const store = useStore();
  const env = useCalendarEnv();
  const h = p.summaryOn ? p.rowH - stripH : p.rowH;
  return (
    <div>
      <WeekCells {...p} height={h} />
      {p.summaryOn && (
        <div style={{ borderTop: "0.5px solid var(--separator)" }}>
          <SummaryStrip label="週計" totals={store.totals(p.cells[0], p.cells[6], p.isHoliday, p.monthOrder)} emptyText="-" fill={env.background} fontSize={9.5} height={stripH} />
        </div>
      )}
    </div>
  );
}

function WeekCells(p: CalendarPageProps & { cells: string[]; rows: BarSpan[][]; hidden: number[]; barH: number; conflictDays: Set<string>; annivMap: Record<string, Anniversary[]>; width: number; height: number; isHoliday: (d: string) => boolean }) {
  const store = useStore();
  const d = useDrag();
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const w = p.width / 7;
  const colOf = (x: number) => Math.min(6, Math.max(0, Math.floor(x / w)));
  useDropZone(ref, {
    resolve: (pt) => (w > 0 ? p.cells[colOf(pt.x)] : null),
    cellRect: (pt) => ({ x: colOf(pt.x) * w, y: 0, width: w, height: p.height }),
    onHover: setDropTarget,
    onDrop: p.onDropEvent,
  });
  return (
    <div ref={ref} style={{ position: "relative", height: p.height, overflow: "hidden" }}>
      <div style={{ display: "flex", height: "100%" }}>
        {p.cells.map((ds) => (
          <DayCell key={ds} {...p} ds={ds} conflict={p.conflictDays.has(ds)} annivs={p.annivMap[ds] ?? []} cellW={w} isDrop={dropTarget === ds} />
        ))}
      </div>
      <SpanBars rows={p.rows} colW={w} barH={p.barH} compactFont leading={0} gap={barGap} top={numH}
        onTap={(ev, col) => p.onTapEvent(ev, p.cells[Math.min(6, Math.max(0, col))])} onEdit={p.onSelectEvent} />
      {/* 入りきらなかった予定の数(「+件数」) */}
      <div style={{ position: "absolute", inset: 0, display: "flex", pointerEvents: "none" }}>
        {p.cells.map((ds, i) => (
          <div key={ds} style={{ width: w, height: "100%", display: "flex", alignItems: "flex-end" }}>
            {p.hidden[i] > 0 && <span style={{ fontSize: 9, fontWeight: 700, color: "var(--secondary-label)", paddingLeft: 4, paddingBottom: 1 }}>+{p.hidden[i]}</span>}
          </div>
        ))}
      </div>
      <MovePreview cells={p.cells} rows={p.rows} colW={w} barH={p.barH} pendingId={d.pendingId} pendingDate={d.pendingDate} store={store} />
    </div>
  );
}

/** 移動/コピーの選択中、移動先の日の、いま見えている予定の下に、移動後の予定を点線の縁取りのバーで出す */
function MovePreview({ cells, rows, colW, barH, pendingId, pendingDate, store }: { cells: string[]; rows: BarSpan[][]; colW: number; barH: number; pendingId: string | null; pendingDate: string | null; store: ReturnType<typeof useStore> }) {
  const env = useCalendarEnv();
  const { family } = useBarFont();
  if (!pendingId || !pendingDate) return null;
  const col = cells.indexOf(pendingDate);
  const m = col >= 0 ? store.dropPreview(pendingId, pendingDate) : null;
  if (!m) return null;
  const used = usedLanes(rows, col);
  return (
    <div
      style={{
        position: "absolute", left: col * colW + 1, top: numH + used * (barH + barGap), width: Math.max(8, colW - 2), height: barH,
        borderRadius: 4, border: `1.5px dashed ${m.color}`, background: `rgb(from ${m.color} r g b / 0.22)`, pointerEvents: "none",
        display: "flex", alignItems: "center", padding: "0 3px", overflow: "hidden",
      }}
    >
      <span style={{ fontFamily: family, fontWeight: 700, fontSize: 9, whiteSpace: "nowrap", color: eventText(m.color, env.scheme) }}>
        {barShowsTime(m) ? Rules.timeLabel(m) : m.title}
      </span>
    </div>
  );
}

function DayCell(p: CalendarPageProps & { ds: string; conflict: boolean; annivs: Anniversary[]; cellW: number; isDrop: boolean; isHoliday: (d: string) => boolean }) {
  const store = useStore();
  const d = useDrag();
  const { ds } = p;
  const inMonth = Rules.isSameMonth(ds, p.anchor);
  const type = Rules.dayType(ds, p.isHoliday(ds));
  const isToday = inMonth && ds === Rules.today();
  // ドラッグ中の予定を ds に置くと、時間つきの他の予定と重なるか
  const dropBad = p.isDrop && (() => {
    const m = d.draggingId ? store.dropPreview(d.draggingId, ds) : null;
    return m ? DropCheck.overlaps(m, store.events) : false;
  })();
  const bg = p.isDrop ? (dropBad ? "rgb(255 59 48 / 0.18)" : "var(--accent-soft)")
    : p.conflict ? "rgb(255 59 48 / 0.16)"
    : isToday ? "var(--accent-soft)"
    : inMonth ? "transparent" : "var(--tertiary-system-fill)";
  const gestures = useTapAndLongPress(() => p.onSelectDay(ds), () => p.onLongPressDay(ds), 0.45);
  return (
    <div
      {...gestures}
      style={{ width: p.cellW, height: "100%", position: "relative", background: bg, borderLeft: "0.5px solid rgb(from var(--separator) r g b / calc(alpha * 0.5))", paddingLeft: 4, touchAction: "pan-y" }}
    >
      <div style={{ display: "flex", alignItems: "center", height: numH }}>
        <span style={{ fontSize: 10, fontWeight: 500, color: isToday ? "var(--accent)" : dayTypeColor(type), opacity: inMonth ? 1 : 0.45 }}>{Rules.ymd(ds).day}</span>
        <span style={{ flex: 1 }} />
        {/* 給料日のコインはセルの右上の角に付ける。小さいので、カレンダー上では押せない(予定一覧の上のチップから開く) */}
        {store.hasPayday(ds) && <PaydayCoin />}
      </div>
      {p.selectedDate === ds && <div style={{ position: "absolute", inset: 0, border: "1.5px solid var(--accent)", pointerEvents: "none" }} />}
      {p.isDrop && <div style={{ position: "absolute", inset: 0, border: `2px dashed ${dropBad ? "var(--system-red)" : "var(--accent)"}`, pointerEvents: "none" }} />}
      {/* セルの幅を4等分した枠に1個ずつ、週計の行と同じ高さの帯で右下に右詰めで並べる */}
      <div style={{ position: "absolute", right: 0, bottom: 0, display: "flex", pointerEvents: "none" }}>
        {p.annivs.slice(0, 4).map((a) => (
          <span key={a.id} style={{ width: p.cellW / 4, height: stripH, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <AnniversaryIcon icon={a.icon} color={a.color} size={LayoutMath.slotIconSize} label={a.name} />
          </span>
        ))}
      </div>
    </div>
  );
}
