# アラーム音の選択(内蔵音 6 種 + バイブだけ)

日付: 2026-11-28
対象: iOS アプリ(`ios/`)

## 目的

いまのアラームは iPhone 標準の音(AlarmKit の `.default`)しか鳴らせない。
アプリに内蔵した音を選べるようにし、音を出さずに振動だけで知らせる「バイブだけ」も選べるようにする。

## 選べる音

| id | 表示名 | 中身 |
|---|---|---|
| `system` | iPhoneの標準の音 | AlarmKit の `.default`(初期設定) |
| `beep` | ピピピ | 定番の電子音。ピピピッ、ピピピッ |
| `bell` | ベル | 澄んだチャイムが、ゆっくり繰り返す |
| `marimba` | マリンバ | 木琴のような、短いメロディの繰り返し |
| `bird` | 鳥のさえずり | チチッ、チュンチュンという小鳥の声(合成) |
| `rise` | だんだん大きく | 小さな音から少しずつ大きくなる |
| `strong` | 強め | 高めの音を速く連打する |
| `vibrate` | バイブだけ | 無音のファイルを鳴らし、振動だけにする |

- 音はすべて自前で合成する(著作権の心配がない)。鳥の声は合成なので「鳥っぽい電子音」の質になる。物足りなければ、あとで CC0 の録音などに差し替える。
- 「バイブだけ」は、AlarmKit に無音の選択肢がないため、無音の音声ファイルを鳴らして実現する。振動が続くかは実機で確かめる。

## 選ぶ場所

### 設定(アプリ全体の初期の音)

- 設定の最初の並び(カレンダー設定・ウィジェット設定・誕生日・記念日)に「アラーム音」を足す。
- 開くと上の 8 つの一覧。選んだ行にチェック。
- 値は `UserDefaults` の `alarmSound`(id の文字列)。`SyncedPrefs.keys` に足して、アカウントで引き継ぐ。初期値は `system`。

### アラームごと(編集・追加の画面)

- `AlarmEditSheet` のスヌーズの上に「音」の行。表示は「音  設定と同じ(ベル) ›」。
- 開くと同じ一覧で、いちばん上に「設定と同じ」。初期値は「設定と同じ」。
- 「設定と同じ」のアラームは、設定の音を変えると新しい音でセットし直す。個別に選んだアラームは、設定を変えてもそのまま。

### 下部エリアのスタンプ(`AlarmPage`)

- 選ぶ欄は足さない。スタンプでかけたアラームは、いつも「設定と同じ」。

## 試聴

設定の一覧と、アラームごとの一覧で同じ部品を使う。

- 行をタップすると、その音のファイルを最後まで流す。流れている行には停止ボタン(■)。もう一度タップ・別の行をタップ・画面を閉じると止まる。
- `system` は、アプリから iPhone のアラーム音を鳴らせないため、試聴しない(行に「試聴できません」と添える)。
- `vibrate` は、標準の振動を 1 秒おきに繰り返し、30 秒続ける(止め方は音と同じ)。実際のアラームの震え方は iPhone が決めるので、行に「実際の震え方はiPhoneのアラームと同じです」と添える。
- 一覧の上に、試聴の音量のシークバー。初期値 0.3。値はこの端末の `UserDefaults`(`alarmPreviewVolume`)に保存し、アカウントには引き継がない。下に「試聴の音量です。アラームはiPhoneの音量で鳴ります」。
- 試聴は、マナーモードでも音を出す(`AVAudioSession` の `.playback`)。アラームと同じく鳴るため。

## 音のファイル

- `scripts/alarm-sounds/generate.py` で合成する。Python の標準ライブラリ(`wave`, `math`, `struct`)だけで動かす。
- 出力は `ios/Shift/Resources/AlarmSounds/<id>.wav`(`beep`, `bell`, `marimba`, `bird`, `rise`, `strong`, `vibrate`)。生成したファイルもコミットする(ビルドで Python を動かさない)。
- 形式: 16bit リニア PCM、22,050Hz、モノラル、長さ 30 秒(1 つ約 1.3MB、全部で約 9MB)。
  - AlarmKit が音を繰り返すか分からないので、繰り返さなくても 30 秒は鳴り続ける長さにする。
- `vibrate.wav` は 30 秒の無音。
- ビルド前に、生成した音を試聴ページ(アーティファクト)にまとめて、ユーザーが聞いて決める。

## アプリの中の仕組み

- `AlarmSound`(新規、`Core/AlarmSound.swift`): `String` の raw value を持つ enum。上の 8 つ。
  - `title`(表示名)、`fileName`(`system` は nil)、`static let settingKey = "alarmSound"`
  - `static func current(_ defaults: UserDefaults) -> AlarmSound`(設定の音。不明な値は `system`)
  - `static func resolve(entrySound: AlarmSound?, defaults:) -> AlarmSound`(アラームの音 → nil なら設定の音)
- `AlarmEntry` に `sound: AlarmSound?` を足す。nil は「設定と同じ」(前からある記録もこれ)。Codable で、未知の値を読んだら nil として扱う。
- `AlarmService`:
  - `schedule` に音を渡す。`system` は `.default`、ほかは `.named("<id>.wav")`。
  - ファイルが同梱されていないとき(`Bundle.main.url` が nil)は `.default` で鳴らす(起きられないことを防ぐ)。
  - `add` / `update` は、アラームごとの音(nil 可)を受け取って記録する。`toggle`(スタンプ)は nil。
  - 設定の音を変えたら、`sound == nil` のアラームをすべてセットし直す。`AlarmEntry` に、いまセットしている音(`appliedSound`)を覚えておき、`refresh` で解決した音と違えば入れ直す(予定名の `title` と同じやり方)。こうすると、別の端末で設定を変えた場合も、次の `refresh` でそろう。
- 試聴の部品(`AlarmSoundPicker`, 新規ビュー): `AVAudioPlayer` で再生、`volume` をシークバーにつなぐ。バイブは `AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)` を `Timer` で繰り返す。

## テスト

単体テスト(GitHub Actions):
- `AlarmSound.resolve`: nil は設定の音、個別はその音、設定が不明な値なら `system`
- `AlarmSound.fileName`: `system` は nil、ほかは `<id>.wav`
- `AlarmEntry` の読み込み: `sound` のない古い記録、未知の `sound` の値が、どちらも nil になる
- 生成スクリプト: 7 つのファイルができ、長さが 30 秒、形式が 16bit / 22,050Hz / モノラル(Python のテストで確認。GitHub Actions に足すかは計画で決める)

実機(TestFlight のビルド 1 回、ほかの変更とまとめる):
- 6 つの音がそれぞれ鳴る
- バイブだけで、音が出ずに振動が続く
- 30 秒で止まるか、繰り返すか(結果によって長さを見直す)
- マナーモードでも鳴る
- 試聴: 最後まで流れる、止められる、音量シークバーが効く、マナーモードでも聞こえる
- 設定の音を変えると、「設定と同じ」のアラームの音が変わり、個別のアラームは変わらない

## やらないこと

- ユーザーが自分の音声ファイルを取り込む機能
- 予定の「通知」の音の選択(通知は別の設計で扱う)
- 振動のパターンを選ぶ機能(AlarmKit では決められない)
