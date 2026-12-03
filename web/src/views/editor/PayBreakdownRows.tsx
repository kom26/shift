import type { ReactNode } from "react";
import { Money } from "../../core/money";
import type { PayBreakdown } from "../../core/payCalculator";
import { Rules } from "../../core/rules";
import { Row } from "../common/Form";

/**
 * 見込み給与の内訳の行(PayBreakdownRows)。予定追加画面と、給料日の職場別の詳細で使う。
 * 一律加給・調整給の行だけは使う側が差し込む(予定追加では入力欄、給料日では表示のみ)
 */
export function PayBreakdownRows({ p, transportLabel = "交通費(往復)", adjustment }: { p: PayBreakdown; transportLabel?: string; adjustment: ReactNode }) {
  const row = (label: string, minutes: number, amount: number) => (
    <LabeledRow label={`${label}(${Rules.formatHours(minutes / 60)})`} value={Money.yen(amount)} small />
  );
  return (
    <>
      <Row>
        <span style={{ flex: 1 }}>見込み給与</span>
        <span style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{Money.yen(p.total)}</span>
      </Row>
      {row("基本給", p.netMinutes, p.base)}
      {p.night > 0 && row("深夜割増", p.nightMinutes, p.night)}
      {p.overtime > 0 && row("残業割増", p.overtimeMinutes, p.overtime)}
      {row("曜日加給", p.bonusMinutes, p.bonus)}
      {adjustment}
      {p.transport > 0 && <LabeledRow label={transportLabel} value={Money.yen(p.transport)} small />}
      <LabeledRow label="実労働" value={Rules.formatHours(p.netMinutes / 60)} small last />
    </>
  );
}

/** LabeledContent(名前と、右に灰色の値) */
export function LabeledRow({ label, value, small, last }: { label: ReactNode; value: ReactNode; small?: boolean; last?: boolean }) {
  return (
    <Row last={last} style={small ? { fontSize: 13 } : undefined}>
      <span style={{ flex: 1 }}>{label}</span>
      <span style={{ color: "var(--secondary-label)", fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </Row>
  );
}
