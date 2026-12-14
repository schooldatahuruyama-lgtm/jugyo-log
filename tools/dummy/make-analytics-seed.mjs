import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DAY = 24 * 60 * 60 * 1000;
const profiles = [
  { kind: 'good', groups: 8, main: 22, mainCorrect: 20, retry: 1, retryCorrect: 1, review: 3, reviewCorrect: 3, check: 2 },
  { kind: 'good', groups: 8, main: 22, mainCorrect: 20, retry: 1, retryCorrect: 1, review: 4, reviewCorrect: 4, check: 3 },
  { kind: 'middle', groups: 5, main: 12, mainCorrect: 7, retry: 2, retryCorrect: 1, review: 4, reviewCorrect: 3, check: 0 },
  { kind: 'middle', groups: 6, main: 14, mainCorrect: 8, retry: 2, retryCorrect: 1, review: 4, reviewCorrect: 3, check: 0 },
  { kind: 'low', groups: 4, main: 8, mainCorrect: 2, retry: 6, retryCorrect: 2, review: 2, reviewCorrect: 1, check: 0 },
  { kind: 'low', groups: 4, main: 9, mainCorrect: 3, retry: 6, retryCorrect: 1, review: 3, reviewCorrect: 1, check: 0 },
  { kind: 'few', groups: 1, main: 3, mainCorrect: 1, retry: 0, retryCorrect: 0, review: 0, reviewCorrect: 0, check: 0 },
];

// 各行は授業順の「学んだこと」「疑問」。すべて作り物の文。
const reflections = {
  good: [
    ['光の道筋を作図すると、反射する向きを角度から説明できた。', '鏡を向かい合わせにすると、像の数は角度でどう変わるのか。'],
    ['光が境界で曲がる向きを、入る向きと出る向きに分けて説明できた。', '透明な物質を変えたとき、屈折する角度の違いを比べてみたい。'],
    ['凸レンズを通る光を作図して、実像の位置と大きさを説明できた。', '凸レンズの厚さを変えると、焦点距離や像の大きさはどう変わるのか。'],
  ],
  middle: [
    ['鏡で反射する光の向きは分かったが、角度の測り方はまだ迷った。', '鏡に垂直な線を使って、入射角を見つける手順をもう一度確かめたい。'],
    ['水に入る光が曲がることは分かり、図に矢印を付けて整理できた。', '水から空気へ出るときの光の曲がり方を、図で区別するにはどうするか。'],
    ['凸レンズと物体の距離を変えると、像の大きさが変わると分かった。', '物体を焦点に近づけたとき、像の位置が動く理由をもう少し知りたい。'],
  ],
  low: [
    ['光がまっすぐ進むことは分かったが、反射した後の向きはまだ迷う。', '入射角を鏡の面から測るのか、垂直な線から測るのか分からない。'],
    ['水に入ると光が曲がることを見たが、図の向きはまだうまく選べない。', '空気から水に入る光が、どちら側へ曲がるのかもう一度確かめたい。'],
    ['凸レンズで光が集まる様子を見たが、焦点と像の位置を混同している。', '焦点と像ができる場所の違いを、光の道筋の図で確かめたい。'],
  ],
  few: [
    ['光がまっすぐ進む問題を少し解いたが、反射の説明までは進めなかった。', '光の進む向きを矢印で表すとき、どこから描き始めればよいのか。'],
  ],
};

