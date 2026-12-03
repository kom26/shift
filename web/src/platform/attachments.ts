import { createStore, del, get, keys, set } from "idb-keyval";

/**
 * 予定・開始締切に付ける画像の置き場(AttachmentStore)。この端末の IndexedDB に、縮小した JPEG で入れる。
 * クラウド(Firebase Storage)への送受信は AttachmentCloud(段階 3)が行う
 */
const db = typeof indexedDB !== "undefined" ? createStore("shift-palette-attachments", "images") : null;

/** 共有カレンダーの画像の名前の頭。"cal~<カレンダーID>~<画像ID>" で、クラウドの保存先が決まる */
export const calendarPrefix = "cal~";

export function calendarImageId(calendarId: string): string {
  return `${calendarPrefix}${calendarId}~${crypto.randomUUID().toUpperCase()}`;
}

/** 共有カレンダーの画像なら、そのカレンダーの ID */
export function calendarIdOf(imageId: string): string | null {
  if (!imageId.startsWith(calendarPrefix)) return null;
  const parts = imageId.split("~");
  return parts.length === 3 ? parts[1] : null;
}

/** 保存する画像の大きさの目安(300KB 前後)。元の写真は残さない */
export const targetBytes = 300_000;

async function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/**
 * 300KB 前後になるまで、画質と大きさを下げた JPEG にする。長い辺は、最初は 1600px まで。
 * 画質を 0.75 から 0.4 まで下げても収まらなければ、大きさを 8 割にして、やり直す(下限は、長い辺 400px)
 */
export async function shrink(file: Blob, maxBytes = targetBytes): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return null;
  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest <= 0) return null;
  let side = Math.min(longest, 1600);
  let best: Blob | null = null;
  for (;;) {
    const scale = side / longest;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (let q = 0.75; q >= 0.4 - 1e-9; q -= 0.05) {
      const jpeg = await toBlob(canvas, q);
      if (!jpeg) continue;
      best = jpeg;
      if (jpeg.size <= maxBytes) return jpeg;
    }
    if (side <= 400) return best;
    side = Math.max(400, Math.round(side * 0.8));
  }
}

/** 300KB 前後に縮めて保存し、名前を返す。calendarId を渡すと、共有カレンダーの画像として保存する */
export async function saveImage(file: Blob, calendarId?: string): Promise<string | null> {
  if (!db) return null;
  const jpeg = await shrink(file);
  if (!jpeg) return null;
  const id = calendarId ? calendarImageId(calendarId) : crypto.randomUUID().toUpperCase();
  await set(id, { blob: jpeg, created: Date.now() }, db);
  return id;
}

export async function imageBlob(id: string): Promise<Blob | null> {
  if (!db) return null;
  const v = (await get(id, db)) as { blob: Blob } | undefined;
  return v?.blob ?? null;
}

/** クラウドから取ってきた画像を、端末に置く */
export async function writeImage(id: string, blob: Blob): Promise<void> {
  if (db) await set(id, { blob, created: Date.now() }, db);
}

export async function deleteImage(id: string): Promise<void> {
  if (db) await del(id, db);
}

/** 端末にある画像の名前と、置いた日時(片づけに使う) */
export async function localImages(): Promise<{ id: string; created: number }[]> {
  if (!db) return [];
  const ids = (await keys(db)) as string[];
  const out: { id: string; created: number }[] = [];
  for (const id of ids) {
    const v = (await get(id, db)) as { created: number } | undefined;
    out.push({ id, created: v?.created ?? Date.now() });
  }
  return out;
}

/**
 * 編集画面の間だけ、画像の追加と取り外しを覚えておく(AttachmentSession)。保存したときに、外した画像を消し、
 * キャンセルしたときは、その間に足した画像を消す(キャンセルで、元の画像が消えないように)
 */
export class AttachmentSession {
  added: string[] = [];
  private removed: string[] = [];
  private committed = false;
  /** 画像を消すとき(クラウドにもあれば、クラウドからも消す)。段階 3 で AttachmentCloud.remove をつなぐ */
  static remove: (id: string) => Promise<void> = deleteImage;

  didAdd(id: string) {
    this.added.push(id);
  }

  didRemove(id: string) {
    const i = this.added.indexOf(id);
    if (i >= 0) {
      // この編集で足したものは、すぐ消してよい
      this.added.splice(i, 1);
      void AttachmentSession.remove(id);
    } else this.removed.push(id);
  }

  /** 保存した。外した画像を消す(keeping は、いま付いている画像) */
  commit(keeping: string | undefined) {
    this.committed = true;
    for (const id of this.removed) if (id !== keeping) void AttachmentSession.remove(id);
    this.removed = [];
  }

  /** 画面を閉じた。保存していなければ、足した画像を消す */
  discardIfUncommitted() {
    if (this.committed) return;
    for (const id of this.added) void AttachmentSession.remove(id);
    this.added = [];
  }
}
