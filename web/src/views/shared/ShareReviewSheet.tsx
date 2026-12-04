import { CheckCircle2, ChevronLeft, ChevronRight, Square, SquareCheck } from "lucide-react";
import { useState } from "react";
import { Rules } from "../../core/rules";
import { SpanLayout } from "../../core/spanLayout";
import type { SharedCalendar } from "../../sync/calendarService";
import { Shared, type ShareChange } from "../../sync/sharedEvent";
import { useApp, useObserve, usePref } from "../../state/app";
import { useBarFont } from "../appFont";
import { BarFontSize } from "../calendar/barFontSize";
import { EventBar } from "../calendar/EventBar";
import { fitSize } from "../calendar/fixedWidthTime";
import { showDialog } from "../common/Dialog";
import { useSize } from "../common/hooks";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";

type Kind = ShareChange["kind"];
const tint: Record<Kind, string> = { added: "var(--delta-up)", changed: "var(--alarm)", removed: "var(--delta-down)" };

const firstOfMonth = (ds: string) => {
  const p = Rules.ymd(ds);
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-01`;
};

/** その変更がかかる月(日をまたぐ予定は、またいだ月すべて) */
function months(c: ShareChange): string[] {
  const first = firstOfMonth(c.event.startDate);
  const last = firstOfMonth(c.event.endDate);
  const out = [first];
  let m = first;
  while (m < last && out.length < 24) {
    m = Rules.addMonths(m, 1);
    out.push(m);
  }
  return out;
}

function dayText(ds: string): string {
  const p = Rules.ymd(ds);
  return `${p.month}/${p.day}`;
}

function rowTitle(c: ShareChange): string {
  const e = c.event;
  const time = !e.allDay && e.startTime !== null ? `${e.startTime ?? ""}-${e.endTime ?? ""} ` : "";
  return time + (e.title || e.name);
}

/**
 * 手動共有の確認(ShareReviewSheet)。いま共有されている内容と比べて、追加・変更・共有から消える予定をカレンダーで見て、
 * 許可した分だけ共有する。チェックを外した変更は、今回は共有されず、未共有のまま残る
 */
export function ShareReviewSheet({ calendar, open, onClose }: { calendar: SharedCalendar; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} background="var(--system-background)">
      {open && <Review calendar={calendar} />}
    </Sheet>
  );
}

function Review({ calendar }: { calendar: SharedCalendar }) {
  const { publisher, calendars } = useApp();
  useObserve(publisher);
  useObserve(calendars);
  const { close } = useSheet();
  const [startMonday] = usePref("startMonday", false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const latest = calendars.calendars.find((c) => c.id === calendar.id) ?? calendar;
  const changes = publisher.pending[calendar.id] ?? [];
  const selected = changes.filter((c) => !excluded.has(c.event.id));
  const counts: Record<string, number> = {};
  for (const c of changes) for (const m of months(c)) counts[m] = (counts[m] ?? 0) + 1;
  const monthCounts = Object.keys(counts).sort().map((m) => ({ month: m, count: counts[m] }));
  const [month, setMonth] = useState(() => monthCounts[0]?.month ?? firstOfMonth(Rules.today()));
  const count = (k: Kind) => changes.filter((c) => c.kind === k).length;
  const toggle = (id: string) => setExcluded((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  const send = async () => {
    setSending(true);
    const ok = await publisher.share(selected, latest);
    setSending(false);
    if (ok) close();
    else await showDialog({ title: "共有できませんでした", message: "通信を確かめて、もう一度試してください。", buttons: [{ label: "OK", bold: true }] });
  };

  const chip = (text: string, color: string) => (
    <span style={{ fontSize: 12, fontWeight: 700, color, padding: "5px 10px", borderRadius: 999, background: `rgb(from ${color} r g b / 0.14)` }}>{text}</span>
  );

  const p = Rules.ymd(month);
  return (
    <>
      <NavBar title="共有の確認" leading={<BarButton onClick={close}>キャンセル</BarButton>} />
      {changes.length === 0 ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <CheckCircle2 size={36} color="var(--delta-up)" />
          <div style={{ fontSize: 15, fontWeight: 600 }}>共有していない変更はありません</div>
        </div>
      ) : (
        <>
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 12, color: "var(--secondary-label)" }}>下記変更が共有カレンダーに反映されます。</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {count("added") > 0 && chip(`＋ 追加 ${count("added")}`, tint.added)}
              {count("changed") > 0 && chip(`変更 ${count("changed")}`, tint.changed)}
              {count("removed") > 0 && chip(`共有から消える ${count("removed")}`, tint.removed)}
            </div>
            {/* 変更のある月。タップでその月へ */}
            <div style={{ display: "flex", gap: 6, overflowX: "auto", scrollbarWidth: "none" }}>
              {monthCounts.map((item) => {
                const on = item.month === month;
                return (
                  <button key={item.month} type="button" onClick={() => setMonth(item.month)}
                    style={{ flex: "none", fontSize: 11, fontWeight: 700, padding: "4px 10px", borderRadius: 999, color: on ? "var(--on-accent)" : "var(--label)", background: on ? "var(--accent)" : "var(--tertiary-system-fill)" }}>
                    {Rules.ymd(item.month).month}月 {item.count}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", alignItems: "center" }}>
              <button type="button" aria-label="前の月" onClick={() => setMonth(Rules.addMonths(month, -1))} style={{ width: 36, height: 32, color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center" }}><ChevronLeft size={20} /></button>
              <span style={{ flex: 1, textAlign: "center", fontSize: 15, fontWeight: 700 }}>{p.year}年{p.month}月</span>
              <button type="button" aria-label="次の月" onClick={() => setMonth(Rules.addMonths(month, 1))} style={{ width: 36, height: 32, color: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center" }}><ChevronRight size={20} /></button>
            </div>
            <MonthGrid month={month} changes={changes} excluded={excluded} startMonday={startMonday} />
            <div style={{ display: "flex", gap: 12, fontSize: 10, color: "var(--secondary-label)" }}>
              {(["added", "changed", "removed"] as Kind[]).map((k) => (
                <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 12, height: 8, flex: "none", borderRadius: 2, border: `1.5px solid ${tint[k]}` }} />
                  {k === "added" ? "追加" : k === "changed" ? "変更" : "消える"}
                </span>
              ))}
            </div>
            {([["added", "追加される予定"], ["changed", "変わる予定"], ["removed", "共有から消える予定"]] as [Kind, string][]).map(([kind, title]) => {
              const items = changes.filter((c) => c.kind === kind);
              if (!items.length) return null;
              return (
                <div key={kind} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: tint[kind], paddingTop: 4 }}>{title}</div>
                  {items.map((c) => {
                    const off = excluded.has(c.event.id);
                    const I = off ? Square : SquareCheck;
                    return (
                      <button key={c.event.id} type="button" onClick={() => toggle(c.event.id)} role="checkbox" aria-checked={!off}
                        style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 40, textAlign: "left" }}>
                        <I size={22} color={off ? "var(--secondary-label)" : "var(--accent)"} fill={off ? "none" : "var(--accent)"} stroke={off ? "currentColor" : "var(--on-accent)"} />
                        <span style={{ flex: 1, minWidth: 0, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: kind === "removed" ? "line-through" : "none", color: kind === "removed" ? "var(--secondary-label)" : "var(--label)" }}>
                          {rowTitle(c)}
                        </span>
                        <span style={{ fontSize: 12, color: "var(--secondary-label)" }}>{dayText(c.event.startDate)}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <div style={{ padding: "10px 16px calc(14px + var(--safe-bottom))", borderTop: "0.5px solid var(--separator)", display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
            <button type="button" onClick={() => void send()} disabled={!selected.length || sending}
              style={{ width: "100%", minHeight: 50, borderRadius: 14, fontSize: 16, fontWeight: 700, color: "var(--on-accent)", background: "var(--accent)", opacity: !selected.length || sending ? 0.4 : 1 }}>
              {sending ? "共有しています…" : `この内容で共有する(${selected.length}件)`}
            </button>
            <span style={{ fontSize: 11, color: "var(--secondary-label)" }}>チェックを外した変更は今回は共有されません。</span>
          </div>
        </>
      )}
    </>
  );
}

const barH = 15;
const barGap = 2;
const maxLanes = 3;

function MonthGrid({ month, changes, excluded, startMonday }: { month: string; changes: ShareChange[]; excluded: Set<string>; startMonday: boolean }) {
  const p = Rules.ymd(month);
  const weeks = Rules.monthGrid(p.year, p.month, startMonday);
  return (
    <div style={{ borderRadius: 8, overflow: "hidden", padding: 1, background: "rgb(from var(--separator) r g b / 0.5)", display: "flex", flexDirection: "column", gap: 1 }}>
      <div style={{ display: "flex", gap: 1, background: "var(--system-background)" }}>
        {Rules.weekdayLabels(startMonday).map((l) => <span key={l} style={{ flex: 1, textAlign: "center", fontSize: 10, color: "var(--secondary-label)" }}>{l}</span>)}
      </div>
      {weeks.map((w) => <WeekRow key={w[0]} week={w} month={month} changes={changes} excluded={excluded} />)}
    </div>
  );
}

/**
 * 1 週間ぶん。日をまたぐ予定は、本物のカレンダーと同じ 1 本のバーでつなげる。
 * 色・文字・角は本物のバーのまま、追加・変更・消えるは、枠線の色と点線で区別する
 */
function WeekRow({ week, month, changes, excluded }: { week: string[]; month: string; changes: ShareChange[]; excluded: Set<string> }) {
  const [ref, size] = useSize<HTMLDivElement>();
  const { family } = useBarFont();
  const byId = new Map(changes.map((c) => [c.event.id, c] as const));
  const rows = SpanLayout.rows(changes.map((c) => Shared.shiftEvent(c.event)), week);
  const lanes = Math.min(rows.length, maxLanes);
  const hidden = rows.slice(maxLanes).flat();
  const height = Math.max(58, 16 + lanes * (barH + barGap) + (hidden.length ? 12 : 0));
  const colW = size.width / 7;
  const font = Math.max(5, fitSize(colW - 2 - BarFontSize.sidePadding, family));
  return (
    <div ref={ref} style={{ position: "relative", height, background: "var(--system-background)", overflow: "hidden" }}>
      <div style={{ display: "flex", height: "100%" }}>
        {week.map((ds, i) => {
          const inMonth = Rules.isSameMonth(ds, month);
          const more = hidden.filter((s) => Rules.dateInRange(ds, s.event.startDate ?? "", s.event.endDate)).length;
          return (
            <div key={ds} style={{ flex: 1, padding: 2, display: "flex", flexDirection: "column", borderLeft: i ? "0.5px solid rgb(from var(--separator) r g b / 0.5)" : "none" }}>
              <span style={{ fontSize: 9, color: "var(--secondary-label)", opacity: inMonth ? 1 : 0.4 }}>{Rules.ymd(ds).day}</span>
              <span style={{ flex: 1 }} />
              {more > 0 && <span style={{ fontSize: 8, fontWeight: 700, color: "var(--secondary-label)" }}>+{more}</span>}
            </div>
          );
        })}
      </div>
      {size.width > 0 && rows.slice(0, lanes).map((row, r) => row.map((s) => {
        const change = byId.get(s.event.id);
        if (!change) return null;
        const color = tint[change.kind];
        const w = Math.max(0, colW * s.span - 2);
        const radius = `${s.isStart ? 4 : 0}px ${s.isEnd ? 4 : 0}px ${s.isEnd ? 4 : 0}px ${s.isStart ? 4 : 0}px`;
        return (
          <div key={s.event.id + "-" + s.col} style={{
            position: "absolute", left: colW * s.col + 1, top: 14 + r * (barH + barGap), width: w, height: barH,
            opacity: excluded.has(change.event.id) ? 0.35 : change.kind === "removed" ? 0.7 : 1,
          }}>
            <EventBar span={s} height={barH} fontSize={font} width={w} />
            <span style={{ position: "absolute", inset: 0, borderRadius: radius, border: `1.2px ${change.kind === "changed" ? "solid" : "dashed"} ${color}`, pointerEvents: "none" }} />
          </div>
        );
      }))}
    </div>
  );
}
