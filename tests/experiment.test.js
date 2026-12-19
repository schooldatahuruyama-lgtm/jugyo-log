import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryNet } from '../js/dev/memory-net.js';
import { createRepo } from '../js/repo.js';
import { lessonDifferences, readDistributions } from '../js/lesson-distribution.js';
import { changeForm, combinedText, emptyTable, experimentEntries, normalizeExperiment, tableRows } from '../js/experiment-logic.js';
import { normalizeRecord, sameRecord, pickInitial } from '../js/record-logic.js';
import { createDrafts } from '../js/drafts.js';
import { createRecordQueue } from '../js/record-queue.js';
import { resendDrafts } from '../js/record-flow.js';
import { gatherLesson } from '../js/export-flow.js';

const lesson = { classId: 'c1', lessonId: 'L1', title: '実験', date: '2026-12-16', experiment: { question: '光が必要だろうか？' } };
const studentId = 's26-001';
const args = ['c1', 'L1', studentId];
const sample = { prediction: '予想したこと', result: '実験の結果', claim: '主張の文', evidence: '具体的な証拠', reasoning: '理由の文' };

test('実験の問いは下書き・追加配信に引き継ぎ、既存の組にはその組の設定を使う', async () => {
  const repo = createRepo(createMemoryNet());
  const drafts = repo.forDrafts();
  for (const n of [1, 2, 3]) await repo.createClass('c' + n, { year: 2026, name: n + '組' }, 10);
  await drafts.createLessons([lesson, { ...lesson, classId: 'c2', lessonId: 'L2', experiment: null }], 20, 'batch1');
  const data = await readDistributions(repo, await repo.listClasses(), () => true);
  const rows = data.destinations(data.rows[0]);
  assert.deepEqual(lessonDifferences(rows[0].lesson, rows[1].lesson), ['実験の記録']);
  await repo.publishDistribution(rows[0], rows, 30);
  for (const id of ['c1', 'c3']) assert.deepEqual((await repo.listLessons(id))[0].experiment, lesson.experiment);
  assert.equal((await repo.listLessons('c2'))[0].experiment, undefined);
  await repo.updateLesson('c1', 'L1', { ...lesson, experiment: { question: '' } }, 40);
  assert.deepEqual((await repo.getLesson('c1', 'L1')).experiment, { question: '' });
  await repo.updateLesson('c1', 'L1', { ...lesson, experiment: null }, 50);
  assert.equal((await repo.getLesson('c1', 'L1')).experiment, undefined);
});

test('CER から自由記述へ移るときだけ文章を引き継ぎ、書き直した文や意図的に消した文を戻さない', () => {
  const original = normalizeExperiment(sample);
  const essay = changeForm(original, 'free');
  assert.equal(essay.discussion, '主張の文\n具体的な証拠\n理由の文');
  assert.equal(original.mode, 'cer');
  const updated = { ...changeForm(essay, 'cer'), reasoning: '新しい理由' };
  assert.match(changeForm(updated, 'free').discussion, /新しい理由/);
  for (const discussion of ['書き直した文', '']) {
    const edit = { ...essay, freeEdited: true, discussion };
    const separate = changeForm(edit, 'cer');
    assert.equal(separate.claim, sample.claim);
    assert.equal(changeForm({ ...separate, claim: '変更' }, 'free').discussion, discussion);
  }
});

test('実験の欄・表は上限と項目を守る。各欄の上限まで書いても結合して保存できる', () => {
  const full = 'あ'.repeat(2001);
  const first = normalizeExperiment({ mode: 'other', claim: full, evidence: full, reasoning: full, result: false,
    extra: '持ち込まない', table: { headings: { left: 1 }, r2: { right: full }, r20: {}, r21: { left: 'x' } } });
  assert.equal(first.mode, 'cer');
  assert.equal(first.extra, undefined);
  assert.equal(first.result, '');
  assert.equal(tableRows(first.table).length, 20);
  assert.equal(first.table.r2.right.length, 72);
  assert.equal(first.table.r21, undefined);
  const essay = normalizeExperiment(changeForm(first, 'free'));
  assert.equal(essay.discussion.length, 6002);
  assert.equal(essay.discussion, combinedText(first));
  assert.equal(normalizeExperiment({ discussion: 'a'.repeat(7000) }).discussion.length, 6200);
  assert.equal(normalizeExperiment(null), null);
});

