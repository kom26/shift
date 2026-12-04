# Android 向け PWA 版 設計

日付: 2026-12-03
ブランチ: `feat/android-pwa`

## 目的

iPhone 版(`ios/`、SwiftUI)しかないシフト管理アプリを、Android の人も使えるように、PWA として `https://shift-palette.web.app` に出す。
iPhone 版と同じアカウント・同じ共有カレンダーを、そのまま使えるようにする。

## 決めたこと

| 項目 | 決定 |
|---|---|
| 置き場所 | `shift-palette.web.app`(Firebase Hosting。`hosting/public`)。`/join/…` の招待リンクも PWA で開く |
| 古い Web 版 | `kom26.github.io/shift` は新しい URL への案内ページにする。古い予定(localStorage)の引き継ぎはしない |
| ログイン | Google と Apple。ログインしなくても端末の中だけで使える(iOS と同じ) |
| 通知 | PWA 版では作らない(2026-12-04 に決定)。Android に出すときに、アプリの側で作る(下の「Android のアプリで作ること」) |
| アラーム・ウィジェット | PWA では作れない。入口(メニュー・設定・日の印)ごと出さない |
| 技術 | Vite + React + TypeScript。テストは Vitest |
| 移植の方針 | 見た目・挙動(セーフエリア、ダークモード、フォント、アニメーション、スワイプ、長押しドラッグなど)は、なるべく全部そのまま移す。簡略化しない。Web の制約で変わる所は、その都度ユーザーに伝える |

## 仕様が変わる点(わかっているもの)

- アラーム(`AlarmPage`、`AlarmEditSheet`、`AlarmSound*`、`AlarmService`、`AlarmStore`)は無い
- ウィジェット(`ios/Widget`、`WidgetSettingsView`、`WidgetPreview`、`WidgetBridge`、`WidgetSync`、`WidgetSharedFeed`)は無い
- 触覚フィードバックは Vibration API の短い振動で代える(Android Chrome だけ。iOS ほど細かくできない)
- Apple ログインは、ネイティブの画面ではなく、Firebase Auth のリダイレクトで行う
- アプリのアップデート確認(`AppUpdate`)は、App Store ではなく、新しい版が届いたら再読み込みを促す形になる(段階 3 で詳細を決める)

## 全体の作り

```
web/                         新しく作る。ビルド結果を hosting/public に出す
  index.html
  vite.config.ts
  src/core/                  ios/Shift/Core を移したもの。画面に依存しない。テスト付き
  src/sync/                  ios/Shift/Sync と Auth を移したもの(Firestore・Storage・Functions)
  src/views/                 画面。ios/Shift/Views の並びに合わせる
  src/platform/              Web 特有のもの(IndexedDB、Service Worker、振動、セーフエリア)
  public/                    manifest.webmanifest、アイコン、フォント、チュートリアルの画像
  tests/                     ios/ShiftTests を移したもの
hosting/public/              Firebase Hosting(ビルドで web/ の出力に置き換える。/join/ は PWA の中で扱う)
```

### データ

- 予定・職場・ラベルなどの JSON の項目名は、iOS の `Codable` と同じにする。Firestore の `users/{uid}/…`、`calendars/{cid}/…`、Storage のパスも同じ。`firestore.rules`、`storage.rules` は変えない
- iOS で UserDefaults・ファイルに置いているもの(`Store` の JSON、この端末だけの設定、共有カレンダーの色の上書きなど)は、IndexedDB に置く。キーと単位は iOS と同じにする
- Firestore のオフラインキャッシュ(`persistentLocalCache`)を使う

### PWA

- `manifest.webmanifest`(`display: standalone`、アイコン、テーマ色)
- Service Worker(vite-plugin-pwa / Workbox)で、画面と静的ファイルをキャッシュし、オフラインで開けるようにする
- `viewport-fit=cover` と `env(safe-area-inset-*)` で、セーフエリアを iOS と同じように空ける

## 段階

