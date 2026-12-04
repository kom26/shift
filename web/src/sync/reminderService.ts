import { Observable } from "../core/observable";

/**
 * 通知を受け取れるか。
 * - allowed: 受け取れる
 * - notAsked: まだ許可を聞いていない(「追加」を押したときに聞く)
 * - denied: ブラウザで通知を断っている
 * - unsupported: このブラウザでは Web Push を受け取れない(iPhone の Safari で、ホーム画面に追加していないときなど)
 * - signedOut: ログインしていない(通知は、アカウントに置いた予定から、サーバーが送るため)
 */
export type NoticePermission = "allowed" | "notAsked" | "denied" | "unsupported" | "signedOut";

/** 通知を端末に届ける仕組み(main.tsx がつなぐ。テスト・つなぐ前は、何もしない) */
export interface ReminderDelivery {
  permission(): NoticePermission;
  /** 許可を聞いて、受け取れるようにする。受け取れるようになったら true */
  request(): Promise<boolean>;
  /** 届ける通知を入れ直す(予定を直したとき・アプリを開いたときなど) */
  refresh(): void;
}

let delivery: ReminderDelivery | null = null;

class Signal extends Observable {
  fire(): void {
    this.notify();
  }
}

/** 許可の状態が変わったときに、開いている画面を描き直す */
export const reminderPermissionChanged = new Signal();

export function setReminderDelivery(d: ReminderDelivery | null): void {
  delivery = d;
  reminderPermissionChanged.fire();
}

/** アプリ全体で使う入口(ReminderService) */
export const ReminderService = {
  noticePermission: (): NoticePermission => delivery?.permission() ?? "signedOut",
  requestNoticePermission: async (): Promise<boolean> => {
    const ok = (await delivery?.request()) ?? false;
    reminderPermissionChanged.fire();
    return ok;
  },
  refresh: () => delivery?.refresh(),
};
