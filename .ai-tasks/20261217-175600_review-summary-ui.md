# 先生の記録のまとめを読みやすくする

先生の「記録」の授業別集計と AI のまとめを対象にする。記録の保存方法、Firebase の設定、集計方法、AI への送信内容と事前確認、生徒の入力画面は維持する。

- js/views/teacher-review.js と js/views/parts/summary-box.js で、クラス全体のまとめ・AI のまとめ・生徒別の記録を切り替える。理解度は人数と割合を一緒に見せ、人数から該当者へ移動できるようにする。振り返りの記入状況と用語ごとの人数を比較しやすくし、用語や言葉を選んだ際にその場で原文を読めるようにする。
- js/views/parts/ai-summary-box.js では全体像、疑問と理解の様子、次の授業、声かけの対象を読み分けられるようにする。生徒を開く動線、コピー、更新と失敗時の操作を保つ。
- css/app.css で既存の配色とアイコンを使い、タブレット、狭い画面、長文、キーボードに配慮する。README.md の使い方を更新する。
- tests/summary-screen.test.js、tests/ai-summary-screen.test.js、tests/reply-screen.test.js、必要に応じて tests/ai-summary-box.test.js で新しい表示と既存の処理を確認する。npm test、ブラウザでの実操作を確認し同名の _result.md に記録する。
