import type { BreakComparison, BreakRule } from "./breakRules";
import { uuid } from "./json";

/** 休憩ルール編集行の入力(空文字を許す) */
export interface BreakRuleDraft {
  id: string;
  hours: string;
  minutes: string;
  comparison: BreakComparison;
}

export function newDraft(p: Partial<BreakRuleDraft> = {}): BreakRuleDraft {
  return { id: uuid(), hours: "", minutes: "", comparison: "over", ...p };
}

/** Swift の String(Double)(小数があるときだけ小数で書く) */
function doubleText(h: number): string {
  return String(h);
}

export function draftFromRule(rule: BreakRule): BreakRuleDraft {
  const h = rule.hours;
  return { id: rule.id, hours: Number.isInteger(h) ? String(h) : doubleText(h), minutes: String(rule.minutes), comparison: rule.comparison };
}

/** Swift の Double(String)。数として読めなければ null */
function parseDouble(s: string): number | null {
  const t = s.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
  return Number(t);
}

function parseInt10(s: string): number | null {
  const t = s.trim();
  return /^[+-]?\d+$/.test(t) ? Number(t) : null;
}

/** 空・不正な時間/分は 0 として扱う */
export function draftRule(d: BreakRuleDraft): BreakRule {
  return { id: d.id, hours: parseDouble(d.hours) ?? 0, comparison: d.comparison, minutes: parseInt10(d.minutes) ?? 0 };
}

export const BreakRuleDrafts = {
  /** 時間 0 かつ 分 0 の行(何も起きない行)は捨てる */
  clean(drafts: BreakRuleDraft[]): BreakRule[] {
    return drafts.map(draftRule).filter((r) => !(r.hours === 0 && r.minutes === 0));
  },

  /** 有効な行(時間か分が入っている)のうち、時間(しきい値)が同じ行が2つ以上あるか */
  hasDuplicateThreshold(drafts: BreakRuleDraft[]): boolean {
    const hours = BreakRuleDrafts.clean(drafts).map((r) => r.hours);
    return new Set(hours).size !== hours.length;
  },

  cleanRows(rows: { hours: string; minutes: string }[], comparison: BreakComparison): BreakRule[] {
    return BreakRuleDrafts.clean(rows.map((r) => newDraft({ hours: r.hours, minutes: r.minutes, comparison })));
  },
};
