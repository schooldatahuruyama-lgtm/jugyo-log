# 実験記録と CER 形式の考察の実装結果

## 実装内容

- js/views/teacher-lessons.js、js/views/teacher-lesson.js、js/views/parts/experiment-setting.js、js/views/parts/lesson-distribution.js、js/lesson-distribution.js、js/repo.js に実験授業の選択・問い・配信を追加。問いは任意で120文字まで。授業を新しく作るときは通常授業が初期値。既存の記録は設定を外した後も開ける。
- js/views/student-lesson.js、js/views/parts/experiment.js、experiment-field.js、experiment-table.js、ink-field.js、css/app.css にタブ、表、書き出しを入れられるヒント、CER の3欄、自由記述、手書きと見返しを追加。記入例の答えや練習データは入れていない。
- js/config.js、js/experiment-logic.js、js/record-logic.js、js/repo.js、docs/setup/rules.json に文字・形式・表の保存と、手書き6欄の目録と削除時刻を追加。既存の閲覧・書き込み権限は維持。既存の端末下書きと再送処理を使用。
- js/views/teacher-record.js、js/views/teacher-review.js、js/views/student-export.js、js/export-flow.js は選択中の形式を表示し、印刷対象外の手書きファイルを読み込まない。README.md に使い方とルール更新の説明を追加。
- tests/experiment.test.js、tests/experiment-screen.test.js、tests/rules-shape.test.js に検証を追加。従来の tests/ink-flow.test.js のテスト用依存関係に新しい読み取り関数を追加した。既存の期待値は変更していない。

## 確認

- npm test は 2,093 件すべて成功。失敗・スキップ 0。git diff --check、追加モジュールの構文チェックも成功。
- Chromium の練習モードで架空の授業を作成し、下書き編集から2クラスに配信。生徒のメモ、振り返り、予想、表、結果、CER の記入、形式変更・再編集、保存・再読み込み、先生の生徒別一覧・詳細と印刷用の読み物を確認した。通常授業のメモ欄を維持。画面幅320〜1,600pxの範囲で横にはみ出さないことを確認した。
- 手書きは練習モードの仕様でブラウザ自体の再読み込み時にファイルが消える。ページを再読み込みせず一覧から授業に戻る動作、および自動テスト用のファイル保存先で生徒と先生の再取得を確認した。
- 実際の Firebase、GAS、学校の iPad は未検証。公開時は先に Realtime Database のルールを更新する。GitHub への反映・本番公開・実データの操作は行っていない。前の複数クラス配信の作業内容を保持した。
