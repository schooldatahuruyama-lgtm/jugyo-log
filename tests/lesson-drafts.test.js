import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryNet } from '../js/dev/memory-net.js';
import { createRepo, draftClassId } from '../js/repo.js';
import { deleteLessonFlow } from '../js/lesson-flow.js';
import { removeMaterialFlow } from '../js/material-flow.js';
import { mount as list } from '../js/views/teacher-lessons.js';
import { mount as edit } from '../js/views/teacher-lesson.js';
import { closeAllDialogs } from '../js/ui.js';
import { installDom, all, buttons, byClass, settle } from './helpers/picture-dom.js';

const one = { classId: 'c1', lessonId: 'l1', date: '2026-12-17', title: '電流', unitId: 'u1' };
const two = { ...one, classId: 'c2', lessonId: 'l2' };
const material = { type: 'image', kind: 'board', name: '回路', fileId: 'photo', bytes: 10 };
const link = { title: '資料', url: 'https://example.org/', order: 0 };

test('下書きの編集は生徒から読めず、配信したクラスだけに資料・用語・リンクが一度に移る', async () => {
  const changes = [];
  const net = createMemoryNet({ onChange: (db) => changes.push(db) });
  const repo = createRepo(net);
  const drafts = repo.forDrafts();
  await drafts.createLessons([one, two], 1);
  assert.equal(changes.length, 1);
  await drafts.updateLesson('c1', 'l1', { ...one, title: '電圧' }, 2);
  await drafts.addLessonTerm('c1', 'l1', 't1', 'ボルト', 3);
  await drafts.addLessonLink('c1', 'l1', 'v1', link, 4);
  await drafts.addMaterial([one, two].map((item) => ({ ...item, order: 0 })), 'm1', material, 'preview', 5);
  await drafts.setMaterialOrders('c1', 'l1', { m1: 1 }, 6);
  assert.equal(await net.get('lessons/c1'), null);
  assert.equal(await net.get('thumbs/c1'), null);
  assert.deepEqual(await repo.listLessons('c1'), []);
  assert.equal(await repo.getLesson('c1', 'l1'), null);
  const before = changes.length;
  await drafts.publishDraft('c1', 'l1', 7);
  assert.equal(changes.length, before + 1);
  assert.deepEqual(await net.get('lessons/c1/l1'), {
    title: '電圧', date: one.date, unitId: 'u1', createdAt: 1, updatedAt: 7,
    terms: { t1: 'ボルト' }, links: { v1: link }, materials: { m1: { ...material, order: 1 } },
  });
  assert.deepEqual(await repo.getThumbs('c1', 'l1'), { m1: 'preview' });
  assert.equal(await drafts.getLesson('c1', 'l1'), null);
  assert.deepEqual(await drafts.getThumbs('c1', 'l1'), {});
  assert.equal((await drafts.getLesson('c2', 'l2')).title, two.title);
  assert.deepEqual(await repo.listLessons('c2'), []);
  await assert.rejects(drafts.publishDraft('c1', 'l1', 8));
  assert.equal(changes.length, before + 1);
});

test('配信できなければ下書きと小さい画像を残す。既存の授業を上書きしない', async () => {
  let fail = false;
  const net = createMemoryNet({ onChange() { if (fail) throw new Error('保存失敗'); } });
  const repo = createRepo(net);
  const drafts = repo.forDrafts();
  await drafts.createLessons([one], 1);
  await drafts.addMaterial([{ ...one, order: 0 }], 'm1', material, 'preview', 2);
  const before = net.dump();
  fail = true;
  await assert.rejects(drafts.publishDraft('c1', 'l1', 3), /保存失敗/);
  assert.deepEqual(net.dump(), before);
  fail = false;
  await repo.createLessons([{ ...one, title: '既存' }], 4);
  await assert.rejects(drafts.publishDraft('c1', 'l1', 5));
  assert.equal((await repo.getLesson('c1', 'l1')).title, '既存');
});

test('共有した資料は配信済みから外しても下書きで使える。最後の下書きを消したら片付ける', async () => {
  const net = createMemoryNet();
  const repo = createRepo(net);
  const drafts = repo.forDrafts();
  const trashed = [];
  const files = { trash: async (id) => trashed.push(id) };
  await drafts.createLessons([one, two], 1);
  await drafts.addMaterial([one, two].map((item) => ({ ...item, order: 0 })), 'm1', material, 'preview', 2);
  await drafts.publishDraft('c1', 'l1', 3);
  await removeMaterialFlow({ repo, files, ...one, material: { ...material, id: 'm1' }, now: 4 });
  assert.deepEqual(trashed, []);
  await deleteLessonFlow({ repo: drafts, files, classId: 'c2', lesson: await drafts.getLesson('c2', 'l2'), draft: true });
  assert.deepEqual(trashed, ['photo']);
  assert.equal(await net.get('thumbs/TeacherDraftsc2'), null);
  assert.equal(await net.get('lessons/TeacherDraftsc2'), null);
  assert.equal((await repo.getLesson('c1', 'l1')).title, one.title);
});

