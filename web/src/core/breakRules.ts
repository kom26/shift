import { int, num, obj, req, str, DecodeError } from "./json";

export type BreakComparison = "atLeast" | "over";

export interface BreakRule {
  id: string;
  hours: number;
  comparison: BreakComparison;
  minutes: number;
}

export function decodeBreakRule(raw: unknown): BreakRule {
  const o = obj(raw);
  const comparison = req(str(o.comparison), "comparison");
  if (comparison !== "atLeast" && comparison !== "over") throw new DecodeError("comparison");
  return { id: req(str(o.id), "id"), hours: req(num(o.hours), "hours"), comparison, minutes: req(int(o.minutes), "minutes") };
}

export const BreakRules = {
  /** span = 拘束時間(分)。rules が空なら法定(480超→60、360超→45) */
  minutes(span: number, rules: BreakRule[]): number {
    if (!rules.length) return span > 480 ? 60 : span > 360 ? 45 : 0;
    let best: { hours: number; minutes: number } | null = null;
    for (const r of rules) {
      const t = r.hours * 60;
      const ok = r.comparison === "atLeast" ? span >= t : span > t;
      if (!ok) continue;
      // しきい値が同じなら後ろのルールを採用(>=)
      if (best === null || r.hours >= best.hours) best = { hours: r.hours, minutes: r.minutes };
    }
    return best?.minutes ?? 0;
  },
};
