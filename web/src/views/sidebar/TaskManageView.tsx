import { Plus } from "lucide-react";
import { useState } from "react";
import { Rules } from "../../core/rules";
import { newTask, taskKinds, taskKindTitle, taskRowDate, taskRowId, type TaskItem, type TaskKind, type TaskRow } from "../../core/taskItem";
import { useObserve, useOwnStore } from "../../state/app";
import { SwipeRow } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { TaskEditorSheet } from "../editor/TaskEditor";
import { TaskRowView } from "./TaskRowView";

/** ドロワーの「タスク・開始・締切管理」(TaskManageView)。タスク・開始・締切の 3 つのタブで、それぞれの項目を一覧にする */
export function TaskManageSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]} background="var(--system-background)">
      <TaskManage />
    </Sheet>
  );
}

function dateText(ds: string): string {
  const p = Rules.ymd(ds);
  const wd = Rules.weekdayLabels(false)[Rules.weekday(ds)];
  return `${p.month}/${p.day} (${wd})`;
}

/** 日付ごとにまとめる(並びはそのまま) */
function groups(rows: TaskRow[]): { date: string; rows: TaskRow[] }[] {
  const out: { date: string; rows: TaskRow[] }[] = [];
  for (const r of rows) {
    const d = taskRowDate(r) ?? "";
    const g = out.find((x) => x.date === d);
    if (g) g.rows.push(r);
    else out.push({ date: d, rows: [r] });
  }
  return out;
}

function TaskManage() {
  const store = useOwnStore();
  useObserve(store);
  const { close } = useSheet();
  const [kind, setKind] = useState<TaskKind>("due");
  const [editing, setEditing] = useState<{ task: TaskItem; isNew: boolean } | null>(null);
  const rows = store.taskRowsOfKind(kind);

  /** いま開いているタブの種類で、入力の画面を開く */
  const add = () => {
    const today = Rules.today();
    const t = kind === "plain" ? newTask() : kind === "start" ? newTask(today) : newTask(undefined, today);
    setEditing({ task: t, isNew: true });
  };

  const rowView = (r: TaskRow, last: boolean) => (
    <SwipeRow key={taskRowId(r)} onDelete={() => store.deleteTask(r.task.id)}>
      <div onClick={() => setEditing({ task: r.task, isNew: false })} role="button"
        style={{ padding: "0 16px", background: "var(--system-background)", cursor: "pointer" }}>
        <div style={{ borderBottom: last ? "none" : "0.5px solid var(--separator)" }}>
          <TaskRowView row={r} onToggle={() => store.toggleTaskDone(r.task.id)} />
        </div>
      </div>
    </SwipeRow>
  );

  return (
    <>
      <NavBar title="タスク・開始・締切管理" leading={<BarButton onClick={close}>閉じる</BarButton>}
        trailing={
          // カレンダー右上の ⊕ と同じ、丸いボタン
          <button type="button" aria-label="追加" onClick={add}
            style={{ width: 36, height: 36, flex: "none", borderRadius: 18, background: "var(--accent)", color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Plus size={19} strokeWidth={3} />
          </button>
        } />
      <div style={{ display: "flex", gap: 4, padding: 3, margin: "8px 16px", borderRadius: 10, background: "var(--tertiary-system-fill)", flex: "none" }}>
        {taskKinds.map((k) => {
          const n = store.openTaskCount(k);
          const on = kind === k;
          return (
            <button key={k} type="button" onClick={() => setKind(k)}
              style={{ flex: 1, minHeight: 34, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
                background: on ? "var(--segment-thumb)" : "transparent", boxShadow: on ? "0 1px 3px rgb(0 0 0 / 0.12)" : "none", transition: "background 200ms" }}>
              <span style={{ fontSize: 14, fontWeight: on ? 600 : 400 }}>{taskKindTitle[k]}</span>
              {n > 0 && (
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--on-accent)", background: "var(--accent)", borderRadius: 9, minWidth: 18, height: 18, padding: "0 5px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{n}</span>
              )}
            </button>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--secondary-label)" }}>
          {kind === "plain" ? "タスクはありません" : `${taskKindTitle[kind]}はありません`}
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: "env(safe-area-inset-bottom)" }}>
          {kind === "plain"
            ? rows.map((r, i) => rowView(r, i === rows.length - 1))
            : groups(rows).map((g) => (
              <div key={g.date}>
                <div style={{ position: "sticky", top: 0, zIndex: 1, padding: "6px 16px", fontSize: 13, fontWeight: 600, color: "var(--secondary-label)", background: "var(--secondary-system-background, var(--system-grouped-background))" }}>
                  {dateText(g.date)}
                </div>
                {g.rows.map((r, i) => rowView(r, i === g.rows.length - 1))}
              </div>
            ))}
        </div>
      )}
      <TaskEditorSheet target={editing} onClose={() => setEditing(null)} />
    </>
  );
}