test('先生の画面で下書きを作り、編集して確認を取り消し、配信する。即時配信も使える', async (t) => {
  const dom = installDom();
  const root = document.createElement('div');
  document.body.append(root);
  const repo = createRepo(createMemoryNet());
  const now = () => Date.UTC(2026, 11, 17);
  await repo.createClass('c1', { year: 2026, name: '1組' }, now());
  let next;
  const ctx = { repo, now, random: Math.random, navigate(name, params) { next = { name, params }; } };
  let destroy = list(root, ctx);
  t.after(() => { destroy(); closeAllDialogs(); dom.restore(); });
  const click = async (label, area = root) => { buttons(area, label)[0].click(); await settle(); };
  const dialog = () => all(document.body, (n) => n.tagName === 'dialog')[0];
  await settle();
  await click('授業を作る');
  const title = document.getElementById('lesson-title');
  title.value = one.title;
  title.closest('form').fire('submit');
  await settle();
  assert.deepEqual(await repo.listLessons('c1'), []);
  assert.equal(buttons(root, '記録を見る ›').length, 0);
  assert.match(byClass(root, 'lesson-row')[0].textContent, /下書き/);
  byClass(root, 'lesson-open')[0].click();
  assert.equal(next.params.draft, true);
  destroy();
  destroy = edit(root, { ...ctx, params: next.params });
  await settle();
  assert.equal(buttons(root, '生徒の記録を見る').length, 0);
  assert.equal(byClass(root, 'lesson-status')[0].textContent, '下書き');
  assert.match(byClass(root, 'lesson-visibility')[0].textContent, /先生だけ/);
  const changed = document.getElementById('edit-lesson-title');
  changed.value = '確認用の授業';
  await click('配信する');
  assert.equal(dialog(), undefined);
  changed.closest('form').fire('submit');
  await settle();
  await click('配信する');
  assert.match(dialog().textContent, /1組.*確認用の授業/);
  await click('やめる', dialog());
  assert.deepEqual(await repo.listLessons('c1'), []);
  await click('配信する');
  await click('配信する', dialog());
  assert.equal(next.params.draft, undefined);
  assert.equal((await repo.listLessons('c1'))[0].title, '確認用の授業');
  destroy();
  destroy = edit(root, { ...ctx, params: next.params });
  await settle();
  assert.equal(byClass(root, 'lesson-status')[0].textContent, '配信済み');
  assert.match(byClass(root, 'lesson-visibility')[0].textContent, /生徒に公開中/);
  assert.equal(buttons(root, '配信する').length, 0);
  destroy();
  destroy = list(root, ctx);
  await settle();
  await click('授業を作る');
  document.getElementById('lesson-title').value = '即時';
  await click('今すぐ配信');
  assert.match(dialog().textContent, /1組.*即時/);
  await click('配信する', dialog());
  assert.equal((await repo.listLessons('c1')).length, 2);
  assert.deepEqual(await repo.forDrafts().listLessons('c1'), []);
});

test('下書きの保存先は名簿やクラスに使えない。既存の所属と重なると全クラスの保存を中止', async () => {
  const net = createMemoryNet();
  const repo = createRepo(net);
  const id = draftClassId('c2');
  assert.ok(id.length > 12);
  await assert.rejects(repo.createClass(id, { name: '2組', year: 2026 }, 1));
  await assert.rejects(repo.saveMembers(id, { set: { 's26-001': 1 } }));
  await assert.rejects(repo.getLesson(id, 'l2'));
  await net.set(`memberOf/s26-001/${id}`, true);
  await assert.rejects(repo.forDrafts().createLessons([one, two], 1));
  assert.equal(await net.get('lessons'), null);
});

async function setupList(t, { failDrafts = false } = {}) {
  const dom = installDom();
  const root = document.createElement('div');
  document.body.append(root);
  const reads = [];
  const repo = createRepo(createMemoryNet({ deny(op, path) {
    if (op === 'get') reads.push(path);
    return failDrafts && op === 'get' && path === 'lessons/TeacherDraftsc1';
  } }));
  const now = () => Date.UTC(2026, 11, 17);
  await repo.createClass('c1', { year: 2026, name: '1組' }, now());
  await repo.createClass('c2', { year: 2026, name: '2組' }, now());
  await repo.createLessons([one, { ...one, lessonId: 'l3', title: '電圧' }], 1);
  await repo.forDrafts().createLessons([{ ...one, lessonId: 'd1' }], 2);
  const destroy = list(root, { repo, now, random: Math.random });
  t.after(() => { destroy(); closeAllDialogs(); dom.restore(); });
  await settle();
  return {
    root, reads, recover: () => { failDrafts = false; },
    filters: byClass(root, 'lesson-filter'),
    counts: () => byClass(root, 'lesson-filter-count').map((node) => node.textContent),
    statuses: () => byClass(root, 'lesson-status').map((node) => node.textContent),
  };
}

