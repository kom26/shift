import { useState } from "react";
import type { EventLabel } from "../../core/eventLabel";
import { defaultColors } from "../../core/shiftEvent";
import type { Store } from "../../core/store";
import { useOwnStore } from "../../state/app";
import { confirmDialog } from "../common/Dialog";
import { Form, Row, Section } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { ColorRow } from "../editor/ColorRow";

/** 新しいラベルの初期値(色は、グレーを除いて使っていないものから順に) */
export function newLabelDraft(store: Store): EventLabel {
  const colors = defaultColors.slice(1);
  return { id: "", name: "", color: colors[store.labels.length % colors.length] };
}

/** ラベルの追加・編集の画面(LabelEditor) */
export function LabelEditorSheet({ open, onClose, label, isNew }: { open: boolean; onClose: () => void; label: EventLabel | null; isNew: boolean }) {
  return (
    <Sheet open={open && !!label} onClose={onClose} detents={["medium", "large"]}>
      {label && <LabelEditor key={label.id || "new"} label={label} isNew={isNew} />}
    </Sheet>
  );
}

function LabelEditor({ label, isNew }: { label: EventLabel; isNew: boolean }) {
  const store = useOwnStore();
  const { close } = useSheet();
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  const canSave = name.trim().length > 0;
  const save = () => {
    store.rememberColor(color);
    if (isNew) store.addLabel(name, color);
    else store.updateLabel(label.id, name, color);
    close();
  };
  const remove = async () => {
    const ok = await confirmDialog({ title: "このラベルを削除しますか?", message: `${store.labelEventCount(label.id)}件の予定は「指定なし」に変更されます。`, confirm: "削除", destructive: true });
    if (!ok) return;
    store.deleteLabel(label.id);
    close();
  };
  return (
    <>
      <NavBar title={isNew ? "ラベルを追加" : "ラベルを編集"} leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold disabled={!canSave} onClick={save}>{isNew ? "追加" : "保存"}</BarButton>} />
      <Form>
        <Section>
          <Row>
            <input value={name} placeholder="ラベル名(必須)" onChange={(e) => setName(e.target.value)}
              style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
          </Row>
          <Row last><ColorRow color={color} onChange={setColor} recent={store.customColors} onDeleteRecent={(c) => store.removeCustomColor(c)} /></Row>
        </Section>
        {!isNew && (
          <Section>
            <Row onClick={() => void remove()} last><span style={{ color: "var(--system-red)" }}>このラベルを削除</span></Row>
          </Section>
        )}
      </Form>
    </>
  );
}