test('授業の再表示・端末下書きの再送・旧版の保存で、実験の記録と書きかけを失わない', async () => {
  const items = new Map();
  const storage = { get length() { return items.size; }, key: (n) => [...items.keys()][n], getItem: (k) => items.get(k),
    setItem: (k, v) => items.set(k, v), removeItem: (k) => items.delete(k) };
  const drafts = createDrafts({ storage });
  const repo = createRepo(createMemoryNet());
  const experiment = normalizeExperiment({ ...sample, table: emptyTable(), mode: 'free', discussion: '清書', freeEdited: true });
  experiment.table.r1.right = '青紫色';
  const record = { memo: '記録', experiment };
  const base = normalizeRecord(record, { max: 2000 });
  const changed = structuredClone(base);
  changed.experiment.table.r1.right = '別の値';
  assert.equal(sameRecord(base, changed), false);
  assert.equal(sameRecord(base, structuredClone(base)), true);
  drafts.put(studentId, 'c1', 'L1', record, 20);
  experiment.claim = '次の入力';
  const result = await resendDrafts({ repo, drafts, studentId, max: 2000, queue: createRecordQueue() });
  assert.equal(result.sent, 1);
  assert.equal(drafts.list(studentId).length, 0);
  const server = await repo.getRecord(...args);
  assert.deepEqual(server.experiment, base.experiment);
  const old = { record: { memo: '旧版の記録' }, editedAt: 21 };
  assert.deepEqual(pickInitial(server, old, { max: 2000 }).record.experiment, base.experiment);
  await repo.saveRecord(...args, old.record, 22);
  assert.deepEqual((await repo.getRecord(...args)).experiment, base.experiment);
});

test('手書き・授業の書き出しは実験の欄に対応し、先生に表示する考察は選んだ形式だけ', async () => {
  const repo = createRepo(createMemoryNet());
  const data = normalizeExperiment({ ...sample, result: '', table: emptyTable() });
  data.table.r1.right = '0.10 A';
  await repo.saveRecord(...args, { memo: 'メモ', experiment: data }, 10);
  await repo.setInk(...args, 'evidence', { fileId: 'file1', strokes: 1, bytes: 65 }, null, 14);
  const output = await gatherLesson({ repo, files: { loadInk: async () => JSON.stringify({
    v: 1, h: 400, s: [{ c: 0, w: 0, p: [0, 0, 20, 20] }] }) },
  lesson: { ...lesson, id: 'L1' }, classId: 'c1', studentId, myTerms: {}, budget: { left: 4 },
  draw: { ink: () => ({ url: 'blob:ink', width: 400, height: 200 }) } });
  assert.equal(output.experimentQuestion, lesson.experiment.question);
  const entries = experimentEntries(output.record.experiment, output.inks);
  assert.equal(entries.find((e) => e.key === 'evidence').ink.url, 'blob:ink');
  assert.equal(entries.find((e) => e.key === 'result').table.r1.right, '0.10 A');
  assert.deepEqual(experimentEntries(changeForm(data, 'free'), output.inks).map((e) => e.key),
    ['prediction', 'result', 'discussion']);
  await repo.removeInk(...args, 'evidence', 20);
  assert.equal((await repo.getRecord(...args)).inkCleared.evidence, 20);
});

test('書き出しでは選択していない形式の手書きファイルを読み込まない', async () => {
  for (const mode of ['cer', 'free']) {
    const loaded = [];
    const record = { experiment: { mode }, ink: { claim: { fileId: 'C' }, discussion: { fileId: 'free' } } };
    const ink = { v: 1, h: 400, s: [{ c: 0, w: 0, p: [0, 0, 20, 20] }] };
    const result = await gatherLesson({
      repo: { getRecord: async () => record, getReply: async () => null },
      files: { loadInk: async (id) => { loaded.push(id); return JSON.stringify(ink); } },
      lesson: { ...lesson, id: 'L1' }, classId: 'c1', studentId, myTerms: {}, budget: { left: 1 },
      draw: { ink: () => ({ url: 'blob:picture', width: 800, height: 400 }) },
    });
    assert.deepEqual(loaded, [mode === 'cer' ? 'C' : 'free']);
    assert.equal(result.inks[mode === 'cer' ? 'claim' : 'discussion'].url, 'blob:picture');
  }
});