test('先生の一覧は同日・同名でも配信状況を区別し、絞り込みで読み直さない', async (t) => {
  const { root, reads, filters, counts, statuses } = await setupList(t);
  const [allButton, draftButton, publishedButton] = filters;
  assert.deepEqual(counts(), ['3', '1', '2']);
  assert.deepEqual(statuses(), ['下書き', '配信済み', '配信済み']);
  assert.equal(allButton.getAttribute('aria-pressed'), 'true');
  assert.equal(draftButton.getAttribute('aria-label'), '下書き 1件');
  const opens = byClass(root, 'lesson-open');
  assert.match(opens[0].getAttribute('aria-label'), /^下書き .*電流/);
  assert.match(opens[1].getAttribute('aria-label'), /^配信済み .*電流/);
  assert.equal(reads.includes('records/c1/d1'), false);
  const before = reads.length;
  draftButton.click();
  assert.deepEqual(statuses(), ['下書き']);
  assert.equal(buttons(root, '記録を見る ›').length, 0);
  assert.equal(byClass(root, 'lesson-private')[0].textContent, '先生のみ');
  publishedButton.click();
  assert.deepEqual(statuses(), ['配信済み', '配信済み']);
  assert.equal(buttons(root, '記録を見る ›').length, 2);
  assert.equal(publishedButton.getAttribute('aria-pressed'), 'true');
  assert.equal(draftButton.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(counts(), ['3', '1', '2']);
  allButton.click();
  await settle();
  assert.equal(reads.length, before);
  assert.deepEqual(statuses(), ['下書き', '配信済み', '配信済み']);
});

test('最後の下書きの削除・絞り込みと異なる授業の作成・クラス変更で件数と一覧を更新する', async (t) => {
  const { root, filters, counts, statuses } = await setupList(t);
  const [allButton, draftButton, publishedButton] = filters;
  draftButton.click();
  buttons(root, '消す')[0].click();
  await settle();
  const dialog = all(document.body, (n) => n.tagName === 'dialog')[0];
  assert.match(dialog.textContent, /下書き/);
  buttons(dialog, '消す')[0].click();
  await settle();
  assert.deepEqual(counts(), ['2', '0', '2']);
  assert.deepEqual(statuses(), []);
  assert.match(root.textContent, /下書きはありません/);
  buttons(root, '授業を作る')[0].click();
  await settle();
  document.getElementById('lesson-title').value = '抵抗';
  buttons(root, '今すぐ配信')[0].click();
  await settle();
  buttons(all(document.body, (n) => n.tagName === 'dialog')[0], '配信する')[0].click();
  await settle();
  assert.equal(publishedButton.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(counts(), ['3', '0', '3']);
  assert.match(root.textContent, /抵抗/);
  const cls = document.getElementById('lesson-class');
  cls.value = 'c2';
  cls.fire('change');
  await settle();
  assert.equal(allButton.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(counts(), ['0', '0', '0']);
  assert.match(root.textContent, /まだ授業がありません/);
});

test('下書きの読み込み失敗時には件数を出さず、配信済みを残して再試行できる', async (t) => {
  const { root, recover, counts, statuses } = await setupList(t, { failDrafts: true });
  const warning = byClass(root, 'lesson-draft-warning')[0];
  const group = byClass(root, 'lesson-status-filters')[0];
  assert.equal(group.hidden, true);
  assert.equal(warning.hidden, false);
  assert.deepEqual(statuses(), ['配信済み', '配信済み']);
  recover();
  buttons(warning, '読み直す')[0].click();
  await settle();
  assert.equal(warning.hidden, true);
  assert.equal(group.hidden, false);
  assert.deepEqual(counts(), ['3', '1', '2']);
  assert.deepEqual(statuses(), ['下書き', '配信済み', '配信済み']);
});

test('授業名で絞り込んでから配信状況へ移ると、全クラスの下書きと配信済みを表示する', async (t) => {
  const { root, statuses, reads } = await setupList(t);
  const search = all(root, (node) => node.getAttribute?.('type') === 'search')[0];
  const before = reads.length;
  search.value = '電圧'; search.fire('input');
  assert.deepEqual(statuses(), ['配信済み']);
  assert.equal(reads.length, before);
  buttons(root, '配信状況')[0].click(); await settle();
  const choices = byClass(root, 'matrix-choice');
  assert.equal(choices.length, 3);
  assert.equal(choices.filter((node) => node.getAttribute('aria-label').includes('配信する')).length, 1);
  assert.equal(reads.includes('lessons/TeacherDraftsc2'), true);
  assert.equal(reads.includes('records/c1/d1'), false);
  buttons(root, '授業一覧')[0].click(); await settle();
  assert.deepEqual(statuses(), ['下書き', '配信済み', '配信済み']);
});
