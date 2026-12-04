import { useEffect, useMemo, useRef, useState } from "react";
import { pad2 } from "../../core/json";
import { Rules } from "../../core/rules";
import { orderedDates, orderedDueTime, type TaskItem } from "../../core/taskItem";
import { AttachmentSession } from "../../platform/attachments";
import { haptic } from "../../platform/haptics";
import { useOwnStore } from "../../state/app";
import { useBarSizes, TaskDots, TaskTagBar } from "../calendar/EventBar";
import { confirmDialog } from "../common/Dialog";
import { Form, Row, Section, ToggleRow } from "../common/Form";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { AttachmentFields } from "./AttachmentFields";
import { ColorRow } from "./ColorRow";
import { DateChip, TimeChip } from "./DateTimeChips";
import { Wheel } from "./Wheel";
import { ReminderPickerSheet } from "./ReminderPickerSheet";
import { ReminderSection, type ReminderEditing } from "./ReminderSection";
import { taskTarget } from "../../core/reminderMath";
import type { EventReminder } from "../../core/eventReminder";

type TimePanel = "start" | "due";

const digitsOf = (t: string) => t.replace(/\D/g, "");
/** 開始・締切は、その日のうちの時刻(24:00 まで) */
const maxMinutes = 24 * 60;

/** 開始・締切の編集画面を、下から出すシート */
export function TaskEditorSheet({ target, onClose, onCommit }: { target: { task: TaskItem; isNew: boolean } | null; onClose: () => void; onCommit?: (t: TaskItem) => void }) {
  return (
    <Sheet open={target !== null} detents={["large"]} onClose={onClose}>
      {target && <TaskEditor key={target.task.id} original={target.task} isNew={target.isNew} onCommit={onCommit} />}
    </Sheet>
  );
}

/**
 * 開始・締切・タスクの追加と編集(TaskEditor)。開始と締切のそれぞれを入れる・入れないが選べて、どちらも入れないと「タスク」になる。
 * 時刻の入力(ホイール・数字キーボード)は、通常の予定の編集画面と同じ。
 * onCommit: 画像からの取り込みの確認で直すときは、保存せずに、直した内容だけを返す(削除も出さない)
 */
