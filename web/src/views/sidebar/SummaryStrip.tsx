import type { ColorTotal } from "../../core/store";
import { Rules } from "../../core/rules";
import { ColorDot } from "../common/icons";

/**
 * 週計・月計の帯(SummaryStrip.swift)。横にあふれたら、帯の中で横にスクロールする
 * (そのときは、ページ送りのスワイプを止める: data-pager-lock)
 */
export function SummaryStrip({ label, totals, emptyText, fill = "transparent", labelColor = "var(--secondary-label)", fontSize = 11, height }: {
  label?: string; totals: ColorTotal[]; emptyText: string; fill?: string; labelColor?: string; fontSize?: number; height: number;
}) {
  return (
    <div
      data-pager-lock
      style={{ height, background: fill, overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none", display: "flex", alignItems: "center", touchAction: "pan-x" }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 12px", whiteSpace: "nowrap", flex: "none" }}>
        {label && <span style={{ fontSize: fontSize - 1, fontWeight: 600, color: labelColor }}>{label}</span>}
        {totals.length === 0 ? (
          <span style={{ fontSize, color: "var(--secondary-label)" }}>{emptyText}</span>
        ) : (
          <>
            {totals.map((t) => (
              <span key={t.key} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <ColorDot hex={t.color} size={8} />
                <span style={{ fontSize }}>{t.title}</span>
                <span style={{ fontSize, fontWeight: 600 }}>{Rules.formatHours(t.hours)}</span>
              </span>
            ))}
            {totals.length > 1 && (
              <span style={{ fontSize, fontWeight: 700 }}>合計 {Rules.formatHours(totals.reduce((s, t) => s + t.hours, 0))}</span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
