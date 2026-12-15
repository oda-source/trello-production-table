# 制作カード一覧 Power-Up v1.0.0

## 概要
ボード右上の「制作カード一覧」から、全ての非アーカイブリストを横断した名前順テーブルを表示します。Trello標準テーブルを変更するのではなく、公式Power-Up APIのBoard Bar（ボード下部、最大画面高の60%）を利用します。

- 除外：カード名に「外出」「休み」「出張」「件名」「校了日」「内容確認」を含むカード。画像の「件名」を採用しました。「QR添付カード」は除外指定がないため残します。
- 管理番号のない表紙・裏表紙・挨拶状なども残します。
- 日本語ロケール・数字を数値として扱う自然順ソート。初期は昇順、クリックで降順に切替。
- 検索、リスト絞り込み、ラベル、メンバー、期限、更新ボタン。
- カード名クリックで `t.showCard(id)` によりTrello本来のカードを開きます。Board Barを閉じずに開くよう要求します。
- 並び順、検索、リスト、スクロールをボード・利用者ごとにセッションストレージへ保存。利用不可の場合はTrelloの当人のみ閲覧できるPower-Up専用データを利用します。いずれも保存不可の場合、一覧を閉じない間はメモリ上で維持します。
- 右端の↗は別タブで開く予備手段。カード画面を閉じた際にTrello側がBoard Barを破棄する場合、一覧を再度開けば状態を復元できます。自動復帰の実機動作は未検証です。
- 既存カードの順序、内容、ラベル、メンバーをこのPower-Up自身から変更しません。開いた標準カードでユーザーが行った編集は通常どおり反映されます。

## 最初に操作を試す（Trello登録不要）
ZIPを展開し、`preview.html` をChromeで開きます。架空データで除外、昇降順、検索、絞り込み、模擬カードを開いて閉じる動作を試せます。実データには接続しません。

## 導入手順（管理権限と許可されたHTTPSホスティングが必要）

### 1. ファイルの配置
`index.html`、`connector.js`、`table.html`、`table.js`、`table.css`、`core.js`、`sort-dark.svg`、`sort-light.svg` を同じフォルダでHTTPS公開します。ファイル名を変えないでください。`preview.html`、`tests/`、`README.md` は運用環境には不要です。

GitHub Pagesを利用する例（会社の情報管理方針で許可される場合のみ）：
1. GitHubで専用リポジトリ `trello-production-table` を作成する。既存の業務用リポジトリに上書きしないこと。
2. 上記8ファイルをリポジトリ直下へアップロードする。
3. Settings > Pages > Build and deployment で Deploy from a branch を選択、main / (root) を指定して保存する。
4. Pagesで発行されたURLに `index.html` を付けたURLを控える。例：`https://YOUR-ACCOUNT.github.io/trello-production-table/index.html`。

公開するのはプログラムだけです。実際の業務カード情報・APIキー・トークンをリポジトリへ入れないでください。社内で外部ホスティングが禁止されている場合は、Trelloのブラウザからアクセスできる社内承認済みHTTPSホストを使用してください。

### 2. Power-Upの登録
1. https://trello.com/apps/admin を開く。
2. New（新規）で、対象のTrelloワークスペースを選択する。対象ワークスペースの管理権限が必要な場合があります。
3. 名前は「制作カード一覧」、Power-Up capabilitiesを利用する設定を選択する。
4. Iframe Connector URLに手順1で控えた `index.html` のHTTPS URLを設定。メール・Author等の必須項目は管理者の情報を設定する。
5. 作成後、Capabilitiesで `board-buttons` のみ有効にする。REST APIキーの発行、OAuth、公開ディレクトリへの掲載はこの実装には不要です。

### 3. ボードへの追加と右上への固定
1. 対象ボードを開き、右上のPower-Upメニュー（プラグのアイコン）からPower-Upを追加する。
2. カスタムPower-Upの「制作カード一覧」を選択し、有効化する。登録したワークスペースのボードでのみ利用できます。
3. Power-Upメニューに戻り、「制作カード一覧」のボタン表示スイッチをONにする。
4. 右上のボタンを押す。テーブルビューでボタンが表示されない場合は通常ボードビューでも確認する。

## 実運用での初回確認
- 除外対象6種類が表示されず、表紙・挨拶状などが表示される。
- 昇順と降順で全リストのカードが並ぶ。元のTrelloのカード位置は変化しない。
- 降順、検索、スクロールの状態でカード名をクリック。通常のカードが開き、閉じると同じ一覧・状態に戻るか確認する。
- Trelloの仕様により一覧自体が閉じた場合は、ボタンを再クリックして状態が復元されるか確認する。別タブの↗でも一覧を維持したまま閲覧可能。
- カードを編集して閉じ、変更が一覧に反映されるか確認する。反映されない場合は更新ボタンを押す。
- 既存のPower-Upとの共存を確認する（Trelloでは同時に複数のBoard Barを開けない場合があります）。

## 除外条件の変更
`core.js` の `DEFAULT_EXCLUSIONS` の配列を編集します。`table.html` のフッターの表示文言も合わせて更新します。初版では「QR添付カード」や共有事項リスト全体は除外していません。単語の部分一致なので、制作カードでもその語を含むものは除外されます。

## データとセキュリティ
Trello公式クライアントライブラリを読み込み、現在のボードで閲覧できるカード情報を公式クライアントAPIから取得します。ソースコードに認証情報を含めず、外部分析・外部データベース・独自サーバーへのカードデータ送信は行いません。保存先はブラウザのセッションストレージ（不可の場合はTrelloのprivate plugin data）です。組織のセキュリティポリシーに沿ってコードとホスティングをレビューしてから導入してください。

## 検証
`node --test tests/core.test.cjs` でロジックテストを再実行できます。ロジックテスト6項目は成功しました。ローカルブラウザ用のプレビューとAPIモックのテスト（`python tests/browser_test.py`、Playwrightが必要）も用意しましたが、作成環境ではブラウザのローカルページアクセスが管理者制限でブロックされ、実行できませんでした。実Trelloへの登録・社内ボードでの動作確認は未実施です。

## 公式資料
- https://developer.atlassian.com/cloud/trello/power-ups/capabilities/board-buttons/
- https://developer.atlassian.com/cloud/trello/power-ups/ui-functions/board-bar/
- https://developer.atlassian.com/cloud/trello/power-ups/ui-functions/navigation/
- https://developer.atlassian.com/cloud/trello/power-ups/client-library/accessing-trello-data/
- https://developer.atlassian.com/cloud/trello/guides/power-ups/managing-apps/
- https://support.atlassian.com/ja/trello/docs/enabling-power-ups/
