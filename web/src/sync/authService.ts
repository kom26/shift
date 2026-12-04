import {
  getRedirectResult, GoogleAuthProvider, OAuthProvider, onAuthStateChanged, signInWithRedirect, signOut as fbSignOut, type Auth, type User,
} from "firebase/auth";
import { Observable } from "../core/observable";

export interface Account {
  uid: string;
  name: string | null;
  email: string | null;
  provider: string;
}

/**
 * Apple / Google でのログイン状態(AuthService.swift)。ログインは任意で、していなくても端末内だけで使える。
 * Web では、ログインの画面へ移って戻ってくる(リダイレクト)。戻り先は PWA と同じドメイン
 */
export class AuthService extends Observable {
  account: Account | null = null;
  errorMessage: string | null = null;
  busy = false;
  /** 起動時の、前のログインの読み込みが済んだか */
  ready = false;

  constructor(private auth: Auth | null) {
    super();
    if (!auth) {
      this.ready = true;
      return;
    }
    onAuthStateChanged(auth, (user) => {
      this.account = AuthService.accountFrom(user);
      this.ready = true;
      this.notify();
    });
    // ログインの画面から戻ってきたとき、失敗していれば知らせる
    getRedirectResult(auth).catch((e: { code?: string }) => {
      if (e?.code !== "auth/cancelled-popup-request" && e?.code !== "auth/user-cancelled") this.setError("ログインに失敗しました");
    });
  }

  /** Firebase の設定があり、ログインできるか */
  get available(): boolean {
    return this.auth !== null;
  }

  private static accountFrom(user: User | null): Account | null {
    if (!user) return null;
    const id = user.providerData[0]?.providerId;
    const provider = id === "apple.com" ? "Apple" : id === "google.com" ? "Google" : "アカウント";
    return { uid: user.uid, name: user.displayName, email: user.email, provider };
  }

  setError(message: string | null) {
    this.errorMessage = message;
    this.notify();
  }

  async signInWithGoogle(): Promise<void> {
    if (!this.auth) return;
    this.busy = true;
    this.notify();
    try {
      await signInWithRedirect(this.auth, new GoogleAuthProvider());
    } catch {
      this.busy = false;
      this.setError("Google でのログインに失敗しました");
    }
  }

  async signInWithApple(): Promise<void> {
    if (!this.auth) return;
    const p = new OAuthProvider("apple.com");
    p.addScope("email");
    p.addScope("name");
    p.setCustomParameters({ locale: "ja_JP" });
    this.busy = true;
    this.notify();
    try {
      await signInWithRedirect(this.auth, p);
    } catch {
      this.busy = false;
      this.setError("Apple でのログインに失敗しました");
    }
  }

  /** ログアウト・アカウント削除の前にすること(この端末への通知をやめるなど。ログインしているうちに済ませる) */
  beforeSignOut: (() => Promise<void>) | null = null;

  /** ログアウトできたら true */
  async signOut(): Promise<boolean> {
    if (!this.auth) return false;
    try {
      await this.beforeSignOut?.();
      await fbSignOut(this.auth);
      return true;
    } catch {
      this.setError("ログアウトに失敗しました");
      return false;
    }
  }

  /** アカウントを削除する。しばらく前にログインしたままだと拒否されるので、そのときは再ログインを促す */
  async deleteAccount(): Promise<boolean> {
    const user = this.auth?.currentUser;
    if (!user) return false;
    this.busy = true;
    this.notify();
    try {
      await this.beforeSignOut?.();
      await user.delete();
      return true;
    } catch (e) {
      this.setError((e as { code?: string })?.code === "auth/requires-recent-login" ? "セキュリティのため、もう一度ログインしてから削除してください" : "アカウントを削除できませんでした");
      return false;
    } finally {
      this.busy = false;
      this.notify();
    }
  }
}
