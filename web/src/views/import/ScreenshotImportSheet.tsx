import { Calendar, ChevronRight, CircleMinus, CircleX, Lock, MoonStar, Plus, Square, SquareCheck, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Rules } from "../../core/rules";
import type { ShiftEvent } from "../../core/shiftEvent";
import { defaultOvernightChoices, ShiftLineImport, shiftLineId, taskLineId, TaskLines, type OvernightChoices, type ShiftLine, type TaskLine } from "../../core/shiftLineImport";
import type { TaskItem } from "../../core/taskItem";
import { haptic } from "../../platform/haptics";
import { useOwnStore, useObserve } from "../../state/app";
import { FirebaseScreenshotReader, ScreenshotReadError, shrinkForReading, type ScreenshotReading } from "../../sync/screenshotReader";
import { Switch } from "../common/Form";
import { ColorDot } from "../common/icons";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { EventEditor } from "../editor/EventEditor";
import { TaskEditorSheet } from "../editor/TaskEditor";
import { WorkLabelSheet } from "../sidebar/WorkLabelSheet";
import { DaySpanSheet } from "./DaySpanSheet";
import { OffChoiceSheet, type DupChoice, type OffChoice } from "./DupChoiceSheet";
import { ReadDoneView } from "./ReadDoneView";
import { ReadingScanView } from "./ReadingScanView";

type Step = "pick" | "reading" | "done" | "review";
/** 読み取る内容。最初は予定 */
type Mode = "events" | "tasks";
const maxImages = 5;

/**
 * AI で画像から追加する(ScreenshotImportSheet。シフト表などのスクリーンショットから予定を、課題の一覧などの画像から開始・締切を)。
 * 画像(最大 5 枚)を選ぶ → AI が日付と時間を読み取る → 確認して、タイトルと職場・ラベルをまとめて付けて追加する
 */
export function ScreenshotImportSheet({ open, onClose, onMessage, onAddedTasks }: {
  open: boolean; onClose: () => void;
  /** 取り込んだあとの知らせ(「2件を追加・1件を差し替え・1件を削除しました」) */
  onMessage: (text: string) => void;
  /** 開始・締切を追加したあとに、追加した件数を知らせる */
  onAddedTasks: (n: number) => void;
}) {
  const [step, setStep] = useState<Step>("pick");
  // 開くたびに、画像を選ぶところから
  useEffect(() => { if (open) setStep("pick"); }, [open]);
  return (
    // 読み取りの途中は、下げて閉じられない
    <Sheet open={open} onClose={onClose} detents={["large"]} interactiveDismiss={step !== "reading"}>
      {open && <ImportBody onMessage={onMessage} onAddedTasks={onAddedTasks} step={step} setStep={setStep} />}
    </Sheet>
  );
}

interface Picked {
  file: File;
  url: string;
  bitmap: ImageBitmap;
}

const card: CSSProperties = { padding: 14, borderRadius: 14, background: "var(--secondary-system-grouped-background)" };
const footnote: CSSProperties = { fontSize: 12, color: "var(--secondary-label)" };
const bigButton = (enabled: boolean): CSSProperties => ({
  width: "100%", minHeight: 52, borderRadius: 14, background: "var(--accent)", opacity: enabled ? 1 : 0.4, color: "var(--on-accent)", fontSize: 16, fontWeight: 700,
  display: "flex", alignItems: "center", justifyContent: "center",
});
const bottomBar: CSSProperties = { padding: "10px 16px calc(10px + var(--safe-bottom))", background: "var(--system-grouped-background)", flex: "none" };

function dateText(ds: string): string {
  const p = Rules.ymd(ds);
  return `${p.month}/${p.day}(${Rules.weekdayLabels(false)[Rules.weekday(ds)]})`;
}

/** 読み取りの入口。開発中だけ、画面の確認用に差し替えられる(window.__shiftReader。本番のビルドでは使わない) */
function defaultReader(): ScreenshotReading {
  const fake = import.meta.env.DEV ? (window as unknown as { __shiftReader?: ScreenshotReading }).__shiftReader : undefined;
  return fake ?? new FirebaseScreenshotReader();
}

