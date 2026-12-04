import { AlarmClock, Bell, CircleMinus, CirclePlus } from "lucide-react";
import type { EventReminder } from "../../core/eventReminder";
import { ReminderTargets, type ReminderTarget } from "../../core/reminderMath";
import { ReminderText } from "../../core/reminderText";
import { Row, Section } from "../common/Form";

/** 開いている「通知を追加・直す」画面の組 */
export interface ReminderEditing {
  reminder: EventReminder;
  isNew: boolean;
}

/**
 * 予定・開始締切の編集画面の「通知」の欄(ReminderSection)。1 件ずつ、名前と届く時刻。タップで直し、赤の − で外す。
 * 「通知を追加」の画面は、編集画面の側で ReminderPickerSheet を開く
 */
export function ReminderSection({ reminders, setReminders, target, onEdit }: {
  reminders: EventReminder[]; setReminders: (r: EventReminder[]) => void; target: ReminderTarget; onEdit: (e: ReminderEditing) => void;
}) {
  const now = new Date();
  const fireLine = (r: EventReminder) => {
    const d = ReminderTargets.fireDate(target, r);
    if (!d) return target.kind === "task" && target.task.done ? "完了しているので届きません" : "届きません";
    // アラームは iPhone で付けたもの。この端末では鳴らない
    const s = ReminderText.dateText(d) + (r.kind === "alarm" ? " にアラーム(この端末では鳴りません)" : " に通知");
    return d <= now ? s + "(過ぎています)" : s;
  };
  const isPast = (r: EventReminder) => {
    const d = ReminderTargets.fireDate(target, r);
    return !!d && d <= now;
  };
  return (
    <Section header="通知">
      {reminders.map((r) => {
        const tint = r.kind === "alarm" ? "var(--alarm)" : "var(--accent)";
        return (
          <Row key={r.id}>
            <button type="button" aria-label="この通知を外す" onClick={() => setReminders(reminders.filter((x) => x.id !== r.id))}
              style={{ display: "flex", flex: "none", marginRight: 4 }}>
              <CircleMinus size={22} color="#fff" fill="var(--system-red)" />
            </button>
            <button type="button" aria-description="タップで変更" onClick={() => onEdit({ reminder: r, isNew: false })}
              style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 10, textAlign: "left" }}>
              <span style={{ width: 30, height: 30, borderRadius: "50%", flex: "none", display: "flex", alignItems: "center", justifyContent: "center", background: `rgb(from ${tint} r g b / 0.14)`, color: tint }}>
                {r.kind === "alarm" ? <AlarmClock size={16} strokeWidth={2.4} /> : <Bell size={16} strokeWidth={2.4} />}
              </span>
              <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                <span style={{ fontSize: 17 }}>{ReminderTargets.label(target, r)}</span>
                <span style={{ fontSize: 12, color: isPast(r) ? "var(--system-red)" : "var(--secondary-label)" }}>{fireLine(r)}</span>
              </span>
            </button>
          </Row>
        );
      })}
      <Row last onClick={() => onEdit({ reminder: ReminderTargets.defaultReminder(target), isNew: true })}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--accent)" }}>
          <CirclePlus size={22} color="var(--system-background, #fff)" fill="var(--accent)" />
          通知を追加
        </span>
      </Row>
    </Section>
  );
}
