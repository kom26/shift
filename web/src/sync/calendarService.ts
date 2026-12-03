import { Observable } from "../core/observable";
import type { ShiftEvent } from "../core/shiftEvent";
import type { Store } from "../core/store";
import { AvatarStyle } from "../core/avatarStyle";
import type { Defaults } from "../platform/defaults";

/** 共有カレンダーの種類(CalendarService.swift) */
export type CalendarKind = "oneway" | "mutual";

export const CalendarKinds = {
  all: ["oneway", "mutual"] as CalendarKind[],
  title(k: CalendarKind): string {
    return k === "oneway" ? "見せるだけ" : "相互に共有";
  },
  detail(k: CalendarKind): string {
    return k === "oneway" ? "あなたの予定を、招待した相手が見るだけです。" : "参加した全員が、自分の予定を見せ合います。";
  },
  parse(raw: unknown): CalendarKind {
    return raw === "oneway" ? "oneway" : "mutual";
  },
};

export type MemberStatus = "active" | "pending";

export function parseStatus(raw: unknown): MemberStatus | null {
  return raw === "active" || raw === "pending" ? raw : null;
}

/** 参加している共有カレンダー */
export interface SharedCalendar {
  id: string;
  name: string;
  ownerUid: string;
  kind: CalendarKind;
  requireApproval: boolean;
  /** 自分の参加の状態。許可制で持ち主が承認するまでは pending */
  status: MemberStatus;
  /** 自分が共有に出している職場・ラベル(ShareKey の文字列) */
  mySharedKeys: string[];
  /** アイコン(SF Symbols の名前。iPhone と同じ名前で持ち、画面では近い絵に置きかえる。写真は "img:" + base64) */
  icon: string;
  /** 自分の予定を、確認してから共有する(手動)か */
  myShareManual: boolean;
  /** 自分が参加した時刻(Unix ミリ秒)。古い記録には無いので 0 */
  joinedAt: number;
}

export function makeCalendar(p: Partial<SharedCalendar> & Pick<SharedCalendar, "id" | "name" | "ownerUid">): SharedCalendar {
  return {
    kind: "mutual", requireApproval: false, status: "active", mySharedKeys: [], icon: CalendarIcon.defaultName,
    myShareManual: false, joinedAt: 0, ...p,
  };
}

