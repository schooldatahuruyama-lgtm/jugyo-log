// 生徒と先生は同じ架空の保存先を使う。記録キューと下書きは本体のもの。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryNet } from '../js/dev/memory-net.js';
import { createRepo } from '../js/repo.js';
import { createDrafts } from '../js/drafts.js';
import { createInkDrafts } from '../js/ink-drafts.js';
import { createRecordQueue } from '../js/record-queue.js';
import { createLeaveGuard } from '../js/leave-guard.js';
import { mount as student } from '../js/views/student-lesson.js';
import { mount as teacher } from '../js/views/teacher-record.js';
import { installDom, byClass, buttons, draw, settle } from './helpers/picture-dom.js';

const params = { classId: 'c1', lessonId: 'L1', studentId: 's26-001' };
const args = ['c1', 'L1', 's26-001'];
const lesson = { ...params, date: '2026-12-10', title: '光合成' };
const byId = (id) => document.getElementById(id);
const fill = (key, value) => {
  const input = byId('student-record-' + key);
  input.value = value;
  input.fire('input');
};
async function setup(t, experiment = { question: '光は必要？' }) {
  const dom = installDom(), root = dom.createElement('main');
  dom.body.append(root);
  const repo = createRepo(createMemoryNet());
  await repo.createClass('c1', { year: 2026, name: '1組' }, 1);
  await repo.saveMembers('c1', { set: { 's26-001': 1 } });
  await repo.createLessons([{ ...lesson, experiment }], 2);
  const items = new Map(), files = new Map(), guard = createLeaveGuard();
  const storage = { getItem: (k) => items.get(k), setItem: (k, v) => items.set(k, v), removeItem: (k) => items.delete(k) };
  let time = 100, destroy = null;
  const ctx = {
    params, repo, session: { studentId: params.studentId }, now: () => ++time, random: () => 0.2,
    drafts: createDrafts({ storage }), inkDrafts: createInkDrafts({ storage }), recordQueue: createRecordQueue(),
    timers: { setTimeout: () => ++time, clearTimeout: () => {} }, setLeaveGuard: (fn) => guard.set(fn),
    files: {
      uploadInk: async ({ text }) => {
        const fileId = 'ink' + files.size;
        files.set(fileId, text);
        return { fileId, bytes: text.length };
      },
      loadInk: async (key) => files.get(key),
    },
  };
  async function open(mount = student) {
    destroy?.();
    guard.clear();
    destroy = mount(root, ctx);
    await settle();
  }
  t.after(() => { destroy?.(); dom.restore(); });
  await open();
  return { root, open, guard, repo };
}

test('通常の授業は今までのメモ欄を保ち、以前の実験記録があれば開ける', async (t) => {
  const { root, open, repo } = await setup(t, null);
  assert.ok(byId('student-record-memo'));
  assert.equal(byClass(root, 'lab-book').length, 0);
  await repo.saveRecord(...args, { experiment: { claim: '前に書いた文' } }, 9);
  await open();
  assert.equal(byId('student-record-claim').value, '前に書いた文');
});

test('CER の問い・独立したヒント・自由記述の再編集と先生側の読み取り', async (t) => {
  const { root, open, guard, repo } = await setup(t);
  assert.match(byId('student-record-question-guide').textContent, /身の回りの出来事を一つ説明/);
  assert.equal(byClass(root, 'reflection-guide').length, 1);
  fill('question', '窓辺の植物が光の方に曲がるのはなぜ？');
  assert.equal(byId('lab-pane-1').hidden, false);
  fill('prediction', '必要だと思う');
  byId('lab-tab-2').click();
  fill('result', '日なたの部分だけ青紫色');
  byId('lab-tab-3').click();
  assert.match(byClass(root, 'lab-readback')[0].textContent, /日なた/);
  const split = byId('cer-split');
  for (const question of ['何が分かった？', 'どの結果からそう言える？', 'なぜその結果からそう言える？']) {
    assert.ok(split.textContent.includes(question));
  }
  const hints = byClass(split, 'hint-toggle');
  assert.deepEqual(hints.map((h) => h.getAttribute('aria-expanded')), ['false', 'false', 'false']);
  hints[2].click();
  assert.deepEqual(byClass(split, 'lab-hint').map((h) => h.hidden), [true, true, false]);
  fill('claim', '主張の記録');
  assert.match(byId('lab-tab-3').getAttribute('aria-label'), /1欄/);
  fill('evidence', '証拠の記録');
  fill('reasoning', '理由の記録');
  const [cer, free] = byClass(root, 'cer-formats')[0].querySelectorAll('button');
  free.click();
  assert.equal(byId('student-record-discussion').value, '主張の記録\n証拠の記録\n理由の記録');
  fill('discussion', '自分で書き直した文');
  cer.click();
  assert.equal(byId('student-record-claim').value, '主張の記録');
  fill('claim', '主張の修正');
  free.click();
  assert.equal(byId('student-record-discussion').value, '自分で書き直した文');
  fill('memo', 'メモの内容');
  assert.equal(await guard.ask(), true);
  assert.equal((await repo.getRecord(...args)).experiment.claim, '主張の修正');
  await open();
  assert.equal(byId('cer-essay').hidden, false);
  assert.equal(byId('student-record-memo').value, 'メモの内容');
  assert.equal(byId('student-record-question').value, '窓辺の植物が光の方に曲がるのはなぜ？');
  await open(teacher);
  const record = byClass(root, 'experiment-record')[0].textContent;
  assert.match(record, /自分で書き直した文/);
  assert.doesNotMatch(record, /主張の修正/);
  assert.match(record, /日なた/);
});

test('保存前の手書きを見返し、保存して開き直した後も生徒・先生が同じ線を読める', async (t) => {
  const { root, guard, open, repo } = await setup(t);
  byId('lab-tab-3').click();
  buttons(byClass(root, 'cer-toolbar')[0], '手書き')[0].click();
  for (const svg of byClass(byId('cer-split'), 'ink-paper')) draw(svg);
  byClass(root, 'lab-overview')[0].click();
  await settle();
  const dialog = byClass(document.body, 'lab-summary')[0];
  assert.equal(byClass(dialog, 'ink-paper').length, 3);
  buttons(dialog, '記録に戻る')[0].click();
  assert.equal(await guard.ask(), true);
  const saved = await repo.getRecord(...args);
  assert.equal(saved.ink.reasoning.strokes, 1);
  await open();
  assert.equal(byClass(byId('cer-split'), 'ink-paper').length, 3);
  await open(teacher);
  assert.equal(byClass(root, 'experiment-record').length, 1);
  assert.equal(byClass(root, 'ink-paper').length, 3);
});
