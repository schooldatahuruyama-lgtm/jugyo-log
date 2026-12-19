import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryNet } from '../js/dev/memory-net.js';
import { createRepo } from '../js/repo.js';
import { readDistributions, lessonDifferences } from '../js/lesson-distribution.js';
import { deleteLessonFlow } from '../js/lesson-flow.js';
import { mount as list } from '../js/views/teacher-lessons.js';
import { mount as edit } from '../js/views/teacher-lesson.js';
import { closeAllDialogs } from '../js/ui.js';
import { installDom, all, buttons, byClass, settle } from './helpers/picture-dom.js';

const title = 'オームの法則';
const date = '2026-12-18';
const one = { classId: 'c1', lessonId: 'L1', title, date, unitId: 'u1' };
const two = { ...one, classId: 'c2', lessonId: 'L2' };
const three = { ...one, classId: 'c3', lessonId: 'L3', date: '2026-12-21' };
const existing = { ...one, classId: 'c5', lessonId: 'L5' };
const file = { kind: 'handout', type: 'pdf', name: '実験.pdf', fileId: 'data1', bytes: 10 };
const ref = { title: '実験', url: 'https://example.org', order: 0 };
const active = () => true;

async function setup({ batch = 'sample', ...options } = {}) {
  const net = createMemoryNet(options);
  const repo = createRepo(net);
  const drafts = repo.forDrafts();
  for (let i = 1; i <= 6; i++) await repo.createClass(`c${i}`, { name: `2年${i}組`, year: 2026 }, 1);
  await repo.createClass('other', { name: '2年1組', year: 2025 }, 1);
  await drafts.createLessons([one, two, three], 10, batch);
  await repo.createLessons([existing], 10, batch);
  await drafts.addMaterial([{ ...one, order: 0 }, { ...two, order: 0 }], 'm', file, 'thumb', 20);
  await drafts.addMaterial([{ ...three, order: 0 }], 'm', { ...file, name: '別の実験.pdf', fileId: 'data2' }, 'extra', 21);
  await drafts.addLessonTerm('c1', 'L1', 't1', '抵抗', 30);
  await drafts.addLessonTerm('c2', 'L2', 'other', '抵抗', 30);
  await drafts.addLessonLink('c1', 'L1', 'link1', ref, 35);
  await drafts.addLessonLink('c2', 'L2', 'link2', ref, 35);
  const classes = (await repo.listClasses()).filter((c) => c.year === 2026);
  const read = async () => {
    const data = await readDistributions(repo, classes, active);
    return data.destinations(data.rows.find((g) => g.get('c1')?.id === 'L1'));
  };
  return { repo, drafts, net, classes, read };
}

test('同時配信は一度の更新。各組の資料や日付は残し、未作成の組にはコピー元の資料・用語・リンクだけを渡す', async () => {
  const writes = [];
  const { read, net, repo, drafts } = await setup({ onChange: (_, paths) => writes.push(paths) });
  const rows = await read();
  assert.deepEqual(rows.map((r) => r.state), ['draft', 'draft', 'draft', 'new', 'sent', 'new']);
  const [first, second, third, fourth] = rows;
  assert.deepEqual(lessonDifferences(first.lesson, second.lesson), []);
  assert.deepEqual(lessonDifferences(first.lesson, third.lesson), ['授業日', '資料', '用語', 'リンク']);
  assert.deepEqual(lessonDifferences(first.lesson, { ...first.lesson, title: '別の授業', unitId: 'u2' }), ['授業名', '単元']);
  const before = net.dump();
  const count = writes.length;
  await repo.publishDistribution(first, [first, third, fourth], 50);
  assert.equal(writes.length, count + 1);
  assert.deepEqual(await repo.getThumbs('c1', 'L1'), { m: 'thumb' });
  assert.deepEqual(await repo.getThumbs('c3', 'L3'), { m: 'extra' });
  assert.equal((await repo.getLesson('c3', 'L3')).date, three.date);
  assert.equal(await drafts.getLesson('c1', 'L1'), null);
  assert.equal(await drafts.getLesson('c3', 'L3'), null);
  assert.deepEqual(await drafts.getThumbs('c1', 'L1'), {});
  assert.deepEqual(await drafts.getThumbs('c3', 'L3'), {});
  assert.deepEqual(net.dump().lessons.TeacherDraftsc2, before.lessons.TeacherDraftsc2);
  assert.deepEqual(net.dump().lessons.c5, before.lessons.c5);
  assert.deepEqual(await repo.listLessons('c6'), []);
  const [copy] = await repo.listLessons('c4');
  assert.deepEqual(copy, { ...await repo.getLesson('c1', 'L1'), id: copy.id, classId: 'c4' });
  assert.deepEqual(await repo.getThumbs('c4', copy.id), { m: 'thumb' });
  assert.deepEqual((await read()).map((r) => r.state), ['sent', 'draft', 'sent', 'sent', 'sent', 'new']);
  await assert.rejects(repo.publishDistribution(first, [first, fourth], 51));
  assert.equal(writes.length, count + 1);
});

