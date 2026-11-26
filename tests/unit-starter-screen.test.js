import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { checkUnitName } from '../js/lesson-logic.js';
import { RIKA_UNITS, rikaUnitLabel } from '../js/rika-units.js';
import { closeAllDialogs } from '../js/ui.js';
import { mount } from '../js/views/teacher-units.js';
import { installDom, all, byClass, buttons, settle } from './helpers/picture-dom.js';

const label = '中1〜中3の単元をまとめて入れる';
const allAdded = '中1〜中3の単元は、この年度にすべて入っています。';
const failure = 'つながりません。もう一度ためしてください。';
const fullUnits = (year = 2026) => RIKA_UNITS.map((unit, order) => ({
  id: `std${year}-${unit.id}`, year, name: rikaUnitLabel(unit.id), order,
}));
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const dialog = () => byClass(document.body, 'confirm')[0];
const confirm = async (text = '入れる') => { buttons(dialog(), text)[0].click(); await settle(); };
const notifications = () => byClass(document.body, 'toast').map((node) => node.textContent);
const rows = (h) => byClass(h.root, 'unit-name').map((node) => node.textContent);

function setup(t, initial = [], extra = {}) {
  const dom = installDom();
  const root = document.createElement('div'); document.body.append(root);
  const h = { root, units: structuredClone(initial), writes: [], reads: [], leave: null, destroy: null };
  const repo = {
    listClasses: async () => [{ id: 'c1', year: 2025 }],
    listUnits: async (year) => { h.reads.push(year); return h.units.filter((unit) => unit.year === year); },
    createUnits: async (items) => { h.writes.push(items); h.units.push(...items); },
    ...extra,
  };
  h.repo = repo;
  h.destroy = mount(root, {
    repo, auth: {}, now: () => new Date(2026, 10, 26).getTime(), random: () => 0.2,
    setLeaveGuard: (guard) => { h.leave = guard; }, navigate: async () => {},
  });
  h.button = buttons(root, label)[0];
  h.yearSelect = all(root, (node) => node.tagName === 'select')[0];
  t.after(async () => { h.destroy(); closeAllDialogs(); await settle(); root.remove(); dom.restore(); });
  return h;
}

async function open(h) { h.button.click(); await settle(); }

test('単元の一括追加: 空の年度に案内を出し、確認して 20 個を追加する。再実行は書かない', async (t) => {
  const h = setup(t);
  assert.equal(h.button.disabled, true);
  await settle();
  assert.equal(h.button.disabled, false);
  assert.equal(h.writes.length, 0);
  assert.equal(byClass(h.root, 'home-empty')[0].textContent,
    'まだ単元がありません。「中1〜中3の単元をまとめて入れる」か「単元を作る」で作ってください。');
  await open(h);
  assert.equal(all(dialog(), (node) => node.tagName === 'h2')[0].textContent, '中1〜中3の単元をまとめて入れます');
  assert.equal(all(dialog(), (node) => node.tagName === 'p')[0].textContent,
    '2026 年度に、中1〜中3 の単元を 20 個入れます。入れた単元は消せません（名前の変更と並べかえはできます）。入れますか？');
  await confirm();
  assert.deepEqual(h.writes, [fullUnits()]);
  assert.deepEqual(h.reads, [2026, 2026, 2026]);
  assert.equal(rows(h).length, 20);
  assert.equal(rows(h)[0], '1年 観察と実験の基本');
  assert.equal(rows(h).at(-1), '3年 自然と人間');
  assert.ok(notifications().includes('20 個の単元を入れました。'));
  await open(h);
  assert.equal(dialog(), undefined);
  assert.equal(h.writes.length, 1);
  assert.ok(notifications().includes(allAdded));
});

test('単元の一括追加: やめると読み直しも書きこみもしない', async (t) => {
  const h = setup(t); await settle(); await open(h); await confirm('やめる');
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.reads, [2026]);
});

test('単元の一括追加: 同じ ID と同じ名前を飛ばす数を出し、残りを末尾に足す', async (t) => {
  const initial = [
    { ...fullUnits()[0], name: '変更した名前' },
    { ...fullUnits()[1], id: 'manual', name: '　1年 光の世界 ' },
    { id: 'other', year: 2026, name: '別の単元', order: 4 },
  ];
  const h = setup(t, initial); await settle(); await open(h);
  assert.match(dialog().textContent, /18 個入れます。すでにある 2 個は入れません。/);
  await confirm();
  assert.deepEqual(h.writes, [fullUnits().slice(2).map((unit, i) => ({ ...unit, order: i + 5 }))]);
  assert.deepEqual(h.units.slice(0, 3), initial);
});

