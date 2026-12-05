import { doc, getDoc } from "firebase/firestore";
import { decideUpdate, type UpdateAction } from "../core/appUpdate";
import { Observable } from "../core/observable";
import { firebase } from "./firebase";

/**
 * 更新のお知らせを出すか決める(UpdateChecker)。
 * 新しい版: Service Worker が見つけたら、起動直後ならそのまま入れ替え、使っている途中ならお知らせを出す(アプリを裏に回したときにも入れ替える)。
 * 強制: Firestore の config/app の webMinBuild より古い版のとき(iOS の minBuild と同じ考え。Web 版はビルド番号が別なので、別の項目)
 */
export class UpdateChecker extends Observable {
  action: UpdateAction = "none";
  /** 「あとで」で閉じたか(アプリを閉じるまで。次に起動したときは、また出る) */
  private dismissed = false;
  /** 新しい版に切り替える(Service Worker をつないだら入る) */
  private apply: (() => void) | null = null;

  get showsSoft(): boolean {
    return this.action === "soft" && !this.dismissed;
  }

  get showsForce(): boolean {
    return this.action === "force";
  }

  /**
   * Service Worker が、新しい版を用意できた。
   * 起動してすぐ(まだ触っていない)なら、そのまま入れ替える。使っている途中なら、入力中の内容が消えないよう
   * 「新しいバージョンがあります」のお知らせを出し、押されるか、何も開いていない状態でアプリを裏に回したときに入れ替える
   */
  newVersionReady(apply: () => void, startedAt = performance.now()): void {
    this.apply = apply;
    if (startedAt < 5000 || document.visibilityState === "hidden") return apply();
    if (this.action !== "force") this.action = "soft";
    this.notify();
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      // 編集の画面などのシートや確認が開いているあいだは入れ替えない(戻ってきたときに、入力の途中の内容が消えないように)。
      // 次に、何も開いていない状態で裏に回したときに入れ替える
      if (document.querySelector('[role="dialog"]:not([data-update-notice]), [role="alertdialog"]:not([data-update-notice])')) return;
      document.removeEventListener("visibilitychange", onHide);
      apply();
    };
    document.addEventListener("visibilitychange", onHide);
  }

  /** 起動したときと、アプリに戻ったときに、Firestore の設定を読む */
  async check(): Promise<void> {
    const fb = firebase();
    if (!fb) return;
    try {
      const snap = await getDoc(doc(fb.db, "config", "app"));
      const data = snap.data();
      if (!data) return;
      const min = typeof data.webMinBuild === "number" ? data.webMinBuild : 0;
      if (decideUpdate(__APP_BUILD__, { latestBuild: min, minBuild: min, mode: "force" }) === "force") {
        this.action = "force";
        this.notify();
      }
    } catch {
      // 読めなければ、何も出さない
    }
  }

  dismiss(): void {
    this.dismissed = true;
    this.notify();
  }

  /** 新しい版にする(用意できていれば切り替え、まだなら読み込み直す) */
  update(): void {
    if (this.apply) this.apply();
    else location.reload();
  }
}
