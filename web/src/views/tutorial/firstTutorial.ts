import type { Defaults } from "../../platform/defaults";

/** 初めての紹介(動画つきの 4 つ)。「使い始める」を押すまで、アプリを開くたびに出す(FirstTutorial) */
export const FirstTutorial = {
  /** 見たかどうか(アカウントにも預ける) */
  doneKey: "tutorialDone",

  items: [
    { id: 1, title: "よく使う予定", text: "よく使う予定を選んで、カレンダーの日付をタップするだけ。同じシフトをまとめて入れられます。" },
    { id: 2, title: "予定の移動", text: "予定を長押ししてドラッグすると、ほかの日に動かせます。未配置に入れて、あとからカレンダーに戻すこともできます。" },
    { id: 3, title: "AI自動取り込み", text: "シフト表のスクリーンショットを選ぶと、AIが日付と時間を読み取ってカレンダーに入れます。" },
    { id: 4, title: "共有カレンダー", text: "招待のQRで友だちや家族が参加して、お互いのシフトを1つのカレンダーに重ねて見られます。" },
  ],

  /** 出すか。「使い始める」を押していない人に、アプリを開くたびに出す。招待のリンクで開いた人には、そのあいだは出さない */
  shouldShow(defaults: Defaults, hasInvite: boolean): boolean {
    return defaults.get(FirstTutorial.doneKey) !== true && !hasInvite;
  },
};