function validate({ classId, today, problems }) {
  if (typeof classId !== 'string' || !/^[A-Za-z0-9]+$/.test(classId)) {
    throw new Error('--class は英数字で指定してください。');
  }
  const time = typeof today === 'string' ? Date.parse(`${today}T00:00:00.000Z`) : NaN;
  if (typeof today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(today)
    || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== today) {
    throw new Error('--today は実在する日付を YYYY-MM-DD で指定してください。');
  }
  if (!Array.isArray(problems?.groups) || problems.groups.length !== 8) {
    throw new Error('問題データの groups は 8 個必要です。');
  }
  for (const group of problems.groups) {
    if (!group || typeof group.conceptId !== 'string' || !group.conceptId) {
      throw new Error('問題データの各項目に conceptId が必要です。');
    }
    for (const phase of ['main', 'retry', 'check']) {
      if (!Array.isArray(group[phase]) || group[phase].length === 0
        || !group[phase].every((id) => typeof id === 'string' && id.lastIndexOf('-') > 0)) {
        throw new Error(`問題データの各項目に ${phase} の問題 ID が必要です。`);
      }
    }
  }
}

function randomFrom(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function correctFlags(count, correct, random) {
  const flags = Array.from({ length: count }, (_, i) => i < correct);
  for (let i = flags.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [flags[i], flags[j]] = [flags[j], flags[i]];
  }
  return flags;
}

const dateBefore = (today, days) => new Date(Date.parse(`${today}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10);
const atJapan = (date, time) => Date.parse(`${date}T${time}+09:00`);

function buildAnswers(sid, profile, today, groups, random) {
  const answers = [];
  const main = [];
  const starts = groups.map((group) => Math.floor(random() * group.main.length));
  const flags = correctFlags(profile.main, profile.mainCorrect, random);
  function add(group, problemId, phase, correct, time) {
    const answer = {
      eid: '', at: new Date(time).toISOString(),
      sessionId: `${sid}-${new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)}`,
      attempt: 1, stageId: phase === 'review' ? '' : problemId.slice(0, problemId.lastIndexOf('-')),
      problemId, conceptId: group.conceptId, correct, phase,
    };
    answers.push(answer);
    return answer;
  }
  const pick = (items) => items[Math.floor(random() * items.length)];
  for (let i = 0; i < profile.main; i++) {
    const groupIndex = i % profile.groups;
    const group = groups[groupIndex];
    const problemId = group.main[(starts[groupIndex] + Math.floor(i / profile.groups)) % group.main.length];
    const date = dateBefore(today, 27 - Math.floor(i * 17 / (profile.main - 1)));
    // 最後のやり直しも 21:00 を超えないよう、通常解答は 20:50 まで。
    const time = atJapan(date, '16:00:00') + Math.floor(random() * 291) * 60000;
    main.push(add(group, problemId, 'main', flags[i], time));
  }
  const retryFlags = correctFlags(profile.retry, profile.retryCorrect, random);
  main.filter((answer) => !answer.correct).slice(0, profile.retry).forEach((answer, i) => {
    const group = groups.find((item) => item.conceptId === answer.conceptId);
    add(group, pick(group.retry), 'retry', retryFlags[i], Date.parse(answer.at) + (30 + Math.floor(random() * 91)) * 1000);
  });
  const reviewFlags = correctFlags(profile.review, profile.reviewCorrect, random);
  main.slice(0, profile.review).forEach((answer, i) => {
    const group = groups.find((item) => item.conceptId === answer.conceptId);
    add(group, answer.problemId, 'review', reviewFlags[i], Date.parse(answer.at) + 21 * DAY);
  });
  for (let i = 0; i < profile.check; i++) {
    const group = groups[(i + 5) % profile.groups];
    add(group, pick(group.check), 'check', true,
      atJapan(dateBefore(today, profile.check - i), '16:00:00') + Math.floor(random() * 291) * 60000);
  }
  answers.sort((a, b) => a.at.localeCompare(b.at));
  answers.forEach((answer, i) => { answer.eid = `${sid}-${i + 1}`; });
  return answers;
}

// 戻り値は「出力ファイル名: JSON にする値」。読み書きは直接実行時だけ行う。
export function buildSeed({ classId, today, problems } = {}) {
  validate({ classId, today, problems });
  const random = randomFrom(`${classId}:${today}`);
  const teacherPatch = { 'units/DummyUnitLight1': { year: 2026, name: '光の世界', order: 900 } };
  const files = { 'teacher-patch.json': teacherPatch };
  const importPaths = [];
  const titles = ['（ダミー）光の進み方と反射', '（ダミー）光の屈折', '（ダミー）凸レンズと像'];
  const lessons = titles.map((title, i) => {
    const id = `DummyLesson0${i + 1}`;
    const date = dateBefore(today, 20 - i * 7);
    const time = atJapan(date, '09:00:00');
    teacherPatch[`lessons/${classId}/${id}`] = { date, title, unitId: 'DummyUnitLight1', createdAt: time, updatedAt: time };
    const file = `records-${id}.json`;
    files[file] = {};
    importPaths.push({ path: `records/${classId}/${id}`, file });
    return { date, file };
  });
  let recordCount = 0;
  let answerCount = 0;
  profiles.forEach((profile, i) => {
    const suffix = String(i + 1).padStart(3, '0');
    const sid = `s99-${suffix}`;
    const uid = `dummy-uid-${suffix}`;
    teacherPatch[`students/${sid}/createdAt`] = atJapan(dateBefore(today, 27), '09:00:00');
    teacherPatch[`students/${sid}/uid`] = uid;
    teacherPatch[`members/${classId}/${sid}`] = i + 4;
    teacherPatch[`memberOf/${sid}/${classId}`] = true;
    lessons.forEach(({ date, file }, lessonIndex) => {
      if ((i === 5 && lessonIndex === 1) || (i === 6 && lessonIndex !== 0)) return;
      const [learned, question] = reflections[profile.kind][lessonIndex];
      const emptyQuestion = (i === 0 && lessonIndex === 0) || (i === 1 && lessonIndex === 1)
        || (i === 2 && lessonIndex === 2) || (i === 3 && lessonIndex === 0);
      const level = profile.kind === 'few' ? 2
        : ({ good: 3, middle: 2, low: 1 })[profile.kind] + Math.floor(random() * 2);
      files[file][sid] = { memo: '', learned, question: emptyQuestion ? '' : question, level, updatedAt: atJapan(date, '15:30:00') };
      recordCount++;
    });
    const answers = buildAnswers(sid, profile, today, problems.groups, random);
    const chunk = JSON.stringify({ h: answers, x: [] });
    if (chunk.length > 200000) throw new Error('解答ログが 200000 文字を超えています。');
    const file = `rika-log-${uid}.json`;
    files[file] = { [`dummy${today.replace(/-/g, '')}a`]: chunk };
    importPaths.push({ path: `rika/log/${uid}`, file });
    answerCount += answers.length;
  });
  files['manifest.json'] = {
    classId, today, teacherPaths: Object.keys(teacherPatch), importPaths,
    counts: { students: 7, lessons: 3, records: recordCount, answers: answerCount },
  };
  return files;
}

function main() {
  try {
    const options = {};
    const args = process.argv.slice(2);
    for (let i = 0; i < args.length; i += 2) {
      const key = { '--class': 'classId', '--today': 'today' }[args[i]];
      if (!key || options[key] !== undefined || !args[i + 1]) throw new Error('引数の指定が正しくありません。');
      options[key] = args[i + 1];
    }
    const problems = JSON.parse(readFileSync(new URL('./light-problems.json', import.meta.url), 'utf8'));
    const files = buildSeed({ ...options, problems });
    const output = new URL('./analytics-seed/', import.meta.url);
    const serialized = Object.entries(files).map(([name, value]) => [name, `${JSON.stringify(value, null, 2)}\n`]);
    mkdirSync(output, { recursive: true });
    for (const [name, text] of serialized) writeFileSync(new URL(name, output), text, 'utf8');
    console.log(`作り物のデータを ${serialized.length} ファイル作成しました。`);
  } catch (error) {
    console.error(`作成できませんでした: ${error.message}`);
    console.error('使い方: node tools/dummy/make-analytics-seed.mjs --class <英数字のクラスID> --today YYYY-MM-DD');
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
