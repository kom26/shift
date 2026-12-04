import { CircleMinus, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { labelNoneColor, type EventLabel } from "../../core/eventLabel";
import type { Workplace } from "../../core/workplace";
import { useOwnStore } from "../../state/app";
import { ColorDot } from "../common/icons";
import { confirmDialog } from "../common/Dialog";
import { Form, Row, Section, SwipeRow } from "../common/Form";
import { ReorderList } from "../common/ReorderList";
import { BarButton, NavBar, Sheet, useSheet, type Detent } from "../common/Sheet";
import { LabelEditorSheet, newLabelDraft } from "./LabelEditor";
import { WorkplaceEditorSheet } from "./WorkplaceEditor";

/**
 * 予定の編集画面の「職場・ラベル」から開く、下から出る選択シート(WorkLabelSheet)。
 * 職場を選ぶと勤務予定、ラベル(または指定なし)を選ぶと通常予定になる。
 * 右上の「編集」を押すと、行のタップが名前・色の編集になり、右端に並べ替えが出る。「指定なし」は固定で、直せない
 */
export function WorkLabelSheet({ open, onClose, workplaceId, labelId, onSelect }: {
  open: boolean; onClose: () => void; workplaceId: string | undefined; labelId: string | undefined;
  onSelect: (workplaceId: string | undefined, labelId: string | undefined) => void;
}) {
  // 最初は上まで広げて開く(あとから、半分に下げられる)
  const [detent, setDetent] = useState<Detent>("large");
  return (
    <Sheet open={open} onClose={onClose} detents={["medium", "large"]} detent={detent} onDetentChange={setDetent}>
      <WorkLabel workplaceId={workplaceId} labelId={labelId} onSelect={onSelect} />
    </Sheet>
  );
}

function WorkLabel({ workplaceId, labelId, onSelect }: { workplaceId: string | undefined; labelId: string | undefined; onSelect: (w: string | undefined, l: string | undefined) => void }) {
  const store = useOwnStore();
  const { close } = useSheet();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<"workplace" | "label" | null>(null);
  const before = useRef({ workplaces: 0, labels: 0 });
  const [editingWorkplace, setEditingWorkplace] = useState<Workplace | null>(null);
  const [editingLabel, setEditingLabel] = useState<EventLabel | null>(null);

  const choose = (w: string | undefined, l: string | undefined) => {
    onSelect(w, l);
    close();
  };

  /** 追加したものは、そのまま選んでシートを閉じる */
  const addedClosed = () => {
    setAdding(null);
    if (store.workplaces.length > before.current.workplaces) {
      const w = store.workplaces[store.workplaces.length - 1];
      before.current.workplaces = store.workplaces.length;
      choose(w.id, undefined);
    } else if (store.labels.length > before.current.labels) {
      const l = store.labels[store.labels.length - 1];
      before.current.labels = store.labels.length;
      choose(undefined, l.id);
    }
  };

  /** 選んでいた職場を消したときは、「指定なし」に切り替える */
  const removeWorkplace = async (w: Workplace) => {
    if (!(await confirmDialog({ title: "この職場を削除しますか?", message: `${store.workplaceEventCount(w.id)}件の予定は「指定なし」の通常予定に変更されます。`, confirm: "削除", destructive: true }))) return;
    const wasSelected = workplaceId === w.id;
    store.deleteWorkplace(w.id);
    if (wasSelected) onSelect(undefined, undefined);
  };

  const removeLabel = async (l: EventLabel) => {
    if (!(await confirmDialog({ title: "このラベルを削除しますか?", message: `${store.labelEventCount(l.id)}件の予定は「指定なし」に変更されます。`, confirm: "削除", destructive: true }))) return;
    const wasSelected = workplaceId === undefined && labelId === l.id;
    store.deleteLabel(l.id);
    if (wasSelected) onSelect(undefined, undefined);
  };

  /** onDelete があるときは、編集中だけ、左に赤い − を出す */
  const row = (name: string, color: string, selected: boolean, onTap: () => void, onDelete?: () => void, last?: boolean) => (
    <SwipeRow enabled={!!onDelete && !editing} onDelete={() => onDelete?.()}>
      <Row onClick={onTap} last={last}>
        {editing && onDelete && (
          <span role="button" aria-label="削除" onClick={(e) => { e.stopPropagation(); onDelete(); }} style={{ color: "var(--system-red)", display: "flex" }}>
            <CircleMinus size={22} fill="currentColor" color="#fff" />
          </span>
        )}
        <ColorDot hex={color} size={14} />
        <span style={{ flex: 1 }}>{name}</span>
        {!editing && (
          <span aria-hidden style={{ width: 22, height: 22, flex: "none", borderRadius: "50%", border: selected ? "6px solid var(--label)" : "1.5px solid rgb(from var(--secondary-label) r g b / 0.5)" }} />
        )}
      </Row>
    </SwipeRow>
  );

  return (
    <>
      <NavBar
        title={editing ? "職場・ラベルを編集" : "職場・ラベル"}
        // 何も選ばずに閉じる(編集中は、変更がその場で保存されているので、出さない)
        leading={!editing && <BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton onClick={() => setEditing(!editing)} disabled={!editing && store.workplaces.length === 0 && store.labels.length === 0} bold={editing}>{editing ? "完了" : "編集"}</BarButton>}
      />
      <Form>
        <Section header="職場">
          <ReorderList items={store.workplaces} keyOf={(w) => w.id} editing={editing} onMove={(s, d) => store.moveWorkplaces(s, d)}
            render={(w) => row(w.name, w.color, workplaceId === w.id, () => (editing ? setEditingWorkplace(w) : choose(w.id, undefined)), () => void removeWorkplace(w))} />
          {!editing && (
            <>
              <Row onClick={() => { before.current.workplaces = store.workplaces.length; setAdding("workplace"); }} last={store.workplaces.length > 0}>
                <span style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--accent)" }}><Plus size={20} />職場を追加</span>
              </Row>
              {store.workplaces.length === 0 && <Row last><span style={{ fontSize: 13, color: "var(--secondary-label)" }}>職場を追加すると労働時間や給与管理ができます。</span></Row>}
            </>
          )}
        </Section>
        <Section header="ラベル">
          {row("指定なし", labelNoneColor, workplaceId === undefined && labelId === undefined, () => { if (!editing) choose(undefined, undefined); })}
          <ReorderList items={store.labels} keyOf={(l) => l.id} editing={editing} onMove={(s, d) => store.moveLabels(s, d)}
            render={(l) => row(l.name, l.color, workplaceId === undefined && labelId === l.id, () => (editing ? setEditingLabel(l) : choose(undefined, l.id)), () => void removeLabel(l))} />
          {!editing && (
            <Row onClick={() => { before.current.labels = store.labels.length; setAdding("label"); }} last>
              <span style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--accent)" }}><Plus size={20} />ラベルを追加</span>
            </Row>
          )}
        </Section>
      </Form>
      <WorkplaceEditorSheet open={adding === "workplace"} onClose={addedClosed} workplace={null} />
      <LabelEditorSheet open={adding === "label"} onClose={addedClosed} label={adding === "label" ? newLabelDraft(store) : null} isNew />
      <WorkplaceEditorSheet open={editingWorkplace !== null} onClose={() => setEditingWorkplace(null)} workplace={editingWorkplace} />
      <LabelEditorSheet open={editingLabel !== null} onClose={() => setEditingLabel(null)} label={editingLabel} isNew={false} />
    </>
  );
}