test('単元の一括追加: すべて入っていれば窓を開かず、書きこまない', async (t) => {
  const h = setup(t, fullUnits()); await settle(); await open(h);
  assert.equal(dialog(), undefined);
  assert.deepEqual(h.writes, []);
  assert.ok(notifications().includes(allAdded));
});

test('単元の一括追加: 確認中に別のタブで全部入ったら、読み直して書かずに一覧を更新する', async (t) => {
  const h = setup(t); await settle(); await open(h);
  h.units = fullUnits();
  await confirm();
  assert.deepEqual(h.writes, []);
  assert.equal(h.reads.length, 3);
  assert.equal(rows(h).length, 20);
  assert.ok(notifications().includes(allAdded));
});

test('単元の一括追加: 確認中に追加・改名された単元を残し、実際に入れた数を知らせる', async (t) => {
  const h = setup(t); await settle(); await open(h);
  h.units = [{ ...fullUnits()[0], name: '別のタブで変えた名前', order: 4 }];
  await confirm();
  assert.equal(h.writes[0].length, 19);
  assert.equal(h.writes[0][0].order, 5);
  assert.equal(h.units[0].name, '別のタブで変えた名前');
  assert.ok(notifications().includes('19 個の単元を入れました。'));
});

for (const method of ['createUnits', 'listUnits']) {
  test(`単元の一括追加: ${method} の失敗は一覧を残し、もう一度操作できる`, async (t) => {
    const h = setup(t, [{ id: 'keep', year: 2026, name: '残す単元', order: 4 }]);
    await settle(); await open(h);
    const before = rows(h);
    const original = h.repo[method];
    h.repo[method] = async () => { throw new Error('offline'); };
    await confirm();
    assert.ok(notifications().includes(failure));
    assert.deepEqual(rows(h), before);
    assert.deepEqual(h.writes, []);
    assert.equal(h.button.disabled, false);
    assert.equal(h.yearSelect.disabled, false);
    assert.equal(byClass(h.root, 'page-message')[0].textContent, '');
    h.repo[method] = original;
    await open(h); await confirm();
    assert.equal(h.writes.length, 1);
  });
}

test('単元の一括追加: 保存中はボタンと年度を無効にし、画面を離れない', async (t) => {
  const saving = deferred();
  const h = setup(t, [], { createUnits: () => saving.promise });
  await settle(); await open(h); await confirm();
  assert.equal(h.button.disabled, true);
  assert.equal(buttons(h.root, '単元を作る')[0].disabled, true);
  assert.equal(h.yearSelect.disabled, true);
  assert.match(byClass(h.root, 'page-message')[0].textContent, /保存しています…/);
  assert.equal(await h.leave(), false);
  assert.equal(window.fire('beforeunload').defaultPrevented, true);
  saving.resolve(); await settle();
  assert.equal(h.button.disabled, false);
});

test('単元の一括追加: 別の年度を選ぶと、その年度の ID と year で保存する', async (t) => {
  const h = setup(t, fullUnits()); await settle();
  h.yearSelect.value = '2025'; h.yearSelect.fire('change'); await settle();
  await open(h);
  assert.match(dialog().textContent, /2025 年度に/);
  await confirm();
  assert.deepEqual(h.writes, [fullUnits(2025)]);
  assert.deepEqual(h.units.filter((unit) => unit.year === 2026), fullUnits());
});

test('単元の一括追加: 書きかけの名前を残す選択では、追加の確認に進まない', async (t) => {
  const h = setup(t); await settle();
  buttons(h.root, '単元を作る')[0].click(); await settle();
  const input = all(h.root, (node) => node.tagName === 'input')[0];
  input.value = '書きかけ';
  await open(h);
  assert.match(dialog().textContent, /保存していない変更があります/);
  await confirm('この画面に残る');
  assert.equal(dialog(), undefined);
  assert.equal(input.isConnected, true);
  assert.deepEqual(h.writes, []);
  await open(h); await confirm('保存しないで進む');
  assert.match(dialog().textContent, /中1〜中3の単元をまとめて入れます/);
  assert.equal(input.isConnected, false);
  await confirm('やめる');
});

test('単元の一括追加: 確認中に画面を離れた場合は書きこまない', async (t) => {
  const h = setup(t); await settle(); await open(h);
  h.destroy(); await confirm();
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.reads, [2026]);
});

test('単元の一括追加: 20 個すべての名前が設定された文字数上限を満たす', () => {
  assert.equal(RIKA_UNITS.length, 20);
  for (const unit of RIKA_UNITS) {
    assert.equal(checkUnitName(rikaUnitLabel(unit.id), { max: CONFIG.unitNameMax }), null);
  }
});
