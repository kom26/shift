import { describe, expect, it } from "vitest";
import { MemoryDefaults } from "../../platform/defaults";
import { AttachmentCloud, type AttachmentBacking, type LocalImages } from "../attachmentCloud";

class FakeBacking implements AttachmentBacking {
  files = new Map<string, { blob: Blob; created: number }>();
  failPut = false;
  async put(path: string, blob: Blob) {
    if (this.failPut) throw new Error("offline");
    this.files.set(path, { blob, created: Date.now() });
  }
  async get(path: string) {
    return this.files.get(path)?.blob ?? null;
  }
  async delete(path: string) {
    this.files.delete(path);
  }
  async list(folder: string) {
    return [...this.files.entries()].filter(([p]) => p.startsWith(folder + "/")).map(([p, v]) => ({ name: p.slice(folder.length + 1), created: v.created }));
  }
}

class FakeLocal implements LocalImages {
  files = new Map<string, { blob: Blob; created: number }>();
  async blob(id: string) {
    return this.files.get(id)?.blob ?? null;
  }
  async write(id: string, blob: Blob) {
    this.files.set(id, { blob, created: Date.now() });
  }
  async delete(id: string) {
    this.files.delete(id);
  }
  async list() {
    return [...this.files.entries()].map(([id, v]) => ({ id, created: v.created }));
  }
}

const jpeg = () => new Blob(["x"], { type: "image/jpeg" });

function setup(uid: string | null = "u1") {
  const backing = new FakeBacking();
  const local = new FakeLocal();
  const defaults = new MemoryDefaults();
  const cloud = new AttachmentCloud(backing, () => uid, defaults, local);
  return { backing, local, defaults, cloud };
}

describe("AttachmentCloud", () => {
  it("uploadsOwnImagesUnderTheUserAndCalendarImagesUnderTheCalendar", async () => {
    const { backing, local, cloud } = setup();
    await local.write("A", jpeg());
    await local.write("cal~c1~B", jpeg());
    await cloud.upload("A");
    await cloud.upload("cal~c1~B");
    expect([...backing.files.keys()].sort()).toEqual(["calendars/c1/attachments/cal~c1~B.jpg", "users/u1/attachments/A.jpg"]);
  });

  it("doesNothingWhenSignedOut", async () => {
    const { backing, local, cloud } = setup(null);
    await local.write("A", jpeg());
    await cloud.upload("A");
    expect(backing.files.size).toBe(0);
    expect(await cloud.download("A")).toBe(false);
  });

  it("downloadsMissingImagesAndMarksThemUploaded", async () => {
    const { backing, local, cloud } = setup();
    backing.files.set("users/u1/attachments/A.jpg", { blob: jpeg(), created: 0 });
    expect(await cloud.download("A")).toBe(true);
    expect(local.files.has("A")).toBe(true);
    expect(await cloud.download("Z")).toBe(false);
  });

  it("retriesCalendarImagesThatFailedToUpload", async () => {
    const { backing, local, cloud } = setup();
    await local.write("cal~c1~B", jpeg());
    backing.failPut = true;
    await cloud.upload("cal~c1~B");
    expect(backing.files.size).toBe(0);
    backing.failPut = false;
    await cloud.retryPending();
    expect(backing.files.has("calendars/c1/attachments/cal~c1~B.jpg")).toBe(true);
  });

  it("duplicatesIntoTheTargetCalendarOrOwnPlace", async () => {
    const { backing, local, cloud } = setup();
    backing.files.set("users/u1/attachments/A.jpg", { blob: jpeg(), created: 0 });
    const copy = await cloud.duplicate("A", "c9");
    expect(copy).toMatch(/^cal~c9~/);
    expect(local.files.has(copy!)).toBe(true);
    const own = await cloud.duplicate(copy!, null);
    expect(own).not.toMatch(/^cal~/);
    expect(await cloud.duplicate("missing", null)).toBeNull();
  });

  it("removeDeletesBothPlaces", async () => {
    const { backing, local, cloud } = setup();
    await local.write("A", jpeg());
    await cloud.upload("A");
    await cloud.remove("A");
    expect(local.files.size).toBe(0);
    expect(backing.files.size).toBe(0);
  });

  it("sweepPrunesOldUnusedImagesButKeepsRecentAndCalendarOnes", async () => {
    const { backing, local, cloud } = setup();
    const old = Date.now() - 4 * 86_400_000;
    local.files.set("used", { blob: jpeg(), created: old });
    local.files.set("oldUnused", { blob: jpeg(), created: old });
    local.files.set("newUnused", { blob: jpeg(), created: Date.now() });
    local.files.set("cal~c1~X", { blob: jpeg(), created: old });
    backing.files.set("users/u1/attachments/cloudOld.jpg", { blob: jpeg(), created: old });
    backing.files.set("users/u1/attachments/cloudNew.jpg", { blob: jpeg(), created: Date.now() });
    await cloud.sweep(new Set(["used"]));
    expect([...local.files.keys()].sort()).toEqual(["cal~c1~X", "newUnused", "used"]);
    expect(backing.files.has("users/u1/attachments/used.jpg")).toBe(true);
    expect(backing.files.has("users/u1/attachments/cloudOld.jpg")).toBe(false);
    expect(backing.files.has("users/u1/attachments/cloudNew.jpg")).toBe(true);
    // 共有カレンダーの画像も、送れていなければ送る
    expect(backing.files.has("calendars/c1/attachments/cal~c1~X.jpg")).toBe(true);
  });
});
