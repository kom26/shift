import { Rules } from "../../core/rules";
import type { ShiftEvent } from "../../core/shiftEvent";
import { EventBar, useBarSizes } from "../calendar/EventBar";

/**
 * 予定編集画面のプレビュー(BarLookPreview)。月カレンダーでこの予定のバーがどう見えるかを、予定の日付で見せる。
 * 1日: 1マス / 2日: 2マス / 3日: 3マス / 4日以上: 最初と最後の日だけ見せて、間は「〜」で省略する
 */
export function BarLookPreview({ event }: { event: ShiftEvent }) {
  const barH = 18;
  // 月カレンダーの1マスと同じ幅(画面を7等分)
  const colW = Math.floor(window.innerWidth / 7);
  const omittedW = Math.round(colW * 0.7);
  const { fontSize, titleSize } = useBarSizes(colW, true);
  type Col = { day: string | null } | "omitted";
  const columns: Col[] = (() => {
    const s = event.startDate;
    if (!s) return [{ day: null }];
    const e = event.endDate ?? s;
    const days = Math.max(1, Rules.daysBetween(s, e) + 1);
    if (days === 1) return [{ day: s }];
    if (days === 2) return [{ day: s }, { day: e }];
    if (days === 3) return [{ day: s }, { day: Rules.addDays(s, 1) }, { day: e }];
    return [{ day: s }, "omitted", { day: e }];
  })();
  const width = (c: Col) => (c === "omitted" ? omittedW : colW);
  const total = columns.reduce((s, c) => s + width(c), 0);
  return (
    <div aria-label="カレンダー上の見た目のプレビュー"
      style={{ width: total, background: "var(--system-background)", boxShadow: "inset 0 0 0 0.5px rgb(from var(--separator) r g b / calc(alpha * 0.5))", paddingBottom: 4, display: "flex", flexDirection: "column", gap: 2, flex: "none" }}>
      <div style={{ display: "flex" }}>
        {columns.map((c, i) => (
          <span key={i} style={{ width: width(c), height: 15, fontSize: 10, fontWeight: 500, color: "var(--secondary-label)", borderLeft: "0.5px solid rgb(from var(--separator) r g b / calc(alpha * 0.5))", display: "flex", alignItems: "center", justifyContent: c === "omitted" ? "center" : "flex-start", paddingLeft: c === "omitted" ? 0 : 4 }}>
            {c === "omitted" ? "〜" : c.day ? Rules.ymd(c.day).day : ""}
          </span>
        ))}
      </div>
      <div style={{ paddingLeft: 1 }}>
        <EventBar span={{ event, col: 0, span: 1, isStart: true, isEnd: true }} height={barH} fontSize={fontSize} titleSize={titleSize} width={Math.max(0, total - 2)} />
      </div>
    </div>
  );
}