export function TaskEditor({ original, isNew, onCommit }: { original: TaskItem; isNew: boolean; onCommit?: (t: TaskItem) => void }) {
  const store = useOwnStore();
  const { close } = useSheet();
  const fresh = isNew && !onCommit;
  const today = Rules.today();
  const [title, setTitle] = useState(original.title);
  const [color, setColor] = useState(original.color);
  const [memo, setMemo] = useState(original.memo);
  /** 開始と締切のあいだを点線でつなぐか */
  const [linkDots, setLinkDots] = useState(original.linkDots === true);
  const [url, setUrl] = useState(original.url ?? "");
  const [imageId, setImageId] = useState(original.imageId);
  const [outsideTap, setOutsideTap] = useState(0);
  const session = useMemo(() => new AttachmentSession(), []);
  const [hasStart, setHasStart] = useState(original.startDate !== undefined);
  const [startDay, setStartDay] = useState(original.startDate ?? original.dueDate ?? today);
  // 最初は、開始オフ・時間オフ、締切オン・時間オフ(すでにある項目は、その通り)
  const [startTimed, setStartTimed] = useState(fresh ? false : original.startTime !== undefined);
  const [startTime, setStartTime] = useState(original.startTime ?? "09:00");
  const [hasDue, setHasDue] = useState(original.dueDate !== undefined);
  const [dueDay, setDueDay] = useState(original.dueDate ?? original.startDate ?? today);
  const [dueTimed, setDueTimed] = useState(fresh ? false : original.dueTime !== undefined);
  const [dueTime, setDueTime] = useState(original.dueTime ?? "18:00");
  const [openPanel, setOpenPanel] = useState<TimePanel | null>(null);
  const [typed, setTyped] = useState("");
  /** 締切の時刻を、開始に合わせたことを、少しのあいだ知らせる */
  const [timeWarning, setTimeWarning] = useState(false);
  const warnTimer = useRef<number | null>(null);
  const typedRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /** 付けた通知と、「通知」の欄を開いているか */
  const [reminders, setReminders] = useState<EventReminder[]>(original.reminders ?? []);
  const [showReminders, setShowReminders] = useState((original.reminders ?? []).length > 0);
  const [reminderEditing, setReminderEditing] = useState<ReminderEditing | null>(null);

  const canSave = title.trim().length > 0;
  const startText = hasStart ? startDay : undefined;
  const dueText = hasDue ? dueDay : undefined;
  /** 通知を付けられるか(開始か締切があるとき。画像取り込みの確認では付けない) */
  const canRemind = !onCommit && (hasStart || hasDue);

  const build = (): TaskItem => {
    const t: TaskItem = { ...original, title: title.trim(), color, memo };
    if (hasStart && hasDue && linkDots) t.linkDots = true; else delete t.linkDots;
    const u = url.trim();
    if (u) t.url = u; else delete t.url;
    if (imageId) t.imageId = imageId; else delete t.imageId;
    const dates = orderedDates(startText, dueText);
    const st = hasStart && startTimed ? startTime : undefined;
    const dt = orderedDueTime(dates.start, st, dates.due, hasDue && dueTimed ? dueTime : undefined);
    if (dates.start) t.startDate = dates.start; else delete t.startDate;
    if (st) t.startTime = st; else delete t.startTime;
    if (dates.due) t.dueDate = dates.due; else delete t.dueDate;
    if (dt) t.dueTime = dt; else delete t.dueTime;
    if (reminders.length) t.reminders = reminders; else delete t.reminders;
    return t;
  };

  const commit = () => {
    const t = build();
    session.commit(t.imageId);
    store.rememberColor(color);
    if (onCommit) onCommit(t);
    else store.saveTask(t);
    haptic("medium");
    close();
  };

  useEffect(() => () => session.discardIfUncommitted(), [session]);

  const remove = async () => {
    if (!(await confirmDialog({ title: "この項目を削除しますか?", confirm: "削除", destructive: true }))) return;
    store.deleteTask(original.id);
    close();
  };

  // 同じ日で、締切の時刻が開始より前になったら、開始の時刻に合わせて、そのことを少し知らせる
  useEffect(() => {
    const fixed = orderedDueTime(hasStart ? startDay : undefined, startTimed ? startTime : undefined, hasDue ? dueDay : undefined, dueTimed ? dueTime : undefined);
    if (fixed === undefined || !dueTimed || fixed === dueTime) return;
    setDueTime(fixed);
    haptic("warning");
    setTimeWarning(true);
    if (warnTimer.current !== null) window.clearTimeout(warnTimer.current);
    warnTimer.current = window.setTimeout(() => setTimeWarning(false), 2500);
  }, [hasStart, startDay, startTimed, startTime, hasDue, dueDay, dueTimed, dueTime]);
  useEffect(() => () => { if (warnTimer.current !== null) window.clearTimeout(warnTimer.current); }, []);

  // 開始や締切を入れたときも、締切が開始より前にならないようにする
  const changeStartDay = (d: string) => {
    setStartDay(d);
    if (hasDue && dueDay < d) setDueDay(d);
  };
  const toggleStart = (on: boolean) => {
    setHasStart(on);
    if (on && hasDue && dueDay < startDay) setDueDay(startDay);
    // 時間や日付の入力を閉じてしまう操作(スイッチを切る)では、開いている時刻の入力も閉じる
    if (!on && openPanel === "start") closeTimePanel();
  };
  const toggleDue = (on: boolean) => {
    setHasDue(on);
    if (on && hasStart && dueDay < startDay) setDueDay(startDay);
    if (!on && openPanel === "due") closeTimePanel();
  };

  // MARK: 時刻入力(通常の予定の編集画面と同じ)

  const timed = (p: TimePanel) => (p === "start" ? startTimed : dueTimed);
  const timeValue = (p: TimePanel) => (p === "start" ? startTime : dueTime);
  const setTime = (p: TimePanel, t: string) => {
    if (p === "start") {
      setStartTime(t);
      setStartTimed(true);
    } else {
      setDueTime(t);
      setDueTimed(true);
    }
    setTyped(digitsOf(t));
  };
  const closeTimePanel = () => {
    setTyped("");
    setOpenPanel(null);
    typedRef.current?.blur();
  };
  /** その時間を「指定なし」にして、入力を閉じる(入れ直すときは、チップをもう一度押す。前に入れた時間から始まる) */
  const clearTime = (p: TimePanel) => {
    if (p === "start") setStartTimed(false);
    else setDueTimed(false);
    closeTimePanel();
  };
  const toggleTimePanel = (p: TimePanel) => {
    const next = openPanel === p ? null : p;
    // 「指定なし」から開いたときは、ホイールに出ている時刻を、そのまま入れたことにする
    if (next && !timed(p)) {
      if (p === "start") setStartTimed(true);
      else setDueTimed(true);
    }
    setTyped(next === null ? "" : digitsOf(timeValue(p)));
    setOpenPanel(next);
    if (next) {
      window.setTimeout(() => typedRef.current?.focus(), 30);
      // 行の展開とキーボードの表示が落ち着いてから、下端を見せる
      for (const delay of [250, 600]) window.setTimeout(() => panelRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), delay);
    } else typedRef.current?.blur();
  };
  /** チップの表示。入力途中なら打鍵中の数字を時刻の形で見せる */
  const chipText = (p: TimePanel) => {
    if (openPanel !== p || !typed || typed.length >= 4) return timed(p) ? timeValue(p) : "指定なし";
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
      const t = Rules.parseTimeDigits(digits, maxMinutes);
      if (t) setTime(p, t);
      else {
        haptic("error");
        setTyped(digitsOf(timeValue(p)));
      }
    } else setTyped(digits);
  };

  const wheelPanel = (p: TimePanel) => {
    const maxHour = maxMinutes / 60;
    const cur = Rules.minutes(timeValue(p)) ?? 0;
    const curH = Math.min(Math.floor(cur / 60), maxHour), curM = cur % 60;
    let minuteItems = [...Rules.minuteOptions];
    if (!minuteItems.includes(curM)) minuteItems = [...minuteItems, curM].sort((a, b) => a - b);
    if (curH >= maxHour) minuteItems = [0];
    return (
      <div ref={panelRef} style={{ display: "flex", flexDirection: "column", width: "100%" }}>
        <div style={{ display: "flex", alignItems: "center", height: 140, width: "100%" }}>
          <Wheel label="時" values={Rules.hourOptions(maxHour)} selection={curH} align="right" format={pad2}
            onChange={(h) => setTime(p, `${pad2(h)}:${pad2(h >= maxHour ? 0 : curM)}`)} />
          <span style={{ fontSize: 20, fontVariantNumeric: "tabular-nums" }}>:</span>
          {/* 分は 55 の次が 0 につながってくり返す(時はくり返さない) */}
          <Wheel label="分" values={minuteItems} selection={curH >= maxHour ? 0 : curM} align="left" loop format={pad2}
            onChange={(m) => setTime(p, `${pad2(curH)}:${pad2(m)}`)} />
        </div>
        {/* iOS ではキーボードの上の左に出る「指定なし」。押すと、その時間は「指定なし」になる */}
        <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 4 }}>
          <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => clearTime(p)} style={{ fontSize: 15, color: "var(--accent)", padding: "6px 0" }}>指定なし</button>
          <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={closeTimePanel} style={{ fontSize: 15, fontWeight: 600, color: "var(--accent)", padding: "6px 0" }}>完了</button>
        </div>
      </div>
    );
  };

  /** 「日付」の行。時間をオンにしたときは、同じ行に、日付と時刻を並べる */
  const dateRows = (p: TimePanel) => (
    <>
      <Row last={openPanel !== p}>
        <span style={{ flex: 1 }}>日付</span>
        {p === "start"
          ? <DateChip value={startDay} onChange={changeStartDay} />
          : <DateChip value={dueDay} min={hasStart ? startDay : undefined} onChange={setDueDay} />}
        <TimeChip text={chipText(p)} open={openPanel === p} dim={!timed(p)} onClick={() => toggleTimePanel(p)} />
      </Row>
      {openPanel === p && <Row last>{wheelPanel(p)}</Row>}
    </>
  );

  return (
    <>
      <NavBar title={fresh ? "開始・締切予定を追加" : "開始・締切予定を編集"}
        leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold disabled={!canSave} onClick={commit}>{fresh ? "追加" : "保存"}</BarButton>} />
      <Form>
        <div onPointerDown={() => setOutsideTap((n) => n + 1)}>
          <Section>
            <Row>
              <input value={title} placeholder="タイトル(必須)" onChange={(e) => setTitle(e.target.value)}
                style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
            </Row>
            <Row><ColorRow color={color} onChange={setColor} recent={store.customColors} onDeleteRecent={(c) => store.removeCustomColor(c)} taskLook /></Row>
            {/* 予定バーの見た目。色の下に出す */}
            <Row last>
              <span style={{ whiteSpace: "nowrap" }}>予定バーの見た目</span>
              <span style={{ flex: 1 }} />
              <TaskLookPreview title={title || "タイトル"} color={color} start={startText} due={dueText} link={linkDots && hasStart && hasDue} />
            </Row>
          </Section>
          <Section>
            <ToggleRow label="開始" checked={hasStart} onChange={toggleStart} last={!hasStart} />
            {hasStart && dateRows("start")}
          </Section>
          <Section footer={timeWarning
            ? <span style={{ color: "var(--system-orange)" }}>締切が開始より前だったので、開始の時刻に合わせました。</span>
            : !hasStart && !hasDue ? "開始も締切も指定がない場合は「タスク」として保存されます。" : undefined}>
            <ToggleRow label="締切" checked={hasDue} onChange={toggleDue} last={!hasDue} />
            {hasDue && dateRows("due")}
          </Section>
          {/* 開始と締切の両方があるときだけ、点線でつなぐかを選べる(はじめは、つながない) */}
          {hasStart && hasDue && (
            <Section footer="月のカレンダーで、開始と締切のタグのあいだを点線でつなぎます。">
              <ToggleRow label="開始と締切を点線でつなぐ" checked={linkDots} onChange={setLinkDots} last />
            </Section>
          )}
          <AttachmentFields memo={memo} setMemo={setMemo} url={url} setUrl={setUrl} imageId={imageId} setImageId={setImageId}
            outsideTap={outsideTap} session={session} reminderChip={canRemind && !showReminders ? () => setShowReminders(true) : null} />
          {canRemind && showReminders && (
            <ReminderSection reminders={reminders} setReminders={setReminders} target={taskTarget(build())} onEdit={setReminderEditing} />
          )}
          {!isNew && !onCommit && (
            <Section>
              <Row onClick={() => void remove()} last><span style={{ color: "var(--system-red)" }}>削除</span></Row>
            </Section>
          )}
        </div>
      </Form>
      {/* 時刻のキーボード入力(チップを押したときに開く)。画面には見せない */}
      <input ref={typedRef} inputMode="numeric" value={typed} onChange={(e) => onTyped(e.target.value)}
        onBlur={() => { if (openPanel) window.setTimeout(() => { if (document.activeElement?.tagName !== "INPUT") closeTimePanel(); }, 0); }}
        aria-hidden tabIndex={-1} style={{ position: "fixed", left: -100, bottom: 0, width: 1, height: 1, opacity: 0.02 }} />
      <ReminderPickerSheet editing={reminderEditing} target={() => taskTarget(build())} onClose={() => setReminderEditing(null)}
        onSave={(saved) => setReminders((list) => list.some((r) => r.id === saved.id) ? list.map((r) => (r.id === saved.id ? saved : r)) : [...list, saved])} />
    </>
  );
}

