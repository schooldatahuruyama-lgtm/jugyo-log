# 授業の下書き実装報告

## 変更したファイル

- js/views/teacher-lessons.js、js/views/teacher-lesson.js、js/router.js で作成時の「下書きに保存」「今すぐ配信」と、一覧からの編集・削除・確認後の配信に対応。授業名欄の Enter は下書き保存。下書き同士で資料を共有できる。
- js/repo.js、js/lesson-flow.js、js/material-flow.js で下書きと小さい画像を名簿のない専用の場所に保存。所属と重なる場合は作成せず、下書きの ID をクラスや名簿に使う操作を拒否する。配信は一度に行い、資料の削除時には下書きの参照も調べる。
- js/files.js で先生が下書きの資料を開くときに毎回権限を確認し、端末の共通の取り置きには保存しない。
- README.md に使い方と保存先の注意事項を記載。
- tests/lesson-drafts.test.js、tests/router.test.js、tests/rules-shape.test.js、tests/gas-app.test.js、tests/demo-gas.test.js に下書きとアクセス制限の検証を追加。

## 検証

- master の f0d1ee2 を基に npm test は 2,044 件すべて成功。git diff --check も成功。
- Chromium の練習モードで先生の画面を幅 375px で確認。複数クラスへの下書き保存、再読み込み、編集、用語・リンク・画像の追加、配信の取り消し、1 クラスだけの配信を確認。生徒の一覧と授業 URL で配信前は見えず、配信後に授業と用語が表示されることを確認。
- 公開の追加依頼を受け、当初の新しい規則を追加する案から、現行のクラス所属の規則と GAS を利用する方法に変更した。Firebase 規則の式と本番用 GAS のコードを模擬データで検証した。実アカウントでの Drive 操作は未確認。
