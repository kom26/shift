import { ArrowUpDown, Check, ChevronRight, CircleCheck, CircleMinus, Circle, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { labelNoneColor, type EventLabel } from "../../core/eventLabel";
import { Rules } from "../../core/rules";
import type { ShiftEvent } from "../../core/shiftEvent";
import { useObserve, useOwnStore } from "../../state/app";
import { confirmDialog } from "../common/Dialog";
import { Form, Row, Section, SwipeRow } from "../common/Form";
import { ColorDot } from "../common/icons";
import { NavStack, useNav } from "../common/NavStack";
import { Popover } from "../common/Popover";
import { ReorderList } from "../common/ReorderList";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { EventEditor } from "../editor/EventEditor";
import { eventBackground } from "../theme";
import { LabelEditorSheet, newLabelDraft } from "./LabelEditor";

const secondary = { color: "var(--secondary-label)" } as const;
const weekdays = ["日", "月", "火", "水", "木", "金", "土"];

function Chevron() {
  return <ChevronRight size={14} strokeWidth={2.75} color="var(--tertiary-label)" />;
}

/** 編集中に行の左へ出す、赤い −(DeleteMinusButton)。押すと、削除の確認を出す */
function DeleteMinus({ onClick }: { onClick: () => void }) {
  return (
    <span role="button" aria-label="削除" onClick={(e) => { e.stopPropagation(); onClick(); }} style={{ color: "var(--system-red)", display: "flex" }}>
      <CircleMinus size={22} fill="currentColor" color="#fff" />
    </span>
  );
}

/**
 * ラベルの管理(ドロワーから。LabelManageView)。ラベルの行をタップすると、そのラベルの予定の一覧が開く。
 * 右上の「編集」を押すと、並べ替え・削除ができて、ラベル名が紫になる(タップで名前と色を直す。「指定なし」は固定)
 */
export function LabelManageSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]}>
      <NavStack><LabelManage /></NavStack>
    </Sheet>
  );
}

function LabelManage() {
  const store = useOwnStore();
  useObserve(store);
  const { close } = useSheet();
  const nav = useNav();
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState<{ label: EventLabel; isNew: boolean } | null>(null);
  // 削除したラベルの予定は「指定なし」に戻る(予定は消えない)。消す前に、確認を出す
  const remove = async (l: EventLabel) => {
    if (await confirmDialog({ title: "このラベルを削除しますか?", message: `${store.labelEventCount(l.id)}件の予定は「指定なし」に変更されます。`, confirm: "削除", destructive: true })) {
      store.deleteLabel(l.id);
    }
  };
  return (
    <>
      <NavBar title="ラベルの管理" leading={!editing && <BarButton onClick={close}>閉じる</BarButton>}
        trailing={<BarButton bold={editing} onClick={() => setEditing(!editing)}>{editing ? "完了" : "編集"}</BarButton>} />
      <Form>
        <Section>
          <Row last={store.labels.length === 0} onClick={() => { if (!editing) nav.push(<LabelEventsView labelId={undefined} />); }}>
            <ColorDot hex={labelNoneColor} size={14} />
            <span style={{ flex: 1 }}>指定なし</span>
            <span style={secondary}>{store.labelEventCount(undefined)}件</span>
            {!editing && <Chevron />}
          </Row>
          <ReorderList items={store.labels} keyOf={(l) => l.id} editing={editing} onMove={(s, d) => store.moveLabels(s, d)}
            render={(l, i) => (
              <Row last={i === store.labels.length - 1} onClick={() => (editing ? setTarget({ label: l, isNew: false }) : nav.push(<LabelEventsView labelId={l.id} />))}>
                {editing && <DeleteMinus onClick={() => void remove(l)} />}
                <ColorDot hex={l.color} size={14} />
                {/* 編集中は、名前が紫になって、タップで直せることを示す */}
                <span style={{ flex: 1, color: editing ? "var(--accent)" : undefined }}>{l.name}</span>
                <span style={secondary}>{store.labelEventCount(l.id)}件</span>
                {!editing && <Chevron />}
              </Row>
            )} />
        </Section>
        <Section>
          <Row last onClick={() => setTarget({ label: newLabelDraft(store), isNew: true })}>
            <Plus size={20} color="var(--accent)" />
            <span style={{ color: "var(--accent)" }}>ラベルを追加</span>
          </Row>
        </Section>
      </Form>
      <LabelEditorSheet open={target !== null} onClose={() => setTarget(null)} label={target?.label ?? null} isNew={target?.isNew ?? false} />
    </>
  );
}