/** 「予定バーの見た目」: 月カレンダーでの開始・締切のタグを、その日付で見せる(TaskLookPreview。最大 3 マス。予定の見た目と同じ決まり) */
export function TaskLookPreview({ title, color, start, due, link = false }: { title: string; color: string; start?: string; due?: string; link?: boolean }) {
  const barH = 18;
  const colW = Math.floor(window.innerWidth / 7);
  const omittedW = Math.round(colW * 0.7);
  const { titleSize } = useBarSizes(colW, true);
  const dates = [start, due].filter((d): d is string => d !== undefined);
  if (dates.length === 0) return <span style={{ fontSize: 11, color: "var(--secondary-label)" }}>カレンダーには出ません</span>;
  const first = dates.reduce((a, b) => (a < b ? a : b));
  const last = dates.reduce((a, b) => (a > b ? a : b));
  const days = Math.max(1, Rules.daysBetween(first, last) + 1);
  type Col = string | "omitted";
  const columns: Col[] = days === 1 ? [first] : days === 2 ? [first, last] : days === 3 ? [first, Rules.addDays(first, 1), last] : [first, "omitted", last];
  const widths = columns.map((c) => (c === "omitted" ? omittedW : colW));
  const total = widths.reduce((s, w) => s + w, 0);
  /** その日の列の左端。最初の日が先頭、最後の日が末尾の列 */
  const xOf = (d: string) => (d === first ? 0 : widths.slice(0, -1).reduce((s, w) => s + w, 0));
  // 開始と締切が同じ日なら、同じマスに 2 本、重ねずに並べる
  const sameDay = start !== undefined && start === due;
  const lanes = sameDay ? 2 : 1;
  const tag = (isStart: boolean, x: number, lane: number) => (
    <div style={{ position: "absolute", left: x + 1, top: lane * (barH + 2) }}>
      <TaskTagBar title={title} color={color} isStart={isStart} height={barH} width={Math.max(0, colW - 2)} fontSize={titleSize} />
    </div>
  );
  const line = "rgb(from var(--separator) r g b / calc(alpha * 0.5))";
  // 両側のタグの先から、同じだけ離す
  const x1 = start !== undefined ? xOf(start) + colW - 1 + 4 : 0;
  const x2 = due !== undefined ? xOf(due) + 1 - 4 : 0;
  return (
    <div aria-label="カレンダー上の見た目のプレビュー"
      style={{ width: total, background: "var(--system-background)", boxShadow: `inset 0 0 0 0.5px ${line}`, paddingBottom: 2, display: "flex", flexDirection: "column", gap: 2, flex: "none" }}>
      <div style={{ display: "flex" }}>
        {columns.map((c, i) => (
          <span key={i} style={{ width: widths[i], height: 15, fontSize: 10, fontWeight: 500, color: "var(--secondary-label)", borderLeft: `0.5px solid ${line}`, display: "flex", alignItems: "center", justifyContent: c === "omitted" ? "center" : "flex-start", paddingLeft: c === "omitted" ? 0 : 4 }}>
            {c === "omitted" ? "〜" : Rules.ymd(c).day}
          </span>
        ))}
      </div>
      <div style={{ position: "relative", width: total, height: lanes * (barH + 2) }}>
        {link && start && due && start !== due && x2 > x1 && (
          // 開始と締切をつなぐ点線
          <svg width={total} height={barH} style={{ position: "absolute", inset: 0 }} aria-hidden>
            {TaskDots.centers(x1, x2).map((x, i) => <circle key={i} cx={x} cy={barH / 2} r={TaskDots.radius} fill={color} />)}
          </svg>
        )}
        {start !== undefined && tag(true, xOf(start), 0)}
        {due !== undefined && tag(false, xOf(due), sameDay ? 1 : 0)}
      </div>
    </div>
  );
}
