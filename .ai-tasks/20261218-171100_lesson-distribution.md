# 先生が下書きから複数クラスへ配信できるようにする

ユーザーから実装の依頼を受けた「配信先を選ぶ」モックアップに合わせる。

- js/lesson-logic.js、js/lesson-distribution.js、js/repo.js で同じ年度のクラスを対象にする。新しい授業は作成単位の識別子、従来の授業は既存の作成時刻で判別する。区別できない授業や未確認のクラスにはコピーしない。確定時に対象を確認し直し、選んだ下書きと明示的に追加したクラスの授業、縮小画像を一度の更新で書く。対象外の下書き、配信済みの授業、生徒の記録は変更しない。
- js/views/teacher-lessons.js、js/views/teacher-lesson.js、js/views/parts/lesson-matrix.js と新しい js/views/parts/lesson-distribution.js で授業一覧、配信状況、編集画面からクラス選択、内容確認、完了と追加配信を行えるようにする。js/router.js で編集画面から配信状況へ戻れるようにする。保存前の変更を保護し、1クラスだけの年度では単独配信も引き続き使えるようにする。
- css/app.css で既存の表紙、アイコン、色、タッチ操作とキーボード操作を考慮し、狭い画面にも対応する。README.md の案内を更新する。
- tests/lesson-distribution.test.js、tests/lesson-drafts.test.js、tests/router.test.js で保存、競合、画面遷移を確認する。npm test とブラウザでの検証（架空データのみ）を実施し、同名の _result.md に結果を残す。実データ、Firebase 設定、GAS、Git の状態は変更しない。
