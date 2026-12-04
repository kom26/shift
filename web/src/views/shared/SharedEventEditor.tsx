import { CircleHelp, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EventReminder } from "../../core/eventReminder";
import { eventTarget } from "../../core/reminderMath";
import { recordEvent } from "../../core/reminderUpcoming";
import { ReminderService } from "../../sync/reminderService";
import { SharedReminders } from "../../sync/sharedReminders";
import { ReminderPickerSheet } from "../editor/ReminderPickerSheet";
import { ReminderSection, type ReminderEditing } from "../editor/ReminderSection";
import { pad2 } from "../../core/json";
import { Rules } from "../../core/rules";
import { newUnplacedEvent, type ShiftEvent } from "../../core/shiftEvent";
import { AttachmentSession } from "../../platform/attachments";
import { haptic } from "../../platform/haptics";
import { Shared, type SharedEvent } from "../../sync/sharedEvent";
import { useApp, useOwnStore } from "../../state/app";
import { confirmDialog } from "../common/Dialog";
import { Form, Row, Section, ToggleRow } from "../common/Form";
import { BarButton, NavBar, useSheet } from "../common/Sheet";
import { AttachmentFields } from "../editor/AttachmentFields";
import { BarLookPreview } from "../editor/BarLookPreview";
import { ColorRow } from "../editor/ColorRow";
import { DateChip, TimeChip } from "../editor/DateTimeChips";
import { DestinationSection, type EditorFlow } from "../editor/editorFlow";
import { Wheel } from "../editor/Wheel";

type TimePanel = "start" | "end";
const digitsOf = (t: string) => t.replace(/\D/g, "");
const fmtTime = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;

/**
 * 共有カレンダーの中で作る予定の編集(SharedEventEditor)。参加者全員が見られて、直せる。給料やメモは持たない。
 * session: 画像の追加と取り外しを、呼んだ側(EventEditorFlow)が持つとき
 */