function ImportBody({ onMessage, onAddedTasks, step, setStep }: {
  onMessage: (text: string) => void; onAddedTasks: (n: number) => void; step: Step; setStep: (s: Step) => void;
}) {
  const reader = useMemo(defaultReader, []);
  const store = useOwnStore();
  useObserve(store);
  const { close } = useSheet();
  const [mode, setMode] = useState<Mode>("events");
  const [images, setImages] = useState<Picked[]>([]);
  // 開始・締切の読み取り結果と、追加する行、直した内容(読み取った行の id から引ける)
  const [taskLines, setTaskLines] = useState<TaskLine[]>([]);
  const [taskIncluded, setTaskIncluded] = useState<Set<string>>(new Set());
  const [taskEdited, setTaskEdited] = useState<Record<string, TaskItem>>({});
  const [taskEdit, setTaskEdit] = useState<{ id: string; task: TaskItem } | null>(null);
  const [lines, setLines] = useState<ShiftLine[]>([]);
  /** 追加する日(休みの日は含めない) */
  const [included, setIncluded] = useState<Set<string>>(new Set());
  /** 直した予定(読み取った日の id から引ける)。直した予定には「修正済み」が付き、まとめて設定を変えても、直した内容のまま残る */
  const [edited, setEdited] = useState<Record<string, ShiftEvent>>({});
  const [lineEdit, setLineEdit] = useState<{ id: string; event: ShiftEvent } | null>(null);
  const [title, setTitle] = useState("");
  const [workplaceId, setWorkplaceId] = useState<string | undefined>(undefined);
  const [labelId, setLabelId] = useState<string | undefined>(undefined);
  const [choosing, setChoosing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  /** 24時をこえる時間の取り込み方(確認のシートで選ぶ) */
  const [spanChoices, setSpanChoices] = useState<OvernightChoices>(defaultOvernightChoices());
  const [showSpanSheet, setShowSpanSheet] = useState(false);
  /** 重複する予定の扱い(読み取った日の id から引ける)。重複のある日は、確定の前に必ず選んでもらう */
  const [dupChoices, setDupChoices] = useState<Record<string, DupChoice>>({});
  /** 重複のある日で、最後に選んだ「取り込む」側の選び方(チェックを付け直したときに戻す) */
  const [lastIncoming, setLastIncoming] = useState<Record<string, "replace" | "both">>({});
  /** 休みの日に、カレンダーに残っている予定をどうするか(行ごと。未選択は残す) */
  const [offChoices, setOffChoices] = useState<Record<string, OffChoice>>({});
  const [offTarget, setOffTarget] = useState<string | null>(null);
  /** 年月の指定(写真に年月の表記がないとき) */
  const nowYear = new Date().getFullYear();
  const [yearMonthOn, setYearMonthOn] = useState(false);
  const [year, setYear] = useState(nowYear);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  /** 名前の指定(表に複数の名前があるとき) */
  const [nameOn, setNameOn] = useState(false);
  const [nameText, setNameText] = useState("");

  // 選んだ画像の表示用の URL は、閉じたら片づける
  useEffect(() => () => images.forEach((p) => URL.revokeObjectURL(p.url)), [images]);

  const workplace = store.workplaces.find((w) => w.id === workplaceId) ?? null;
  const label = store.label(labelId) ?? null;
  const resolved = (l: ShiftLine) => ShiftLineImport.resolved(l, spanChoices);
  /** 重複のある日の選び方(まだ選んでいなければ undefined) */
  const choice = (l: ShiftLine): DupChoice | undefined => dupChoices[shiftLineId(l)];

  /** その日の予定(直していれば、直した内容。そうでなければ、まとめて設定から作る) */
  const draft = (l: ShiftLine): ShiftEvent | null => edited[shiftLineId(l)] ?? ShiftLineImport.events([resolved(l)], title, workplace, label, store)[0] ?? null;

  /**
   * この行を取り込むか。重複のある日は、「取り込んだ予定」か「両方残す」を選んだとき。
   * それ以外の日は、チェックが入っているとき
   */
  const isImported = (l: ShiftLine) => {
    if (l.off) return false;
    if (isDupLine(l)) {
      const c = choice(l);
      return c === "replace" || c === "both";
    }
    return included.has(shiftLineId(l));
  };

  /** その日に始まる、同じ職場(なければ同じラベル)の予定。バーの開始日が同じ予定だけが対象(前の日から続く予定は数えない) */
  const sameGroupEvents = (date: string, wid: string | undefined, lid: string | undefined): ShiftEvent[] =>
    store.events.filter((e) => {
      if (!e.placed || e.startDate !== date) return false;
      // 職場は、予定の職場 ID のほか、職場 ID が無くてもタイトルが職場名と同じ予定も、その職場として数える(予定の職場の決め方と同じ)
      const w = store.workplace(e);
      if (wid) return w?.id === wid;
      if (lid) return !w && e.labelId === lid;
      return false;
    });

  /** この行と重なる、いまの予定(同じ日に、同じ職場。職場がなければ、同じラベル) */
  const duplicates = (l: ShiftLine): ShiftEvent[] => {
    if (l.off) return [];
    const ev = draft(l);
    if (!ev?.startDate) return [];
    return sameGroupEvents(ev.startDate, ev.workplaceId, ev.labelId);
  };

  /** 休みと読み取った日に、カレンダーに残っている同じ職場(職場を選んでいなければ同じラベル)の予定 */
  const leftovers = (l: ShiftLine): ShiftEvent[] => (l.off ? sameGroupEvents(l.date, workplaceId, workplaceId ? undefined : labelId) : []);

  /** 重複のある日か(読み取れなかった日は、時間を入れるまで数えない) */
  function isDupLine(l: ShiftLine): boolean {
    return !l.off && !(l.missing && !edited[shiftLineId(l)]) && duplicates(l).length > 0;
  }
  /** 重複のある日 */
  const dupLines = lines.filter(isDupLine);
  /** 重複のある日のうち、まだ選んでいない日の数(選ぶまで確定できない) */
  const undecidedCount = dupLines.filter((l) => choice(l) === undefined).length;
  /** 休みなのに、カレンダーに予定が残っている日 */
  const offLines = lines.filter((l) => leftovers(l).length > 0);
  const overnightGroups = useMemo(() => ShiftLineImport.overnightGroups(lines), [lines]);

  const addCount = lines.filter(isImported).length;
  const hasBulkTitle = title.trim().length > 0;
  /** タイトルがまだ無い予定か(まとめて設定のタイトルも、1件ずつの入力も無い) */
  const needsTitle = (l: ShiftLine) => {
    if (!isImported(l)) return false;
    const e = edited[shiftLineId(l)];
    return e ? e.title.trim().length === 0 : !hasBulkTitle;
  };
  const missingTitleCount = lines.filter(needsTitle).length;
  /** 差し替え(いまの予定を消して入れる)の件数 */
  const replaceCount = dupLines.filter((l) => isImported(l) && choice(l) === "replace").length;
  const plainAddCount = addCount - replaceCount;
  /** 休みの日に残っていた予定を消す件数(日の数) */
  const removeCount = offLines.filter((l) => offChoices[shiftLineId(l)] === "remove").length;
  const canAdd = (addCount > 0 || removeCount > 0) && missingTitleCount === 0 && undecidedCount === 0;
  /** すべて「取り込んだ予定を優先」になっているか(一括のボタンを押せなくする) */
  const allPreferIncoming = dupLines.every((l) => dupChoices[shiftLineId(l)] === "replace") && offLines.every((l) => offChoices[shiftLineId(l)] === "remove");
  /** 読み取れなかった日のうち、まだ時間を入れていない日の数 */
  const unreadCount = lines.filter((l) => l.missing && !edited[shiftLineId(l)]).length;

  // MARK: 画像を選ぶ

  const pickFiles = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = async () => {
      const files = [...(input.files ?? [])].slice(0, maxImages - images.length);
      const loaded: Picked[] = [];
      for (const file of files) {
        const bitmap = await createImageBitmap(file).catch(() => null);
        if (bitmap) loaded.push({ file, url: URL.createObjectURL(file), bitmap });
      }
      setImages((cur) => [...cur, ...loaded].slice(0, maxImages));
      setErrorMessage(null);
    };
    input.click();
  };

  const removeImage = (i: number) => setImages((cur) => cur.filter((_, k) => k !== i));

  // MARK: 読み取り

  const read = async () => {
    setErrorMessage(null);
    setStep("reading");
    const datas = (await Promise.all(images.map((p) => shrinkForReading(p.file)))).filter((b): b is Blob => b !== null);
    if (!datas.length || datas.length !== images.length) {
      setErrorMessage("画像を読み込めませんでした");
      setStep("pick");
      return;
    }
    try {
      const name = nameOn && mode === "events" ? nameText.trim() : "";
      const options = { name: name || undefined, yearMonth: yearMonthOn ? `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}` : undefined };
      if (mode === "tasks") {
        // 開始・締切: 画像にあるタイトル・開始・締切を、全部読み取る
        const found = await reader.readTasks(datas, options);
        if (!found.length) {
          setErrorMessage("開始・締切を読み取れませんでした。別の画像で試してください");
          setStep("pick");
          return;
        }
        setTaskLines(found);
        setTaskIncluded(new Set(found.map(taskLineId)));
        setTaskEdited({});
        setStep("done");
        haptic("medium");
        return;
      }
      let result = await reader.read(datas, options);
      // 年月の表記がない写真は、選んだ年月に合わせる
      if (yearMonthOn) result = ShiftLineImport.alignYearMonth(result, year, month);
      // 読み取れなかった日も、最初の日から最後の日まで 1 日も欠けずに並べる(黙って飛ばして取り込まないため)
      result = ShiftLineImport.fillGaps(result);
      if (!result.length) {
        setErrorMessage("日付と時間を読み取れませんでした。別の画像で試してください");
        setStep("pick");
        return;
      }
      setLines(result);
      // 読み取れなかった日は、時間を入れるまで取り込まない
      setIncluded(new Set(result.filter((l) => !l.off && !l.missing).map(shiftLineId)));
      setEdited({});
      setDupChoices({});
      setLastIncoming({});
      setOffChoices({});
      setSpanChoices(defaultOvernightChoices());
      // すぐには進まず、読み取りが終わったことを見せてから、ボタンで確認・変更の画面へ
      setStep("done");
      haptic("medium");
    } catch (e) {
      setErrorMessage(e instanceof ScreenshotReadError ? e.message : "読み取れませんでした。通信を確かめて、もう一度試してください");
      setStep("pick");
    }
  };

  // MARK: 追加

  const addTasks = () => {
    const chosen = taskLines.filter((l) => taskIncluded.has(taskLineId(l)));
    chosen.forEach((l) => store.saveTask(taskEdited[taskLineId(l)] ?? TaskLines.makeTask(l)));
    haptic("medium");
    onAddedTasks(chosen.length);
    close();
  };

  const add = () => {
    const chosen = lines.filter(isImported);
    // 差し替えの件数は、いまの予定を消す前に数える(消したあとは、重なる予定が無くなって 0 件になってしまう)
    const replaced = chosen.filter((l) => choice(l) === "replace" && duplicates(l).length > 0).length;
    // 「置き換える」を選んだ日は、先に、いまの予定を消す(消すのは、同じ日に始まる予定だけ。前の日から続く予定は、残す)
    for (const l of chosen) {
      if (choice(l) !== "replace") continue;
      const start = draft(l)?.startDate;
      duplicates(l).filter((e) => e.startDate === start).forEach((e) => store.delete(e.id));
    }
    // 休みと読み取った日に残っていた予定は、「消す」を選んだ日だけ消す
    const removed = offLines.filter((l) => offChoices[shiftLineId(l)] === "remove");
    removed.forEach((l) => leftovers(l).forEach((e) => store.delete(e.id)));
    // 直した予定は、直した内容のまま。それ以外は、まとめて設定から作る
    const events = chosen.flatMap((l) => {
      const e = edited[shiftLineId(l)];
      return e ? [e] : ShiftLineImport.events([resolved(l)], title, workplace, label, store);
    });
    events.forEach((e) => store.save(e));
    haptic("medium");
    const parts: string[] = [];
    if (events.length - replaced > 0) parts.push(`${events.length - replaced}件を追加`);
    if (replaced > 0) parts.push(`${replaced}件を差し替え`);
    if (removed.length > 0) parts.push(`${removed.length}件を削除`);
    onMessage(parts.length ? parts.join("・") + "しました" : "変更はありません");
    close();
  };

  // MARK: 画面

  const navTitle = step === "review" ? "読み取り結果" : step === "done" ? "読み取り完了" : "AIで画像から追加";
  const back = step === "review" || step === "done";

  let body: ReactNode;
  if (step === "pick") body = pickView();
  else if (step === "reading") body = readingView();
  else if (step === "done") {
    body = (
      <ReadDoneView summary={mode === "tasks" ? ShiftLineImport.taskSummary(taskLines) : ShiftLineImport.summary(lines)}
        onNext={() => {
          setStep("review");
          // 24時をこえる時間があれば、取り込む前に、取り込み方を確認する(予定のときだけ)
          setShowSpanSheet(mode === "events" && overnightGroups.length > 0);
        }} />
    );
  } else body = mode === "tasks" ? taskReviewView() : reviewView();

  const offLine = offTarget ? lines.find((l) => shiftLineId(l) === offTarget) : undefined;

  return (
    <>
      <NavBar title={navTitle} leading={<BarButton onClick={() => (back ? setStep("pick") : close())}>{back ? "やり直す" : "キャンセル"}</BarButton>} />
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>{body}</div>
      <WorkLabelSheet open={choosing} onClose={() => setChoosing(false)} workplaceId={workplaceId} labelId={labelId}
        onSelect={(w, l) => {
          setWorkplaceId(w);
          setLabelId(w === undefined ? l : undefined);
          // 職場を選んだら、その名前をタイトルにする(ラベルのときは、読み取り後に、予定を開いて 1 件ずつ入力する)
          setTitle(w ? store.workplaces.find((x) => x.id === w)?.name ?? "" : "");
        }} />
      <DaySpanSheet open={showSpanSheet} onClose={() => setShowSpanSheet(false)} groups={overnightGroups} choices={spanChoices} onChange={setSpanChoices}
        makeEvent={(l) => {
          const e = ShiftLineImport.events([l], title || "予定", workplace, label, store)[0] ?? null;
          // 職場・ラベルを選んでいなければ、見やすい赤系の時間表示にする(選んでいれば、その職場・ラベルの表示ルール)
          if (e && !workplace && !label) {
            e.color = "#f28d8d";
            delete e.barShowsTitle;
          }
          return e;
        }} />
      <OffChoiceSheet onClose={() => setOffTarget(null)}
        target={offLine ? {
          dateText: dateText(offLine.date), byLabel: workplaceId === undefined, existing: leftovers(offLine), date: offLine.date,
          choice: offChoices[shiftLineId(offLine)] ?? "keep", onChoose: (c) => setOffChoices((m) => ({ ...m, [shiftLineId(offLine)]: c })),
        } : null} />
      <Sheet open={lineEdit !== null} detents={["large"]} onClose={() => setLineEdit(null)}>
        {lineEdit && (
          <EventEditor key={lineEdit.id} original={lineEdit.event} isNew={false} onCommit={(e) => {
            const id = lineEdit.id;
            setEdited((m) => ({ ...m, [id]: e }));
            // 読み取れなかった日は、時間を入れたら取り込む
            if (lines.some((l) => shiftLineId(l) === id && l.missing)) setIncluded((s) => new Set([...s, id]));
          }} />
        )}
      </Sheet>
      <TaskEditorSheet target={taskEdit ? { task: taskEdit.task, isNew: false } : null} onClose={() => setTaskEdit(null)}
        onCommit={(t) => { const id = taskEdit!.id; setTaskEdited((m) => ({ ...m, [id]: t })); }} />
    </>
  );

  function pickView() {
    const toggleCard = (labelText: string, on: boolean, setOn: (v: boolean) => void, children: ReactNode) => (
      <div style={{ ...card, padding: on ? "6px 14px" : "0 14px" }}>
        <div style={{ display: "flex", alignItems: "center", minHeight: 40 }}>
          <span style={{ flex: 1, fontSize: 17 }}>{labelText}</span>
          <Switch checked={on} onChange={setOn} label={labelText} />
        </div>
        {on && children}
      </div>
    );
    const menu = (text: string, value: number, options: [string, number][], onChange: (v: number) => void) => (
      <div style={{ display: "flex", alignItems: "center", minHeight: 40, borderTop: "0.5px solid var(--separator)" }}>
        <span style={{ flex: 1, fontSize: 17 }}>{text}</span>
        <span style={{ position: "relative", color: "var(--accent)", fontSize: 17, display: "inline-flex", alignItems: "center", gap: 4 }}>
          {options.find(([, v]) => v === value)?.[0]}
          <span aria-hidden style={{ fontSize: 11 }}>⌃⌄</span>
          <select aria-label={text} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ position: "absolute", inset: 0, opacity: 0 }}>
            {options.map(([t, v]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </span>
      </div>
    );
    return (
      <>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
          {/* 読み取る内容(最初は予定) */}
          <Segmented value={mode} onChange={setMode} options={[["予定", "events"], ["開始・締切", "tasks"]]} />
          <div style={{ fontSize: 14, color: "var(--secondary-label)", whiteSpace: "pre-line" }}>
            {mode === "events" ? "シフト表などのスクリーンショットから\n予定を一括で取り込みます。" : "課題の一覧や予定表、メールの画面などの画像から、\nタイトルと開始・締切を一括で取り込みます。"}
          </div>
          {mode === "events" && (
            <div style={card}>
              <div style={{ fontSize: 13, fontWeight: 700, paddingBottom: 4 }}>まとめて設定</div>
              <button type="button" onClick={() => setChoosing(true)} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 40 }}>
                <span style={{ flex: 1, textAlign: "left", fontSize: 17 }}>職場・ラベル</span>
                <ColorDot hex={store.groupColor(workplaceId, labelId)} size={14} />
                <span style={{ color: "var(--secondary-label)", fontSize: 17 }}>{workplace?.name ?? label?.name ?? "指定なし"}</span>
                <ChevronRight size={14} strokeWidth={2.75} color="var(--tertiary-label)" />
              </button>
              <div style={{ ...footnote, paddingTop: 8 }}>職場・ラベルを選択すると取り込んだ予定に一括で付与できます。取り込み後に1つずつ選択することも可能です。</div>
            </div>
          )}
          <div style={{ ...card, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex" }}>
              <span style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>{mode === "events" ? "スクリーンショット" : "画像"}</span>
              <span style={footnote}>{images.length} / {maxImages} 枚</span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {Array.from({ length: maxImages }, (_, i) => slot(i))}
            </div>
            <div style={footnote}>
              {mode === "events"
                ? "表が何枚かに分かれる場合でもまとめて取り込みできます。同じ予定が複数枚に写っていても重複せず取り込まれます。"
                : "複数の画像でもまとめて取り込めます。同じ項目が複数枚に写っていても、重複せず取り込まれます。"}
            </div>
          </div>
          {/* 年月と名前の指定(どちらも、必要なときだけ、スイッチをオンにする) */}
          {toggleCard("写真に年月の表記がない", yearMonthOn, setYearMonthOn, (
            <>
              {menu("年", year, [nowYear - 1, nowYear, nowYear + 1].map((y) => [`${y}年`, y]), setYear)}
              {menu("月", month, Array.from({ length: 12 }, (_, i) => [`${i + 1}月`, i + 1] as [string, number]), setMonth)}
              <div style={{ ...footnote, paddingTop: 4, paddingBottom: 4 }}>選んだ年月に合わせて、日付を読み取ります。</div>
            </>
          ))}
          {mode === "events" && toggleCard("シフト表に複数の名前がある", nameOn, setNameOn, (
            <>
              <div style={{ display: "flex", alignItems: "center", minHeight: 40, borderTop: "0.5px solid var(--separator)", gap: 8 }}>
                <span style={{ fontSize: 17 }}>読み取る名前</span>
                <input value={nameText} placeholder="名前を入力" onChange={(e) => setNameText(e.target.value)}
                  style={{ flex: 1, minWidth: 0, textAlign: "right", border: "none", outline: "none", background: "transparent", fontSize: 17 }} />
              </div>
              <div style={{ ...footnote, paddingTop: 4, paddingBottom: 4 }}>この名前のシフトだけを読み取ります。</div>
            </>
          ))}
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: 12, borderRadius: 14, background: "var(--pay-fill)", color: "var(--pay-text)" }}>
            <Lock size={16} fill="currentColor" style={{ flex: "none", marginTop: 1 }} />
            <span style={{ fontSize: 12 }}>選んだ画像は読み取りのためにだけAI(Claude)に送られます。名前や店名など見せたくない部分があれば隠してから選択してください。</span>
          </div>
          {errorMessage && <div style={{ fontSize: 13, color: "var(--system-red)" }}>{errorMessage}</div>}
        </div>
        <div style={bottomBar}>
          <button type="button" disabled={!images.length} onClick={() => void read()} style={bigButton(images.length > 0)}>
            {images.length ? `${images.length}枚を読み取る` : "画像を選んでください"}
          </button>
        </div>
      </>
    );
  }

  /** 選んだ画像のサムネイル(×で外せる)。次の空き枠は、画像を選ぶボタン */
  function slot(i: number) {
    const box: CSSProperties = { flex: 1, minWidth: 0, aspectRatio: "3 / 5", borderRadius: 10, position: "relative" };
    if (i < images.length) {
      return (
        <div key={i} style={box}>
          <img src={images[i].url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 10, display: "block" }} />
          <button type="button" aria-label="この画像を外す" onClick={() => removeImage(i)}
            style={{ position: "absolute", top: -6, right: -6, display: "flex", color: "rgb(0 0 0 / 0.6)" }}>
            <CircleX size={22} fill="currentColor" color="#fff" />
          </button>
        </div>
      );
    }
    if (i === images.length) {
      return (
        <button key={i} type="button" aria-label="画像を選ぶ" onClick={() => pickFiles()}
          style={{ ...box, border: "1.5px dashed rgb(from var(--accent) r g b / 0.6)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)" }}>
          <Plus size={20} strokeWidth={2.5} />
        </button>
      );
    }
    return <div key={i} style={{ ...box, background: "var(--tertiary-system-fill)" }} />;
  }

  function readingView() {
    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 26, padding: "0 16px" }}>
        {/* アップロードした画像を横に並べて、光の線が上下に往復する。文字は、線が通ると光って、認識した状態で残る */}
        <ReadingScanView images={images.map((p) => p.bitmap)} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>読み取っています…</span>
          <span style={footnote}>画像の枚数によって、数秒〜十数秒かかります。</span>
        </div>
      </div>
    );
  }

  // MARK: 開始・締切の確認

  function taskReviewView() {
    const taskAddCount = taskLines.filter((l) => taskIncluded.has(taskLineId(l))).length;
    const short = (ds: string, time?: string) => `${Rules.ymd(ds).month}/${Rules.ymd(ds).day}` + (time ? " " + time : "");
    /** 行の下に出す、開始と締切(どちらもなければ「タスク」) */
    const detail = (t: TaskItem) => {
      const parts: string[] = [];
      if (t.startDate) parts.push("開始 " + short(t.startDate, t.startTime));
      if (t.dueDate) parts.push("締切 " + short(t.dueDate, t.dueTime));
      return parts.length ? parts.join("  ") : "タスク";
    };
    return (
      <>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 16px 24px" }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--delta-up)", padding: "16px 4px 0" }}>{taskLines.length}件を読み取りました。</div>
          <ListSection header={"項目をタップすると1 件ずつ修正できます。\nチェックを外した項目は取り込まれません。"}>
            {taskLines.map((l, i) => {
              const id = taskLineId(l);
              const on = taskIncluded.has(id);
              const t = taskEdited[id] ?? TaskLines.makeTask(l);
              return (
                <ListRow key={id} last={i === taskLines.length - 1}>
                  <CheckBox on={on} onClick={() => setTaskIncluded((s) => toggled(s, id))} />
                  <button type="button" onClick={() => setTaskEdit({ id, task: t })}
                    style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, textAlign: "left", color: on ? "var(--label)" : "var(--secondary-label)", padding: "8px 0" }}>
                    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 16, textDecoration: on ? "none" : "line-through" }}>{t.title}</span>
                      <span style={footnote}>{detail(t)}</span>
                      {/* AI が読み取った、タイトルの補足(取り込むと、メモに入る) */}
                      {t.memo && <span style={{ ...footnote, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.memo}</span>}
                    </span>
                    {taskEdited[id] && <Badge text="修正済み" color="var(--accent)" />}
                    <ChevronRight size={14} strokeWidth={2.75} color="var(--tertiary-label)" />
                  </button>
                </ListRow>
              );
            })}
          </ListSection>
        </div>
        <div style={bottomBar}>
          <button type="button" disabled={taskAddCount === 0} onClick={addTasks} style={bigButton(taskAddCount > 0)}>
            {taskAddCount === 0 ? "追加する項目がありません" : `${taskAddCount}件を追加`}
          </button>
        </div>
      </>
    );
  }

  // MARK: 確認と一括設定

  function reviewView() {
    const first = lines[0]?.date, last = lines[lines.length - 1]?.date;
    const md = (ds: string) => `${Rules.ymd(ds).month}月${Rules.ymd(ds).day}日`;
    const rangeText = first && last ? `${md(first)}〜${md(last)}` : "";
    const kinds = new Set(overnightGroups.map((g) => g.kind));
    /** 確認が要る予定の案内(日をまたぐ予定、24時以降に開始する予定、その両方) */
    const overnightBanner = kinds.size === 2 ? "日をまたぐ予定・24時以降の予定があります。" : kinds.has("afterMidnight") ? "24時以降に開始する予定があります。" : "日をまたぐ予定があります。";
    const d = dupLines.length, o = offLines.length;
    return (
      <>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 16px 24px" }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--delta-up)", padding: "16px 4px 0" }}>{rangeText}の{new Set(lines.map((l) => l.date)).size}日分を読み取りました。</div>
          {unreadCount > 0 && (
            <div style={{ fontSize: 13, fontWeight: 600, color: "var(--system-red)", padding: "2px 4px 0" }}>
              うち{unreadCount}日は読み取れませんでした。赤い日をタップして時間を入力してください(休みの日はそのままで取り込まれません)。
            </div>
          )}
          {/* 同じ職場の予定がある日の、まとめての案内。「一括で取り込んだ予定を優先する」で、重複の日は差し替え、休みの日は削除にする */}
          {d + o > 0 && (
            <ListSection background="rgb(from var(--system-orange) r g b / 0.12)">
              <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "14px 16px" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700 }}>
                  <Calendar size={16} />{workplaceId === undefined ? "同じラベル" : "同じ職場"}の予定がある日が{d + o}日あります
                </span>
                <span style={footnote}>
                  {d > 0 && o > 0 ? `重複予定が${d}日と、休みなのにカレンダーに予定が残っている日が${o}日あります。` : d > 0 ? `重複予定が${d}日あります。` : `休みなのにカレンダーに予定が残っている日が${o}日あります。`}
                </span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" disabled={allPreferIncoming}
                    onClick={() => {
                      setDupChoices((m) => ({ ...m, ...Object.fromEntries(dupLines.map((l) => [shiftLineId(l), "replace" as DupChoice])) }));
                      setLastIncoming((m) => ({ ...m, ...Object.fromEntries(dupLines.map((l) => [shiftLineId(l), "replace" as const])) }));
                      setOffChoices((m) => ({ ...m, ...Object.fromEntries(offLines.map((l) => [shiftLineId(l), "remove" as OffChoice])) }));
                      haptic("medium");
                    }}
                    style={{ fontSize: 13, fontWeight: 700, padding: "8px 14px", borderRadius: 999, background: allPreferIncoming ? "var(--tertiary-system-fill)" : "var(--accent)", color: allPreferIncoming ? "var(--secondary-label)" : "var(--on-accent)" }}>
                    一括で取り込んだ予定を優先する
                  </button>
                  {(Object.keys(dupChoices).length > 0 || Object.keys(offChoices).length > 0) && (
                    <button type="button" onClick={() => { setDupChoices({}); setOffChoices({}); }}
                      style={{ fontSize: 13, fontWeight: 700, padding: "7px 14px", borderRadius: 999, color: "var(--accent)", boxShadow: "inset 0 0 0 1.5px var(--accent)" }}>
                      元に戻す
                    </button>
                  )}
                </div>
                <span style={footnote}>※一括変更後も確定するまで修正できます。</span>
              </div>
            </ListSection>
          )}
          {overnightGroups.length > 0 && (
            <ListSection background="rgb(from var(--system-orange) r g b / 0.14)">
              <button type="button" onClick={() => setShowSpanSheet(true)} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, padding: "0 16px", textAlign: "left" }}>
                <MoonStar size={18} color="var(--system-orange)" fill="var(--system-orange)" />
                <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{overnightBanner}</span>
                <ChevronRight size={14} strokeWidth={2.75} color="var(--tertiary-label)" />
              </button>
            </ListSection>
          )}
          <ListSection header={"予定をタップすると1 件ずつ修正できます。\nチェックを外した予定は取り込まれません。"}>
            {lines.map((l, i) => lineRow(l, i === lines.length - 1))}
          </ListSection>
        </div>
        <div style={bottomBar}>
          <button type="button" disabled={!canAdd} onClick={add} style={bigButton(canAdd)}>
            {undecidedCount > 0 ? `選んでいない日が${undecidedCount}日あります` : addCount === 0 && removeCount === 0 ? "追加する予定がありません" : missingTitleCount > 0 ? `タイトル未入力が${missingTitleCount}件あります` : (
              // 確定ボタンの中身。追加・差替え・削除の 3 つを、いつも出す(0 件は薄く)
              <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {([["追加", plainAddCount], ["差替え", replaceCount], ["削除", removeCount]] as const).map(([t, n]) => (
                  <span key={t} style={{ display: "inline-flex", alignItems: "baseline", gap: 3, opacity: n > 0 ? 1 : 0.6 }}>
                    <span style={{ fontSize: 13 }}>{t}</span>
                    <span style={{ fontSize: 18, fontVariantNumeric: "tabular-nums" }}>{n}</span>
                    <span style={{ fontSize: 12 }}>件</span>
                  </span>
                ))}
                <span style={{ width: 1, height: 22, background: "rgb(from var(--on-accent) r g b / 0.4)" }} />
                確定
              </span>
            )}
          </button>
        </div>
      </>
    );
  }

  /** 一覧に出す時間(直した予定は、直した時間) */
  function timeText(l: ShiftLine): string {
    const e = edited[shiftLineId(l)];
    if (e) return e.allDay || !e.startTime || !e.endTime ? "終日" : `${e.startTime}-${e.endTime}`;
    const r = resolved(l);
    return r.start && r.end ? `${r.start}-${r.end}` : "終日";
  }

  function lineRow(l: ShiftLine, last: boolean) {
    const id = shiftLineId(l);
    const on = included.has(id);
    const openEditor = () => {
      const e = draft(l);
      if (e) setLineEdit({ id, event: e });
    };
    const dateCell = (ds: string) => <span style={{ width: 84, flex: "none", fontWeight: 600 }}>{dateText(ds)}</span>;
    if (l.missing && !edited[id]) {
      // 読み取れなかった日。タップすると、予定追加と同じ画面で時間を入れられる
      return (
        <ListRow key={id} last={last} background="rgb(from var(--system-red) r g b / 0.06)">
          <button type="button" onClick={openEditor} style={{ flex: 1, display: "flex", alignItems: "center", gap: 10, minHeight: 44, fontSize: 15, textAlign: "left" }}>
            <TriangleAlert size={18} color="#fff" fill="var(--system-red)" />
            {dateCell(l.date)}
            <span style={{ flex: 1, minWidth: 0, color: "var(--system-red)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>読み取れませんでした</span>
            <Badge text="時間を入力" color="var(--system-red)" />
            <ChevronRight size={14} strokeWidth={2.75} color="var(--tertiary-label)" />
          </button>
        </ListRow>
      );
    }
    if (l.off) {
      const c = offChoices[id];
      return (
        <ListRow key={id} last={last} column>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 40, fontSize: 15, color: "var(--secondary-label)" }}>
            <CircleMinus size={18} color="var(--tertiary-label)" />
            {dateCell(l.date)}
            <span>休み</span>
          </div>
          {leftovers(l).length > 0 && (
            <div style={{ paddingLeft: 30, paddingBottom: 8 }}>
              <Chip text={c === undefined ? "カレンダーに予定が残っています" : c === "remove" ? "カレンダーの予定・消す" : "カレンダーの予定・残す"} decided={c !== undefined} onClick={() => setOffTarget(id)} />
            </div>
          )}
        </ListRow>
      );
    }
    if (isDupLine(l)) return dupRow(l, last);
    return (
      <ListRow key={id} last={last}>
        {/* 左のチェックで、追加する・しないを切り替える */}
        <CheckBox on={on} onClick={() => setIncluded((s) => toggled(s, id))} />
        {/* 予定をタップすると、予定追加と同じ画面で直せる */}
        <button type="button" onClick={openEditor}
          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, minHeight: 40, fontSize: 15, textAlign: "left", color: on ? "var(--label)" : "var(--secondary-label)" }}>
          {dateCell(resolved(l).date)}
          <span style={{ textDecoration: on ? "none" : "line-through", whiteSpace: "nowrap" }}>{timeText(l)}</span>
          {l.name && <span style={{ fontSize: 11, color: "var(--secondary-label)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{l.name}</span>}
          <span style={{ flex: 1 }} />
          {needsTitle(l) && <Badge text="タイトル未入力" color="var(--system-red)" />}
          {edited[id] && <Badge text="修正済み" color="var(--accent)" />}
          <ChevronRight size={14} strokeWidth={2.75} color="var(--tertiary-label)" style={{ flex: "none" }} />
        </button>
      </ListRow>
    );
  }

  /**
   * 同じ日に、同じ職場(職場がなければ同じラベル)の予定がある行。いまの予定と取り込んだ予定を並べ、その場で残し方を選ぶ。
   * まだ選んでいないあいだは、チェック欄の場所に ⚠️ と、日付の右に黄色の案内を出す。
   * 選ぶと ⚠️ はチェック欄になる(「いまの予定」はチェックなし、「取り込んだ予定」「両方残す」はチェックあり)
   */
  function dupRow(l: ShiftLine, last: boolean) {
    const id = shiftLineId(l);
    const c = choice(l);
    const incoming = draft(l);
    const existing = duplicates(l);
    const sameTime = !!incoming && existing.some((e) => sameTimeAs(e, incoming));
    const byLabel = incoming?.workplaceId === undefined;
    const openEditor = () => {
      if (incoming) setLineEdit({ id, event: incoming });
    };
    const choose = (k: DupChoice) => {
      setDupChoices((m) => ({ ...m, [id]: k }));
      if (k !== "keep") setLastIncoming((m) => ({ ...m, [id]: k }));
      haptic("selection");
    };
    // チェックを外すと「いまの予定」、付けると前に選んでいた取り込み方(なければ「両方残す」)
    const toggle = () => choose(c === "keep" ? lastIncoming[id] ?? "both" : "keep");
    return (
      <ListRow key={id} last={last} column>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {c === undefined ? (
            <span aria-label="まだ選んでいません" style={{ width: 36, height: 40, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
              <TriangleAlert size={21} color="#fff" fill="var(--system-orange)" />
            </span>
          ) : (
            <CheckBox on={c !== "keep"} onClick={toggle} />
          )}
          <button type="button" onClick={openEditor}
            style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, minHeight: 40, fontSize: 15, textAlign: "left" }}>
            <span style={{ width: 84, flex: "none", fontWeight: 600 }}>{dateText(resolved(l).date)}</span>
            {c === undefined && (
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--pay-text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>
                {sameTime ? "全く同じ予定があります" : byLabel ? "同じラベルの予定があります" : "同じ職場の予定があります"}
              </span>
            )}
            <span style={{ flex: 1 }} />
            {needsTitle(l) && <Badge text="タイトル未入力" color="var(--system-red)" />}
            {edited[id] && <Badge text="修正済み" color="var(--accent)" />}
            <ChevronRight size={14} strokeWidth={2.75} color="var(--tertiary-label)" style={{ flex: "none" }} />
          </button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "0 0 10px 44px" }}>
          {existing.map((e) => (
            <PairLine key={e.id} tag="いま" time={eventTimeText(e)} name={e.title} decided={c !== undefined} gone={c === "replace"} goneText="消す" keptText="残す" />
          ))}
          <PairLine tag="取込" incoming time={timeText(l)} name={l.name ?? undefined} decided={c !== undefined} gone={c === "keep"} goneText="追加しない" keptText="追加する" />
          <DupSegmented value={c} onChange={choose} />
          {c === undefined && <span style={{ fontSize: 11, fontWeight: 700, color: "var(--system-orange)" }}>どちらを残すか選んでください</span>}
        </div>
      </ListRow>
    );
  }
}

