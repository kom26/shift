import { CircleMinus } from "lucide-react";
import { useState } from "react";
import type { Workplace } from "../../core/workplace";
import { useOwnStore } from "../../state/app";
import { ColorDot } from "../common/icons";
import { confirmDialog } from "../common/Dialog";
import { Form, Row, Section } from "../common/Form";
import { ReorderList } from "../common/ReorderList";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { WorkplaceEditorSheet } from "./WorkplaceEditor";

/** ドロワーの「職場の管理」。職場の追加・編集・並べ替え・削除(WorkplaceManageView) */
export function WorkplaceManageSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]}>
      <WorkplaceManage />
    </Sheet>
  );
}

function WorkplaceManage() {
  const store = useOwnStore();
  const { close } = useSheet();
  const [editing, setEditing] = useState(false);
  const [editingWorkplace, setEditingWorkplace] = useState<Workplace | null>(null);
  const [adding, setAdding] = useState(false);
  const remove = async (w: Workplace) => {
    if (await confirmDialog({ title: "この職場を削除しますか?", message: `${store.workplaceEventCount(w.id)}件の予定は「指定なし」の通常予定に変更されます。`, confirm: "削除", destructive: true })) {
      store.deleteWorkplace(w.id);
    }
  };
  return (
    <>
      <NavBar title="職場の管理" leading={!editing && <BarButton onClick={close}>閉じる</BarButton>}
        trailing={<BarButton bold={editing} onClick={() => setEditing(!editing)}>{editing ? "完了" : "編集"}</BarButton>} />
      <Form>
        <Section footer="職場を追加すると労働時間や給与管理ができます。">
          {store.workplaces.length === 0 && <Row><span style={{ fontSize: 13, color: "var(--secondary-label)" }}>職場が登録されていません</span></Row>}
          <ReorderList items={store.workplaces} keyOf={(w) => w.id} editing={editing} onMove={(s, d) => store.moveWorkplaces(s, d)}
            render={(w) => (
              <Row onClick={() => setEditingWorkplace(w)}>
                {/* 消す前に、確認を出す */}
                {editing && (
                  <span role="button" aria-label="削除" onClick={(e) => { e.stopPropagation(); void remove(w); }} style={{ color: "var(--system-red)", display: "flex" }}>
                    <CircleMinus size={22} fill="currentColor" color="#fff" />
                  </span>
                )}
                <ColorDot hex={w.color} size={12} />
                <span style={{ flex: 1 }}>{w.name}</span>
                <span style={{ color: "var(--secondary-label)" }}>{store.workplaceEventCount(w.id)}件</span>
              </Row>
            )} />
          <Row onClick={() => setAdding(true)} last><span style={{ color: "var(--accent)" }}>＋ 職場を追加</span></Row>
        </Section>
      </Form>
      <WorkplaceEditorSheet open={editingWorkplace !== null} onClose={() => setEditingWorkplace(null)} workplace={editingWorkplace} />
      <WorkplaceEditorSheet open={adding} onClose={() => setAdding(false)} workplace={null} />
    </>
  );
}