### 段階 1:土台
- PWA の外側(manifest、Service Worker、セーフエリア、外観、フォント、カレンダーの背景、最初のチュートリアル)
- ログインと同期(Google・Apple、`AccountSync`、`SyncedPrefs`、アカウントの管理・削除、`RestoringOverlay`)
- カレンダー(月表示、週表示、`PagerView`、`DaySheet`、祝日、予定バーの見た目・フォント、24 時をこえる予定の見え方)
- 予定の編集(`EventEditor` 一式、`LoopingWheel`、`ColorGridSheet`、`BarLookPreview`、重なりの警告、`UnsavedEdits`)、ドラッグでの移動・コピー(`DragState`、`DropCheck`、`CopyDatesSheet`)
- 職場と給料(`Workplace*`、`PayCalculator`、`BreakRules`、`BreakRecalc`、`PayCycle`、`MonthlyPay`、`PaydaySheet`、`PayBasisSheet`、`SummaryStrip`、`SummaryCards`)
- 設定画面

### 段階 2:共有カレンダー
`CalendarService`、`SharedEvents`、`FirestoreCalendarBacking`、`SharedCalendarViews`、招待リンクと QR、承認、`ShareReviewSheet`、`SharedEventEditor`、`SharedEventDetail`、`MemberColorsView`、重ねる表示と絞り込み、`SharedAnniversarySection`、プロフィール(`AvatarCropSheet`、`AvatarEditCircle`、`AvatarStyle`)、お知らせ、削除されたカレンダー

### 段階 3:そのほか
ラベル(`EventLabel`、`LabelViews`、`LabelBulk`)、タスク(`TaskItem`、`TaskEditor`、`TaskManageView`、`TaskTag`)、記念日(`Anniversary*`)、お気に入り、`UnplacedArea`、`FilterSheet`、スクショ読み取り(`ScreenshotImportSheet`、`ReadingScanView`、`DupChoiceSheet`、`ReadDoneView`、`ScreenshotReader`)、読み取った行から予定を作る処理(`ShiftLineImport`)、`DaySpanSheet`、写真(`AttachmentFields`、`AttachmentCloud`、`PhotoAlbumView`)、アップデートのお知らせ

### 段階 4:通知(やめた)
PWA 版では通知を作らない(2026-12-04 に決定)。編集画面の「+ 通知」のチップも出さない。iPhone で付けた通知は、消さずに持ち回る。

### Android のアプリで作ること(メモ)
Android に出すときに、アプリの側で作る:
- 予定・開始締切・共有カレンダーの予定の通知(iOS の `EventReminder`・`ReminderMath`・`ReminderText`・`ReminderService`・`SharedReminders`・`ReminderSection`・`ReminderPickerSheet`・`TimeWheelField` と同じもの)
- 端末に先に入れておく形(iOS と同じ。近いものから 50 件)で作れるなら、サーバーからの送信は要らない
- 届く時刻と文言の計算は、`web/src/core/reminderMath.ts`・`reminderText.ts`・`reminderUpcoming.ts` と `web/src/sync/sharedReminders.ts` に移してあり、iOS と同じテストを通している(`web/src/core/__tests__/reminders.test.ts`)。アプリが Web の画面を使うなら、そのまま使える
- Web Push で送る形も一度作ってある(コミット f1a6c9b。取り消しは、その次のコミット)。端末が users/{uid}/pushDevices に「届ける時刻と文言」を預け、Functions が毎分送る形

## 確認のしかた

- `Core` は Vitest で、`ios/ShiftTests` と同じ入力・同じ期待値のテストを通す
- 画面は、ローカルの開発サーバーを Android 端末の大きさで開き、スクリーンショットで iOS 版と見比べる
- 公開(`firebase deploy`)は外向きの作業なので、その前に必ずユーザーに聞く

## ユーザーにお願いする作業(後回しでよい)

1. Firebase コンソールで Web アプリを登録し、設定値(apiKey など)を渡す
2. 認証の許可ドメインに `shift-palette.web.app` を入れ、Google ログインを有効にする
3. Apple Developer で Services ID と戻り先 URL を登録し、Firebase の Apple ログインに設定する

設定値が届くまでは、Firebase の設定を `.env` から読む形にして、ログインしない状態(端末の中だけ)で作り進める。
