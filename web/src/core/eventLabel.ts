import { obj, req, str } from "./json";
import { defaultColors } from "./shiftEvent";

/** 通常予定の分類。1 つの予定に付けられるのは 1 つだけ。勤務予定は職場がくくりなので付けない */
export interface EventLabel {
  id: string;
  name: string;
  color: string;
}

/** 指定なし(職場もラベルも選ばない)の色(グレー) */
export const labelNoneColor = defaultColors[0];

export function decodeLabel(raw: unknown): EventLabel {
  const o = obj(raw);
  return { id: req(str(o.id), "id"), name: req(str(o.name), "name"), color: req(str(o.color), "color") };
}
