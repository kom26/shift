import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { reminderDayChoices, reminderPresetMinutes, type EventReminder, type ReminderAnchor, type ReminderTiming } from "../../core/eventReminder";
import { ReminderMath, ReminderTargets, type ReminderTarget } from "../../core/reminderMath";
import { ReminderText } from "../../core/reminderText";
import { useObserve } from "../../state/app";
import { reminderPermissionChanged, ReminderService, type NoticePermission } from "../../sync/reminderService";
import { Form, Row, Section } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { TwoWayPicker } from "../common/TwoWayPicker";
import type { ReminderEditing } from "./ReminderSection";
import { TimeWheelField } from "./TimeWheelField";

/**
 * 通知を追加・直す画面(ReminderPickerSheet)。予定前 / 時刻指定(開始・締切は、開始 / 締切も)。
 * 受け取れないとき(通知を断っている・このブラウザでは受け取れない・ログインしていない)は赤字で知らせ、追加できないようにする。
 * PWA ではアラームを鳴らせないので、種類(通知 / アラーム)は選ばない
 */
export function ReminderPickerSheet({ editing, target, isShared = false, onClose, onSave }: {
  editing: ReminderEditing | null; target: () => ReminderTarget; isShared?: boolean; onClose: () => void; onSave: (r: EventReminder) => void;
}) {
  return (
    <Sheet open={editing !== null} onClose={onClose} detents={["large"]}>
      {editing && <PickerBody key={editing.reminder.id} original={editing.reminder} isNew={editing.isNew} target={target()} isShared={isShared} onSave={onSave} />}
    </Sheet>
  );
}