/** 一覧の並び: 参加した順(古い順)。同じ時刻や、時刻が無いものは、ID の順 */
export function orderedCalendars(list: SharedCalendar[]): SharedCalendar[] {
  return [...list].sort((a, b) => (a.joinedAt !== b.joinedAt ? a.joinedAt - b.joinedAt : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** 自分の予定を共有に出せるか。見せるだけのカレンダーでは、持ち主だけ */
export function canPublish(c: SharedCalendar, uid: string): boolean {
  return c.status === "active" && (c.kind === "mutual" || c.ownerUid === uid);
}

/** 共有カレンダーの参加者 */
export interface CalendarMember {
  id: string;
  displayName: string;
  isOwner: boolean;
  status: MemberStatus;
  sharedKeys: string[];
  /** 空なら名前の頭文字、bg: は背景色を選んだ頭文字、img: は写真 */
  avatar: string;
  shareManual: boolean;
}

/** 持ち主が先、あとは名前の順 */
export function sortMembers(list: CalendarMember[]): CalendarMember[] {
  return [...list].sort((a, b) => {
    const oa = a.isOwner ? 0 : 1;
    const ob = b.isOwner ? 0 : 1;
    if (oa !== ob) return oa - ob;
    return a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : 0;
  });
}

/** 共有に出す項目のキー。職場は "w:<id>"、ラベルは "l:<id>"(「指定なし」は "l:") */
export const ShareKey = {
  workplace(id: string): string {
    return "w:" + id;
  },
  label(id: string | undefined | null): string {
    return "l:" + (id ?? "");
  },
  /** 予定が属する項目のキー。職場があれば職場、なければラベル */
  of(e: ShiftEvent, store: Store): string {
    const w = store.workplace(e);
    return w ? ShareKey.workplace(w.id) : ShareKey.label(e.labelId);
  },
};

/** 招待の内容(参加する前に見せる) */
export interface InvitePreview {
  calendarName: string;
  ownerName: string;
  kind: CalendarKind;
  requireApproval: boolean;
}

/** 招待コード。共有カレンダーの ID と招待の合言葉をつなげたもの(英数字とハイフンだけ) */
export class InviteCode {
  constructor(readonly calendarId: string, readonly token: string) {}

  get text(): string {
    return `${this.calendarId}-${this.token}`;
  }

  static readonly linkBase = "https://shift-palette.web.app/join/";

  get link(): string {
    return InviteCode.linkBase + this.text;
  }

  equals(o: InviteCode | null | undefined): boolean {
    return !!o && o.calendarId === this.calendarId && o.token === this.token;
  }

  /** 貼り付けた文字から取り出す。前後の空白や、リンクの途中にあっても最後の 1 区切りを見る */
  static parse(raw: string): InviteCode | null {
    const parts0 = raw.trim().split(/[/ \n]/).filter((s) => s.length > 0);
    const last = parts0.length ? parts0[parts0.length - 1] : "";
    const parts = last.split("-");
    if (parts.length !== 2 || !parts.every((p) => p.length > 0 && /^[A-Za-z0-9]+$/.test(p))) return null;
    return new InviteCode(parts[0], parts[1]);
  }

  static random(length: number): string {
    const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  }
}

/** 作成時に決めること */
export interface NewCalendar {
  name: string;
  /** 相手に見える自分の名前 */
  displayName: string;
  kind: CalendarKind;
  requireApproval: boolean;
  sharedKeys: string[];
  icon: string;
  /** この共有カレンダーでの自分のアバター(空は、名前の頭文字) */
  avatar: string;
}

/** 共有カレンダーのアイコン。名前は iPhone と同じ SF Symbols の名前で持つ(画面では近い絵を出す) */
export const CalendarIcon = {
  defaultName: "person.2.fill",
  choices: [
    { name: "person.2.fill", label: "みんな" }, { name: "briefcase.fill", label: "仕事" }, { name: "building.2.fill", label: "職場" },
    { name: "cart.fill", label: "お店" }, { name: "fork.knife", label: "食事" }, { name: "cup.and.saucer.fill", label: "カフェ" },
    { name: "heart.fill", label: "カップル" }, { name: "house.fill", label: "家族" }, { name: "star.fill", label: "お気に入り" },
    { name: "graduationcap.fill", label: "学校" }, { name: "music.note", label: "趣味" }, { name: "gamecontroller.fill", label: "ゲーム" },
  ],
  colorSeparator: "|",

  isPhoto(icon: string): boolean {
    return icon.startsWith(AvatarStyle.photoPrefix) && icon.length > AvatarStyle.photoPrefix.length;
  },

  /** 記号の名前と、色(なければ null)に分ける。写真は、色なし */
  split(icon: string): { name: string; color: string | null } {
    if (CalendarIcon.isPhoto(icon)) return { name: icon, color: null };
    const parts = icon.split(CalendarIcon.colorSeparator);
    const color = parts.length > 1 ? parts[1] : null;
    return { name: parts[0], color: color && color.startsWith("#") && color.length === 7 ? color : null };
  },

  join(name: string, color: string | null): string {
    if (!color || CalendarIcon.isPhoto(name)) return name;
    return name + CalendarIcon.colorSeparator + color;
  },

  /** 選択肢にない名前は、標準のアイコンにする。写真はそのまま使う。色は残す */
  resolved(icon: string): string {
    if (CalendarIcon.isPhoto(icon)) return icon;
    const { name, color } = CalendarIcon.split(icon);
    return CalendarIcon.join(CalendarIcon.choices.some((c) => c.name === name) ? name : CalendarIcon.defaultName, color);
  },
};

/** カレンダー本体の、持ち主が変えられる項目 */
export interface CalendarInfo {
  name: string;
  icon: string;
  requireApproval: boolean;
}

/** 一覧にだけ残っていて、中ではもう参加者でなくなっていた共有カレンダー */
export interface GoneCalendar {
  name: string;
  /** true なら、カレンダーが削除された。false なら、参加者から外された */
  deleted: boolean;
}

export function goneText(g: GoneCalendar): string {
  return "「" + g.name + "」" + (g.deleted ? "は削除されました" : "から外されました");
}

/** 退会・削除のお知らせ 1 件 */
export interface CalendarNotice {
  id: string;
  /** "left"(自分で退会) / "removed"(外された) */
  kind: string;
  name: string;
  byUid: string;
  at: number;
}

export function noticeText(n: CalendarNotice): string {
  return n.name + (n.kind === "removed" ? "さんが外されました" : "さんが退会しました");
}

/** 招待が無効・期限切れ */
export class InvalidInviteError extends Error {
  constructor() {
    super("invalidInvite");
  }
}

/** 共有カレンダーのクラウド側(テストでは差し替える) */
export interface CalendarBacking {
  create(uid: string, spec: NewCalendar): Promise<{ calendar: SharedCalendar; invite: InviteCode }>;
  joined(uid: string): Promise<SharedCalendar[]>;
  preview(code: InviteCode): Promise<InvitePreview>;
  join(uid: string, code: InviteCode, displayName: string, sharedKeys: string[], avatar: string): Promise<SharedCalendar>;
  currentInvite(uid: string, calendar: SharedCalendar): Promise<InviteCode>;
  leave(uid: string, calendarId: string): Promise<void>;
  reissueInvite(uid: string, calendar: SharedCalendar): Promise<InviteCode>;
  deleteCalendar(calendarId: string, uid: string): Promise<void>;
  members(calendarId: string): Promise<CalendarMember[]>;
  goneCalendars?(uid: string): Promise<GoneCalendar[]>;
  addNotice?(calendarId: string, kind: string, name: string, byUid: string): Promise<void>;
  notices?(calendarId: string): Promise<CalendarNotice[]>;
  setStatus(calendarId: string, uid: string, status: MemberStatus): Promise<void>;
  removeMember(calendarId: string, uid: string): Promise<void>;
  /** 自分の参加の状態を見張る。参加者から外されたら null。戻り値で見張りをやめる */
  listenMyStatus(calendarId: string, uid: string, onChange: (s: MemberStatus | null) => void): () => void;
  updateMine(calendarId: string, uid: string, displayName: string, sharedKeys: string[], avatar: string, shareManual: boolean): Promise<void>;
  updateCalendar(calendarId: string, uid: string, name: string, icon: string, requireApproval: boolean): Promise<void>;
  listenInfo?(calendarId: string, onChange: (info: CalendarInfo) => void): () => void;
}

/** 共有カレンダーの一覧と、作成・参加・退出・参加者の管理 */
export class CalendarService extends Observable {
  calendars: SharedCalendar[] = [];
  busy = false;
  errorMessage: string | null = null;
  /** 参加の一覧や、自分の共有する項目が変わったとき(予定を共有に載せ直す合図) */
  onChange: (() => void) | null = null;
  /** 承認待ちだった共有カレンダーが、承認されたとき */
  onApproved: ((c: SharedCalendar) => void) | null = null;
  /** 参加していた共有カレンダーが削除された・外されたと分かったとき */
  onGone: ((g: GoneCalendar) => void) | null = null;
  /** 名前・アイコン・許可制が変わったとき */
  onInfoChange: ((c: SharedCalendar) => void) | null = null;

  private uid: string | null = null;
  private statusListeners = new Map<string, () => void>();
  private infoListeners = new Map<string, () => void>();

  constructor(private backing: CalendarBacking, private defaults: Defaults) {
    super();
  }

  get myUid(): string | null {
    return this.uid;
  }

  /** ログインの引き継ぎが済んで、共有カレンダーの操作ができるか */
  get isReady(): boolean {
    return this.uid !== null;
  }

  private set(fn: () => void): void {
    fn();
    this.notify();
  }

  setError(msg: string | null): void {
    this.set(() => (this.errorMessage = msg));
  }

  async start(uid: string): Promise<void> {
    this.uid = uid;
    this.set(() => (this.calendars = []));
    try {
      const list = await this.backing.joined(uid);
      if (this.uid !== uid) return;
      this.set(() => (this.calendars = orderedCalendars(list)));
      this.syncStatusListeners();
      this.onChange?.();
      for (const g of (await this.backing.goneCalendars?.(uid)) ?? []) this.onGone?.(g);
    } catch {
      // 取れなかったときは一覧が空のまま。ドロワーを開き直したときに取り直す
    }
  }

  stop(): void {
    this.uid = null;
    this.set(() => (this.calendars = []));
    this.syncStatusListeners();
    this.onChange?.();
  }

  /** 承認待ちのカレンダーだけ、参加の状態を見張る */
  private syncStatusListeners(): void {
    this.syncInfoListeners();
    const waiting = new Set(this.calendars.filter((c) => c.status === "pending").map((c) => c.id));
    for (const [id, stop] of [...this.statusListeners]) {
      if (this.uid === null || !waiting.has(id)) {
        stop();
        this.statusListeners.delete(id);
      }
    }
    const uid = this.uid;
    if (uid === null) return;
    for (const id of waiting) {
      if (this.statusListeners.has(id)) continue;
      this.statusListeners.set(id, this.backing.listenMyStatus(id, uid, (s) => queueMicrotask(() => this.applyStatus(s, id))));
    }
  }

  /** 参加している(承認済みの)カレンダーの、名前・アイコン・許可制を見張る */
  private syncInfoListeners(): void {
    const active = new Set(this.calendars.filter((c) => c.status === "active").map((c) => c.id));
    for (const [id, stop] of [...this.infoListeners]) {
      if (this.uid === null || !active.has(id)) {
        stop();
        this.infoListeners.delete(id);
      }
    }
    if (this.uid === null || !this.backing.listenInfo) return;
    for (const id of active) {
      if (this.infoListeners.has(id)) continue;
      this.infoListeners.set(id, this.backing.listenInfo(id, (info) => queueMicrotask(() => this.applyInfo(info, id))));
    }
  }

  private applyInfo(info: CalendarInfo, id: string): void {
    const i = this.calendars.findIndex((c) => c.id === id);
    if (i < 0) return;
    const c = this.calendars[i];
    if (c.name === info.name && c.icon === info.icon && c.requireApproval === info.requireApproval) return;
    const next = { ...c, name: info.name, icon: info.icon, requireApproval: info.requireApproval };
    this.set(() => (this.calendars = this.calendars.map((x, j) => (j === i ? next : x))));
    this.onInfoChange?.(next);
  }

  private applyStatus(status: MemberStatus | null, id: string): void {
    const i = this.calendars.findIndex((c) => c.id === id);
    if (i < 0 || this.calendars[i].status !== "pending") return;
    if (status === "active") {
      const next = { ...this.calendars[i], status: "active" as const };
      this.set(() => (this.calendars = this.calendars.map((x, j) => (j === i ? next : x))));
      this.syncStatusListeners();
      this.onChange?.();
      this.onApproved?.(next);
    } else if (status === null) {
      // 申し込みが却下された(参加者から外された)
      this.set(() => (this.calendars = this.calendars.filter((_, j) => j !== i)));
      this.syncStatusListeners();
      this.onChange?.();
    }
  }

  /** 参加している共有カレンダーの一覧を取り直す(アプリに戻ったときなど) */
  async refresh(): Promise<void> {
    const uid = this.uid;
    if (uid === null) return;
    let list: SharedCalendar[];
    try {
      list = await this.backing.joined(uid);
    } catch {
      return;
    }
    if (this.uid !== uid) return;
    const before = new Map<string, MemberStatus>();
    for (const c of this.calendars) if (!before.has(c.id)) before.set(c.id, c.status);
    // 読めなかったカレンダーが一覧から消えないよう、取れた分だけ入れ替える(増えた分は足す)
    const merged = [...this.calendars];
    for (const c of list) {
      const i = merged.findIndex((x) => x.id === c.id);
      if (i >= 0) merged[i] = c;
      else merged.push(c);
    }
    this.set(() => (this.calendars = orderedCalendars(merged)));
    this.syncStatusListeners();
    this.onChange?.();
    for (const c of list) this.onInfoChange?.(c);
    for (const c of list) if (before.get(c.id) === "pending" && c.status === "active") this.onApproved?.(c);
    for (const g of (await this.backing.goneCalendars?.(uid)) ?? []) this.onGone?.(g);
  }

  async create(spec0: NewCalendar): Promise<{ calendar: SharedCalendar; invite: InviteCode } | null> {
    const spec = { ...spec0, name: spec0.name.trim(), displayName: spec0.displayName.trim() };
    const uid = this.uid;
    if (uid === null || !spec.name || !spec.displayName) return null;
    return this.run("共有カレンダーを作れませんでした", null, async () => {
      const made = await this.backing.create(uid, spec);
      const calendar = { ...made.calendar, mySharedKeys: spec.sharedKeys };
      this.set(() => (this.calendars = orderedCalendars([...this.calendars, calendar])));
      this.syncStatusListeners();
      this.onChange?.();
      return { calendar, invite: made.invite };
    });
  }

  /** アカウント登録の前に、招待された共有カレンダーの名前だけ調べる(失敗したら null) */
  async inviteName(raw: string): Promise<string | null> {
    const code = InviteCode.parse(raw);
    if (!code) return null;
    try {
      const p = await this.backing.preview(code);
      return p.calendarName || null;
    } catch {
      return null;
    }
  }

  async preview(raw: string): Promise<{ code: InviteCode; preview: InvitePreview } | null> {
    if (this.uid === null) return null;
    const code = InviteCode.parse(raw);
    if (!code) {
      this.setError("招待コードの形が正しくありません");
      return null;
    }
    return this.run("招待を確認できませんでした", "招待コードが無効か、期限が切れています", async () => {
      const preview = await this.backing.preview(code);
      return { code, preview };
    });
  }

  async join(code: InviteCode, displayName: string, sharedKeys: string[], avatar = ""): Promise<SharedCalendar | null> {
    const name = displayName.trim();
    const uid = this.uid;
    if (uid === null || !name) return null;
    const existing = this.calendars.find((c) => c.id === code.calendarId);
    if (existing) return existing;
    return this.run("参加できませんでした", "招待コードが無効か、期限が切れています", async () => {
      const got = await this.backing.join(uid, code, name, sharedKeys, avatar);
      const joined = { ...got, mySharedKeys: got.kind === "oneway" ? [] : sharedKeys };
      this.set(() => (this.calendars = orderedCalendars([...this.calendars, joined])));
      this.syncStatusListeners();
      this.onChange?.();
      return joined;
    });
  }

  async invite(calendar: SharedCalendar): Promise<InviteCode | null> {
    const uid = this.uid;
    if (uid === null) return null;
    return this.run("招待コードを取得できませんでした", null, () => this.backing.currentInvite(uid, calendar));
  }

  /** カレンダーの設定・承認・参加者の削除・招待ができるか。見せるだけは持ち主、相互に共有は参加している全員 */
  canManage(calendar: SharedCalendar): boolean {
    if (this.uid === null || calendar.status !== "active") return false;
    return calendar.kind === "mutual" || calendar.ownerUid === this.uid;
  }

  /** 招待を作り直す。いまの QR コード・リンクは使えなくなる */
  async reissueInvite(calendar: SharedCalendar): Promise<InviteCode | null> {
    const uid = this.uid;
    if (uid === null || !this.canManage(calendar)) return null;
    return this.run("招待を作り直せませんでした", null, () => this.backing.reissueInvite(uid, calendar));
  }

  /**
   * 退出する。相互に共有するカレンダーでは、最後の 1 人が退出すると、カレンダーごと消える。
   * 残る人がいるときは、退会のお知らせを残す。見せるだけのカレンダーの持ち主は、退出できない(削除する)
   */
  async leave(calendar: SharedCalendar): Promise<void> {
    const uid = this.uid;
    if (uid === null || !(calendar.kind === "mutual" || calendar.ownerUid !== uid)) return;
    await this.run("退出できませんでした", null, async () => {
      if (calendar.kind === "mutual" && calendar.status === "active") {
        const list = await this.backing.members(calendar.id);
        if (!list.some((m) => m.id !== uid && m.status === "active")) {
          await this.backing.deleteCalendar(calendar.id, uid);
        } else {
          const myName = list.find((m) => m.id === uid)?.displayName ?? "";
          try {
            await this.backing.addNotice?.(calendar.id, "left", myName, uid);
          } catch {
            // お知らせを残せなくても、退出はする
          }
          await this.backing.leave(uid, calendar.id);
        }
      } else {
        await this.backing.leave(uid, calendar.id);
      }
      this.set(() => (this.calendars = this.calendars.filter((c) => c.id !== calendar.id)));
      this.syncStatusListeners();
      this.onChange?.();
      return true;
    });
  }

  /** 共有カレンダーを消す(見せるだけの持ち主、または相互に共有する参加者)。参加者の画面からも消える */
  async delete(calendar: SharedCalendar): Promise<boolean> {
    const uid = this.uid;
    if (uid === null || !this.canManage(calendar)) return false;
    this.set(() => {
      this.busy = true;
      this.errorMessage = null;
    });
    try {
      await this.backing.deleteCalendar(calendar.id, uid);
      this.set(() => (this.calendars = this.calendars.filter((c) => c.id !== calendar.id)));
      this.syncStatusListeners();
      this.onChange?.();
      return true;
    } catch (e) {
      // 原因が分かるように、元のエラーも添える
      this.set(() => (this.errorMessage = "削除できませんでした\n" + (e instanceof Error ? e.message : String(e))));
      return false;
    } finally {
      this.set(() => (this.busy = false));
    }
  }

  /** まだ見ていない退会のお知らせ(自分のものは除く)。初めて開いたときは、昔のお知らせは出さない */
  async takeNotices(calendarId: string): Promise<string[]> {
    const uid = this.uid;
    if (uid === null || !this.backing.notices) return [];
    let list: CalendarNotice[];
    try {
      list = await this.backing.notices(calendarId);
    } catch {
      return [];
    }
    const key = `notice-seen-${uid}-${calendarId}`;
    const now = Math.round(Date.now());
    const v = this.defaults.get(key);
    const seen = typeof v === "number" ? v : undefined;
    const latest = list.reduce((m, n) => Math.max(m, n.at), 0);
    this.defaults.set(key, Math.max(seen ?? now, latest, seen === undefined ? now : 0));
    if (seen === undefined) return [];
    return list.filter((n) => n.at > seen && n.byUid !== uid).sort((a, b) => a.at - b.at).map(noticeText);
  }

  async members(calendar: SharedCalendar): Promise<CalendarMember[] | null> {
    return this.run("参加者を取得できませんでした", null, () => this.backing.members(calendar.id));
  }

  /** 承認待ちの人を承認する */
  async approve(member: CalendarMember, calendar: SharedCalendar): Promise<boolean> {
    if (!this.canManage(calendar)) return false;
    return (await this.run("承認できませんでした", null, async () => {
      await this.backing.setStatus(calendar.id, member.id, "active");
      return true;
    })) ?? false;
  }

  /** 参加者を削除する(承認待ちの却下も同じ)。参加していた人なら、残った人へのお知らせを残す */
  async remove(member: CalendarMember, calendar: SharedCalendar): Promise<boolean> {
    const uid = this.uid;
    if (uid === null || !this.canManage(calendar) || member.id === uid) return false;
    return (await this.run("削除できませんでした", null, async () => {
      if (member.status === "active") {
        try {
          await this.backing.addNotice?.(calendar.id, "removed", member.displayName, uid);
        } catch {
          // お知らせを残せなくても、削除はする
        }
      }
      await this.backing.removeMember(calendar.id, member.id);
      return true;
    })) ?? false;
  }

  /**
   * カレンダーの名前・アイコン・許可制を変える。
   * 許可制をやめるときは、申請中の人を全員承認してから切り替える
   */
  async updateCalendar(calendar: SharedCalendar, name: string, icon: string, requireApproval: boolean): Promise<boolean> {
    const trimmed = name.trim();
    const uid = this.uid;
    if (uid === null || !this.canManage(calendar) || !trimmed) return false;
    return (await this.run("保存できませんでした", null, async () => {
      if (calendar.requireApproval && !requireApproval) {
        const pending = (await this.backing.members(calendar.id)).filter((m) => m.status === "pending");
        for (const m of pending) await this.backing.setStatus(calendar.id, m.id, "active");
      }
      const resolved = CalendarIcon.resolved(icon);
      await this.backing.updateCalendar(calendar.id, uid, trimmed, resolved, requireApproval);
      const i = this.calendars.findIndex((c) => c.id === calendar.id);
      if (i >= 0) {
        const next = { ...this.calendars[i], name: trimmed, icon: resolved, requireApproval };
        this.set(() => (this.calendars = this.calendars.map((x, j) => (j === i ? next : x))));
        this.onInfoChange?.(next);
      }
      this.onChange?.();
      return true;
    })) ?? false;
  }

  /** 自分の共有者名と、共有に出す項目を変える。shareManual が無ければ、いまの共有のしかたのまま */
  async updateMine(calendar: SharedCalendar, displayName: string, sharedKeys: string[], avatar = "", shareManual?: boolean): Promise<boolean> {
    const name = displayName.trim();
    const uid = this.uid;
    if (uid === null || !name) return false;
    const manual = shareManual ?? calendar.myShareManual;
    return (await this.run("保存できませんでした", null, async () => {
      await this.backing.updateMine(calendar.id, uid, name, sharedKeys, avatar, manual);
      this.set(() => (this.calendars = this.calendars.map((c) => (c.id === calendar.id ? { ...c, mySharedKeys: sharedKeys, myShareManual: manual } : c))));
      this.onChange?.();
      return true;
    })) ?? false;
  }

  private async run<T>(failure: string, invalid: string | null, body: () => Promise<T>): Promise<T | null> {
    this.set(() => {
      this.busy = true;
      this.errorMessage = null;
    });
    try {
      return await body();
    } catch (e) {
      this.errorMessage = e instanceof InvalidInviteError ? (invalid ?? failure) : failure;
      return null;
    } finally {
      this.set(() => (this.busy = false));
    }
  }
}
