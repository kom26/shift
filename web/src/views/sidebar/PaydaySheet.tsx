import { Money } from "../../core/money";
import { Rules } from "../../core/rules";
import type { PaymentRow } from "../../core/store";
import { isDaily } from "../../core/workplace";
import { useApp, useOwnStore } from "../../state/app";
import { ColorDot } from "../common/icons";
import { Form, Row, Section } from "../common/Form";
import { NavStack, useNav } from "../common/NavStack";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { LabeledRow, PayBreakdownRows } from "../editor/PayBreakdownRows";
import { PageBar } from "./WorkplacePages";

const short = (ds: string) => {
  const p = Rules.ymd(ds);
  return `${p.month}/${p.day}`;
};

/** その日の給料(PaydaySheet)。職場ごとの金額と、合計。職場を押すと内訳 */
export function PaydaySheet({ date, onClose }: { date: string | null; onClose: () => void }) {
  return (
    <Sheet open={date !== null} onClose={onClose} detents={["medium", "large"]}>
      {date && <NavStack><Payday date={date} /></NavStack>}
    </Sheet>
  );
}

function Payday({ date }: { date: string }) {
  const store = useOwnStore();
  const { holidays } = useApp();
  const { close } = useSheet();
  const nav = useNav();
  const rows = store.payments(date, (d) => holidays.name(d) !== null);
  return (
    <>
      <NavBar title={`${short(date)} の給料`} trailing={<BarButton bold onClick={close}>完了</BarButton>} />
      <Form>
        <Section>
          {rows.length === 0 ? (
            <Row last><span style={{ color: "var(--secondary-label)" }}>この日に給料が入る職場はありません</span></Row>
          ) : (
            <>
              {rows.map((r) => (
                <Row key={r.workplace.id} chevron onClick={() => nav.push(<PaydayDetail row={r} />)}>
                  <ColorDot hex={r.workplace.color} size={10} />
                  <div style={{ flex: 1 }}>
                    <div>{r.workplace.name}</div>
                    <div style={{ fontSize: 12, color: "var(--secondary-label)" }}>{short(r.start)}〜{short(r.end)}</div>
                  </div>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{Money.yen(r.amount)}</span>
                </Row>
              ))}
              <Row last>
                <span style={{ flex: 1, fontWeight: 700 }}>合計</span>
                <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{Money.yen(rows.reduce((s, r) => s + r.amount, 0))}</span>
              </Row>
            </>
          )}
        </Section>
      </Form>
    </>
  );
}

/** 職場ごとの給料の内訳(予定追加の見込み給与と同じ並び。期間内の予定の合計) */
function PaydayDetail({ row }: { row: PaymentRow }) {
  return (
    <>
      <PageBar title={row.workplace.name} />
      <Form>
        {isDaily(row.workplace) ? (
          <>
            <Section>
              <Row>
                <span style={{ flex: 1 }}>給料</span>
                <span style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{Money.yen(row.amount)}</span>
              </Row>
              <LabeledRow small label="出勤" value={`${row.items.length}日`} last />
            </Section>
            <Section header="日給の内訳">
              {row.items.map((it, i) => (
                <Row key={it.id} last={i === row.items.length - 1}>
                  <div style={{ flex: 1 }}>
                    <div>{short(it.date)}</div>
                    {it.label && <div style={{ fontSize: 12, color: "var(--secondary-label)" }}>{it.label}</div>}
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontVariantNumeric: "tabular-nums" }}>{Money.yen(it.amount)}</div>
                    {it.minutes > 0 && <div style={{ fontSize: 12, color: "var(--secondary-label)" }}>{Money.yen((it.amount * 60) / it.minutes)}/時</div>}
                  </div>
                </Row>
              ))}
            </Section>
          </>
        ) : (
          <Section footer={`${short(row.start)}〜${short(row.end)}の勤務分`}>
            <PayBreakdownRows p={row.breakdown} transportLabel="交通費"
              adjustment={row.breakdown.adjustment !== 0 && <LabeledRow small label="一律加給・調整給" value={Money.yen(row.breakdown.adjustment)} />} />
          </Section>
        )}
      </Form>
    </>
  );
}
