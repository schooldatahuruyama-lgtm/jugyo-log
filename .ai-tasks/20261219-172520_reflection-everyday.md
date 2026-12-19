# 振り返りで疑問か身の回りの出来事の説明を書けるようにする

利用者が確認したモックアップに基づき、次の範囲で実装・検証する。

- js/views/student-lesson.js と css/app.css で「疑問・身の回りの出来事」の入力枠の上部に、吹き出しのアイコンと「疑問を書くか、もしくは今日学んだことを使って、身の回りの出来事を一つ説明してください。」を表示する。選べる内容を強調し、記入部分と点線で区切る。通常授業・実験授業、文字・手書きで共通の案内にする。縦横の配置、理解度、スタンプを保つ。
- js/reflection-logic.js、js/views/parts/reflection-hints.js で「ヒントを見る」を開いたとき、授業に合わせた「疑問の例」「説明の例」を並べる。左の欄は問いと書き出しの例を維持。例文を回答に入れない。見本用の授業や表示切り替えメニューは追加しない。
- js/views/teacher-record.js と js/views/student-export.js の同じ欄の見出しをそろえる。記録と手書きは既存の question を利用する。保存形式、疑問の一覧や集計の扱い、Firebase 設定は変更しない。
- README.md に使い方を記載。tests/reflection-hints.test.js、tests/reply-screen.test.js、tests/experiment-screen.test.js、tests/export-screen.test.js で案内・ヒント・記録・閲覧を確認する。npm test と git diff --check を実行し、同名の _result.md に結果を残す。
- 画面の検証には .superpowers/reflection/ 内の一時的なテストと画像を使う。架空の授業のみを使い、外部通信を止める。

今回の範囲は実装とテストまで。GitHub への反映、本番公開は行わない。