/** 同じ時間の予定か(終日どうし、または開始と終了が同じ) */
function sameTimeAs(a: ShiftEvent, b: ShiftEvent): boolean {
  return a.allDay === b.allDay && (a.allDay || (a.startTime === b.startTime && a.endTime === b.endTime));
}

/** 予定の時間の表示(終日、または 9:00-17:00) */
function eventTimeText(e: ShiftEvent): string {
  return e.allDay || !e.startTime || !e.endTime ? "終日" : `${e.startTime}-${e.endTime}`;
}

/** 重複のある日の、いまの予定・取り込んだ予定の 1 行。選んだあとは、消える側に取り消し線と赤の案内、残る側に緑の案内を付ける */
function PairLine({ tag, incoming, time, name, decided, gone, goneText, keptText }: {
  tag: string; incoming?: boolean; time: string; name?: string; decided: boolean; gone: boolean; goneText: string; keptText: string;
}) {
  const tint = incoming ? "var(--accent)" : "var(--secondary-label)";
  const struck = decided && gone;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, minWidth: 0 }}>
      <span style={{ fontSize: 10, fontWeight: 700, width: 32, textAlign: "center", padding: "2px 0", borderRadius: 5, color: tint, background: `rgb(from ${tint} r g b / 0.16)`, flex: "none" }}>{tag}</span>
      <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", textDecoration: struck ? "line-through" : "none", color: struck ? "var(--tertiary-label)" : "var(--label)" }}>{time}</span>
      {name && <span style={{ fontSize: 11, color: "var(--secondary-label)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, textDecoration: struck ? "line-through" : "none" }}>{name}</span>}
      {decided && <span style={{ fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", flex: "none", color: gone ? "var(--system-red)" : "var(--delta-up)" }}>{gone ? goneText : keptText}</span>}
    </div>
  );
}

/** 重複のある日の残し方を選ぶ分割ボタン。まだ選んでいないあいだは、オレンジの枠 */
function DupSegmented({ value, onChange }: { value: DupChoice | undefined; onChange: (v: DupChoice) => void }) {
  const options: [string, DupChoice][] = [["いまの予定", "keep"], ["取り込んだ予定", "replace"], ["両方残す", "both"]];
  return (
    <div role="radiogroup" style={{ display: "flex", padding: 2, marginTop: 4, borderRadius: 9, background: "var(--tertiary-system-fill)", boxShadow: value === undefined ? "inset 0 0 0 1.5px var(--system-orange)" : "none" }}>
      {options.map(([t, v]) => {
        const on = v === value;
        return (
          <button key={v} type="button" role="radio" aria-checked={on} onClick={() => { if (!on) onChange(v); }}
            style={{ flex: 1, minHeight: 30, borderRadius: 7, fontSize: 12, fontWeight: on ? 700 : 500, whiteSpace: "nowrap", background: on ? "var(--segment-selected, var(--system-background))" : "transparent", boxShadow: on ? "0 1px 3px rgb(0 0 0 / 0.12)" : "none", transition: "background 200ms" }}>
            {t}
          </button>
        );
      })}
    </div>
  );
}

function toggled(s: Set<string>, id: string): Set<string> {
  const n = new Set(s);
  if (n.has(id)) n.delete(id);
  else n.add(id);
  return n;
}

/** iOS の分割ボタン(Picker の .segmented)。押した側を選ぶ */
function Segmented<V extends string>({ value, onChange, options }: { value: V; onChange: (v: V) => void; options: [string, V][] }) {
  return (
    <div role="radiogroup" style={{ display: "flex", padding: 2, borderRadius: 9, background: "var(--tertiary-system-fill)" }}>
      {options.map(([t, v]) => {
        const on = v === value;
        return (
          <button key={v} type="button" role="radio" aria-checked={on} onClick={() => { if (!on) { onChange(v); haptic("selection"); } }}
            style={{ flex: 1, minHeight: 28, borderRadius: 7, fontSize: 13, fontWeight: on ? 600 : 500, background: on ? "var(--segment-selected, var(--system-background))" : "transparent", boxShadow: on ? "0 1px 3px rgb(0 0 0 / 0.12)" : "none", transition: "background 200ms" }}>
            {t}
          </button>
        );
      })}
    </div>
  );
}

function ListSection({ header, background, children }: { header?: string; background?: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 20 }}>
      {header && <div style={{ fontSize: 13, color: "var(--secondary-label)", padding: "0 16px 6px", whiteSpace: "pre-line" }}>{header}</div>}
      <div style={{ background: background ?? "var(--secondary-system-grouped-background)", borderRadius: 10, overflow: "hidden" }}>{children}</div>
    </section>
  );
}

function ListRow({ children, last, column, background }: { children: ReactNode; last?: boolean; column?: boolean; background?: string }) {
  return (
    <div style={{ position: "relative", display: "flex", flexDirection: column ? "column" : "row", alignItems: column ? "stretch" : "center", gap: column ? 0 : 4, padding: "2px 16px", background }}>
      {children}
      {!last && <span style={{ position: "absolute", left: 16, right: 0, bottom: 0, height: 0.5, background: "var(--separator)" }} />}
    </div>
  );
}

function CheckBox({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={on ? "追加しない" : "追加する"} onClick={onClick}
      style={{ width: 36, height: 40, display: "flex", alignItems: "center", justifyContent: "center", flex: "none", color: on ? "var(--accent)" : "var(--secondary-label)" }}>
      {on ? <SquareCheck size={22} color="#fff" fill="var(--accent)" /> : <Square size={22} />}
    </button>
  );
}

function Badge({ text, color }: { text: string; color: string }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 700, color, padding: "2px 8px", borderRadius: 999, background: `rgb(from ${color} r g b / 0.13)`, whiteSpace: "nowrap", flex: "none" }}>{text}</span>
  );
}

/** チップの見た目。まだ決めていない(未選択・どちらも残す)ときはオレンジ、どちらかの予定を選んだら緑。ボタンだと分かるように、矢印と枠を付ける */
function Chip({ text, decided, onClick }: { text: string; decided: boolean; onClick: () => void }) {
  const tint = decided ? "var(--delta-up)" : "var(--system-orange)";
  return (
    <button type="button" onClick={onClick}
      style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 700, color: tint, padding: "4px 7px 4px 9px", borderRadius: 999,
        background: `rgb(from ${tint} r g b / 0.15)`, boxShadow: `inset 0 0 0 1px rgb(from ${tint} r g b / 0.6)` }}>
      {text}
      <ChevronRight size={10} strokeWidth={3.5} />
    </button>
  );
}
