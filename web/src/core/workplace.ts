import { decodeBreakRule, type BreakRule } from "./breakRules";
import { bool, decodeList, int, intArray, obj, req, str, uuid } from "./json";
import { Rules } from "./rules";

export type PayType = "hourly" | "daily";

/** 給与の単価(時給・交通費・曜日の加給・祝日の加給)と、その適用を始める日 */
export interface PayRate {
  id: string;
  /** 適用を始める日(yyyy-MM-dd)。"" は「最初から」 */
  from: string;
  hourlyWage: number;
  transport: number;
  weekdayBonus: number[];
  holidayBonus: number;
}

/** タイトルと色のプリセット + 給与設定。予定とは workplaceId で結びつく */
export interface Workplace {
  id: string;
  name: string;
  color: string;
  hourlyWage: number;
  transport: number;
  weekdayBonus: number[];
  holidayBonus: number;
  breakRules: BreakRule[];
  breakFromNight: boolean;
  /** 締め日。0 = 末日、1...31(月の日数で丸める) */
  closingDay: number;
  /** 給料日。無い = 未設定、0 = 末日、1...31(月の日数で丸める) */
  paydayDay?: number;
  /** 締め月から何か月後が給料日か。0 = 当月、1 = 翌月、2 = 翌々月 */
  paydayMonthOffset: number;
  /** 給与の形態。日給の職場は、予定ごとに日給を手入力する(時給・交通費・加給・休憩は使わない) */
  payType: PayType;
  /** 日給のとき、月払い(締め日・給料日あり)か。false は日払い */
  dailyPaidMonthly: boolean;
  /** 給与の改定(昇給・最低賃金・契約更新など)。from の昇順 */
  rateChanges: PayRate[];
}

/** 7要素(0=日曜)に揃える */
export function normalizedBonus(a: number[]): number[] {
  if (a.length === 7) return a;
  return [...a, 0, 0, 0, 0, 0, 0, 0].slice(0, 7);
}

const clampOffset = (n: number) => Math.min(Math.max(n, 0), 2);

/** 日付の昇順。同じ日付が重なったら、あとのものを残す */
export function sortedRates(a: PayRate[]): PayRate[] {
  const byDate = new Map<string, PayRate>();
  for (const r of a) if (r.from) byDate.set(r.from, r);
  return [...byDate.values()].sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0));
}

export function newWorkplace(p: Partial<Workplace> & { id: string; name: string; color: string }): Workplace {
  return {
    hourlyWage: 0, transport: 0, holidayBonus: 0, breakRules: [], breakFromNight: true, closingDay: 0,
    payType: "hourly", dailyPaidMonthly: false,
    ...p,
    weekdayBonus: normalizedBonus(p.weekdayBonus ?? [0, 0, 0, 0, 0, 0, 0]),
    paydayMonthOffset: clampOffset(p.paydayMonthOffset ?? 1),
    rateChanges: sortedRates(p.rateChanges ?? []),
  };
}

export function newPayRate(p: Omit<PayRate, "id"> & { id?: string }): PayRate {
  return { ...p, id: p.id ?? uuid(), weekdayBonus: normalizedBonus(p.weekdayBonus) };
}

export function decodePayRate(raw: unknown): PayRate {
  const c = obj(raw);
  return {
    id: str(c.id) ?? uuid(),
    from: str(c.from) ?? "",
    hourlyWage: int(c.hourlyWage) ?? 0,
    transport: int(c.transport) ?? 0,
    weekdayBonus: normalizedBonus(intArray(c.weekdayBonus) ?? []),
    holidayBonus: int(c.holidayBonus) ?? 0,
  };
}

export function decodeWorkplace(raw: unknown): Workplace {
  const c = obj(raw);
  const payType = str(c.payType);
  const w: Workplace = {
    id: req(str(c.id), "id"),
    name: req(str(c.name), "name"),
    color: req(str(c.color), "color"),
    hourlyWage: int(c.hourlyWage) ?? 0,
    transport: int(c.transport) ?? 0,
    weekdayBonus: normalizedBonus(intArray(c.weekdayBonus) ?? []),
    holidayBonus: int(c.holidayBonus) ?? 0,
    breakRules: c.breakRules == null ? [] : decodeList(c.breakRules, decodeBreakRule),
    breakFromNight: bool(c.breakFromNight) ?? true,
    closingDay: int(c.closingDay) ?? 0,
    paydayMonthOffset: clampOffset(int(c.paydayMonthOffset) ?? 1),
    payType: payType === "daily" ? "daily" : "hourly",
    dailyPaidMonthly: bool(c.dailyPaidMonthly) ?? false,
    rateChanges: sortedRates(c.rateChanges == null ? [] : decodeList(c.rateChanges, decodePayRate)),
  };
  const pd = int(c.paydayDay);
  if (pd !== undefined) w.paydayDay = pd;
  return w;
}

export function encodeWorkplace(w: Workplace): Record<string, unknown> {
  const o: Record<string, unknown> = { ...w };
  if (w.paydayDay === undefined) delete o.paydayDay;
  return o;
}

export function isDaily(w: Workplace): boolean {
  return w.payType === "daily";
}

/** 単価だけを比べる(id・日付は見ない) */
export function sameAmounts(a: PayRate, b: PayRate): boolean {
  return a.hourlyWage === b.hourlyWage && a.transport === b.transport && a.holidayBonus === b.holidayBonus
    && a.weekdayBonus.length === b.weekdayBonus.length && a.weekdayBonus.every((x, i) => x === b.weekdayBonus[i]);
}

