import { MemoryDefaults } from "../../platform/defaults";
import "../storeExtensions";
import { Store } from "../store";
import type { ShiftEvent } from "../shiftEvent";
import { newWorkplace } from "../workplace";

/** テスト用の、何も入っていない Store(iOS の一時ファイルと UserDefaults(suiteName:) の代わり) */
export function makeStore(defaults = new MemoryDefaults()): Store {
  return new Store(defaults);
}

/** 保存済みの予定を色ごとの職場に結びつける(Fixtures.swift の attachWorkplaces) */
export function attachWorkplaces(store: Store): void {
  for (const e of store.events) {
    if (e.workplaceId !== undefined || store.workplace(e)) continue;
    if (!store.workplaces.some((w) => w.id === e.color)) store.addWorkplace(newWorkplace({ id: e.color, name: "wp" + e.color, color: e.color }));
    store.save({ ...e, workplaceId: e.color });
  }
}

/** タイトルが職場名と同じ予定に、その職場を結びつけて返す(Fixtures.swift の bind) */
export function bind(store: Store, e: ShiftEvent): ShiftEvent {
  if (e.workplaceId !== undefined) return e;
  const w = store.workplaces.find((x) => x.name === e.title);
  return w ? { ...e, workplaceId: w.id } : e;
}
