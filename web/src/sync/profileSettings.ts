import { Observable } from "../core/observable";
import type { Defaults } from "../platform/defaults";
import type { Account } from "./authService";

const nameKey = "profile-name";
const avatarKey = "profile-avatar";

/**
 * アプリの中で使う、自分の名前とアバター(ProfileSettings.swift)。アカウントの連携で決まる名前を、自分で付け直せる。
 * 共有カレンダーを作る・参加するときの、「相手に見える名前」と「アバター」の初期値になる(この端末に保存する)
 */
export class ProfileSettings extends Observable {
  constructor(private defaults: Defaults) {
    super();
    defaults.subscribe((k) => { if (k === nameKey || k === avatarKey) this.notify(); });
  }

  /** 自分で付けた名前。空なら、連携してきた名前を使う */
  get customName(): string {
    return this.defaults.get<string>(nameKey) ?? "";
  }
  set customName(v: string) {
    this.defaults.set(nameKey, v);
  }

  /** アバター。空なら名前の頭文字、img: で始まれば写真 */
  get avatar(): string {
    return this.defaults.get<string>(avatarKey) ?? "";
  }
  set avatar(v: string) {
    this.defaults.set(avatarKey, v);
  }

  /** アプリの中での名前。自分で付けていればそれ。なければ、連携してきた名前(なければメールの手前の部分) */
  displayName(account: Account | null): string {
    const custom = this.customName.trim();
    return custom || ProfileSettings.providerName(account);
  }

  static providerName(account: Account | null): string {
    const name = account?.name?.trim();
    if (name) return name;
    return account?.email?.split("@")[0] ?? "";
  }
}