/** 「最初」の設定を先頭に、改定を日付の昇順に並べたもの */
export function payRates(w: Workplace): PayRate[] {
  return [{ id: "base", from: "", hourlyWage: w.hourlyWage, transport: w.transport, weekdayBonus: w.weekdayBonus, holidayBonus: w.holidayBonus }, ...w.rateChanges];
}

/** payRates を入れ直した職場 */
export function withPayRates(w: Workplace, list: PayRate[]): Workplace {
  const out = { ...w };
  const base = list.find((r) => r.from === "");
  if (base) {
    out.hourlyWage = base.hourlyWage;
    out.transport = base.transport;
    out.weekdayBonus = normalizedBonus(base.weekdayBonus);
    out.holidayBonus = base.holidayBonus;
  }
  out.rateChanges = sortedRates(list);
  return out;
}

/** date(yyyy-MM-dd)の時点で使う単価 */
export function rateOn(w: Workplace, date: string): PayRate {
  const rates = payRates(w);
  for (let i = rates.length - 1; i >= 0; i--) if (rates[i].from <= date) return rates[i];
  return rates[0];
}

/** date の時点の単価を、上の4項目に入れた職場(PayCalculator にそのまま渡せる) */
export function resolvedWorkplace(w: Workplace, date: string | undefined): Workplace {
  if (!w.rateChanges.length) return w;
  const r = rateOn(w, date ?? Rules.today());
  return { ...w, hourlyWage: r.hourlyWage, transport: r.transport, weekdayBonus: r.weekdayBonus, holidayBonus: r.holidayBonus };
}

/** 職場の設定画面に出す要約の文言 */
export const WorkplaceSummary = {
  dayLabels: ["日", "月", "火", "水", "木", "金", "土"],

  yen(v: number): string {
    return (v < 0 ? "-" : "") + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "円";
  },

  /** 2027-04-01 → 2027年4月1日 */
  date(s: string): string {
    const p = Rules.ymd(s);
    return `${p.year}年${p.month}月${p.day}日`;
  },

  /** 2026-11-14 → 11月14日 */
  monthDay(s: string): string {
    const p = Rules.ymd(s);
    return `${p.month}月${p.day}日`;
  },

  /** 例: 「土日 +100円/時 ・ 祝日 +150円/時」。加給がなければ「なし」 */
  bonus(weekday: number[], holiday: number): string {
    const parts: string[] = [];
    // 月曜はじまりで、同じ額の曜日をまとめる
    const order = [1, 2, 3, 4, 5, 6, 0];
    const seen: number[] = [];
    for (const d of order) if (d < weekday.length && weekday[d] > 0 && !seen.includes(weekday[d])) seen.push(weekday[d]);
    for (const amount of seen) {
      const days = order.filter((d) => d < weekday.length && weekday[d] === amount);
      const set = [...days].sort().join(",");
      let label: string;
      if (set === "0,6") label = "土日";
      else if (set === "1,2,3,4,5") label = "平日";
      else if (days.length === 7) label = "毎日";
      else label = days.map((d) => WorkplaceSummary.dayLabels[d]).join("");
      parts.push(`${label} +${WorkplaceSummary.yen(amount)}/時`);
    }
    if (holiday > 0) parts.push(`祝日 +${WorkplaceSummary.yen(holiday)}/時`);
    return parts.length ? parts.join(" ・ ") : "なし";
  },

  breaks(rules: BreakRule[]): string {
    return rules.length ? `独自 ${rules.length}件` : "法定どおり";
  },

  payday(isDaily: boolean, dailyMonthly: boolean, closingDay: number, paydayDay: number | undefined, offset: number): string {
    if (isDaily && !dailyMonthly) return "日払い";
    const closing = closingDay === 0 ? "末日締め" : `${closingDay}日締め`;
    if (paydayDay === undefined) return closing;
    const month = ["当月", "翌月", "翌々月"][clampOffset(offset)];
    const day = paydayDay === 0 ? "末日" : `${paydayDay}日`;
    return `${closing}・${month}${day}払い`;
  },
};

/** r を入れる。同じ id、または同じ適用日のものは置き換える(日付の昇順、「最初」は先頭) */
export function upsertRate(r: PayRate, a: PayRate[]): PayRate[] {
  const out = a.filter((x) => x.id !== r.id && x.from !== r.from);
  out.push(r);
  return out.map((x, i) => ({ x, i })).sort((p, q) => (p.x.from < q.x.from ? -1 : p.x.from > q.x.from ? 1 : p.i - q.i)).map((v) => v.x);
}

/** いちばん古い設定より前に、end の日までの単価 r を入れる。
 *  これまでの「最初」の単価は end の翌日からの改定になり、r が新しい「最初」になる */
export function insertEarlierRate(r: PayRate, end: string, a: PayRate[]): PayRate[] {
  const base = a[0];
  if (!base || base.from !== "") return a;
  const start = Rules.addDays(end, 1);
  let out = [...a];
  out[0] = { ...r, id: base.id, from: "" };
  // 次の改定がちょうど翌日から始まるなら、前の「最初」の単価はどこにも使われないので残さない
  if (a.length < 2 || a[1].from > start) out = upsertRate({ ...base, id: uuid(), from: start }, out);
  return out;
}
