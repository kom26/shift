import { CircleHelp, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BreakRules } from "../../core/breakRules";
import { labelNoneColor } from "../../core/eventLabel";
import { pad2 } from "../../core/json";
import { Money } from "../../core/money";
import { PayCalculator } from "../../core/payCalculator";
import { Rules } from "../../core/rules";
import { lastModifiedText, type ShiftEvent } from "../../core/shiftEvent";
import { isDaily as workplaceIsDaily } from "../../core/workplace";
import { AttachmentSession } from "../../platform/attachments";
import { haptic } from "../../platform/haptics";
import { useApp, useOwnStore } from "../../state/app";
import { TwoWayPicker } from "../common/TwoWayPicker";
import { ColorDot } from "../common/icons";
import { confirmDialog } from "../common/Dialog";
import { Form, Row, Section, ToggleRow } from "../common/Form";
import { BarButton, NavBar, useSheet } from "../common/Sheet";
import { WorkLabelSheet } from "../sidebar/WorkLabelSheet";
import { AttachmentFields } from "./AttachmentFields";
import { BarLookPreview } from "./BarLookPreview";
import { ColorRow } from "./ColorRow";
import { DateChip, TimeChip } from "./DateTimeChips";
import { DestinationSection, type EditorFlow } from "./editorFlow";
import { LabeledRow, PayBreakdownRows } from "./PayBreakdownRows";
import { Wheel } from "./Wheel";
import { ReminderPickerSheet } from "./ReminderPickerSheet";
import { ReminderSection, type ReminderEditing } from "./ReminderSection";
import { eventTarget } from "../../core/reminderMath";
import type { EventReminder } from "../../core/eventReminder";

type TimePanel = "start" | "end";

export interface EventEditorProps {
  original: ShiftEvent;
  isNew: boolean;
  /** よく使う予定のテンプレートを編集する(日付なし。保存先はよく使う予定) */
  favoriteMode?: boolean;
  /** 指定すると、保存の代わりに、直した予定を返す(画像取り込みの確認画面から開いたとき) */
  onCommit?: (e: ShiftEvent) => void;
  /** 保存したあと(保存した予定の日付。日付なしは null) */
  onSaved?: (date: string | null) => void;
  /** 保存先を切り替えられるとき(自分のカレンダーと共有カレンダーのあいだで、予定を移せる) */
  flow?: EditorFlow;
  /** 画像の追加と取り外しを、呼んだ側(EventEditorFlow)が持つとき。閉じたときの片づけも、呼んだ側がする */
  session?: AttachmentSession;
}

const digitsOf = (t: string) => t.replace(/\D/g, "");
const fmtTime = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;

