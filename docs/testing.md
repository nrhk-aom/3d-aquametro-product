# 検証手順

Ubuntu 24.04 x86-64、Node.js 22、npm を使用する。初回は次の順に実行する。

```sh
npm ci
npx playwright install --with-deps --only-shell chromium
npm run verify
```

OS のライブラリが揃っている場合は --with-deps を省略できる。PR と Pages の公開前も同じ verify を実行する。翻訳・単体テスト・本番ビルド・ブラウザ検証の順で進み、合格した dist を公開する。4173 番ポートを空けておく。

| 確認内容 | コマンド |
| --- | --- |
| 計算のみ | npm test |
| 操作のみ（ビルド後） | npx playwright test operations.spec |
| 機種ごとの形状と分解順（ビルド後） | npx playwright test model.spec |
| 画像比較（ビルド後） | npx playwright test visual.spec |
| 直前の結果 | npx playwright show-report |

## 判定と原因の調査

- 通常再生のテストでは実時間で停止・再開を確認する。再現用のテストではブラウザ内で乱数、時計、アニメーションの進みを固定する。50 ms ごとに実際の更新処理を呼び、複数フレームをまとめて進めるときは最後のフレームで描画する。カメラ移動と分解が落ち着いてから撮影する。
- Linux の Chromium と SwiftShader を使い、テスト時だけ Fontconfig で Noto Sans JP を指定する。PC は 1100×760、スマホ相当の画面幅は 390×844 と 844×390。実機 AR の検証は別途行う。
- Playwright の色差判定は 0.15、差分画素の許容割合は 0.1%。小さい部品の変化は境界箱と分解順の JSON でも調べる。基準が欠けていても通常実行は失敗する。
- 失敗時はレポートの期待画像、実際の画像、差分、操作トレースを確認する。Actions の regression-report は 14 日間保存される。ダウンロードして展開したら npx playwright show-report playwright-report で開く。

## 仕様変更を基準に反映する

変更前に verify で基準の再現を確認する。変更後に通常の比較を実行し、想定した差分だけであることを確認する。例えば VZF3 の標準外観だけを更新する場合は次を実行する。

```sh
npx playwright test visual.spec -g 'model VZF3$' --update-snapshots=changed
git status --short tests/baseline
npm run verify
```

複数の基準を持つテストでは変更された各ファイルを確認する。更新理由と対象画面を PR に記載する。CI での自動更新は行わない。

## Phase 4.5 の固定と初回設定

通常の変更は index.html、compare.html、src 内の JS と CSS、README.md、docs 内の Markdown、tests/baseline 直下の PNG（画面の基準画像）に限定する。通常ファイル（Git モード 100644）を対象とする。他のファイルは .github/harness.json に Git オブジェクト ID を固定している。テスト追加、形状などの基準 JSON の更新、閾値やワークフローの変更も通常の PR では拒否される。これらの改訂には管理者による別途のルール管理が必要になる。

基準画像は画面を変えるたびに変わるため固定しない。固定すると画面の変更がすべて強制マージになり、build の失敗まで無視できてしまう。画面が崩れたまま基準画像を更新しても自動では止まらないので、更新する前に、変わる画像と変更前後の違いを管理者に見せて了承を得る。基準画像が足りないときは build が失敗する。

- npm run verify は開始時と終了時に追跡ファイルと作業コピーを照合する。Vitest の合格 5 件、Playwright の期待どおりの結果 42 件を実行後の JSON から検査する。スキップ、件数変更、再試行での合格も失敗とする。
- main に導入後、pull_request_target がマージ先のコードで PR の Git ツリーを検査する。PR 側はデータとしてのみ扱う。検査スクリプト、ワークフロー、基準表自体の変更、ツリーの取得漏れも拒否する。判定結果を PR の先端コミットに harness-integrity として記録する。
- マージ制限は GitHub のルールセットで強制する。初回導入 PR のマージ後、管理者が更新済みの main で以下を一度実行する。導入前に有効化すると初回 PR の必須チェックが存在しないためマージできなくなる。

```sh
gh api --method POST repos/nrhk-aom/3d-aquametro-product/rulesets --input .github/main-rules.json
gh api repos/nrhk-aom/3d-aquametro-product/rules/branches/main
```

main への直接 push、強制 push、削除を禁止し、最新 main に追従した PR に GitHub Actions の build と harness-integrity を要求する。必要承認数は 0。ルールセットの管理権限は AI から分離する。書き込み可能な同一リポジトリの別ワークフローも Actions 名義でステータスを発行できるため、AI を信頼しない運用では AI に本体の書き込み権限を渡さず、フォークから PR を作成する。