/** 選んだ予定の付け替え先のラベルを選ぶ、下から出るシート(LabelMoveSheet。いまのラベルは出さない。「指定なし」も選べる) */
function LabelMoveSheet({ open, currentLabelId, onPick, onClose }: { open: boolean; currentLabelId: string | undefined; onPick: (id: string | undefined) => void; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["medium", "large"]}>
      <LabelMove currentLabelId={currentLabelId} onPick={onPick} />
    </Sheet>
  );
}

function LabelMove({ currentLabelId, onPick }: { currentLabelId: string | undefined; onPick: (id: string | undefined) => void }) {
  const store = useOwnStore();
  const { close } = useSheet();
  const rows: { name: string; color: string; id: string | undefined }[] = [];
  if (currentLabelId !== undefined) rows.push({ name: "指定なし", color: labelNoneColor, id: undefined });
  for (const l of store.labels) if (l.id !== currentLabelId) rows.push({ name: l.name, color: l.color, id: l.id });
  return (
    <>
      <NavBar title="ラベルを変更" leading={<BarButton onClick={close}>キャンセル</BarButton>} />
      <Form>
        <Section>
          {rows.map((r, i) => (
            <Row key={r.id ?? "none"} last={i === rows.length - 1} onClick={() => { onPick(r.id); close(); }}>
              <ColorDot hex={r.color} size={14} />
              <span style={{ flex: 1 }}>{r.name}</span>
            </Row>
          ))}
        </Section>
      </Form>
    </>
  );
}

/** 一覧の並びのまま、年ごとにまとめる(年が変わるたびに、新しい組。日付のない予定は「日付なし」) */
export function yearGroups(list: ShiftEvent[]): { title: string; events: ShiftEvent[] }[] {
  const groups: { title: string; events: ShiftEvent[] }[] = [];
  for (const e of list) {
    const title = e.startDate ? `${Rules.ymd(e.startDate).year}年` : "日付なし";
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.events.push(e);
    else groups.push({ title, events: [e] });
  }
  return groups;
}

function dateText(e: ShiftEvent): string {
  if (!e.startDate) return "日付なし";
  const p = Rules.ymd(e.startDate);
  return `${p.month}/${p.day}(${weekdays[Rules.weekday(e.startDate)]})`;
}

