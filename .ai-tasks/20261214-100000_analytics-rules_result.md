# Codex 実装報告

## 変更したファイル

- `docs/setup/rules.json`: 指定の `analytics` を追加。既存規則は文字単位で変更なしを確認。
- `js/rules-probe.js`: 12 項目の確認と後片付けを追加（合計 171 項目）。
- `js/repo.js`: 生徒の AI 案の削除と `purgeClassAnalytics()` を追加。
- `js/graduate-flow.js`: 関係するクラスの授業を片付けた後に、AI 案・質問を削除。呼び出し前に中止を確認。
- `tests/rules-shape.test.js`: 権限・入力値・既存規則の保持を検証。
- `tests/rules-probe.test.js`: 追加項目・通信失敗・後片付けを検証。
- `tests/repo.test.js`: 削除範囲・不正キー・再実行を検証。
- `tests/graduate-flow.test.js`: 対象クラス・削除順・中止・エラーを検証。
- `README.md`: 削除対象・残すもの・確認件数を更新。
- `docs/setup/firebase.md`: analytics の説明と確認手順を更新。

## テスト結果

- `npm test`: **1,980 件すべて成功、失敗 0 件**。
- `git diff --check`: 問題なし。
- analytics の JSON が指示書と一致することを確認。

## 指示書と違う点・判断したこと・残った問題

- 後片付けは、古い規則で analytics が拒否されても他の削除を続けられるよう、別の通信にしました。
- **再開時の取り残しを再現しました。** 名簿・索引がなく記録だけで特定したクラスでは、最後の記録を消した直後に中止すると、再実行時にそのクラスを見つけられず、AI 案が残ります。解消には対象クラスを保持する仕組みなど指示書にない変更が必要なため、追加修正していません。
- 本番 Firebase での規則の公開・171 項目の実行は未確認です。
- Git の状態変更操作・パッケージ追加は行っていません。