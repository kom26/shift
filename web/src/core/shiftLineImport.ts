import { BreakRules } from "./breakRules";
import type { EventLabel } from "./eventLabel";
import { pad2 } from "./json";
import type { AfterMidnightChoice, LateEndChoice } from "./overnightDisplay";
import { Rules } from "./rules";
import { newEvent, screenshotSource, type ShiftEvent } from "./shiftEvent";
import type { Store } from "./store";
import { newTask, type TaskItem } from "./taskItem";
import type { Workplace } from "./workplace";

/** シフト表のスクリーンショットから AI が読み取った、1 件分(1 日の 1 人ぶん。ShiftLine) */
export interface ShiftLine {
  /** yyyy-MM-dd */
  date: string;
  /** "HH:mm"(24:00 もある)。時間のない行(終日)と休みは null */
  start: string | null;
  end: string | null;
  /** 「休」の日 */
  off: boolean;
  /** 表に書かれた名前(読み取る名前を指定したときだけ。何人か当てはまるときに、見分けるため) */
  name?: string | null;
  /** 読み取れなかった日(読み取った最初の日と最後の日のあいだで、抜けていた日)。確認の画面で、時間を入れてもらう */
  missing?: boolean;
}

/** 同じ日でも、時間や名前が違えば、別の行 */
export const shiftLineId = (l: ShiftLine) => [l.date, l.start ?? "", l.end ?? "", l.off ? "off" : "", l.name ?? "", l.missing ? "missing" : ""].join("|");

