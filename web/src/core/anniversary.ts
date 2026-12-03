import { bool, DecodeError, int, obj, req, str, uuid } from "./json";
import { Rules } from "./rules";

export type AnniversaryKind = "birthday" | "anniversary";
export type AnniversaryIcon = "cake" | "toast" | "heart";

export const anniversaryIcons: AnniversaryIcon[] = ["cake", "toast", "heart"];

/** アイコンの画像(iOS の Assets と同じ絵。web/public/images に置く) */
export const anniversaryIconAsset: Record<AnniversaryIcon, string> = { cake: "AnnivCake", toast: "AnnivToast", heart: "AnnivHeart" };
export const anniversaryIconLabel: Record<AnniversaryIcon, string> = { cake: "ケーキ", toast: "乾杯", heart: "ハート" };

/** 記念日・誕生日。人の名前や年齢とは限らない(記念日は毎年・毎月を選べる) */
export interface Anniversary {
  id: string;
  name: string;
  kind: AnniversaryKind;
  /** 年が分からないときは無い */
  year?: number;
  month: number;
  day: number;
  /** 記念日だけ。true なら毎月(誕生日は常に毎年) */
  monthly: boolean;
  icon: AnniversaryIcon;
  color: string;
  memo: string;
  /** 自分の誕生日(アカウント設定で決めたもの) */
  isMine?: boolean;
}

export function newAnniversary(): Anniversary {
  return { id: uuid(), name: "", kind: "birthday", month: 1, day: 1, monthly: false, icon: "cake", color: "#f28d8d", memo: "" };
}

/** Swift の合成された Decodable と同じく、必須の項目が無ければ読めない */
export function decodeAnniversary(raw: unknown): Anniversary {
  const o = obj(raw);
  const kind = req(str(o.kind), "kind");
  const icon = req(str(o.icon), "icon");
  if (kind !== "birthday" && kind !== "anniversary") throw new DecodeError("kind");
  if (!anniversaryIcons.includes(icon as AnniversaryIcon)) throw new DecodeError("icon");
  const a: Anniversary = {
    id: req(str(o.id), "id"), name: req(str(o.name), "name"), kind, month: req(int(o.month), "month"),
    day: req(int(o.day), "day"), monthly: req(bool(o.monthly), "monthly"), icon: icon as AnniversaryIcon,
    color: req(str(o.color), "color"), memo: req(str(o.memo), "memo"),
  };
  const y = int(o.year);
  if (y !== undefined) a.year = y;
  const mine = bool(o.isMine);
  if (mine !== undefined) a.isMine = mine;
  return a;
}

export function isAccountBirthday(a: Anniversary): boolean {
  return a.isMine === true;
}

export function isMonthly(a: Anniversary): boolean {
  return a.kind === "anniversary" && a.monthly;
}

/** その月の記念日の日(2/29 や 31日が無い月は月末に寄せる) */
function dayIn(a: Anniversary, year: number, month: number): number {
  return Math.min(a.day, Rules.daysInMonth(year, month));
}

/** ds がこの記念日にあたる日か */
export function occurs(a: Anniversary, ds: string): boolean {
  const p = Rules.ymd(ds);
  if (a.year !== undefined && p.year < a.year) return false;
  if (isMonthly(a)) {
    if (a.year !== undefined && p.year === a.year && p.month < a.month) return false;
    return p.day === dayIn(a, p.year, p.month);
  }
  return p.month === a.month && p.day === dayIn(a, p.year, p.month);
}

/** 生年月日(年が分からないときは月日だけ) */
export function dateText(a: Anniversary): string {
  const md = `${a.month}月${a.day}日`;
  if (isMonthly(a)) return `毎月${a.day}日`;
  return a.year !== undefined ? `${a.year}年` + md : md;
}

/** asOf 時点までの経過(誕生日は「◯歳」、毎年の記念日は「◯周年」、毎月は「◯年◯ヶ月」)。年が不明なら null */
export function elapsedText(a: Anniversary, ds: string): string | null {
  const y = a.year;
  if (y === undefined) return null;
  const p = Rules.ymd(ds);
  if (isMonthly(a)) {
    let months = (p.year - y) * 12 + (p.month - a.month);
    if (p.day < dayIn(a, p.year, p.month)) months -= 1;
    if (months < 0) return null;
    const yy = Math.floor(months / 12), mm = months % 12;
    if (yy === 0) return `${mm}ヶ月`;
    return mm === 0 ? `${yy}年` : `${yy}年${mm}ヶ月`;
  }
  let n = p.year - y;
  const d = dayIn(a, p.year, a.month);
  if (p.month < a.month || (p.month === a.month && p.day < d)) n -= 1;
  if (n < 0) return null;
  return a.kind === "birthday" ? `${n}歳` : `${n}周年`;
}