/** 予定の編集(EventEditor.swift) */
export function EventEditor({ original, isNew, favoriteMode = false, onCommit, onSaved, flow, session: givenSession }: EventEditorProps) {
  const store = useOwnStore();
  const { holidays } = useApp();
  const { close } = useSheet();

  const [title, setTitle] = useState(original.title);
  const [memo, setMemo] = useState(original.memo);
  const [url, setUrl] = useState(original.url ?? "");
  const [imageId, setImageId] = useState(original.imageId);
  const [outsideTap, setOutsideTap] = useState(0);
  const ownsSession = givenSession === undefined;
  const session = useMemo(() => givenSession ?? new AttachmentSession(), [givenSession]);
  const [color, setColor] = useState(original.color);
  const [start, setStart] = useState(original.startDate ?? Rules.today());
  const initialEnd = original.endDate ?? original.startDate ?? Rules.today();
  const [end, setEnd] = useState(initialEnd);
  const [hasDate, setHasDate] = useState(original.startDate !== undefined);
  const [allDay, setAllDay] = useState(original.allDay);
  const [startTime, setStartTime] = useState(original.startTime ?? "09:00");
  const [endTime, setEndTime] = useState(original.endTime ?? "18:00");
  const lastValid = useRef({ date: initialEnd, time: original.endTime ?? "18:00" });
  /** 終了を、開始の 1 時間後に付いていかせるか。新しい予定で、まだ終了を自分で触っていないあいだだけ */
  const endFollowsStart = useRef(isNew && original.endTime === undefined);
  const [endWarning, setEndWarning] = useState(false);
  const warnTimer = useRef<number | null>(null);
  const [openPanel, setOpenPanel] = useState<TimePanel | null>(null);
  const [typed, setTyped] = useState("");
  const [adjustmentText, setAdjustmentText] = useState(original.adjustment ? String(original.adjustment) : "");
  const [dailyWageText, setDailyWageText] = useState(original.dailyWage ? String(original.dailyWage) : "");
  const [registerFavorite, setRegisterFavorite] = useState(() => !favoriteMode && store.isFavorite(original));
  const [workplaceId, setWorkplaceId] = useState<string | undefined>(original.workplaceId ?? store.workplace(original)?.id);
  const [breakInNight, setBreakInNight] = useState<boolean | undefined>(original.breakInNight);
  // 新しい予定は職場の指定なし(通常予定)から始まるので、バーには予定名を出す
  const [barShowsTitle, setBarShowsTitle] = useState(original.barShowsTitle ?? isNew);
  const [labelId, setLabelId] = useState(original.labelId);
  const [picking, setPicking] = useState(false);
  const [breakFocused, setBreakFocused] = useState(false);
  const typedRef = useRef<HTMLInputElement>(null);
  /** 付けた通知と、「通知」の欄を開いているか */
  const [reminders, setReminders] = useState<EventReminder[]>(original.reminders ?? []);
  const [showReminders, setShowReminders] = useState((original.reminders ?? []).length > 0);
  const [reminderEditing, setReminderEditing] = useState<ReminderEditing | null>(null);

  const selectedWorkplace = workplaceId ? store.workplaces.find((w) => w.id === workplaceId) : undefined;
  const isWork = workplaceId !== undefined;
  const noGroup = workplaceId === undefined && labelId === undefined;
  const currentGroupColor = store.groupColor(workplaceId, labelId);
  // 個別カラー。オフのときは職場やラベルの色に付いていく
  const [ownColor, setOwnColor] = useState(() => original.ownColor ?? (!isNew && original.color !== store.groupColor(original.workplaceId ?? store.workplace(original)?.id, original.labelId)));

  // 保存済みの休憩分(既定と同じ値は、空に戻す)
  const [breakText, setBreakText] = useState(() => {
    if (original.workHours === undefined || original.allDay) return "";
    const span = Rules.spanMinutes(original.startDate, original.startTime, original.endDate, original.endTime);
    if (span === null) return "";
    const saved = Math.max(0, Math.round(span - original.workHours * 60));
    const w = original.workplaceId ? store.workplaces.find((x) => x.id === original.workplaceId) : undefined;
    return saved === BreakRules.minutes(span, w?.breakRules ?? []) ? "" : String(saved);
  });

  const startDateText = hasDate ? start : undefined;
  const endDateText = hasDate ? end : undefined;
  const total = allDay ? null : Rules.spanMinutes(startDateText, startTime, endDateText, endTime);
  const defaultBreak = total === null ? 0 : BreakRules.minutes(total, selectedWorkplace?.breakRules ?? []);
  /** 日給の職場。休憩・実労働・時給計算は使わない */
  const isDaily = selectedWorkplace ? workplaceIsDaily(selectedWorkplace) : false;
  const effectiveBreak = isDaily ? 0 : breakText !== "" && /^\d+$/.test(breakText) ? Number(breakText) : defaultBreak;
  const hours = Rules.workHoursOn(startDateText, startTime, endDateText, endTime, allDay, effectiveBreak);
  const showsNightPicker = !allDay && effectiveBreak >= 1 && PayCalculator.nightMinutesOn(startDateText, startTime, endDateText, endTime) > 0;
  const canSave = title.trim().length > 0;
  /** 通知を付けられるか(日付のある予定だけ。よく使う予定・画像取り込みの確認では付けない) */
  const canRemind = !favoriteMode && !onCommit && hasDate;

  const build = (): ShiftEvent => {
    const e: ShiftEvent = { ...original };
    const st = allDay ? undefined : startTime;
    const et = allDay ? undefined : endTime;
    e.title = title.trim();
    e.memo = memo;
    const u = url.trim();
    if (u) e.url = u; else delete e.url;
    if (imageId) e.imageId = imageId; else delete e.imageId;
    e.color = noGroup || ownColor ? color : currentGroupColor;
    e.ownColor = noGroup ? color !== labelNoneColor : ownColor;
    if (hasDate) {
      e.startDate = start;
      const ed = Rules.resolveEndDate(start, end, allDay, st, et);
      if (ed) e.endDate = ed; else delete e.endDate;
      e.placed = true;
    } else {
      delete e.startDate;
      delete e.endDate;
      e.placed = false;
    }
    e.allDay = allDay;
    if (st) e.startTime = st; else delete e.startTime;
    if (et) e.endTime = et; else delete e.endTime;
    const wh = Rules.workHoursOn(e.startDate, st, e.endDate, et, allDay, effectiveBreak);
    if (wh !== null) e.workHours = wh; else delete e.workHours;
    if (workplaceId) e.workplaceId = workplaceId; else delete e.workplaceId;
    if (!isWork && labelId) e.labelId = labelId; else delete e.labelId;
    if (breakInNight !== undefined) e.breakInNight = breakInNight; else delete e.breakInNight;
    if (barShowsTitle) e.barShowsTitle = true; else delete e.barShowsTitle;
    const adj = Number(adjustmentText) || 0;
    if (adj) e.adjustment = adj; else delete e.adjustment;
    const dw = Number(dailyWageText) || 0;
    if (dw) e.dailyWage = dw; else delete e.dailyWage;
    if (favoriteMode || reminders.length === 0) delete e.reminders; else e.reminders = reminders;
    return e;
  };

  const payBreakdown = (() => {
    if (!selectedWorkplace || allDay) return null;
    const holiday = hasDate && holidays.name(start) !== null;
    return PayCalculator.pay(build(), selectedWorkplace, holiday);
  })();

  // MARK: 終了のつじつま

  const syncLastValidEnd = (d = end, t = endTime) => (lastValid.current = { date: d, time: t });

  /** 終了を一括で置き換える。lastValid を先に揃えて、終了の検証を起こさない */
  const applyEnd = (date: string, time: string) => {
    lastValid.current = { date, time };
    setEnd(date);
    setEndTime(time);
    setBreakText("");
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

  /** 終了を、開始の 1 時間後にする。23:30 開始なら翌日の 0:30。24 時以降の開始は、同じ日の 25:30 の表記 */
  const setEndOneHourAfterStart = (st: string, s = start) => {
    const sm = Rules.minutes(st);
    if (sm === null) return normalizeEnd(s, st);
    const e = sm + 60;
    if (sm < 1440 && e >= 1440) applyEnd(hasDate ? Rules.addDays(s, 1) : end, fmtTime(e - 1440));
    else applyEnd(hasDate ? s : end, fmtTime(Math.min(e, Rules.maxEndMinutes)));
  };

  /** 開始時刻を変えたとき。新しい予定で終了をまだ触っていなければ、終了を開始の 1 時間後にする */
  const startTimeChanged = (st: string) => {
    setBreakText("");
    if (allDay) return normalizeEnd(start, st);
    const endBeforeStart = hasDate && Rules.isEndBeforeStart(start, st, end, endTime);
    if (endFollowsStart.current || endBeforeStart) setEndOneHourAfterStart(st);
    else normalizeEnd(start, st);
  };

  const showEndWarning = () => {
    haptic("warning");
    if (warnTimer.current) window.clearTimeout(warnTimer.current);
    setEndWarning(true);
    warnTimer.current = window.setTimeout(() => setEndWarning(false), 2500);
  };

  /** 終了側の編集の検証。時刻: 開始より前なら通知なしで終了日を進める。日付: 開始より前なら直前の日付へ戻して警告する */
  const validateEndEdit = (e: string, et: string) => {
    if (!hasDate || allDay) return syncLastValidEnd(e, et);
    const dateChanged = e !== lastValid.current.date;
    const timeChanged = et !== lastValid.current.time;
    if (!dateChanged && !timeChanged) return;
    // 自分で終了を変えたら、もう開始には付いていかない
    endFollowsStart.current = false;
    if (timeChanged) {
      setBreakText("");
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
      startTimeChanged(t);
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

  /** チップの表示。入力途中なら打鍵中の数字を時刻の形で見せる */
  const chipText = (p: TimePanel) => {
    if (openPanel !== p || !typed || typed.length >= 4) return timeValue(p);
    return typed.length <= 2 ? typed : typed.slice(0, 2) + ":" + typed.slice(2);
  };

  const onTyped = (input: string) => {
    const p = openPanel;
    if (!p) return;
    let digits = digitsOf(input);
    // 4桁そろった後の打鍵は、次の4桁の入力開始として受け付ける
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

  // MARK: 職場・ラベル

  /**
   * 職場かラベルを選ぶ。職場を選ぶと勤務予定になり、ラベル・指定なしを選ぶと通常予定になる。
   * タイトルが空か前の職場名のままなら、新しい職場名に合わせる。バーの表記は、予定の種類が変わったときだけ既定に合わせる
   */
  const select = (newWorkplace: string | undefined, newLabel: string | undefined) => {
    const old = selectedWorkplace;
    const wasWork = isWork;
    const next = newWorkplace ? store.workplaces.find((w) => w.id === newWorkplace) : undefined;
    setWorkplaceId(newWorkplace);
    const nextLabel = newWorkplace === undefined ? newLabel : undefined;
    setLabelId(nextLabel);
    if (next && (!title || title === old?.name)) setTitle(next.name);
    else if (!next && title === old?.name) setTitle("");
    const nowWork = newWorkplace !== undefined;
    if (wasWork !== nowWork) setBarShowsTitle(!nowWork);
    // 職場・ラベルを選んだら個別カラーはオフ。指定なしに戻したら、色は選び直せる(個別の色がなければグレーから)
    if (newWorkplace !== undefined || nextLabel !== undefined) setOwnColor(false);
    else if (!ownColor) setColor(labelNoneColor);
  };

  const commit = () => {
    const e = build();
    session.commit(e.imageId);
    store.rememberColor(e.color);
    if (onCommit) onCommit(e);
    else if (favoriteMode) store.saveFavorite(e);
    else {
      store.save(e);
      if (registerFavorite && !store.isFavorite(e)) store.addFavorite(e);
    }
    haptic("medium");
    close();
    onSaved?.(e.placed ? e.startDate ?? null : null);
    flow?.saved(e.placed ? e.startDate ?? null : null);
  };

  useEffect(() => () => { if (ownsSession) session.discardIfUncommitted(); }, [session, ownsSession]);

  const remove = async () => {
    if (!(await confirmDialog({ title: "この予定を削除しますか?", confirm: "削除", destructive: true }))) return;
    if (favoriteMode) store.removeFavorite(original.id);
    else store.delete(original.id);
    close();
  };

  // MARK: 部品

  const dateControl = (which: "start" | "end") => {
    if (favoriteMode) return null;
    if (hasDate) {
      return which === "start" ? (
        <DateChip value={start} onChange={(d) => { setStart(d); normalizeEnd(d); }} />
      ) : (
        <DateChip value={end} min={start} onChange={(d) => { setEnd(d); validateEndEdit(d, endTime); }} />
      );
    }
    return (
      <button type="button" disabled={which === "end"}
        onClick={() => {
          const d = Rules.today();
          lastValid.current = { date: d, time: endTime };
          setStart(d);
          setEnd(d);
          setHasDate(true);
        }}
        style={{ fontSize: 17, color: "var(--secondary-label)", padding: "6px 12px", borderRadius: 8, background: "var(--secondary-system-fill)", opacity: which === "end" ? 0.4 : 1 }}>
        日付未定
      </button>
    );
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
        {/* 分は 55 の次が 0 につながってくり返す(時はくり返さない) */}
        <Wheel label="分" values={minuteItems} selection={curH >= maxHour ? 0 : curM} align="left" loop format={pad2}
          onChange={(m) => setTime(p, `${pad2(curH)}:${pad2(m)}`)} />
      </div>
    );
  };

  const timeRow = (p: TimePanel) => (
    <>
      <Row last={false}>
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

  /** 終了の表記切り替え(「26:00とすると同日の予定として表記」など) */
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

  const numberField = (value: string, set: (v: string) => void, width: number, placeholder: string, onFocus?: () => void, onBlur?: () => void, size?: number) => (
    <input inputMode="numeric" value={value} placeholder={placeholder}
      onChange={(e) => set(e.target.value.replace(/\D/g, "").slice(0, 7))}
      onFocus={onFocus} onBlur={onBlur}
      style={{ width, textAlign: "right", border: "none", outline: "none", background: "transparent", fontSize: size ?? 17, fontVariantNumeric: "tabular-nums" }} />
  );

  const workRows = selectedWorkplace && (
    <>
      {total !== null && <LabeledRow label="シフト時間" value={Rules.formatHours(total / 60)} />}
      {!isDaily && (
        <>
          <Row>
            <span style={{ flex: 1 }}>休憩</span>
            {numberField(breakText, setBreakText, 60, String(defaultBreak), () => setBreakFocused(true), () => setBreakFocused(false))}
            <span>分</span>
            {breakText !== "" && breakText !== String(defaultBreak) && (
              <button type="button" onClick={() => setBreakText("")} style={{ fontSize: 13, color: "var(--accent)" }}>リセット</button>
            )}
          </Row>
          {showsNightPicker && (
            <Row>
              <span style={{ flex: 1 }}>休憩を引く時間帯</span>
              <select
                value={breakInNight === undefined ? "default" : breakInNight ? "night" : "day"}
                onChange={(e) => setBreakInNight(e.target.value === "default" ? undefined : e.target.value === "night")}
                style={{ border: "none", background: "transparent", color: "var(--secondary-label)", fontSize: 17, textAlign: "right" }}>
                <option value="default">職場設定に従う</option>
                <option value="night">深夜帯から</option>
                <option value="day">深夜帯以外から</option>
              </select>
            </Row>
          )}
          {hours !== null && <LabeledRow label="実労働" value={Rules.formatHours(hours)} />}
        </>
      )}
    </>
  );

  const wage = Number(dailyWageText) || 0;
  const titleText = favoriteMode ? (isNew ? "よく使う予定を追加" : "よく使う予定を編集") : isNew ? "予定を追加" : "予定を編集";
  const modified = lastModifiedText(original);

  return (
    <>
      <NavBar
        title={titleText}
        leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold disabled={!canSave} onClick={commit}>{isNew ? "追加" : "保存"}</BarButton>}
      />
      <Form>
        <div onPointerDown={() => setOutsideTap((n) => n + 1)}>
          {flow && <DestinationSection flow={flow} draft={() => ({ kind: "own", event: build() })} />}
          <Section>
            <Row>
              <input value={title} placeholder="タイトル(必須)" onChange={(e) => setTitle(e.target.value)}
                style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
            </Row>
            <Row onClick={() => setPicking(true)} chevron>
              <span style={{ flex: 1 }}>職場・ラベル</span>
              <ColorDot hex={currentGroupColor} size={14} />
              <span style={{ color: "var(--secondary-label)" }}>{selectedWorkplace?.name ?? store.label(labelId)?.name ?? "指定なし"}</span>
            </Row>
            {noGroup ? (
              // 職場もラベルも指定しないときは、色をそのまま選べる
              <Row><ColorRow color={color} onChange={setColor} recent={store.customColors} onDeleteRecent={(c) => store.removeCustomColor(c)} /></Row>
            ) : (
              <>
                <ToggleRow label="個別カラー指定" checked={ownColor} onChange={(on) => { if (on && !ownColor) setColor(currentGroupColor); setOwnColor(on); }} />
                {ownColor && <Row><ColorRow color={color} onChange={setColor} recent={store.customColors} onDeleteRecent={(c) => store.removeCustomColor(c)} /></Row>}
              </>
            )}
            {/* 予定バーの見た目。個別カラー指定のオン・オフに関係なく、色の下に出す */}
            <Row last>
              <span style={{ whiteSpace: "nowrap" }}>予定バーの見た目</span>
              <span style={{ flex: 1 }} />
              <BarLookPreview event={{ ...build(), title: title.trim() || "タイトル" }} />
            </Row>
          </Section>
          <Section>
            <ToggleRow label="終日" checked={allDay} onChange={(v) => { setAllDay(v); normalizeEnd(start, startTime, end, endTime, v); }} last={false} />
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
                {/* 通常予定(職場なし)には休憩・シフト時間・実労働は出さない */}
                {workRows}
                <Row last>
                  <span style={{ flex: 1 }}>カレンダー上の表記</span>
                  <TwoWayPicker title="カレンダー上の表記" selection={barShowsTitle} onChange={setBarShowsTitle} first={["予定名", true]} second={["時間", false]} />
                </Row>
              </>
            )}
          </Section>
          {/* 時間を入力している間は、計算を出さない */}
          {openPanel === null && !breakFocused && !allDay && (
            isDaily ? (
              <Section>
                <Row>
                  <span style={{ flex: 1 }}>日給</span>
                  {numberField(dailyWageText, setDailyWageText, 100, "0")}
                  <span>円</span>
                </Row>
                {wage > 0 && total !== null && total > 0 && <LabeledRow small label="時給換算" value={Money.yen((wage * 60) / total) + "/時"} last />}
              </Section>
            ) : payBreakdown && (
              <Section>
                <PayBreakdownRows p={payBreakdown} adjustment={
                  <Row style={{ fontSize: 13 }}>
                    <span style={{ flex: 1 }}>一律加給・調整給</span>
                    {numberField(adjustmentText, setAdjustmentText, 100, "0", undefined, undefined, 13)}
                    <span>円</span>
                  </Row>
                } />
              </Section>
            )
          )}
          <AttachmentFields memo={memo} setMemo={setMemo} url={url} setUrl={setUrl} imageId={imageId} setImageId={setImageId}
            outsideTap={outsideTap} session={session} reminderChip={canRemind && !showReminders ? () => setShowReminders(true) : null} />
          {canRemind && showReminders && (
            <ReminderSection reminders={reminders} setReminders={setReminders} target={eventTarget(build())} onEdit={setReminderEditing} />
          )}
          {!favoriteMode && !onCommit && (
            <Section>
              <ToggleRow label="よく使う予定にも登録" checked={registerFavorite} onChange={setRegisterFavorite} last />
            </Section>
          )}
          {/* 最後に変えた人と時刻は、削除の見出しにして、行を取らないようにする */}
          {!isNew && (flow?.isAtOrigin ?? true) && (
            onCommit ? (
              modified && <div style={{ marginTop: 24, fontSize: 12, color: "var(--secondary-label)", textAlign: "center" }}>{modified}</div>
            ) : (
              <Section header={modified && <div style={{ fontSize: 12, textAlign: "center" }}>{modified}</div>}>
                <Row onClick={() => void remove()} last>
                  <span style={{ color: "var(--system-red)" }}>削除</span>
                </Row>
              </Section>
            )
          )}
        </div>
      </Form>
      {/* 時刻のキーボード入力(チップを押したときに開く)。画面には見せない */}
      <input ref={typedRef} inputMode="numeric" value={typed} onChange={(e) => onTyped(e.target.value)}
        onBlur={() => { if (openPanel) window.setTimeout(() => { if (document.activeElement?.tagName !== "INPUT") closeTimePanel(); }, 0); }}
        aria-hidden tabIndex={-1} style={{ position: "fixed", left: -100, bottom: 0, width: 1, height: 1, opacity: 0.02 }} />
      <WorkLabelSheet open={picking} onClose={() => setPicking(false)} workplaceId={workplaceId} labelId={labelId} onSelect={select} />
      <ReminderPickerSheet editing={reminderEditing} target={() => eventTarget(build())} onClose={() => setReminderEditing(null)}
        onSave={(saved) => setReminders((list) => list.some((r) => r.id === saved.id) ? list.map((r) => (r.id === saved.id ? saved : r)) : [...list, saved])} />
    </>
  );
}
