# Android 向け PWA 版 段階 1(土台)実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** iOS 版の土台(カレンダー・予定の編集・職場と給料・設定・ログインと同期)を、`web/` の PWA として動かす。

**Architecture:** `ios/Shift/Core` を `web/src/core` に 1 ファイルずつ TypeScript で移し、`ios/ShiftTests` を Vitest に移して同じ結果を確かめる。画面は React で `ios/Shift/Views` の並びに合わせて作る。保存は IndexedDB、同期は Firebase Web SDK(iOS と同じパス)。

**Tech Stack:** Vite 6、React 19、TypeScript 5、Vitest、vite-plugin-pwa(Workbox)、Firebase JS SDK 11、idb-keyval

## Global Constraints

- 移植の元は `ios/Shift`。見た目・挙動・文言は iOS と同じにする。簡略化しない。Web で同じにできない所は、完了報告で「仕様が変わる点」として書く
- JSON の項目名・既定値・欠けたときの補い方は、Swift の `Codable`(`init(from:)`)と同じにする
- Firestore・Storage のパスは iOS と同じ。`firestore.rules`・`storage.rules` は変えない
- アラーム・ウィジェットは作らない。入口も出さない
- 日付は `"yyyy-MM-dd"` 文字列、時刻は `"HH:mm"` 文字列(iOS と同じ)
- フォントは Zen Maru Gothic(`ios/Shift/Resources/Fonts`)
- 画面は縦向きのスマホ(幅 360〜430px)を基準にし、`env(safe-area-inset-*)` で空ける
- コメントは日本語。iOS のコメントの書き方(やさしい言葉)に合わせる
- Firebase の設定値は `web/.env.local` の `VITE_FIREBASE_*` から読む。無いときはログインを出さず、端末の中だけで動く

## 移植の進め方(全タスク共通)

各タスクで、次の順に進める。

1. 元の Swift ファイルを全部読む
2. 対応する `ios/ShiftTests` のテストを、Vitest に同じ入力・同じ期待値で移す(失敗することを確かめる)
3. TypeScript に移す(関数名は Swift の名前を camelCase のまま使う)
4. テストを通す
5. `npm run typecheck && npm test` を通してコミットする

画面のタスクは、2 の代わりに「開発サーバーで開き、Android の大きさ(412×915)でスクリーンショットを撮って、iOS 版の動きと見比べる」を行う。

## ファイルの対応

| iOS | Web |
|---|---|
| `Core/<Name>.swift` | `web/src/core/<name>.ts`(lowerCamel) |
| `ShiftTests/<Name>Tests.swift` | `web/src/core/__tests__/<name>.test.ts` |
| `Sync/<Name>.swift`、`Auth/<Name>.swift` | `web/src/sync/<name>.ts` |
| `Views/**/<Name>.swift` | `web/src/views/**/<Name>.tsx` |
| UserDefaults・ファイル | `web/src/platform/storage.ts`(IndexedDB) |

---