test('コピーだけを配信でき、元の下書きを残す。後日の追加配信は生徒の記録や返事に触れない', async () => {
  const { read, net, repo, drafts } = await setup({ batch: null });
  await net.set('thumbs/TeacherDraftsc1/L1/removed', '過去の画像');
  await net.set('lessons/TeacherDraftsc1/L1/other', '授業に固有の項目');
  const [source, , , to] = await read();
  await repo.publishDistribution(source, [to], 52);
  assert.ok(await drafts.getLesson('c1', 'L1'));
  assert.equal(await repo.getLesson('c1', 'L1'), null);
  const rows = await read();
  const later = rows[3];
  const path = 'c4/' + later.lesson.id;
  assert.deepEqual(await repo.getThumbs('c4', later.lesson.id), { m: 'thumb' });
  assert.equal(await net.get('lessons/' + path + '/other'), null);
  await net.set('records/' + path, { example: { memo: '記録' } });
  await net.set('replies/' + path, { example: { text: '返信' } });
  const before = net.dump();
  await repo.publishDistribution(later, [rows[5]], 55);
  assert.deepEqual(net.dump().records, before.records);
  assert.deepEqual(net.dump().replies, before.replies);
  assert.deepEqual(net.dump().lessons.c4, before.lessons.c4);
  assert.equal((await repo.listLessons('c6'))[0].materials.m.fileId, file.fileId);
  assert.equal((await read())[5].state, 'sent');
  const trashed = [];
  for (const row of [rows[0], rows[1]]) {
    await deleteLessonFlow({ repo: drafts, files: { trash: async (id) => trashed.push(id) },
      draft: true, classId: row.cls.id, lesson: row.lesson });
  }
  assert.deepEqual(trashed, []);
});

