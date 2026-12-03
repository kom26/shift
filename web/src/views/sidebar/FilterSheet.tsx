import { Square, SquareCheck, SquareMinus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { labelNoneColor } from "../../core/eventLabel";
import { Store } from "../../core/store";
import { useOwnStore } from "../../state/app";
import { ColorDot } from "../common/icons";
import { Form, Row, Section } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet, type Detent } from "../common/Sheet";

type Mark = "off" | "partial" | "on";
const mark = (selected: number, total: number): Mark => (selected === 0 ? "off" : selected >= total ? "on" : "partial");

/** チェックの四角(on・一部・off) */
export function CheckBox({ mark }: { mark: Mark }) {
  const I = mark === "on" ? SquareCheck : mark === "partial" ? SquareMinus : Square;
  return <I size={22} color={mark === "off" ? "var(--secondary-label)" : "var(--accent)"} fill={mark === "off" ? "none" : "var(--accent)"} stroke={mark === "off" ? "currentColor" : "var(--on-accent)"} />;
}

/**
 * 絞り込み(FilterSheet)。「勤務予定」(職場ごと)と「通常予定」(ラベルごと)の 2 つのくくり。
 * くくりをタップすると中身がまとめて選ばれ、中身を 1 つずつ選ぶこともできる。何も選ばなければ全て表示する。
 * 「共有カレンダー」の段(自分のカレンダーに重ねる)は、shared に入れる(段階 2)
 */
export function FilterSheet({ open, onClose, shared }: { open: boolean; onClose: () => void; shared?: ReactNode }) {
  // いつも全画面まで広げて開く
  const [detent, setDetent] = useState<Detent>("large");
  return (
    <Sheet open={open} onClose={onClose} detents={["medium", "large"]} detent={detent} onDetentChange={setDetent}>
      <Filter shared={shared} />
    </Sheet>
  );
}

function Filter({ shared }: { shared?: ReactNode }) {
  const store = useOwnStore();
  const { close } = useSheet();
  const wCounts: Record<string, number> = {};
  const lCounts: Record<string, number> = {};
  for (const ev of store.events) {
    const w = store.workplace(ev);
    if (w) wCounts[w.id] = (wCounts[w.id] ?? 0) + 1;
    else {
      const k = ev.labelId ?? Store.noLabelKey;
      lCounts[k] = (lCounts[k] ?? 0) + 1;
    }
  }
  const labelKeys = [...store.labels.map((l) => l.id), Store.noLabelKey];
  const groupRow = (title: string, m: Mark, action: () => void) => (
    <Row onClick={action}><CheckBox mark={m} /><span style={{ fontSize: 16, fontWeight: 600 }}>{title}</span></Row>
  );
  const childRow = (name: string, color: string, count: number, checked: boolean, action: () => void, last?: boolean) => (
    <Row onClick={action} last={last} style={{ paddingLeft: 36 }}>
      <CheckBox mark={checked ? "on" : "off"} />
      <ColorDot hex={color} size={14} />
      <span>{name}</span>
      <span style={{ color: "var(--secondary-label)" }}>{count}件</span>
    </Row>
  );
  return (
    <>
      <NavBar title="絞り込み" leading={<BarButton disabled={!store.isFiltering} onClick={() => store.clearFilters()}>すべて表示</BarButton>}
        trailing={<BarButton bold onClick={close}>完了</BarButton>} />
      <Form>
        {store.workplaces.length > 0 && (
          <Section>
            {groupRow("勤務予定", mark(store.checkedWorkplaces.size, store.workplaces.length), () => store.setWorkplaceGroup(store.checkedWorkplaces.size < store.workplaces.length))}
            {store.workplaces.map((w, i) => childRow(w.name, w.color, wCounts[w.id] ?? 0, store.checkedWorkplaces.has(w.id), () => store.toggleWorkplaceFilter(w.id), i === store.workplaces.length - 1))}
          </Section>
        )}
        <Section>
          {groupRow("通常予定", mark(store.checkedLabels.size, labelKeys.length), () => store.setLabelGroup(store.checkedLabels.size < labelKeys.length))}
          {store.labels.map((l) => childRow(l.name, l.color, lCounts[l.id] ?? 0, store.checkedLabels.has(l.id), () => store.toggleLabelFilter(l.id)))}
          {childRow("指定なし", labelNoneColor, lCounts[Store.noLabelKey] ?? 0, store.checkedLabels.has(Store.noLabelKey), () => store.toggleLabelFilter(Store.noLabelKey), true)}
        </Section>
        {shared}
      </Form>
    </>
  );
}