### Task 1: web/ の土台と PWA の外側

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/styles/base.css`, `web/public/fonts/*`, `web/public/icons/*`, `web/.gitignore`, `web/src/vite-env.d.ts`
- Modify: `firebase.json`(hosting を SPA にし、`/join/**` も `index.html` へ)

- [ ] `npm create vite` 相当の構成を手で作る(React + TS)。依存: react, react-dom, firebase, idb-keyval / dev: vite, @vitejs/plugin-react, typescript, vitest, jsdom, vite-plugin-pwa, @types/react, @types/react-dom
- [ ] `vite.config.ts`: `build.outDir = '../hosting/public'`、`emptyOutDir: true`、VitePWA(manifest: name「シフトパレット」、display standalone、portrait、theme_color、アイコン 192/512/maskable)
- [ ] `index.html`: `viewport-fit=cover`、`apple-mobile-web-app-capable`、`theme-color`
- [ ] `base.css`: Zen Maru Gothic の `@font-face`(Regular/Medium/Bold)、セーフエリアの CSS 変数、ライト・ダークの色
- [ ] アイコンは `ios/Shift/Assets.xcassets/AppIcon.appiconset` の画像から作る
- [ ] `npm run build` が `hosting/public` に出力し、`npm test` が 0 件で通ることを確かめてコミット

### Task 2: 予定のモデルと日付・時刻の決まり

**Files:** Create `web/src/core/shiftEvent.ts`, `web/src/core/rules.ts`, `web/src/core/eventReminder.ts`(型と読み込みだけ), tests `rules.test.ts`, `timeInput.test.ts`, `shiftEvent.test.ts`
**元:** `Core/ShiftEvent.swift`, `Core/Rules.swift`, `Core/EventReminder.swift`, `ShiftTests/RulesTests.swift`, `ShiftTests/TimeInputTests.swift`, `ShiftTests/Fixtures.swift`

**Interfaces (Produces):**
- `type ShiftEvent = { id; title; memo; color; startDate: string|null; endDate; placed; allDay; startTime; endTime; workHours: number|null; workplaceId?; breakInNight?; barShowsTitle?; adjustment?; dailyWage?; labelId?; ownColor?; updatedAt?; updatedBy?; source?; url?; imageId?; reminders? }`
- `decodeShiftEvent(raw: unknown): ShiftEvent`、`encodeShiftEvent(e): object`(Swift の `encode` と同じく nil の項目は出さない)
- `Rules` の全関数(`parseTimeDigits`, `ymd`, `addDays`, `addMonths`, `weekday`, `weekStart`, `monthWeeks`, `monthGrid`, `resolveEndDate`, `workHours`, `breakOverride`, `formatHours`, `timeLabel`, `timedSegment` ほか)
- `barShowsTime(e)`, `barLabel(e)`, `effectiveHours(e)`

### Task 3: 表示の計算(バーの段組み・色・お金)

**Files:** `web/src/core/{money,colorMath,layoutMath,spanLayout,timedLanes,weekMarkerLayout,conflicts,dropCheck,dragState}.ts` とテスト
**元:** 同名の Swift と `MoneyTests`, `ColorMathTests`, `LayoutMathTests`, `SpanLayoutTests`, `TimedLanesTests`, `WeekMarkerLayoutTests`, `WeekLanesTests`, `ConflictsTests`, `DropCheckTests`, `PaletteTests`
**Produces:** `SpanLayout.rows(events, weekCells): BarSpan[][]`, `WeekLanes.layout(...)`(`ios/Widget/WidgetModel.swift` の `WeekLanes` を `weekLanes.ts` に移す。月表示でも使っているため), `TimedLanes`, `Money.yen(n)`, `ColorMath.*`

### Task 4: 祝日

**Files:** `web/src/core/{holidays,builtinHolidays}.ts`, test `holidays.test.ts`
**元:** `Holidays.swift`, `BuiltinHolidays.swift`, `HolidaysTests.swift`。取得は `fetch("https://holidays-jp.github.io/api/v1/{year}/date.json")`、保存は storage

### Task 5: すべてのデータのモデル(同期で消さないため)

段階 3 の画面より先に、データの型と読み書きだけ移す。同期で、ラベルやタスクを落とさないため。

**Files:** `web/src/core/{workplace,eventLabel,anniversary,taskItem,favorites,syncSnapshot,alarmModels}.ts` とテスト
**元:** 同名の Swift と `WorkplaceTests`, `WorkplaceCompatTests`, `WorkplaceRateTests`, `LabelTests`, `AnniversaryTests`, `AnniversaryIconTests`, `TaskItemTests`, `TaskLineTests`, `FavoritesTests`
**注意:** `AlarmEntry` は表示しないが、`SyncSnapshot.alarms` をそのまま持ち回る(iPhone 側のアラームの記録を消さない)

### Task 6: 給料・休憩・集計

**Files:** `web/src/core/{breakRules,breakRuleDraft,breakRecalc,payCalculator,payCycle,monthlyPay,daySummary,summaryCards}.ts` とテスト
**元:** 同名の Swift と `BreakRulesTests`, `BreakRuleDraftTests`, `BreakRecalcTests`, `PayCalculatorTests`, `PayCycleTests`, `MonthlyPayTests`, `DaySummaryTests`, `SummaryCardsTests`, `SummaryTests`

### Task 7: Store(データの入れ物)と端末の保存

**Files:** `web/src/platform/storage.ts`, `web/src/core/store.ts`, `web/src/core/syncedPrefs.ts`, `web/src/state/useStore.ts`(React から購読する), tests `store.test.ts`, `storeExtras.test.ts`, `storePay.test.ts`, `storePayCycle.test.ts`, `storeUnplaced.test.ts`, `labelBulk.test.ts`
**元:** `Store.swift`, `SyncedPrefs.swift`, `LabelBulk.swift`, `Appearance.swift`, 同名テスト
**Produces:** `class Store`(Swift の `@Observable` の代わりに、変更を `subscribe(listener)` で知らせる。メソッド名は Swift と同じ)、`useStore()`、`usePref(key, default)`(`@AppStorage` の代わり)

### Task 8: アプリの外枠(RootView)

**Files:** `web/src/views/RootView.tsx`, `Theme.ts`, `AppFont.ts`, `CalendarBackground.tsx`, `PagerView.tsx`, `TwoWayPicker.tsx`, `SwipeDeleteLabel.tsx`, `KeyboardDismissBar`(Web では不要か確かめて、要らなければ報告), `UnsavedEdits.ts`
**元:** `Views/*.swift`。見出し・サイドバー・月/週の切り替え・下の集計の帯の配置を iOS と同じにする。シートは下から出るボトムシート(`presentationDetents` の medium / large を再現)

### Task 9: 月表示

**Files:** `web/src/views/calendar/{MonthView,EventBar,ArrowTagShape,FixedWidthTime,TaskTag}.tsx`, tests `monthGrid.test.ts`, `monthLeveling.test.ts`, `barFont.test.ts`
**元:** `Views/Calendar/MonthView.swift`, `EventBar.swift` ほか

### Task 10: 週表示

**Files:** `web/src/views/calendar/WeekView.tsx`
**元:** `Views/Calendar/WeekView.swift`

### Task 11: 日の一覧

**Files:** `web/src/views/sidebar/DaySheet.tsx`, `SummaryStrip.tsx`
**元:** `DaySheet.swift`, `SummaryStrip.swift`

### Task 12: 予定の編集

**Files:** `web/src/views/editor/{EventEditor,EventEditorFlow,LoopingWheel,TimeWheelField,ColorGridSheet,BarLookPreview,PayBreakdownRows}.tsx`
**元:** `Views/Editor/` の同名ファイル(`AttachmentFields`、`ReminderSection` は段階 3・4。それまでは iOS と同じ位置に何も出さない)

### Task 13: ドラッグでの移動・コピー

**Files:** `web/src/views/calendar/{EventDragSource,EventDropDelegate,CopyDatesSheet}.tsx`
**元:** 同名の Swift。長押しで持ち上げ、指を離した日に置く(Pointer Events)

### Task 14: 職場と給料の画面

**Files:** `web/src/views/sidebar/{WorkplaceManageView,WorkplacePages,WorkplaceEditor,PaydaySheet,PayBasisSheet,OvernightLookView,BarFontSheet,BarSample,DaySpanSheet?}.tsx`
**元:** 同名の Swift(`DaySpanSheet` は取り込み用なので段階 3)

### Task 15: 設定と最初のチュートリアル

**Files:** `web/src/views/sidebar/SettingsView.tsx`, `web/src/views/tutorial/FirstTutorialView.tsx`, test `firstTutorial.test.ts`
**元:** `SettingsView.swift`(ウィジェット・アラームの項目は出さない), `FirstTutorialView.swift`, `Resources/Tutorial/*`

### Task 16: ログインと同期

**Files:** `web/src/sync/{firebase,authService,profileSettings,accountSync,remoteDocs,firestoreBacking}.ts`, `web/src/views/sidebar/{AccountSection,AccountManageSection}.tsx`, `web/src/views/RestoringOverlay.tsx`, test `accountSync.test.ts`
**元:** `Auth/*.swift`, `Sync/AccountSync.swift`, `Sync/RemoteDocs.swift`, `Sync/FirestoreBacking.swift`, `AccountSyncTests.swift`
**注意:** Google は `signInWithPopup`、Apple は `OAuthProvider('apple.com')` の `signInWithRedirect`。設定値が無いときはログインの欄を「準備中」にせず、出さない(設定値が届いたら出る)

### Task 17: 確認と公開の準備

- [ ] `npm run build` → `firebase emulators:start --only hosting` か `vite preview` で、オフラインで開けること、ホームに追加できること(Lighthouse の PWA 項目)を確かめる
- [ ] 「仕様が変わる点」の一覧を更新し、ユーザーに報告する。公開は聞いてから

---

## 進み具合(2026-12-03 時点)

- [x] Task 1: web/ の土台と PWA の外側(manifest・Service Worker・フォント・アイコン・セーフエリア・iOS の色)。Hosting の公開元は `web/dist`。招待リンク用の `.well-known` と `/join/` は `web/public` へ
- [x] Task 2〜7: Core をすべて TypeScript に移し、`ios/ShiftTests` のうち Core の分を Vitest に移した(288 件)。Store は `core/store.ts` と `core/storeExtensions.ts`(iOS の extension の分)。端末の保存は `platform/defaults.ts`(IndexedDB。同期的に読み書きできる)
- [x] 画面の土台: `state/app.tsx`(useStore・usePref = @AppStorage)、`state/drag.tsx`(長押しドラッグ)、`views/theme.ts`、`views/appearance.ts`、`views/appFont.ts`、`views/common/*`(Sheet・NavStack・Form・SwipeRow・TwoWayPicker・icons・hooks)
- [x] Task 9: 月表示(`views/calendar/MonthView.tsx`・`EventBar.tsx`)
- [x] Task 10: 週表示(`views/calendar/WeekView.tsx`)
- [x] Task 8: RootView(ドロワー・⊕ のメニュー・移動/コピー・スタンプ・各シートの出入り口)。共有カレンダー・タスク・AI 取り込みの入り口は、その画面を移すときに足す
- [x] Task 11: DaySheet
- [x] Task 12: 予定の編集(EventEditor)。通知の欄は段階 4、保存先の切り替え(EventEditorFlow)は段階 2
- [x] Task 13: ドラッグでの移動・コピー(月・週・予定一覧の行から)
- [x] Task 14: 職場の編集・管理、給料日の詳細、見込み給料の基準、バーの文字と太さ、背景、絞り込み
- [x] Task 15: 設定・最初のチュートリアル
- [x] Task 16: ログイン(Google・Apple)とアカウント同期(テスト 21 件)。Firebase の Web アプリの設定値待ち(.env.local)
- [x] 段階 3 から前倒し: 未配置エリア(よく使う予定・未配置・労働時間と給料。スタンプ・回収・並べ替え・削除エリア)
- [ ] Task 17: 実機での確認と公開(設定値が届いてから)

### 段階 2(共有カレンダー)

- [x] `sync/calendarService.ts`(一覧・作成・参加・招待・承認・退出・削除・お知らせ)、`sync/sharedEvent.ts`・`sync/sharedPublisher.ts`(自動・手動の共有)、`sync/sharedViewState.ts`(開く・重ねる・色・表記・見え方・共有の誕生日・背景)、`core/overnightDisplay.ts`。テストは `CalendarServiceTests`・`SharedEventsTests`・`OvernightDisplayTests` を移した(合わせて 377 件)
- [x] Firestore 側: `sync/firestoreCalendars.ts`(カレンダー・共有の予定・共有の誕生日と背景)。起動時のつなぎ込みは `main.tsx`
- [x] 画面: 作成・参加・設定(招待の QR・参加者・アバター・共有のしかた・共有する項目・退出と削除)、手動共有の確認、自分だけの見え方、参加者ごとの色、予定の色・表示、共有の誕生日・記念日、共有の予定の編集と詳細、保存先の切り替え(EventEditorFlow)、名前とアバター(写真の切り取り)・誕生日、アカウント削除での退会・削除
- [x] RootView: ドロワーの共有カレンダー、帯、手動共有の帯、⊕ と設定ボタン、ドラッグ、予定一覧のアバター、絞り込みの重ねる表示、未配置エリア、招待リンク(`/?join=`)
- [x] 段階 3 から前倒し: 記念日・誕生日の一覧・詳細・編集(共有の誕生日の編集に使うため)
- 共有の予定に付けた画像のクラウドへの送受信(AttachmentCloud)は段階 3、共有の予定の通知(SharedReminders)は段階 4

画面の見本: 開発サーバーで `http://localhost:5199/?mock` を開くと、Firebase なしで、ログイン済み・共有カレンダー 2 つの見本になる(`src/dev/mockShared.ts`。本番のビルドには入らない)

確認のしかた: `cd web && npx vite --port 5199` → `node scripts/shot.mjs http://localhost:5199/ <png> light "$(cat scripts/seed.js)"`(Chrome で 412×915 のスクリーンショット。`scripts/seed.js` は試しの予定を入れる)

## 仕様が変わる点(ここまでで分かったもの)

- アイコン: SF Symbols は Web で使えないので、形の近い Lucide に置き換え
- 予定バーのフォント: 端末のフォント(ヒラギノ・游ゴシック)が Android に無いので、近いフォント(Noto Sans JP・Kosugi Maru・Noto Serif JP・BIZ UDPGothic)を、選んだときだけ Google Fonts から読み込む
- 画面の文字: iOS のシステムフォント(SF・ヒラギノ)ではなく、端末のフォント(Android は Roboto・Noto Sans CJK)
- 触覚フィードバック: 振動(Vibration API)で代える
- アラーム: 月・週表示のベルと、予定一覧のアラームのチップは出さない(iPhone のアラームの記録は、同期で消さずに持ち回る)
- 日付の選択: iOS の小さなカレンダーの代わりに、Android の日付の画面(ネイティブ)を開く
- メニューで選ぶ行(締め日など): iOS のメニューの代わりに、Android の選択の画面(ネイティブ)を開く
- 共有カレンダーのアイコン: 保存する名前は iPhone と同じ SF Symbols の名前のまま。画面では近い Lucide の絵を出す
- 招待の QR の長押し: iOS のメニューの代わりに、下から出る選択。「画像を保存」は写真アプリではなく、PNG のダウンロード
- 招待リンクを送る: Android の共有の画面。共有の画面が無いブラウザでは、リンクをコピーする
- 写真の選択: iOS の写真の選択の代わりに、Android の写真・ファイルの選択。範囲合わせは、ピンチ・2 本指の回転・ドラッグ(パソコンはホイールで拡大)
- アイコンを選ぶ吹き出し: iOS の popover と同じ形の吹き出しを Web で作った
- 招待リンク(`/join/<コード>`)の案内ページ: iPhone・iPad 以外(Android・パソコン)で開いたら、Web 版(`/?join=<コード>`)へ移る。iPhone・iPad は今までどおり

- タスクの時刻入力の「指定なし」: iOS はキーボードの上の左に出すが、Android のキーボードには上の帯が無いので、時刻のホイールの下に「指定なし」と「完了」を出す
- 読み取り中の画面の、光る文字の枠: iOS は端末の文字の検出(Vision)を使う。ブラウザには無いので、Chrome の TextDetector があれば使い、なければ画像の明るさの差から文字らしい場所を見積もる(読み取りそのものは iOS と同じサーバー)
- 更新のお知らせ: iOS は TestFlight を開くが、Web 版は「更新する」で読み込み直して新しい版にする。新しい版は、起動・アプリに戻ったとき・開いたまま 1 時間ごとに確かめる。強制の更新は、Firestore の config/app に webMinBuild(ビルド番号 yyyyMMddHHmm)を入れたとき
- 取り込んだあとの知らせの差し替えの件数: iOS は、いまの予定を消したあとに数えていて 0 件になる(「4件を追加しました」と出る)。Web 版は消す前に数えて「2件を追加・2件を差し替えしました」と出す(iOS も直した)
- 予定の通知の届け方: iPhone は通知を端末に先に入れておく。Web ではできないので、端末が「届ける時刻と文言」(近い 50 件)を users/{uid}/pushDevices/{端末の id} に預け、サーバー(Functions の sendDueReminders、毎分)が時刻に Web Push で送る。そのため:
  - 通知は、ログインしているときだけ付けられる(していなければ「通知を受け取るには、アカウント登録かログインが必要です。」)
  - 届く時刻は、分の頭から 1 分ほど遅れることがある。サーバーが止まっていて 30 分以上遅れた通知は送らない
  - ほかの端末(iPhone)で直した予定の通知は、この端末でアプリを開くまで入れ直されない(iPhone の通知と同じ)
- 通知の許可がオフのとき: 「設定アプリを開く」は Web から開けないので出さず、「ブラウザのサイトの設定で「通知」を許可してください。」と書く。iPhone の Safari のように Web Push を受け取れないブラウザでは「ホーム画面に追加したアプリから開いてください。」と出して、追加できないようにする
- 通知の種類(通知 / アラーム): PWA ではアラームを鳴らせないので、選ぶ欄を出さない(iPhone の、アラームの機能が無い端末と同じ)。iPhone で付けたアラームは、一覧に「にアラーム(この端末では鳴りません)」と出し、この端末からは送らない。直して保存すると通知になる(iPhone と同じ)
- ログアウト・アカウント削除の前に、この端末への通知の宛先を消す(ログアウトしたあとに届かないように)

## 段階 3 でやったこと

- ラベルの管理と、ラベルごとの予定の一覧(並べ替え・まとめての付け替えと削除)
- タスク・開始・締切の編集画面と管理画面。ドロワー・追加メニュー・日の一覧・カレンダーのタグから開く
- 画像のクラウドへの送受信(AttachmentCloud)、写真の一覧(PhotoAlbumView)、行のカメラから画像を大きく見る
- AIで画像から追加(予定・開始締切。日またぎ・重複・休みの日の確認、読み取れなかった日の入力)
- アップデートのお知らせ
- 細かい直し: 並べ替えの一覧の区切り線、重ねたシートの順番(開いた順に重ねる)、上に重ねた画面に下の行が透ける、スワイプの削除ボタンが透ける

## 段階 4 でやったこと

- 通知の届く時刻・文言(ReminderMath・ReminderText)、共有カレンダーの予定の通知の置き場(SharedReminders)。iOS と同じテスト
- 予定・開始締切・共有カレンダーの予定の編集画面の「+ 通知」と「通知」の欄、通知を追加・直す画面(TimeWheelField のドラムロールと数字の入力も)
- Web Push での配達(WebPushDelivery、Service Worker の push-sw.js、Functions の sendDueReminders、Firestore の pushDevices の索引)

## 次にやること

- 公開の準備(ユーザーの作業が済んでから): Firebase の Web アプリ、Functions のシークレット VAPID_PRIVATE_KEY、索引とFunctions の公開

## 要確認(実機・設定値が届いてから)

- Firebase Storage の CORS: ブラウザから画像を読む(getBlob)には、バケットに CORS の設定が要る(gsutil cors set)
- Cloud Functions(readShiftScreenshots)が、Web からの呼び出し(shift-palette.web.app)を受けるか
- 通知: Android の Chrome で、許可・購読・時刻どおりに届く・タップでアプリが開く・予定を動かすと付いてくる・ログアウトで届かなくなる

- 共有カレンダーを iPhone と Web で行き来できるか(作成・参加・承認・予定の共有・重ねる表示)。Firestore のセキュリティルールが Web からの書き込みも通すか
- iPhone が Firestore に書いた payload の文字列と、Web(swiftJSON)の書き方が 1 文字ずつ一致するか。違うと、端末どうしで同じ予定を送り合う
