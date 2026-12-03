import { getFunctions, httpsCallable, type FunctionsError } from "firebase/functions";
import { ShiftLines, TaskLines, type ShiftLine, type TaskLine } from "../core/shiftLineImport";
import { firebase } from "./firebase";

/** 読み取りに添える指定 */
export interface ScreenshotReadOptions {
  /** 複数の名前がある表で、読み取る名前(部分一致でよい) */
  name?: string;
  /** 写真に年月の表記がないときの、年月("YYYY-MM") */
  yearMonth?: string;
}

export class ScreenshotReadError extends Error {}

/** スクリーンショットを読み取る(テストでは差し替える) */
export interface ScreenshotReading {
  /** 画像(JPEG)を 1〜5 枚まとめて送り、日付ごとの時間を返す */
  read(images: Blob[], options: ScreenshotReadOptions): Promise<ShiftLine[]>;
  /** 画像から、開始・締切・タスクを読み取る */
  readTasks(images: Blob[], options: ScreenshotReadOptions): Promise<TaskLine[]>;
}

async function base64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Firebase の Cloud Functions(readShiftScreenshots)を呼ぶ。API キーはサーバーにだけあり、アプリには入っていない */
export class FirebaseScreenshotReader implements ScreenshotReading {
  async read(images: Blob[], options: ScreenshotReadOptions): Promise<ShiftLine[]> {
    return ShiftLines.parse((await this.call(images, options, null)).lines);
  }

  async readTasks(images: Blob[], options: ScreenshotReadOptions): Promise<TaskLine[]> {
    return TaskLines.parse((await this.call(images, options, "tasks")).tasks);
  }

  /** サーバーを呼ぶ。kind が tasks のときは開始・締切、なければシフト */
  private async call(images: Blob[], options: ScreenshotReadOptions, kind: string | null): Promise<Record<string, unknown>> {
    const fb = firebase();
    if (!fb) throw new ScreenshotReadError("画像から追加するには、アカウント登録かログインが必要です");
    const callable = httpsCallable(getFunctions(fb.app, "asia-northeast1"), "readShiftScreenshots", { timeout: 120_000 });
    const payload: Record<string, unknown> = { images: await Promise.all(images.map(base64)) };
    if (options.name) payload.name = options.name;
    if (options.yearMonth) payload.yearMonth = options.yearMonth;
    if (kind) payload.kind = kind;
    let body: unknown;
    try {
      body = (await callable(payload)).data;
    } catch (e) {
      const code = (e as FunctionsError).code;
      if (code === "functions/unauthenticated") throw new ScreenshotReadError("画像から追加するには、アカウント登録かログインが必要です");
      // サーバーが、利用者に見せる言葉で返している
      if (code === "functions/resource-exhausted" || code === "functions/invalid-argument" || code === "functions/internal") {
        throw new ScreenshotReadError((e as Error).message);
      }
      throw new ScreenshotReadError("読み取れませんでした。通信を確かめて、もう一度試してください");
    }
    if (typeof body !== "object" || body === null) throw new ScreenshotReadError("読み取り結果を受け取れませんでした");
    return body as Record<string, unknown>;
  }
}

/** 読み取りに送る前に、画像を小さくする(通信と、読み取りの費用を抑える。長辺 1568px は、API が自分で縮める大きさ。ImageShrinker) */
export async function shrinkForReading(file: Blob, maxSide = 1568, quality = 0.8): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return null;
  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest <= 0) return null;
  const scale = Math.min(1, maxSide / longest);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext("2d");
  if (!g) return null;
  // 透明な部分は白に(JPEG にするため)
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}