export function SharedEventEditor({ event: e0, isNew, flow, session: givenSession }: { event: SharedEvent; isNew: boolean; flow?: EditorFlow; session?: AttachmentSession }) {
  const { sharedView, defaults } = useApp();
  const store = useOwnStore();
  const { close } = useSheet();
  const [title, setTitle] = useState(e0.title);
  const [allDay, setAllDay] = useState(e0.allDay);
  /** 日付を決めるか。決めないと「未配置」になり、あとで、カレンダーの日にドラッグして置く */
  const [hasDate, setHasDate] = useState(e0.placed && e0.startDate !== "");
  const [start, setStart] = useState(e0.startDate || Rules.today());
  const [end, setEnd] = useState(e0.endDate || e0.startDate || Rules.today());
  // 24:30 のような、24 時を過ぎる時刻もそのまま持つ
  const [startTime, setStartTime] = useState(e0.startTime || "09:00");
  const [endTime, setEndTime] = useState(e0.endTime || "18:00");
  const lastValid = useRef({ date: e0.endDate || e0.startDate || Rules.today(), time: e0.endTime || "18:00" });
  const [openPanel, setOpenPanel] = useState<TimePanel | null>(null);
  const [typed, setTyped] = useState("");
  const [endWarning, setEndWarning] = useState(false);
  const warnTimer = useRef<number | null>(null);
  const [color, setColor] = useState(e0.color);
  const [memo, setMemo] = useState(e0.memo);
  const [url, setUrl] = useState(e0.url);
  const [imageId, setImageId] = useState<string | undefined>(e0.imageId ?? undefined);
  const [outsideTap, setOutsideTap] = useState(0);
  /** 付けた通知(この端末だけ)と、「通知」の欄を開いているか */
  const [reminders, setReminders] = useState<EventReminder[]>(() => SharedReminders.reminders(e0.id, defaults));
  const [showReminders, setShowReminders] = useState(() => SharedReminders.reminders(e0.id, defaults).length > 0);
  const [reminderEditing, setReminderEditing] = useState<ReminderEditing | null>(null);
  const ownsSession = givenSession === undefined;
  const attachments = useMemo(() => givenSession ?? new AttachmentSession(), [givenSession]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const typedRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (ownsSession) attachments.discardIfUncommitted(); }, [attachments, ownsSession]);

  const endsBeforeStart = (() => {
    // 日付を決めない予定は、時間だけなので、夜をまたぐ時間も入れられる
    if (!hasDate) return false;
    if (allDay) return end < start;
    return Rules.isEndBeforeStart(start, startTime, end, endTime);
  })();
  const canSave = !!title.trim() && !endsBeforeStart && !saving;

  const built = (): SharedEvent => ({
    ...e0,
    title: title.trim(),
    startDate: hasDate ? start : "",
    endDate: hasDate ? (Rules.resolveEndDate(start, end, allDay, allDay ? null : startTime, allDay ? null : endTime) ?? end) : "",
    startTime: allDay ? null : startTime,
    endTime: allDay ? null : endTime,
    allDay, color, placed: hasDate, memo, url: url.trim(), imageId: imageId ?? null,
    // 記録(最終変更)は、保存するときに付け直す
    updatedAt: null, updatedByName: null,
  });

  /** 通知の届く時刻を決めるための、いまの下書きの見かけの予定 */
  const reminderTarget = () => eventTarget(recordEvent(SharedReminders.record(built(), "", [])));

  // MARK: 終了のつじつま(自分の予定の編集と同じ)

  const syncLastValidEnd = (d: string, t: string) => (lastValid.current = { date: d, time: t });

  const applyEnd = (date: string, time: string) => {
    lastValid.current = { date, time };
    setEnd(date);
    setEndTime(time);
  };

  /** 開始側の編集で終了が開始より前になったら終了日を進める(終日は 終了日 >= 開始日) */
  const normalizeEnd = (s = start, st = startTime, e = end, et = endTime, ad = allDay, hd = hasDate) => {
    if (!hd) return;
    if (ad) {
      const fixed = e < s ? s : e;
      setEnd(fixed);
      syncLastValidEnd(fixed, et);
      return;
    }
    const next = Rules.normalizedEndDate(s, st, e, et);
    setEnd(next);
    syncLastValidEnd(next, et);
  };

  const showEndWarning = () => {
    haptic("warning");
    if (warnTimer.current) window.clearTimeout(warnTimer.current);
    setEndWarning(true);
    warnTimer.current = window.setTimeout(() => setEndWarning(false), 2500);
  };

  /** 終了側の編集の検証。時刻の編集は、開始より前なら終了日を進める。終了日の編集で開始より前になるときは、直前の日付へ戻して警告する */
  const validateEndEdit = (e: string, et: string) => {
    if (!hasDate || allDay) return syncLastValidEnd(e, et);
    const dateChanged = e !== lastValid.current.date;
    const timeChanged = et !== lastValid.current.time;
    if (!dateChanged && !timeChanged) return;
    if (timeChanged) {
      const next = Rules.normalizedEndDate(start, startTime, e, et);
      setEnd(next);
      syncLastValidEnd(next, et);
    } else if (Rules.isEndBeforeStart(start, startTime, e, et)) {
      setEnd(lastValid.current.date);
      setTyped("");
      showEndWarning();
    } else syncLastValidEnd(e, et);
  };

  // MARK: 時刻入力

  const maxMinutes = (p: TimePanel) => (p === "start" ? Rules.maxStartMinutes : Rules.maxEndMinutes);
  const timeValue = (p: TimePanel) => (p === "start" ? startTime : endTime);
  const setTime = (p: TimePanel, t: string) => {
    if (p === "start") {
      setStartTime(t);
      normalizeEnd(start, t);
    } else {
      setEndTime(t);
      validateEndEdit(end, t);
    }
    setTyped(digitsOf(t));
  };
  const closeTimePanel = () => {
    setTyped("");
    setOpenPanel(null);
    typedRef.current?.blur();
  };
  const toggleTimePanel = (p: TimePanel) => {
    const next = openPanel === p ? null : p;
    setTyped(next === null ? "" : digitsOf(timeValue(p)));
    setOpenPanel(next);
    if (next) window.setTimeout(() => typedRef.current?.focus(), 30);
    else typedRef.current?.blur();
  };
  const chipText = (p: TimePanel) => {
    if (openPanel !== p || !typed || typed.length >= 4) return timeValue(p);
    return typed.length <= 2 ? typed : typed.slice(0, 2) + ":" + typed.slice(2);
  };
  const onTyped = (input: string) => {
    const p = openPanel;
    if (!p) return;
    let digits = digitsOf(input);
    if (digits.length > 4) digits = digits.slice(4, 8);
    if (!digits) {
      setTime(p, "00:00");
      setTyped("");
    } else if (digits.length === 4) {
      const t = Rules.parseTimeDigits(digits, maxMinutes(p));
      if (t) setTime(p, t);
      else {
        haptic("error");
        setTyped(digitsOf(timeValue(p)));
      }
    } else setTyped(digits);
  };

  const wheelPanel = (p: TimePanel) => {
    const maxHour = Math.floor(maxMinutes(p) / 60);
    const cur = Rules.minutes(timeValue(p)) ?? 0;
    const curH = Math.min(Math.floor(cur / 60), maxHour), curM = cur % 60;
    let minuteItems = [...Rules.minuteOptions];
    if (!minuteItems.includes(curM)) minuteItems = [...minuteItems, curM].sort((a, b) => a - b);
    if (curH >= maxHour) minuteItems = [0];
    return (
      <div style={{ display: "flex", alignItems: "center", height: 140, width: "100%" }}>
        <Wheel label="時" values={Rules.hourOptions(maxHour)} selection={curH} align="right" format={pad2}
          onChange={(h) => setTime(p, `${pad2(h)}:${pad2(h >= maxHour ? 0 : curM)}`)} />
        <span style={{ fontSize: 20, fontVariantNumeric: "tabular-nums" }}>:</span>
        <Wheel label="分" values={minuteItems} selection={curH >= maxHour ? 0 : curM} align="left" loop format={pad2}
          onChange={(m) => setTime(p, `${pad2(curH)}:${pad2(m)}`)} />
      </div>
    );
  };

  /** 日付を決めていないときの「日付未定」。押すと今日になる */
  const datePlaceholder = (enabled: boolean) => (
    <button type="button" disabled={!enabled} onClick={() => {
      const d = Rules.today();
      lastValid.current = { date: d, time: endTime };
      setStart(d);
      setEnd(d);
      setHasDate(true);
    }} style={{ fontSize: 17, color: "var(--secondary-label)", padding: "6px 12px", borderRadius: 8, background: "var(--secondary-system-fill)", opacity: enabled ? 1 : 0.4 }}>
      日付未定
    </button>
  );

  const dateControl = (which: TimePanel) => {
    if (!hasDate) return datePlaceholder(which === "start");
    return which === "start"
      ? <DateChip value={start} onChange={(d) => { setStart(d); normalizeEnd(d); }} />
      : <DateChip value={end} min={start} onChange={(d) => { setEnd(d); validateEndEdit(d, endTime); }} />;
  };

  const timeRow = (p: TimePanel) => (
    <>
      <Row>
        <span style={{ flex: 1 }}>{p === "start" ? "開始" : "終了"}</span>
        {dateControl(p)}
        <TimeChip text={chipText(p)} open={openPanel === p} onClick={() => toggleTimePanel(p)} />
      </Row>
      {p === "end" && endWarning && (
        <Row>
          <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--system-orange)" }}>
            <TriangleAlert size={14} />終了は開始より前には設定できません
          </span>
        </Row>
      )}
      {openPanel === p && <Row>{wheelPanel(p)}</Row>}
    </>
  );

  const notationHint = () => {
    const sm = Rules.minutes(startTime), em = Rules.minutes(endTime);
    if (sm === null || em === null) return null;
    const endDays = hasDate ? Rules.daysBetween(start, end) : 1;
    const hint = (text: string, change: () => void) => (
      <Row>
        <span style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, fontSize: 13, color: "var(--secondary-label)" }}>
          <CircleHelp size={14} />{text}
        </span>
        <button type="button" onClick={change} style={{ fontSize: 13, color: "var(--accent)" }}>変更</button>
      </Row>
    );
    if (em <= sm && em < 1440 && endDays === 1) {
      const ext = Rules.extendedEndText(endTime);
      if (ext) return hint(`${ext}とすると同日の予定として表記`, () => applyEnd(start, ext));
    } else if (em >= 1440) {
      const normal = fmtTime(em - 1440);
      return hint(`${normal}とすると日跨ぎ予定として表記`, () => applyEnd(hasDate ? Rules.addDays(end, 1) : end, normal));
    }
    return null;
  };

  /** 予定バーの見た目のプレビュー用(月カレンダーで、この予定のバーがどう見えるか) */
  const preview = (): ShiftEvent => {
    const e = built();
    const p: ShiftEvent = { ...newUnplacedEvent(), title: e.title || "タイトル", color: e.color, ownColor: true, barShowsTitle: true, placed: e.placed, allDay: e.allDay };
    if (e.placed) {
      p.startDate = e.startDate;
      p.endDate = e.endDate;
    }
    if (e.startTime !== null) p.startTime = e.startTime;
    if (e.endTime !== null) p.endTime = e.endTime;
    return p;
  };

  /** 画像の保存先。予定を保存する共有カレンダーと同じにする(そのカレンダーの参加者が読める場所) */
  const attachmentCalendarId = (flow?.destination || null) ?? sharedView.calendarIdOf(e0.id) ?? sharedView.calendar?.id ?? null;

  const save = async () => {
    setSaving(true);
    setFailed(false);
    const e = built();
    // 保存先を変えたときは、その共有カレンダーに新しく保存する(開いているカレンダーとは限らない)
    const moved = flow && !flow.isAtOrigin && flow.destination !== null ? flow.destination : null;
    const ok = moved !== null ? await sharedView.saveInCalendar(e, moved) : await sharedView.save(e);
    if (ok) {
      // 通知は、ほかの参加者に見えないよう、この端末にだけ置く
      if (Shared.isCalendarOwned(e0)) {
        SharedReminders.save(e, moved ?? attachmentCalendarId ?? "", e.placed ? reminders : [], defaults);
        ReminderService.refresh();
      }
      attachments.commit(e.imageId ?? undefined);
      store.rememberColor(color);
      close();
      flow?.saved(e.placed ? e.startDate : null);
    } else setFailed(true);
    setSaving(false);
  };

  const remove = async () => {
    if (!(await confirmDialog({ title: "この予定を削除しますか?", message: "参加者全員のカレンダーから消えます。", confirm: "削除", destructive: true }))) return;
    if (await sharedView.delete(e0.id)) {
      SharedReminders.remove(e0.id, defaults);
      ReminderService.refresh();
      // 付いていた画像も、保存先から消す
      if (e0.imageId !== null) await sharedView.imageCopier?.remove(e0.imageId);
      close();
    } else setFailed(true);
  };

  const modified = Shared.lastModifiedText(e0);
  return (
    <>
      <NavBar title={isNew ? "共有カレンダーに追加" : "共有の予定を編集"} leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold onClick={() => void save()} disabled={!canSave}>{isNew ? "追加" : "保存"}</BarButton>} />
      <Form>
        <div onPointerDown={() => setOutsideTap((n) => n + 1)}>
          {flow && <DestinationSection flow={flow} draft={() => ({ kind: "shared", event: built() })} />}
          <Section>
            <Row>
              <input value={title} placeholder="タイトル(必須)" onChange={(e) => setTitle(e.target.value)}
                style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
            </Row>
            <Row><ColorRow color={color} onChange={setColor} recent={store.customColors} onDeleteRecent={(c) => store.removeCustomColor(c)} /></Row>
            <Row last>
              <span style={{ whiteSpace: "nowrap" }}>予定バーの見た目</span>
              <span style={{ flex: 1 }} />
              <BarLookPreview event={preview()} />
            </Row>
          </Section>
          <Section>
            <ToggleRow label="終日" checked={allDay} onChange={(v) => { setAllDay(v); normalizeEnd(start, startTime, end, endTime, v); }} />
            {allDay ? (
              <>
                <Row><span style={{ flex: 1 }}>開始日</span>{dateControl("start")}</Row>
                <Row last><span style={{ flex: 1 }}>終了日</span>{dateControl("end")}</Row>
              </>
            ) : (
              <>
                {timeRow("start")}
                {timeRow("end")}
                {notationHint()}
              </>
            )}
          </Section>
          {/* 共有カレンダーの中で作った予定だけ、メモ・画像・URL・通知を付けられる(自分の予定を共有に出したものは、メモなどを共有しない) */}
          {Shared.isCalendarOwned(e0) && (
            <>
              <AttachmentFields memo={memo} setMemo={setMemo} url={url} setUrl={setUrl} imageId={imageId} setImageId={setImageId}
                outsideTap={outsideTap} session={attachments} calendarId={attachmentCalendarId ?? undefined}
                reminderChip={hasDate && !showReminders ? () => setShowReminders(true) : null} />
              {hasDate && showReminders && (
                <ReminderSection reminders={reminders} setReminders={setReminders} target={reminderTarget()} onEdit={setReminderEditing} />
              )}
            </>
          )}
          {failed && <Section><Row last><span style={{ color: "var(--system-red)" }}>保存できませんでした。通信を確認してください。</span></Row></Section>}
          {/* 最後に変えた人と時刻は、削除の見出しにして、行を取らないようにする */}
          {!isNew && (flow?.isAtOrigin ?? true) && (
            <Section header={modified && <div style={{ fontSize: 12, textAlign: "center" }}>{modified}</div>}>
              <Row last onClick={() => void remove()}><span style={{ color: "var(--system-red)" }}>削除</span></Row>
            </Section>
          )}
        </div>
      </Form>
      <input ref={typedRef} inputMode="numeric" value={typed} onChange={(e) => onTyped(e.target.value)}
        onBlur={() => { if (openPanel) window.setTimeout(() => { if (document.activeElement?.tagName !== "INPUT") closeTimePanel(); }, 0); }}
        aria-hidden tabIndex={-1} style={{ position: "fixed", left: -100, bottom: 0, width: 1, height: 1, opacity: 0.02 }} />
      <ReminderPickerSheet editing={reminderEditing} target={reminderTarget} isShared onClose={() => setReminderEditing(null)}
        onSave={(saved) => setReminders((list) => list.some((r) => r.id === saved.id) ? list.map((r) => (r.id === saved.id ? saved : r)) : [...list, saved])} />
    </>
  );
}
