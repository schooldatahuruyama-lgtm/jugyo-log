import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildSeed } from '../tools/dummy/make-analytics-seed.mjs';

const problems = JSON.parse(readFileSync(new URL('../tools/dummy/light-problems.json', import.meta.url), 'utf8'));
const options = { classId: 'TestClass01', today: '2026-12-14', problems };
const files = buildSeed(options);
const patch = files['teacher-patch.json'];
const manifest = files['manifest.json'];
const sids = Array.from({ length: 7 }, (_, i) => `s99-${String(i + 1).padStart(3, '0')}`);
const lessonIds = ['DummyLesson01', 'DummyLesson02', 'DummyLesson03'];
const DAY = 86400000;
const logOf = (seed, index) => {
  const file = `rika-log-dummy-uid-${String(index + 1).padStart(3, '0')}.json`;
  return JSON.parse(Object.values(seed[file])[0]);
};
const answers = sids.map((_, i) => logOf(files, i).h);

test('analytics seed: 先生用パッチは指定された32パスだけで、生徒7人・授業3回・単元1つ', () => {
  const paths = ['units/DummyUnitLight1', ...lessonIds.map((id) => `lessons/TestClass01/${id}`)];
  sids.forEach((sid, i) => {
    paths.push(`students/${sid}/createdAt`, `students/${sid}/uid`, `members/TestClass01/${sid}`, `memberOf/${sid}/TestClass01`);
    assert.equal(patch[`students/${sid}/createdAt`], Date.parse('2026-11-17T09:00:00+09:00'));
    assert.equal(patch[`students/${sid}/uid`], `dummy-uid-${String(i + 1).padStart(3, '0')}`);
    assert.equal(patch[`members/TestClass01/${sid}`], i + 4);
    assert.equal(patch[`memberOf/${sid}/TestClass01`], true);
  });
  assert.deepEqual(Object.keys(patch).sort(), paths.sort());
  for (const path of paths) assert.doesNotMatch(path, /^(records|rika|accounts|gen|initialPw|teacherList|classes)\//);
  assert.equal(new Set(sids.map((sid) => patch[`members/TestClass01/${sid}`])).size, 7);
  assert.deepEqual(patch['units/DummyUnitLight1'], { year: 2026, name: '光の世界', order: 900 });
  const dates = ['2026-11-24', '2026-12-01', '2026-12-08'];
  const titles = ['（ダミー）光の進み方と反射', '（ダミー）光の屈折', '（ダミー）凸レンズと像'];
  lessonIds.forEach((id, i) => {
    const time = Date.parse(`${dates[i]}T09:00:00+09:00`);
    assert.deepEqual(patch[`lessons/TestClass01/${id}`], {
      date: dates[i], title: titles[i], unitId: 'DummyUnitLight1', createdAt: time, updatedAt: time,
    });
  });
});

test('analytics seed: 解答数・正答率・項目数・やり直しの多さが型に合う', () => {
  const ranges = [[26, 30], [26, 30], [16, 22], [16, 22], [12, 18], [12, 18], [3, 3]];
  const groupCounts = [8, 8, 5, 6, 4, 4, 1];
  const rates = answers.map((items) => items.filter((a) => a.correct).length / items.length);
  const retries = answers.map((items) => items.filter((a) => a.phase === 'retry').length);
  answers.forEach((items, i) => {
    assert.ok(items.length >= ranges[i][0] && items.length <= ranges[i][1]);
    assert.deepEqual([...new Set(items.map((a) => a.conceptId))].sort(),
      problems.groups.slice(0, groupCounts[i]).map((group) => group.conceptId).sort());
    if (i < 2) {
      const main = items.filter((a) => a.phase === 'main');
      const rate = main.filter((a) => a.correct).length / main.length;
      assert.ok(rate >= 0.85 && rate <= 0.95);
      const checks = items.filter((a) => a.phase === 'check').length;
      assert.ok(checks >= 2 && checks <= 3);
    } else if (i < 4) assert.ok(rates[i] >= 0.5 && rates[i] <= 0.7);
    else if (i < 6) assert.ok(rates[i] >= 0.2 && rates[i] <= 0.4);
  });
  assert.ok(Math.min(...rates.slice(0, 2)) > Math.max(...rates.slice(2, 4)));
  assert.ok(Math.min(...rates.slice(2, 4)) > Math.max(...rates.slice(4, 6)));
  assert.ok(Math.min(...retries.slice(4, 6)) > Math.max(...retries.slice(0, 4)));
});

test('analytics seed: 解答の全欄・問題の対応・日時・間隔・重複を確認する', () => {
  const eids = new Set();
  answers.forEach((items, i) => {
    let previousTime = -Infinity;
    items.forEach((answer, index) => {
      assert.deepEqual(Object.keys(answer).sort(), ['eid', 'at', 'sessionId', 'attempt', 'stageId', 'problemId', 'conceptId', 'correct', 'phase'].sort());
      assert.match(answer.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.equal(answer.eid, `${sids[i]}-${index + 1}`);
      assert.equal(eids.has(answer.eid), false);
      eids.add(answer.eid);
      assert.equal(answer.attempt, 1);
      assert.equal(typeof answer.correct, 'boolean');
      assert.ok(['main', 'review', 'retry', 'check'].includes(answer.phase));
      const group = problems.groups.find((g) => g.conceptId === answer.conceptId);
      assert.ok(group);
      assert.ok(group[answer.phase === 'review' ? 'main' : answer.phase].includes(answer.problemId));
      assert.equal(answer.stageId, answer.phase === 'review' ? '' : answer.problemId.slice(0, answer.problemId.lastIndexOf('-')));
      const time = Date.parse(answer.at);
      assert.ok(time >= Date.parse('2026-11-17T00:00:00+09:00') && time < Date.parse('2026-12-14T00:00:00+09:00'));
      assert.ok(time >= previousTime);
      previousTime = time;
      const japan = new Date(time + 9 * 3600000).toISOString();
      assert.ok(japan.slice(11, 23) >= '16:00:00.000' && japan.slice(11, 23) <= '21:00:00.000');
      assert.equal(answer.sessionId, `${sids[i]}-${japan.slice(0, 10)}`);
      if (answer.phase === 'retry') {
        const previous = items[index - 1];
        assert.equal(previous.correct, false);
        assert.equal(previous.conceptId, answer.conceptId);
        const delay = time - Date.parse(previous.at);
        assert.ok(delay >= 30000 && delay <= 120000);
      }
      if (answer.phase === 'review') {
        assert.ok(items.slice(0, index).some((earlier) => earlier.phase === 'main'
          && earlier.problemId === answer.problemId && earlier.conceptId === answer.conceptId
          && time - Date.parse(earlier.at) >= 7 * DAY));
      }
    });
  });
});

test('analytics seed: 振り返りの提出・理解度・短文・空の疑問が指定どおり', () => {
  const expected = [sids, sids.slice(0, 5), sids.slice(0, 6)];
  let empty = 0;
  lessonIds.forEach((id, lessonIndex) => {
    const records = files[`records-${id}.json`];
    assert.deepEqual(Object.keys(records), expected[lessonIndex]);
    for (const [sid, record] of Object.entries(records)) {
      assert.deepEqual(Object.keys(record).sort(), ['memo', 'learned', 'question', 'level', 'updatedAt'].sort());
      assert.equal(record.memo, '');
      assert.equal(record.updatedAt, Date.parse(`${patch[`lessons/TestClass01/${id}`].date}T15:30:00+09:00`));
      assert.ok(Number.isInteger(record.level) && record.level >= 1 && record.level <= 4);
      const i = sids.indexOf(sid);
      if (i < 2) assert.ok([3, 4].includes(record.level));
      else if (i < 4) assert.ok([2, 3].includes(record.level));
      else if (i < 6) assert.ok([1, 2].includes(record.level));
      else assert.equal(record.level, 2);
      for (const text of [record.learned, record.question]) {
        assert.equal(typeof text, 'string');
        if (text !== '') assert.ok(text.length >= 20 && text.length <= 60, `${text}: ${text.length}`);
        assert.ok(text.length <= 2000);
        assert.doesNotMatch(text, /[0-9０-９@]|先生|学校|さん|くん/);
      }
      assert.notEqual(record.learned, '');
      if (record.question === '') empty++;
    }
  });
  assert.ok(empty >= 3 && empty <= 5);
});

test('analytics seed: 12ファイルの取込先・集計・ログの文字列化が一致する', () => {
  assert.equal(Object.keys(files).length, 12);
  assert.equal(manifest.classId, options.classId);
  assert.equal(manifest.today, options.today);
  assert.deepEqual(manifest.teacherPaths, Object.keys(patch));
  assert.deepEqual(manifest.importPaths, [
    ...lessonIds.map((id) => ({ path: `records/TestClass01/${id}`, file: `records-${id}.json` })),
    ...sids.map((_, i) => {
      const uid = `dummy-uid-${String(i + 1).padStart(3, '0')}`;
      return { path: `rika/log/${uid}`, file: `rika-log-${uid}.json` };
    }),
  ]);
  for (const { file } of manifest.importPaths) assert.ok(files[file]);
  assert.deepEqual(manifest.counts, { students: 7, lessons: 3, records: 18, answers: answers.flat().length });
  sids.forEach((_, i) => {
    const file = files[`rika-log-dummy-uid-${String(i + 1).padStart(3, '0')}.json`];
    assert.deepEqual(Object.keys(file), ['dummy20261214a']);
    assert.equal(typeof file.dummy20261214a, 'string');
    assert.ok(file.dummy20261214a.length <= 200000);
    assert.deepEqual(Object.keys(logOf(files, i)).sort(), ['h', 'x']);
    assert.deepEqual(logOf(files, i).x, []);
  });
});

test('analytics seed: 同じ引数で再現でき、入力を変更しない。問題が少なくても繰り返して使う', () => {
  const before = JSON.stringify(options);
  assert.deepEqual(buildSeed(options), files);
  assert.equal(JSON.stringify(options), before);
  const small = structuredClone(problems);
  for (const group of small.groups) for (const phase of ['main', 'retry', 'check']) group[phase] = group[phase].slice(0, 1);
  const repeated = buildSeed({ ...options, problems: small });
  assert.deepEqual(repeated['manifest.json'].counts, manifest.counts);
  assert.equal(new Set(sids.flatMap((_, i) => logOf(repeated, i).h.map((a) => a.eid))).size, manifest.counts.answers);
  const leap = buildSeed({ ...options, today: '2024-03-01' });
  assert.equal(leap['teacher-patch.json']['lessons/TestClass01/DummyLesson03'].date, '2024-02-24');
});

test('analytics seed: 不正なクラス・日付・項目数・空のmainを拒む', () => {
  for (const classId of [undefined, '', 'bad/class', '日本語', 'abc-def']) {
    assert.throws(() => buildSeed({ ...options, classId }), /--class/);
  }
  for (const today of [undefined, '', '2026-2-03', '2026-02-30', '2026-13-01', '2026-12-14T00:00:00Z']) {
    assert.throws(() => buildSeed({ ...options, today }), /--today/);
  }
  assert.throws(() => buildSeed(), /--class/);
  assert.throws(() => buildSeed({ ...options, problems: { groups: problems.groups.slice(1) } }), /8 個/);
  const empty = structuredClone(problems);
  empty.groups[0].main = [];
  assert.throws(() => buildSeed({ ...options, problems: empty }), /main/);
});

test('analytics seed: CLIの不正入力は日本語と使い方を出して終了し、出力を変更しない', () => {
  const output = new URL('../tools/dummy/analytics-seed/', import.meta.url);
  const snapshot = () => existsSync(output)
    ? Object.fromEntries(readdirSync(output).sort().map((name) => [name, readFileSync(new URL(name, output)).toString('base64')]))
    : null;
  const before = snapshot();
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/dummy/make-analytics-seed.mjs', import.meta.url)), '--today', options.today], { encoding: 'utf8' });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--class は英数字/);
  assert.match(result.stderr, /使い方:/);
  assert.deepEqual(snapshot(), before);
});
