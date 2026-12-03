import { describe, expect, it } from "vitest";
import { PhotoAlbum } from "../photoAlbum";
import { newEvent, newUnplacedEvent, type ShiftEvent } from "../shiftEvent";
import { Store } from "../store";
import { newTask } from "../taskItem";
import { labelNoneColor } from "../eventLabel";
import { makeShared, calendarKey as sharedCalendarKey } from "../../sync/sharedEvent";
import { makeStore } from "./storeHelpers";

function event(id: string, date: string | null, title: string, image: string | null): ShiftEvent {
  const e = date ? newEvent(date) : newUnplacedEvent();
  e.id = id;
  e.title = title;
  if (image) e.imageId = image;
  return e;
}

describe("PhotoAlbumTests", () => {
  it("ownPhotosIncludeEventsAndTasksNewestFirstWithUndatedLast", () => {
    const store = makeStore();
    store.save(event("a", "2026-11-03", "キャンプ", "img-a"));
    store.save(event("b", "2026-11-22", "紅葉", "img-b"));
    store.save(event("c", "2026-11-10", "写真なし", null));
    store.save(event("d", null, "いつか", "img-d"));
    const task = { ...newTask(undefined, "2026-10-31"), title: "レポート", imageId: "img-t" };
    store.tasks = [task];

    const photos = PhotoAlbum.own(store);
    expect(photos.map((p) => p.imageId)).toEqual(["img-b", "img-a", "img-t", "img-d"]);
    expect(photos.find((p) => p.imageId === "img-t")?.source).toBe("task");

    const sections = PhotoAlbum.sections(photos);
    expect(sections.map((s) => s.title)).toEqual(["2026年11月", "2026年10月", "日付未定"]);
    expect(sections[0].photos.length).toBe(2);
  });

  it("ownPhotosCanBeFilteredByWorkplaceLabelAndTasks", () => {
    const store = makeStore();
    store.addWorkplaceNamed("カフェ", "#cccccc");
    const work = store.workplaces.find((w) => w.name === "カフェ")!;
    const label = store.addLabel("旅行", "#aaaaaa")!;
    const shift = { ...event("w", "2026-11-01", "カフェ", "img-w"), workplaceId: work.id };
    const trip = { ...event("l", "2026-11-02", "温泉", "img-l"), labelId: label.id };
    const plain = event("n", "2026-11-03", "散歩", "img-n");
    for (const e of [shift, trip, plain]) store.save(e);
    store.tasks = [{ ...newTask("2026-11-04"), imageId: "img-t" }];

    const photos = PhotoAlbum.own(store);
    expect(PhotoAlbum.filtered(photos, { kind: "workplace", id: work.id }).map((p) => p.imageId)).toEqual(["img-w"]);
    expect(PhotoAlbum.filtered(photos, { kind: "label", key: label.id }).map((p) => p.imageId)).toEqual(["img-l"]);
    expect(PhotoAlbum.filtered(photos, { kind: "label", key: Store.noLabelKey }).map((p) => p.imageId)).toEqual(["img-n"]);
    expect(PhotoAlbum.filtered(photos, { kind: "tasks" }).map((p) => p.imageId)).toEqual(["img-t"]);
    expect(PhotoAlbum.filtered(photos, { kind: "all" }).length).toBe(4);
  });

  it("sharedPhotosOnlyComeFromEventsMadeInTheCalendar", () => {
    const shared = (id: string, key: string, title: string, date: string, image: string) =>
      makeShared({ id, ownerUid: "me", sourceKey: key, title, startDate: date, endDate: date, startTime: null, endTime: null, allDay: true, name: "", color: labelNoneColor, imageId: image });
    const made = shared("cal_1", sharedCalendarKey, "水族館", "2026-11-15", "cal~c~1");
    // 自分の予定を共有に出したもの(画像は共有しない形だが、もし付いていても出さない)
    const published = shared("me_x", "w:abc", "バイト", "2026-11-16", "img-mine");
    expect(PhotoAlbum.shared([made, published]).map((p) => p.imageId)).toEqual(["cal~c~1"]);
  });

  it("datesAreShownWithTheWeekday", () => {
    expect(PhotoAlbum.shortDate("2026-11-22")).toBe("11/22(日)");
    expect(PhotoAlbum.longDate("2026-11-08")).toBe("2026年11月8日(日)");
  });
});
