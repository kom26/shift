import type { Defaults } from "../platform/defaults";
import { calendarIdOf, calendarImageId, deleteImage, imageBlob, localImages, writeImage } from "../platform/attachments";

/** クラウドの置き場の読み書き(Firebase Storage。テストでは、にせもの) */
export interface AttachmentBacking {
  put(path: string, blob: Blob): Promise<void>;
  /** 無ければ null。maxBytes をこえるものも読まない */
  get(path: string, maxBytes: number): Promise<Blob | null>;
  delete(path: string): Promise<void>;
  /** フォルダの中の、ファイル名と作った日時 */
  list(folder: string): Promise<{ name: string; created: number }[]>;
}

/** 端末の画像の置き場(platform/attachments。テストでは、にせもの) */
export interface LocalImages {
  blob(id: string): Promise<Blob | null>;
  write(id: string, blob: Blob): Promise<void>;
  delete(id: string): Promise<void>;
  list(): Promise<{ id: string; created: number }[]>;
}

export const deviceImages: LocalImages = { blob: imageBlob, write: writeImage, delete: deleteImage, list: localImages };

const uploadedKey = "attachmentsUploaded";

/**
 * 付けた画像の、クラウド側の置き場(AttachmentCloud。Firebase Storage の users/<uid>/attachments/<id>.jpg)。
 * 端末で選んだ画像を送り、ほかの端末では、見るときに取ってくる。使わなくなった画像は、定期的に片づける。
 * ログインしていないときは何もしない(端末の中だけで使える)
 */
export class AttachmentCloud {
  /** この日数より新しい画像は、片づけない(ほかの端末の予定がまだ届いていないだけかもしれないため) */
  static pruneGraceDays = 3;

  constructor(
    private backing: AttachmentBacking,
    private uid: () => string | null,
    private defaults: Defaults,
    private local: LocalImages = deviceImages,
  ) {}

  /** 共有カレンダーの画像は calendars/<カレンダーID>/attachments、自分の画像は users/<uid>/attachments に置く */
  private path(id: string, uid: string): string {
    const cid = calendarIdOf(id);
    return cid ? `calendars/${cid}/attachments/${id}.jpg` : `users/${uid}/attachments/${id}.jpg`;
  }

  private get uploaded(): Set<string> {
    const v = this.defaults.get(uploadedKey);
    return new Set(Array.isArray(v) ? (v as string[]) : []);
  }

  private set uploaded(s: Set<string>) {
    this.defaults.set(uploadedKey, [...s]);
  }

  private mark(id: string, on: boolean) {
    const s = this.uploaded;
    if (on) s.add(id);
    else s.delete(id);
    this.uploaded = s;
  }

  /** 端末にある画像を送る(送れなかったときは、あとの片づけのときに、もう一度送る) */
  async upload(id: string): Promise<void> {
    const uid = this.uid();
    if (!uid || this.uploaded.has(id)) return;
    const blob = await this.local.blob(id);
    if (!blob) return;
    try {
      await this.backing.put(this.path(id, uid), blob);
      this.mark(id, true);
    } catch {
      // あとで送り直す
    }
  }

  /**
   * 共有カレンダーの予定に付けた画像のうち、まだ送れていないものを送り直す(アプリに戻ったときなど)。
   * 共有の予定は自分のデータに無いので、片づけ(sweep)の送り直しの対象にならないため、端末にある画像から探す。
   * ほかの人の画像は、取ってきたときに「送った」印を付けているので、ここでは送らない
   */
  async retryPending(): Promise<void> {
    if (!this.uid()) return;
    const done = this.uploaded;
    for (const { id } of await this.local.list()) {
      if (calendarIdOf(id) !== null && !done.has(id)) await this.upload(id);
    }
  }

  /** 端末にない画像を、クラウドから取ってくる。取れたら true */
  async download(id: string): Promise<boolean> {
    const uid = this.uid();
    if (!uid) return false;
    try {
      const blob = await this.backing.get(this.path(id, uid), 6 * 1024 * 1024);
      if (!blob) return false;
      await this.local.write(id, blob);
      this.mark(id, true);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 画像を、別の名前で複製する(予定をコピーしたとき。片方の予定を消したり画像を替えたりしても、もう片方の画像が残るように)。
   * calendarId の共有カレンダーの置き場に作る(null は自分の置き場。予定の保存先を変えたとき)。
   * 端末に無ければ取ってくる。取れなければ null
   */
  async duplicate(id: string, calendarId: string | null): Promise<string | null> {
    let blob = await this.local.blob(id);
    if (!blob) {
      if (!(await this.download(id))) return null;
      blob = await this.local.blob(id);
    }
    if (!blob) return null;
    const newId = calendarId ? calendarImageId(calendarId) : crypto.randomUUID().toUpperCase();
    await this.local.write(newId, blob);
    if (!(await this.local.blob(newId))) return null;
    // 送るのは待たない(送れなかったら、あとで送り直す)
    void this.upload(newId);
    return newId;
  }

  /** 端末と、クラウドから消す */
  async remove(id: string): Promise<void> {
    await this.local.delete(id);
    const uid = this.uid();
    if (!uid) return;
    try {
      await this.backing.delete(this.path(id, uid));
    } catch {
      // 無いときも、消せなかったときも、そのまま
    }
    this.mark(id, false);
  }

  /**
   * 片づけ。どの予定・開始締切からも使われていない画像のうち、作ってから日がたったものを消し、
   * 端末にあってまだ送っていない、使われている画像は送る
   */
  async sweep(referenced: Set<string>, now = Date.now()): Promise<void> {
    const uid = this.uid();
    if (!uid) return;
    const local = await this.local.list();
    const localIds = new Set(local.map((x) => x.id));
    for (const id of referenced) if (localIds.has(id)) await this.upload(id);
    await this.retryPending();
    const cutoff = now - AttachmentCloud.pruneGraceDays * 86_400_000;
    // 端末の中。共有カレンダーの画像は、端末のキャッシュなので、ここでは片づけない
    for (const { id, created } of local) {
      if (!referenced.has(id) && created < cutoff && calendarIdOf(id) === null) await this.local.delete(id);
    }
    // クラウドの中
    let items: { name: string; created: number }[];
    try {
      items = await this.backing.list(`users/${uid}/attachments`);
    } catch {
      return;
    }
    for (const item of items) {
      const id = item.name.replace(/\.[^.]*$/, "");
      if (referenced.has(id) || item.created >= cutoff) continue;
      try {
        await this.backing.delete(`users/${uid}/attachments/${item.name}`);
        this.mark(id, false);
      } catch {
        // つぎの片づけで、もう一度
      }
    }
  }
}

/** アプリ全体で使う 1 つ(main.tsx がつなぐ。つなぐまで・ログインしていないときは、端末の中だけ) */
let shared: AttachmentCloud | null = null;

export function setAttachmentCloud(c: AttachmentCloud | null): void {
  shared = c;
}

export const Cloud = {
  upload: (id: string) => shared?.upload(id) ?? Promise.resolve(),
  download: (id: string) => shared?.download(id) ?? Promise.resolve(false),
  duplicate: (id: string, calendarId: string | null) => shared?.duplicate(id, calendarId) ?? Promise.resolve(null),
  remove: async (id: string) => {
    if (shared) await shared.remove(id);
    else await deleteImage(id);
  },
  retryPending: () => shared?.retryPending() ?? Promise.resolve(),
  sweep: (referenced: Set<string>) => shared?.sweep(referenced) ?? Promise.resolve(),
};
