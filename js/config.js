// アプリ全体で使う定数
export const CONFIG = {
  // 理科クエスト（別のアプリ）の入口のアドレス
  rika: { url: 'https://schooldatahuruyama-lgtm.github.io/Rika_app/' },
  // 理科学習分析（別のアプリ）の入口のアドレス
  analytics: { url: 'https://schooldatahuruyama-lgtm.github.io/rika-analytics/' },
  // 生徒のログイン用メールアドレスのドメインと、最初の発行の回数（g1）
  emailDomain: 'jugyolog.invalid',
  firstGeneration: 1,
  // newId で作る ID の長さ
  idLength: 12,
  // 最初のパスワードの長さと、生徒が決めるパスワードの最短の長さ
  initialPasswordLength: 8,
  minPasswordLength: 8,
  // 発行し直すときに、回数（g1, g2, …）を進めてよい上限
  maxGenerationTries: 20,
  // ID トークンの期限の何ミリ秒前に取り直すか
  tokenRefreshMarginMs: 300000,
  // 1 回の通信を待つ時間
  requestTimeoutMs: 10000,
  // オフライン用の先読み件数と、ログインの再確認・保存後の読み直しまでの待ち時間
  offline: { warmLessons: 5, recheckMs: 30000, rereadMs: 3000 },
  graduate: { graceDays: 30, trashBatch: 20 },
  // 出席番号の上限（1〜99）
  maxNumber: 99,
  // 授業名・単元名・先生の資料名の文字数
  lessonTitleMax: 60,
  unitNameMax: 40,
  materialNameMax: 80,
  // 重要用語の文字数・個数と、よく使う用語に出す数
  termMax: 20,
  termsPerLesson: 8,
  myTermSlots: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'],
  frequentTerms: 8,
  // 自分の記録の文字数と、残り文字数を出し始める位置
  recordTextMax: 2000,
  recordCountFrom: 1800,
  // 記録の書き出し: 一度に作れる授業の数、絵の数、PDF 1 つのページ数、絵の長辺と画質
  export: { maxLessons: 15, maxPictures: 150, pdfPages: 20, imageEdge: 1200, jpegQuality: 0.8 },
  // 先生の返事の文字数
  reply: { textMax: 400 },
  // 自動保存までの待ち時間と、失敗したときにやり直す間隔
  save: { delayMs: 2000, retryMs: [2000, 5000, 15000] },
  // タイルを軽く押した動きと、横にすべらせた動きの境界
  swipe: { tapMax: 10, swipeMin: 30 },
  // 画像と一覧用の小さい画像の長辺・データ URL の文字数
  image: { maxEdge: 1600, maxChars: 400000 },
  thumb: { maxEdge: 320, maxChars: 20000 },
  pdfMaxBytes: 10485760,
  materialsPerLesson: 12,
  // 授業に付けるリンク（動画・サイト）の数と文字数
  linksPerLesson: 8,
  linkTitleMax: 60,
  linkUrlMax: 500,
  attachmentSlots: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'],
  inkFields: ['memo', 'learned', 'question', 'prediction', 'result', 'claim', 'evidence', 'reasoning', 'discussion'],
  experiment: { questionMax: 120, rows: 20, cellMax: 72, discussionMax: 6200 },
  inkThumbFields: ['learned', 'question'],
  // GAS の待ち時間・試す回数・やり直す間隔の基準
  gas: { timeoutMs: 60000, maxTries: 3, retryBaseMs: 1500 },
  // 手書き: 紙の幅と 1 枚ぶんの高さ（座標の単位）、上限、保存の待ち時間
  ink: {
    width: 800, pageHeight: 400, maxPages: 10, pictureMinHeight: 100,
    maxStrokes: 2000, maxPoints: 2000, maxBytes: 250000,
    colors: ['#111111', '#C8402F', '#0B57B0'], widths: [3, 7],
    eraserRadius: 10, simplifyTolerance: 0.6, snapRatio: 0.0875, undoMax: 30,
    saveDelayMs: 3000, saveIntervalMs: 30000,
  },
};
