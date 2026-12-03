import type { ShiftEvent } from "../shiftEvent";

/** ShiftTests/Fixtures.swift の ev(...) と同じ */
export function ev(id: string, start: string | null, end: string | null = null,
                   o: { color?: string; allDay?: boolean; placed?: boolean; st?: string; et?: string; wh?: number } = {}): ShiftEvent {
  const e: ShiftEvent = {
    id, title: id, memo: "", color: o.color ?? "#6366f1",
    placed: o.placed ?? true, allDay: o.allDay ?? true,
  };
  if (start !== null) e.startDate = start;
  const endDate = end ?? start;
  if (endDate !== null) e.endDate = endDate;
  if (o.st !== undefined) e.startTime = o.st;
  if (o.et !== undefined) e.endTime = o.et;
  if (o.wh !== undefined) e.workHours = o.wh;
  return e;
}
