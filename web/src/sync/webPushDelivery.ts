import { pickReminders, upcomingReminders, type SharedReminderRecord, type Upcoming } from "../core/reminderUpcoming";
import type { ShiftEvent } from "../core/shiftEvent";
import type { TaskItem } from "../core/taskItem";
import { uuid } from "../core/json";
import type { Defaults } from "../platform/defaults";
import type { NoticePermission, ReminderDelivery } from "./reminderService";

/** サーバーが送る通知 1 件(届ける時刻と文言) */
export interface PushQueueItem {
  /** EventReminder の id(同じ通知の入れ直しで、二重に届かないように) */
  id: string;
  /** 届ける時刻(Unix ミリ秒) */
  at: number;
  title: string;
  body: string;
}

/**
 * Firestore の users/{uid}/pushDevices/{端末の id}。この端末の Web Push の宛先と、これから届ける通知。
 * サーバー(Functions の sendDueReminders)が毎分、時刻の来た通知を送って、queue から外す
 */
export interface PushDeviceDoc {
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  queue: PushQueueItem[];
  /** queue のいちばん近い時刻(無ければ null)。サーバーが「時刻の来た端末」を探すのに使う */
  nextAt: number | null;
  updatedAt: number;
}

export interface PushDeviceBacking {
  write(uid: string, deviceId: string, doc: PushDeviceDoc): Promise<void>;
  remove(uid: string, deviceId: string): Promise<void>;
}

/** ブラウザの通知の許可と、Web Push の購読(テストでは、にせもの) */
export interface PushEnv {
  supported(): boolean;
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  /** いまの購読(無ければ作る)。作れなければ null */
  subscription(): Promise<PushDeviceDoc["subscription"] | null>;
  unsubscribe(): Promise<void>;
}

/** 先に送っておく通知の数(iOS の通知と同じ 50 件。近いものから、入れ直しのたびに繰り上げる) */
export const pushQueueLimit = 50;

/** これから届く通知から、サーバーに預ける分を作る(通知の種類だけ。アラームは PWA では鳴らせない) */
export function pushQueue(list: Upcoming[]): PushQueueItem[] {
  return pickReminders(list, "notice", pushQueueLimit).map((u) => ({ id: u.reminder.id, at: u.fire.getTime(), title: u.content.title, body: u.content.body }));
}

const deviceIdKey = "pushDeviceId";
const writtenKey = "pushDeviceWritten";

/**
 * 予定・開始締切に付けた通知を、Web Push で届ける(ReminderService の Web 版)。
 * iPhone は通知を端末に先に入れておけるが、Web ではできないので、届ける時刻と文言をアカウントに預け、サーバーが時刻に送る
 */
export class WebPushDelivery implements ReminderDelivery {
  private running = false;
  private again = false;

  constructor(
    private backing: PushDeviceBacking,
    private env: PushEnv,
    private uid: () => string | null,
    private defaults: Defaults,
    private source: () => { events: ShiftEvent[]; tasks: TaskItem[]; shared: SharedReminderRecord[] },
    private now: () => Date = () => new Date(),
  ) {}

  /** この端末の id(端末ごとに 1 つ。はじめて使うときに作る) */
  private get deviceId(): string {
    let id = this.defaults.get<string>(deviceIdKey);
    if (!id) {
      id = uuid();
      this.defaults.set(deviceIdKey, id);
    }
    return id;
  }

  permission(): NoticePermission {
    if (!this.env.supported()) return "unsupported";
    if (!this.uid()) return "signedOut";
    const p = this.env.permission();
    return p === "granted" ? "allowed" : p === "denied" ? "denied" : "notAsked";
  }

  async request(): Promise<boolean> {
    if (!this.env.supported() || !this.uid()) return false;
    const p = this.env.permission() === "default" ? await this.env.requestPermission() : this.env.permission();
    if (p !== "granted") return false;
    if (!(await this.env.subscription())) return false;
    this.refresh();
    return true;
  }

  /** 入れ直す(重なって呼ばれたら、1 つずつ順に) */
  refresh(): void {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    void (async () => {
      try {
        do {
          this.again = false;
          await this.refreshOnce();
        } while (this.again);
      } finally {
        this.running = false;
      }
    })();
  }

  /** いまの内容を送る。前に送ったものと同じなら送らない(書き込みを減らす) */
  async refreshOnce(): Promise<void> {
    const uid = this.uid();
    if (!uid || !this.env.supported() || this.env.permission() !== "granted") return;
    const subscription = await this.env.subscription().catch(() => null);
    if (!subscription) return;
    const s = this.source();
    const queue = pushQueue(upcomingReminders(s.events, s.tasks, s.shared, this.now()));
    const doc: PushDeviceDoc = { subscription, queue, nextAt: queue[0]?.at ?? null, updatedAt: this.now().getTime() };
    const sig = JSON.stringify([uid, this.deviceId, subscription, queue]);
    if (this.defaults.get<string>(writtenKey) === sig) return;
    try {
      await this.backing.write(uid, this.deviceId, doc);
      this.defaults.set(writtenKey, sig);
    } catch {
      // 送れなかったら、次の入れ直しでもう一度
    }
  }

  /** ログアウト・アカウント削除の前に、この端末への通知をやめる(ログアウトしたあとに届かないように) */
  async unregister(): Promise<void> {
    const uid = this.uid();
    this.defaults.remove(writtenKey);
    if (!uid) return;
    try {
      await this.backing.remove(uid, this.deviceId);
    } catch {
      // 消せなくても、ログアウトは続ける
    }
  }
}

/** ブラウザの本物の通知・Web Push(vapidKey: サーバーの公開鍵) */
export function browserPushEnv(vapidKey: string): PushEnv {
  const supported = () => typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
  const toKey = (b64: string) => {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };
  return {
    supported,
    permission: () => (supported() ? Notification.permission : "denied"),
    requestPermission: () => Notification.requestPermission(),
    async subscription() {
      if (!supported()) return null;
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(vapidKey) }));
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return null;
      return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
    },
    async unsubscribe() {
      if (!supported()) return;
      const reg = await navigator.serviceWorker.ready;
      await (await reg.pushManager.getSubscription())?.unsubscribe();
    },
  };
}