test('同時刻の別授業を混ぜない。従来データの対応があいまいなときや取得失敗時は追加先にしない', async () => {
  const { read, repo, net } = await setup({ deny: (op, path) => op === 'get' && path === 'lessons/TeacherDraftsc6' });
  await repo.createLessons([{ ...two, lessonId: 'other' }], 10, 'unrelated');
  assert.deepEqual((await read()).map((r) => r.state), ['draft', 'draft', 'draft', 'new', 'sent', 'unknown']);
  await net.set('lessons/c2/other/batchId', 'sample');
  const rows = await read();
  assert.deepEqual(rows.map((r) => r.state), ['draft', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown']);
  const old = await setup({ batch: null });
  await old.repo.createLessons([{ ...two, lessonId: 'later' }], 10);
  assert.equal((await old.read())[3].state, 'unknown');
  await old.net.set('lessons/TeacherDraftsc1/L1/createdAt', null);
  const unknown = await old.read();
  assert.equal(unknown[3].state, 'unknown');
  await assert.rejects(old.repo.publishDistribution(unknown[0], [unknown[3]], 60));
});

test('配信済み、重複指定、年度違い、確定までの編集・削除・追加を検出して全件中止する', async () => {
  for (const change of ['sent', 'twice', 'empty', 'year', 'new-draft', 'new-public', 'removed', 'edited', 'source', 'renamed']) {
    const { read, net, repo, drafts } = await setup();
    const [first, second, third, fourth, fifth] = await read();
    let targets = [second, third, fourth];
    if (change === 'sent') targets.push(fifth);
    if (change === 'twice') targets.push(second);
    if (change === 'empty') targets = [];
    if (change === 'year') targets.push({ cls: { id: 'other', name: '2年1組', year: 2025 } });
    if (change === 'new-draft') await drafts.createLessons([{ ...one, classId: 'c4' }], 69, 'sample');
    if (change === 'new-public') await repo.createLessons([{ ...one, classId: 'c4' }], 69, 'sample');
    if (change === 'removed') await drafts.deleteLesson('c3', 'L3');
    if (change === 'edited') await drafts.addLessonTerm('c3', 'L3', 'x', '追加', 69);
    if (change === 'source') await net.set('lessons/TeacherDraftsc1/L1/title', '変更あり');
    if (change === 'renamed') await net.set('classes/c2/name', '別の組');
    const before = net.dump();
    await assert.rejects(repo.publishDistribution(first, targets, 70), { code: 'distribution-changed' }, change);
    assert.deepEqual(net.dump(), before, change);
  }
});

test('縮小画像を読めない場合、または更新が失敗した場合は全クラスの下書きを残す', async () => {
  for (const failure of ['thumb', 'write']) {
    let fail = false;
    const { repo, read, net } = await setup({
      deny: (op, path) => fail && failure === 'thumb' && op === 'get' && path === 'thumbs/TeacherDraftsc3/L3',
      onChange() { if (fail && failure === 'write') throw new Error('失敗'); },
    });
    const rows = await read();
    const before = net.dump();
    fail = true;
    await assert.rejects(repo.publishDistribution(rows[0], rows.slice(0, 4), 71));
    assert.deepEqual(net.dump(), before);
  }
});


async function screen(t, view = list, params = {}) {
  const dom = installDom();
  const root = document.createElement('div');
  document.body.append(root);
  const db = await setup();
  const moves = [];
  const ctx = { repo: db.repo, params, random: Math.random, now: () => Date.UTC(2026, 11, 18),
    navigate: (name, target) => moves.push({ name, target }) };
  const destroy = view(root, ctx);
  t.after(() => { destroy(); closeAllDialogs(); dom.restore(); });
  await settle();
  const dialog = () => byClass(document.body, 'dispatch')[0];
  const click = async (label, node = dialog()) => {
    const button = buttons(node, label)[0];
    assert.ok(button, label);
    button.click();
    await settle();
  };
  const check = (id, checked) => {
    const input = all(dialog(), (node) => node.tagName === 'input' && node.value === id)[0];
    input.checked = checked;
    input.fire('change');
  };
  const checked = () => all(dialog(), (n) => n.tagName === 'input' && n.checked).map((n) => n.value);
  return { ...db, moves, root, dialog, click, check, checked, destroy };
}

test('授業一覧の配信先選択から、下書きの一括選択、コピー、詳細、選び直し、配信と状況の更新まで', async (t) => {
  const { root, dialog, click, check, checked, read } = await screen(t);
  assert.match(byClass(root, 'batch-counts')[0].textContent, /下書き 3配信済み 1/);
  await click('配信先を選ぶ', root);
  assert.deepEqual(checked(), ['c1']);
  assert.equal(byClass(dialog(), 'send-row').length, 5);
  assert.equal(byClass(dialog(), 'send-sent-chip').length, 1);
  assert.match(dialog().textContent, /授業日・資料・用語・リンクが異なります/);
  await click('下書きをすべて選択');
  assert.deepEqual(checked(), ['c1', 'c2', 'c3']);
  check('c4', true);
  await click('下書きの選択を解除');
  assert.deepEqual(checked(), ['c4']);
  await click('2年4組', byClass(dialog(), 'send-tags')[0]);
  assert.equal(buttons(dialog(), '配信内容を確認する')[0].disabled, true);
  await click('下書きをすべて選択');
  check('c4', true);
  byClass(dialog(), 'send-chevron')[2].click();
  const info = byClass(document.body, 'send-detail')[0];
  assert.match(info.textContent, /別の実験.pdf/);
  assert.match(info.textContent, /12\/21/);
  await click('閉じる', info);
  await click('配信内容を確認する');
  assert.equal(byClass(dialog(), 'send-review-row').length, 4);
  await click('選び直す');
  assert.deepEqual(checked(), ['c1', 'c2', 'c3', 'c4']);
  check('c2', false);
  await click('配信内容を確認する');
  assert.match(dialog().textContent, /2年2組 は下書きのまま/);
  assert.equal((await read())[0].state, 'draft');
  const confirm = buttons(dialog(), '3クラスに配信する')[0];
  confirm.fire('click', { detail: 2 });
  await settle();
  assert.equal((await read())[0].state, 'draft');
  confirm.click();
  confirm.click();
  await settle();
  assert.match(dialog().textContent, /3クラスに配信しました/);
  await click('配信状況を見る');
  assert.equal(dialog(), undefined);
  assert.deepEqual((await read()).map((r) => r.state), ['sent', 'draft', 'sent', 'sent', 'sent', 'new']);
  assert.match(byClass(root, 'matrix-title')[0].textContent, /4 \/ 6 クラスに配信済み/);
  byClass(root, 'matrix-add')[0].click();
  await settle();
  assert.deepEqual(checked(), ['c6']);
  assert.match(dialog().textContent, /2年2組からコピー/);
  await click('元の画面へ');
  assert.equal((await read())[5].state, 'new');
});

test('配信状況の下書きから全組の下書きを配信し、その後に残りの組だけに追加する', async (t) => {
  const { root, dialog, click, check, checked, repo } = await screen(t, list, { matrix: true, classId: 'c1' });
  byClass(root, 'matrix-choice')[2].click();
  await settle();
  assert.deepEqual(checked(), ['c3']);
  await click('下書きをすべて選択');
  await click('配信内容を確認する');
  await click('3クラスに配信する');
  await click('別のクラスに追加配信');
  assert.deepEqual(checked(), []);
  assert.equal(byClass(dialog(), 'send-row').length, 2);
  check('c6', true);
  await click('配信内容を確認する');
  assert.match(dialog().textContent, /2年3組の配信済みの授業をコピー/);
  await click('1クラスに配信する');
  assert.equal((await repo.listLessons('c6'))[0].date, three.date);
  await click('授業一覧');
  assert.match(byClass(root, 'batch-counts')[0].textContent, /配信済み 5/);
});

test('編集画面の未保存時は配信を止める。コピーだけなら元の下書きに戻り、配信後は同じクラスの配信状況へ移る', async (t) => {
  const { root, dialog, click, check, read, moves } = await screen(t, edit, { classId: 'c1', lessonId: 'L1', draft: true });
  const field = document.getElementById('edit-lesson-title');
  field.value = '入力中';
  await click('配信先を選ぶ', root);
  assert.equal(dialog(), undefined);
  field.value = title;
  await click('配信先を選ぶ', root);
  check('c1', false);
  check('c4', true);
  await click('配信内容を確認する');
  await click('1クラスに配信する');
  await click('元の画面へ');
  assert.equal((await read())[0].state, 'draft');
  assert.equal((await read())[3].state, 'sent');
  assert.deepEqual(moves, []);
  await click('配信先を選ぶ', root);
  await click('配信内容を確認する');
  await click('1クラスに配信する');
  await click('配信状況を見る');
  assert.deepEqual(moves, [{ name: 't-lessons', target: { classId: 'c1', matrix: true } }]);
});

test('確認中の別端末の変更は配信せず知らせる。編集画面へ戻っても古い内容を書き戻さない', async (t) => {
  const { root, dialog, click, drafts, read } = await screen(t, edit, { classId: 'c1', lessonId: 'L1', draft: true });
  await click('配信先を選ぶ', root);
  await click('下書きをすべて選択');
  await click('配信内容を確認する');
  await drafts.updateLesson('c1', 'L1', { ...one, title: '変更後' }, 100);
  await click('3クラスに配信する');
  assert.match(dialog().textContent, /配信を中止/);
  assert.equal((await read())[2].state, 'draft');
  await click('元の画面へ戻る');
  assert.equal(document.getElementById('edit-lesson-title').value, '変更後');
});

test('授業カードの未作成を選んだだけでは配信しない。画面を離れたら詳細も閉じる', async (t) => {
  const { root, dialog, checked, destroy, read } = await screen(t);
  byClass(root, 'batch-new')[0].click();
  await settle();
  assert.deepEqual(checked(), ['c4']);
  byClass(dialog(), 'send-chevron')[0].click();
  destroy();
  assert.equal(dialog(), undefined);
  assert.equal(byClass(document.body, 'send-detail').length, 0);
  assert.equal((await read())[3].state, 'new');
});