/** ラベルの予定の一覧(LabelEventsView)。日付で並べ替えられる(はじめは古い順)。「選択」で、ラベルの付け替えと削除がまとめてできる */
function LabelEventsView({ labelId }: { labelId: string | undefined }) {
  const store = useOwnStore();
  useObserve(store);
  const nav = useNav();
  const [oldestFirst, setOldestFirst] = useState(true);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showMove, setShowMove] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ShiftEvent | null>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const sortButton = useRef<HTMLButtonElement>(null);
  const list = store.labelEvents(labelId, oldestFirst);
  const title = store.label(labelId)?.name ?? "指定なし";
  const chosenCount = list.filter((e) => selected.has(e.id)).length;
  const finishSelection = () => {
    setSelected(new Set());
    setSelecting(false);
  };
  const toggle = (id: string) => {
    const s = new Set(selected);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setSelected(s);
  };
  const removeSelected = async () => {
    if (await confirmDialog({ title: `${chosenCount}件の予定を削除しますか?`, message: "削除した予定は元に戻せません。", confirm: "削除", destructive: true })) {
      store.deleteEvents(selected);
      finishSelection();
    }
  };
  return (
    <>
      <NavBar title={title} leading={<BarButton onClick={nav.pop}>戻る</BarButton>}
        trailing={
          <>
            <button ref={sortButton} type="button" aria-label={oldestFirst ? "古い順" : "新しい順"} onClick={() => setSortOpen(true)}
              style={{ color: "var(--accent)", padding: 8, display: "flex" }}>
              <ArrowUpDown size={20} />
            </button>
            <BarButton bold={selecting} disabled={!selecting && list.length === 0} onClick={() => { setSelecting(!selecting); setSelected(new Set()); }}>
              {selecting ? "完了" : "選択"}
            </BarButton>
          </>
        } />
      <Popover open={sortOpen} anchor={sortButton.current} onClose={() => setSortOpen(false)} width={200}>
        {([true, false] as const).map((v, i) => (
          <button key={String(v)} type="button" onClick={() => { setOldestFirst(v); setSortOpen(false); }}
            style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "12px 16px", fontSize: 17, borderTop: i ? "0.5px solid var(--separator)" : "none", textAlign: "left" }}>
            <span style={{ width: 18, display: "flex" }}>{oldestFirst === v && <Check size={18} />}</span>
            {v ? "古い順" : "新しい順"}
          </button>
        ))}
      </Popover>
      <Form style={{ paddingBottom: selecting ? 80 : undefined }}>
        {list.length === 0 && (
          <Section><Row last><span style={secondary}>このラベルの予定はありません</span></Row></Section>
        )}
        {/* 年が変わるところに、「2027年」の区切りを出す(最初の年にも出す) */}
        {yearGroups(list).map((g) => (
          <Section key={g.title + g.events[0].id} header={<span style={{ fontSize: 12, fontWeight: 700, color: "var(--accent)" }}>{g.title}</span>}>
            {g.events.map((e, i) => {
              const on = selected.has(e.id);
              return (
                <SwipeRow key={e.id} enabled={!selecting} onDelete={() => store.delete(e.id)}>
                  <Row last={i === g.events.length - 1} style={{ height: 48, minHeight: 48, gap: 8 }} onClick={() => (selecting ? toggle(e.id) : setEditingEvent(e))}>
                    <div style={{ width: 64, flex: "none", textAlign: "right", display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 14 }}>{dateText(e)}</span>
                      {e.startTime && !e.allDay && <span style={{ fontSize: 12, fontVariantNumeric: "tabular-nums", ...secondary }}>{e.startTime}</span>}
                    </div>
                    <span style={{ width: 4, alignSelf: "stretch", margin: "6px 0", borderRadius: 2, background: eventBackground(e.color), flex: "none" }} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.title || "(タイトルなし)"}</span>
                    {/* 選択中は、チェックを右端に出す */}
                    {selecting && (on
                      ? <CircleCheck size={22} color="#fff" fill="var(--accent)" />
                      : <Circle size={22} color="var(--secondary-label)" style={{ opacity: 0.6 }} />)}
                  </Row>
                </SwipeRow>
              );
            })}
          </Section>
        ))}
      </Form>
      {selecting && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", alignItems: "center", gap: 10, padding: "10px 16px calc(10px + env(safe-area-inset-bottom))",
          background: "var(--bar-background, color-mix(in srgb, var(--system-background) 85%, transparent))", backdropFilter: "blur(20px)", borderTop: "0.5px solid var(--separator)" }}>
          <button type="button" onClick={() => setSelected(chosenCount === list.length ? new Set() : new Set(list.map((e) => e.id)))}
            style={borderedStyle(false)}>
            {chosenCount === list.length ? "選択を外す" : "全て選択"}
          </button>
          <span style={{ flex: 1 }} />
          <button type="button" disabled={chosenCount === 0} onClick={() => setShowMove(true)} style={borderedStyle(true, chosenCount === 0)}>ラベルを変更</button>
          <button type="button" disabled={chosenCount === 0} onClick={() => void removeSelected()} style={{ ...borderedStyle(false, chosenCount === 0), color: chosenCount === 0 ? "var(--tertiary-label)" : "var(--system-red)" }}>削除</button>
        </div>
      )}
      {/* 付け替え先は、いつもの、下から出るシートで選ぶ */}
      <LabelMoveSheet open={showMove} currentLabelId={labelId} onClose={() => setShowMove(false)}
        onPick={(id) => { store.setLabel(selected, id); finishSelection(); }} />
      <Sheet open={editingEvent !== null} detents={["large"]} onClose={() => setEditingEvent(null)}>
        {editingEvent && <EventEditor key={editingEvent.id} original={editingEvent} isNew={false} />}
      </Sheet>
    </>
  );
}

/** iOS の .bordered / .borderedProminent のボタン */
function borderedStyle(prominent: boolean, disabled = false): React.CSSProperties {
  return {
    padding: "7px 14px", borderRadius: 999, fontSize: 15, fontWeight: prominent ? 600 : 400,
    background: disabled ? "var(--tertiary-system-fill, rgb(120 120 128 / 0.12))" : prominent ? "var(--accent)" : "rgb(120 120 128 / 0.12)",
    color: disabled ? "var(--tertiary-label)" : prominent ? "var(--on-accent)" : "var(--accent)",
  };
}