function PickerBody({ original, isNew, target, isShared, onSave }: { original: EventReminder; isNew: boolean; target: ReminderTarget; isShared: boolean; onSave: (r: EventReminder) => void }) {
  const { close } = useSheet();
  useObserve(reminderPermissionChanged);
  const r = original;
  const [anchor, setAnchor] = useState<ReminderAnchor | undefined>(ReminderTargets.resolvedAnchor(target, r.anchor));
  const [timing, setTiming] = useState<ReminderTiming>(ReminderTargets.hasTime(target, ReminderTargets.resolvedAnchor(target, r.anchor)) ? r.timing : "clock");
  const isPreset = reminderPresetMinutes.includes(r.minutes);
  /** 予定前のチップで選んだ分。null は「その他」 */
  const [preset, setPreset] = useState<number | null>(r.timing === "before" ? (isPreset ? r.minutes : null) : 60);
  const [otherMinutes, setOtherMinutes] = useState(r.timing === "before" && !isPreset ? Math.min(r.minutes, 23 * 60 + 59) : 90);
  const [daysBefore, setDaysBefore] = useState(r.timing === "clock" ? r.daysBefore : 1);
  const [clockMinutes, setClockMinutes] = useState(r.timing === "clock" ? r.minutes : 21 * 60);
  const [asked, setAsked] = useState<NoticePermission | null>(null);
  const permission = asked ?? ReminderService.noticePermission();

  const timed = ReminderTargets.hasTime(target, anchor);
  const effectiveTiming: ReminderTiming = timed ? timing : "clock";
  const baseWord = ReminderTargets.baseWord(target, anchor);
  const blocked = permission === "denied" || permission === "unsupported" || permission === "signedOut";

  const built: EventReminder = (() => {
    const b: EventReminder = { ...original, kind: "notice", anchor: target.kind === "task" ? anchor : undefined, timing: effectiveTiming };
    if (effectiveTiming === "before") {
      b.minutes = preset ?? otherMinutes;
      b.daysBefore = 0;
    } else {
      b.minutes = clockMinutes;
      b.daysBefore = daysBefore;
    }
    delete b.snoozeMinutes;
    delete b.soundId;
    return b;
  })();

  const fireDate = ReminderTargets.fireDate(target, built);
  const now = new Date();
  const fireIsPast = !!fireDate && fireDate <= now;
  const fireText = !fireDate
    ? (target.kind === "task" && target.task.done ? "完了しているので届きません" : "—")
    : ReminderText.dateText(fireDate) + (fireIsPast ? "(過ぎています)" : "");

  const save = async () => {
    if (permission === "notAsked") {
      const ok = await ReminderService.requestNoticePermission();
      if (!ok) {
        setAsked(ReminderService.noticePermission() === "notAsked" ? "denied" : ReminderService.noticePermission());
        return;
      }
      setAsked("allowed");
    }
    onSave(built);
    close();
  };

  const chip = (title: string, selected: boolean, onClick: () => void) => (
    <button key={title} type="button" onClick={onClick} aria-pressed={selected}
      style={{ minHeight: 40, borderRadius: 10, fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", padding: "0 4px",
        color: selected ? "var(--on-accent)" : "var(--label)", background: selected ? "var(--accent)" : "var(--tertiary-system-fill)" }}>
      {title}
    </button>
  );
  const presetTitle = (m: number) => (m === 0 ? `${baseWord}の時刻` : m === 1440 ? "1日前" : ReminderMath.durationText(m) + "前");

  const permissionText: Record<"denied" | "unsupported" | "signedOut", string> = {
    denied: "プッシュ通知がオフになっているので、セットできません。ブラウザのサイトの設定で「通知」を許可してください。",
    unsupported: "このブラウザでは通知を受け取れないので、セットできません。ホーム画面に追加したアプリから開いてください。",
    signedOut: "通知を受け取るには、アカウント登録かログインが必要です。",
  };

  return (
    <>
      <NavBar title={isNew ? "通知を追加" : "通知を編集"}
        leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold disabled={blocked} onClick={() => void save()}>{isNew ? "追加" : "保存"}</BarButton>} />
      <Form>
        {blocked && (
          <Section>
            <Row last>
              <span style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, fontWeight: 700, color: "var(--system-red)" }}>
                <CircleAlert size={16} style={{ flex: "none", marginTop: 1 }} />
                {permissionText[permission as "denied" | "unsupported" | "signedOut"]}
              </span>
            </Row>
          </Section>
        )}
        {ReminderTargets.anchors(target).length === 2 && (
          <Section header="基準">
            <Row last>
              <TwoWayPicker title="基準" selection={anchor ?? "due"} onChange={setAnchor} first={["開始", "start"]} second={["締切", "due"]} width="100%" />
            </Row>
          </Section>
        )}
        {timed && (
          <Section>
            <Row last>
              <TwoWayPicker title="決め方" selection={timing} onChange={setTiming} first={[`${baseWord}前`, "before"]} second={["時刻指定", "clock"]} width="100%" />
            </Row>
          </Section>
        )}
        {effectiveTiming === "before" ? (
          <Section>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, padding: "12px 16px" }}>
              {reminderPresetMinutes.map((m) => chip(presetTitle(m), preset === m, () => setPreset(m)))}
              {chip("その他", preset === null, () => setPreset(null))}
            </div>
            {preset === null && (
              <div style={{ borderTop: "0.5px solid var(--separator)", marginLeft: 16 }}>
                <div style={{ marginLeft: -16 }}>
                  <TimeWheelField label={`${baseWord}より`} minutes={otherMinutes} onChange={setOtherMinutes} isDuration maxHour={23} />
                </div>
              </div>
            )}
          </Section>
        ) : (
          <Section header={target.kind === "task" ? `${baseWord}の日から` : "予定の日から"}>
            <div style={{ display: "flex", gap: 8, padding: "12px 16px" }}>
              {reminderDayChoices.map((d) => <div key={d} style={{ flex: 1, display: "grid" }}>{chip(ReminderMath.dayName(d), daysBefore === d, () => setDaysBefore(d))}</div>)}
            </div>
            <div style={{ borderTop: "0.5px solid var(--separator)", marginLeft: 16 }}>
              <div style={{ marginLeft: -16 }}>
                <TimeWheelField label="時刻" minutes={clockMinutes} onChange={setClockMinutes} maxHour={23} />
              </div>
            </div>
          </Section>
        )}
        <Section footer={effectiveTiming === "before" && (
          <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 700, color: "var(--system-red)" }}>
            <CircleAlert size={13} style={{ flex: "none" }} />
            {baseWord}の時間が変わると、通知の時刻も自動で変わります
          </span>
        )}>
          <Row last>
            <span style={{ flex: 1 }}>届く時刻</span>
            <span style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: fireIsPast ? "var(--system-red)" : "var(--label)" }}>{fireText}</span>
          </Row>
        </Section>
        {target.kind !== "task" && (
          <div style={{ fontSize: 13, color: "var(--secondary-label)", padding: "16px 16px 0", lineHeight: 1.4, whiteSpace: "pre-line" }}>
            {"共有カレンダーの予定に付けても、届くのは自分の端末だけです。" + (isShared ? "\n共有カレンダーの予定は、カレンダーを開いたときに時刻を合わせ直します。" : "")}
          </div>
        )}
      </Form>
    </>
  );
}