const lineOrder = (a: ShiftLine, b: ShiftLine) => {
  const ka = [a.date, a.start ?? "", a.name ?? ""], kb = [b.date, b.start ?? "", b.name ?? ""];
  for (let i = 0; i < 3; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
  return 0;
};

const timeText = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (x: unknown) => (typeof x === "string" ? x : null);

function cleanTime(s: string, max: number): string | null {
  const m = Rules.minutes(s.trim());
  return m === null || m < 0 || m > max ? null : timeText(m);
}

const validDate = (s: string | null): s is string => s !== null && s.length === 10 && Rules.parse(s) !== null;

export const ShiftLines = {
  /** サーバーの返事(辞書の配列)から作る。形のおかしい行は捨てて、同じ日・同じ時間・同じ名前は 1 件にして、日付順に並べる */
  parse(raw: unknown): ShiftLine[] {
    const byId = new Map<string, ShiftLine>();
    for (const item of Array.isArray(raw) ? raw : []) {
      if (!isRecord(item)) continue;
      const date = str(item.date);
      if (!validDate(date)) continue;
      const off = item.off === true;
      // 24:30〜31:00 などの夜勤もあるので、予定の終了時刻の上限(36:00)まで受ける
      const start = off ? null : (str(item.start) !== null ? cleanTime(str(item.start)!, 36 * 60) : null);
      const end = off ? null : (str(item.end) !== null ? cleanTime(str(item.end)!, 36 * 60) : null);
      // 時間が片方しか読めなかった行は、読み違いなので捨てる
      if (!off && (start === null) !== (end === null)) continue;
      const n = str(item.name)?.trim() ?? null;
      const line: ShiftLine = { date, start, end, off, name: n && [...n].length <= 40 ? n : null };
      byId.set(shiftLineId(line), line);
    }
    return [...byId.values()].sort(lineOrder);
  },
};

/** 画像から AI が読み取った、開始・締切・タスク 1 件分(TaskLine) */
export interface TaskLine {
  title: string;
  startDate: string | null;
  startTime: string | null;
  dueDate: string | null;
  dueTime: string | null;
  /** タイトルの補足(見出しなど)。取り込むと、メモに入る */
  note: string;
}

export const taskLineId = (l: TaskLine) => [l.title, l.startDate ?? "", l.startTime ?? "", l.dueDate ?? "", l.dueTime ?? ""].join("|");

export const TaskLines = {
  /** サーバーの返事から作る。タイトルの無い行は捨てて、同じ内容は 1 件にする。順番は、サーバーが並べたまま */
  parse(raw: unknown): TaskLine[] {
    const seen = new Set<string>();
    const out: TaskLine[] = [];
    for (const item of Array.isArray(raw) ? raw : []) {
      if (!isRecord(item)) continue;
      const title = str(item.title)?.trim() ?? "";
      if (!title || [...title].length > 100) continue;
      const date = (key: string) => {
        const s = str(item[key]);
        return validDate(s) ? s : null;
      };
      const time = (key: string, on: string | null) => {
        const s = str(item[key]);
        return on === null || s === null ? null : cleanTime(s, 24 * 60);
      };
      let start = date("startDate");
      const due = date("dueDate");
      if (start !== null && due !== null && due < start) start = null;
      const note = str(item.note)?.trim() ?? "";
      const line: TaskLine = { title, startDate: start, startTime: time("startTime", start), dueDate: due, dueTime: time("dueTime", due), note: [...note].length <= 200 ? note : "" };
      const id = taskLineId(line);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(line);
    }
    return out;
  },

  /** 取り込む項目にする(色は、開始・締切の最初の色) */
  makeTask(l: TaskLine): TaskItem {
    const t = newTask(l.startDate ?? undefined, l.dueDate ?? undefined);
    t.title = l.title;
    t.memo = l.note;
    if (l.startTime) t.startTime = l.startTime;
    if (l.dueTime) t.dueTime = l.dueTime;
    return t;
  },
};

/** 24時をこえる時間の種類。lateEnd: 開始は24時前で、終了が24時をこえる / afterMidnight: 開始が24時以降 */
export type OvernightKind = "lateEnd" | "afterMidnight";

export interface OvernightChoices {
  lateEnd: LateEndChoice;
  afterMidnight: AfterMidnightChoice;
}

export const defaultOvernightChoices = (): OvernightChoices => ({ lateEnd: "fit", afterMidnight: "keep" });

/** 同じ時間の組み合わせ(例: 22:00〜30:00)とその日付 */
export interface OvernightPattern {
  start: string;
  end: string;
  dates: string[];
}

export const patternId = (p: OvernightPattern) => p.start + "-" + p.end;

export interface OvernightGroup {
  kind: OvernightKind;
  patterns: OvernightPattern[];
}

export const groupDayCount = (g: OvernightGroup) => g.patterns.reduce((s, p) => s + p.dates.length, 0);

/** いちばん日数の多い組み合わせ(説明の例に使う) */
export function groupRepresentative(g: OvernightGroup): OvernightPattern | null {
  let best: OvernightPattern | null = null;
  for (const p of g.patterns) if (!best || p.dates.length > best.dates.length) best = p;
  return best;
}

/** 24時をこえる時間か(休みと、時間のない行は null)。24:00 ちょうどまでの終了は、こえるに入れない */
export function overnightKind(l: ShiftLine): OvernightKind | null {
  const s = Rules.minutes(l.start), e = Rules.minutes(l.end);
  if (l.off || s === null || e === null) return null;
  if (s >= 1440) return "afterMidnight";
  return e > 1440 ? "lateEnd" : null;
}

/** 読み取り完了の画面に出す、読み取った期間と内訳 */
export interface ReadSummary {
  first: string | null;
  last: string | null;
  /** 最初の日から最後の日までの日数 */
  days: number;
  work: number;
  off: number;
  missing: number;
  /** 開始・締切を読み取ったときの件数(予定のときは null) */
  tasks: number | null;
}

function range(dates: Set<string>): ReadSummary {
  const list = [...dates].sort();
  if (!list.length) return { first: null, last: null, days: 0, work: 0, off: 0, missing: 0, tasks: null };
  const first = list[0], last = list[list.length - 1];
  return { first, last, days: Rules.daysBetween(first, last) + 1, work: 0, off: 0, missing: 0, tasks: null };
}

/** 読み取った 1 日分(ShiftLine)から、予定を作る(ShiftLineImport) */
export const ShiftLineImport = {
  timeText,

  /** 24時をこえる時間を、種類ごと・時間の組み合わせごとにまとめる(日付順) */
  overnightGroups(lines: ShiftLine[]): OvernightGroup[] {
    const out: OvernightGroup[] = [];
    for (const kind of ["lateEnd", "afterMidnight"] as const) {
      const patterns: OvernightPattern[] = [];
      for (const l of lines) {
        if (overnightKind(l) !== kind || !l.start || !l.end) continue;
        const p = patterns.find((x) => x.start === l.start && x.end === l.end);
        if (p) p.dates.push(l.date);
        else patterns.push({ start: l.start, end: l.end, dates: [l.date] });
      }
      if (patterns.length) out.push({ kind, patterns });
    }
    return out;
  },

  /**
   * 年月の表記がない写真のために、読み取った日付の年月を、選んだ年月に合わせる。
   * 月をまたぐ表は、いちばん早い日からの月の差を保つ(選んだ月から数える)。その月に無い日(2/30 など)は捨てる
   */
  alignYearMonth(lines: ShiftLine[], year: number, month: number): ShiftLine[] {
    if (!lines.length) return lines;
    const first = lines.reduce((a, b) => (b.date < a.date ? b : a));
    const f = Rules.ymd(first.date);
    const base = f.year * 12 + (f.month - 1);
    const target = year * 12 + (month - 1);
    const out: ShiftLine[] = [];
    for (const l of lines) {
      const p = Rules.ymd(l.date);
      const index = p.year * 12 + (p.month - 1) - base + target;
      const y = Math.floor(index / 12), m = (index % 12) + 1;
      const date = `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(p.day)}`;
      // その月に無い日(2/30 など)は捨てる
      if (Rules.parse(date) === null || Rules.ymd(date).day !== p.day) continue;
      const d = new Date(Date.UTC(y, m - 1, p.day));
      if (d.getUTCMonth() !== m - 1) continue;
      out.push({ ...l, date });
    }
    return out;
  },

  /**
   * 3 日以上読み取れたときは、最初の日から最後の日までのあいだで抜けている日を、読み取れなかった日(missing)として足す。
   * 読み取れなかった日を黙って飛ばして取り込まないように、確認の画面で 1 日も欠けずに並べるため。日付順に並べる
   */
  fillGaps(lines: ShiftLine[], minDays = 3): ShiftLine[] {
    const dates = new Set(lines.map((l) => l.date));
    if (dates.size < minDays) return lines;
    const sorted = [...dates].sort();
    const first = sorted[0], last = sorted[sorted.length - 1];
    const out = [...lines];
    let d = first;
    // 念のため、1 年分をこえて回さない
    for (let i = 0; i < 366 && d <= last; i++) {
      if (!dates.has(d)) out.push({ date: d, start: null, end: null, off: false, missing: true });
      d = Rules.addDays(d, 1);
    }
    return out.sort(lineOrder);
  },

  /** 予定(勤務)の読み取り結果の、期間と内訳。同じ日に何件あっても、1 日と数える */
  summary(lines: ShiftLine[]): ReadSummary {
    const dates = new Set(lines.map((l) => l.date));
    const out = range(dates);
    for (const d of dates) {
      const day = lines.filter((l) => l.date === d);
      if (day.some((l) => !l.off && !l.missing)) out.work += 1;
      else if (day.some((l) => l.off)) out.off += 1;
      else out.missing += 1;
    }
    return out;
  },

  /** 開始・締切の読み取り結果の、期間と件数 */
  taskSummary(tasks: TaskLine[]): ReadSummary {
    const out = range(new Set(tasks.flatMap((t) => [t.startDate, t.dueDate].filter((x): x is string => x !== null))));
    out.tasks = tasks.length;
    return out;
  },

  /** 選んだ取り込み方を当てはめた行。24時をこえない行は、そのまま */
  resolved(line: ShiftLine, choices: OvernightChoices): ShiftLine {
    const kind = overnightKind(line);
    const s = Rules.minutes(line.start), e = Rules.minutes(line.end);
    if (!kind || s === null || e === null) return line;
    const out = { ...line };
    if (kind === "lateEnd") {
      // 日またぎ: 終了を、翌日の時刻に書き直す(終了日は、取り込みのときに翌日になる)
      if (choices.lateEnd === "cross") out.end = timeText(e - 1440);
    } else if (choices.afterMidnight === "cross") {
      if (e >= 1440) out.end = timeText(e - 1440);
    } else if (choices.afterMidnight === "next") {
      out.date = Rules.addDays(line.date, 1);
      out.start = timeText(s - 1440);
      if (e >= 1440) out.end = timeText(e - 1440);
    }
    return out;
  },

  /**
   * 読み取り結果から、追加する予定を作る。休みの日は作らない。
   * 職場を選んでいれば勤務予定(休憩は職場の標準で、労働時間も入れる)、そうでなければラベルの通常予定
   */
  events(lines: ShiftLine[], title: string, workplace: Workplace | null, label: EventLabel | null, store: Store): ShiftEvent[] {
    const name = title.trim();
    const color = store.groupColor(workplace?.id, workplace ? undefined : label?.id);
    return lines.filter((l) => !l.off).map((l) => {
      const allDay = l.start === null || l.end === null;
      const st = allDay ? undefined : l.start!;
      const et = allDay ? undefined : l.end!;
      const endDate = allDay ? l.date : Rules.resolveEndDate(l.date, l.date, false, st, et) ?? l.date;
      const e = newEvent(l.date);
      e.title = name;
      e.color = color;
      e.endDate = endDate;
      e.allDay = allDay;
      if (!allDay) {
        e.startTime = st;
        e.endTime = et;
        const span = Rules.spanMinutes(l.date, st, endDate, et);
        const rest = span === null ? 0 : BreakRules.minutes(span, workplace?.breakRules ?? []);
        const hours = Rules.workHoursOn(l.date, st, endDate, et, false, rest);
        if (hours !== null) e.workHours = hours;
      }
      if (workplace) e.workplaceId = workplace.id;
      else if (label) e.labelId = label.id;
      // バーの表記は、編集画面の初期と同じ(勤務予定は時間、通常予定は予定名)
      if (!workplace) e.barShowsTitle = true;
      e.source = screenshotSource;
      return e;
    });
  },
};
