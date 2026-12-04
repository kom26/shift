import { Square, SquareCheck, SquareMinus } from "lucide-react";
import { useState } from "react";
import { labelNoneColor } from "../../core/eventLabel";
import { Store } from "../../core/store";
import { useApp, useObserve, useOwnStore } from "../../state/app";
import { CalendarIcon, type SharedCalendar } from "../../sync/calendarService";
import { calendarKey } from "../../sync/sharedEvent";
import { UserAvatar } from "../common/UserAvatar";
import { CalendarIconView } from "../shared/calendarIcons";
import type { ReactNode } from "react";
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
 * 「共有カレンダー」の段で、共有カレンダーを自分のカレンダーに重ねる
 */
export function FilterSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  // いつも全画面まで広げて開く
  const [detent, setDetent] = useState<Detent>("large");
  return (
    <Sheet open={open} onClose={onClose} detents={["medium", "large"]} detent={detent} onDetentChange={setDetent}>
      <Filter />
    </Sheet>
  );
}

function Filter() {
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
  const childRow = (name: string, color: string, count: number, checked: boolean, action: () => void, last?: boolean, key?: string) => (
    <Row key={key ?? name} onClick={action} last={last} style={{ paddingLeft: 36 }}>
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
            {store.workplaces.map((w, i) => childRow(w.name, w.color, wCounts[w.id] ?? 0, store.checkedWorkplaces.has(w.id), () => store.toggleWorkplaceFilter(w.id), i === store.workplaces.length - 1, w.id))}
          </Section>
        )}
        <Section>
          {groupRow("通常予定", mark(store.checkedLabels.size, labelKeys.length), () => store.setLabelGroup(store.checkedLabels.size < labelKeys.length))}
          {store.labels.map((l) => childRow(l.name, l.color, lCounts[l.id] ?? 0, store.checkedLabels.has(l.id), () => store.toggleLabelFilter(l.id), undefined, l.id))}
          {childRow("指定なし", labelNoneColor, lCounts[Store.noLabelKey] ?? 0, store.checkedLabels.has(Store.noLabelKey), () => store.toggleLabelFilter(Store.noLabelKey), true)}
        </Section>
        <SharedOverlaySection />
      </Form>
    </>
  );
}

/** 共有カレンダーの段。チェックした共有カレンダーの予定を、自分のカレンダーに重ねる。重ねているものは、共有予定と参加者ごとに選べる */
function SharedOverlaySection() {
  const { calendars, sharedView } = useApp();
  useObserve(calendars);
  useObserve(sharedView);
  const cals = calendars.calendars.filter((c) => c.status === "active");
  if (!cals.length) return null;
  const overlaid = cals.filter((c) => sharedView.isOverlaid(c.id)).length;
  /** 共有カレンダーの「共有予定」と参加者のキー(重ねる・重ねないの項目) */
  const keys = (c: SharedCalendar) => [calendarKey, ...sharedView.overlayMemberList(c.id).map((m) => m.id)];
  const calendarMark = (c: SharedCalendar): Mark => {
    if (!sharedView.isOverlaid(c.id)) return "off";
    return keys(c).every((k) => sharedView.isOverlayItemShown(k, c.id)) ? "on" : "partial";
  };
  const itemRow = (key: string, c: SharedCalendar, count: number, label: ReactNode) => {
    const shown = sharedView.isOverlayItemShown(key, c.id);
    return (
      <Row key={c.id + key} onClick={() => sharedView.setOverlayItem(key, c.id, !shown, keys(c))} style={{ paddingLeft: 60 }}>
        <CheckBox mark={shown ? "on" : "off"} />
        {label}
        <span style={{ color: "var(--secondary-label)" }}>{count}件</span>
      </Row>
    );
  };
  return (
    <Section footer="チェックした共有カレンダーの予定を、自分のカレンダーに重ねて表示します。共有予定や参加者ごとに選べます。">
      <Row onClick={() => sharedView.setOverlay(cals.map((c) => c.id), overlaid < cals.length)} last={false}>
        <CheckBox mark={mark(overlaid, cals.length)} /><span style={{ fontSize: 16, fontWeight: 600 }}>共有カレンダー</span>
      </Row>
      {cals.map((c, i) => {
        const counts = sharedView.overlayCounts[c.id] ?? {};
        const isLast = i === cals.length - 1;
        return (
          <div key={c.id}>
            {/* 一部だけ重ねているときは、すべて重ねる。それ以外は、重ねる・外すを切り替える */}
            <Row onClick={() => sharedView.setOverlay([c.id], calendarMark(c) !== "on")} style={{ paddingLeft: 36 }} last={isLast && !sharedView.isOverlaid(c.id)}>
              <CheckBox mark={calendarMark(c)} />
              <CalendarIconView icon={c.icon || CalendarIcon.defaultName} size={20} />
              <span>{c.name}</span>
            </Row>
            {/* 重ねている共有カレンダーは、下に「共有予定」と参加者を出して、項目ごとに選べる */}
            {sharedView.isOverlaid(c.id) && (
              <>
                {itemRow(calendarKey, c, counts[calendarKey] ?? 0, <><CalendarIconView icon={c.icon || CalendarIcon.defaultName} size={18} /><span>共有予定</span></>)}
                {sharedView.overlayMemberList(c.id).map((m) => itemRow(m.id, c, counts[m.id] ?? 0, <><UserAvatar uid={m.id} name={m.displayName} avatar={m.avatar} size={20} /><span>{m.displayName || "名前なし"}</span></>))}
              </>
            )}
          </div>
        );
      })}
    </Section>
  );
}
