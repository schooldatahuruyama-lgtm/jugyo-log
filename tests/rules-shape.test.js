// 本番のデータベース規則（docs/setup/rules.json）の書きまちがいを見つける。
// 規則そのものの動きは Node では確かめられない（規則の確認画面で確かめる）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRepo, draftClassId } from '../js/repo.js';
import { createMemoryNet } from '../js/dev/memory-net.js';
import { removeCohort, purgeCohort } from '../js/graduate-flow.js';
import { cohorts } from '../js/graduate-logic.js';
import { NetError } from '../js/errors.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (p) => join(root, p);

const { rules } = JSON.parse(readFileSync(at('docs/setup/rules.json'), 'utf8'));
const check = JSON.parse(readFileSync(at('docs/setup/rules-check.json'), 'utf8')).rules.check;

// 規則の式を評価するための小さい代役。parent は書きこむ前の同じ木をたどる。
function snapshot(value, parent = null) {
  const node = {
    exists: () => value !== undefined && value !== null,
    val: () => value ?? null,
    isString: () => typeof value === 'string',
    isNumber: () => typeof value === 'number' && Number.isFinite(value),
    hasChildren: (keys) => value !== null && typeof value === 'object' && (keys ? keys.every((key) => Object.hasOwn(value, key)) : Object.keys(value).length > 0),
    hasChild: (key) => value?.[key] !== undefined && value?.[key] !== null,
    child: (key) => snapshot(value?.[key], node),
    parent: () => parent,
  };
  return node;
}

function evaluateInkRule(rule, field, newData, data, root = snapshot({})) {
  const expression = rule.replaceAll('$field.matches(/^a[1-6]$/)', '/^a[1-6]$/.test($field)');
  return new Function('$field', 'newData', 'data', 'root', '$classId', '$lessonId', `return (${expression});`)(
    field, newData, data, root, 'c1', 'l1');
}

function evaluatePageRule(rule, place, page, newData, data, root = snapshot({})) {
  const expression = rule.replaceAll('$place.matches(/^a[1-6]$/)', '/^a[1-6]$/.test($place)')
    .replaceAll('$page.matches(/^p([1-9]|[1-9][0-9]|[1-9][0-9][0-9])$/)', '/^p([1-9]|[1-9][0-9]|[1-9][0-9][0-9])$/.test($page)');
  return new Function('$place', '$page', 'newData', 'data', 'root', '$classId', '$lessonId', `return (${expression});`)(
    place, page, newData, data, root, 'c1', 'l1');
}

test('PDF の規則: PDF・on・正しいページ名が必要。写真の規則と子の値・権限は同じ', () => {
  const sid = rules.records.$classId.$lessonId.$sid;
  const rule = sid.inkPages.$place.$page;
  for (const kind of ['inkPages', 'inkPagesCleared']) {
    assert.equal(sid[kind]['.validate'], 'newData.hasChildren()');
    assert.equal(sid[kind].$place['.validate'], 'newData.hasChildren()');
    assert.deepEqual(rulesIn(sid[kind]).filter(([, k]) => ['.read', '.write'].includes(k)), []);
  }
  assert.deepEqual(Object.keys(rule).sort(), ['.validate', '$other', 'on', 'fileId', 'bytes', 'strokes', 'updatedAt'].sort());
  for (const key of ['on', 'fileId', 'bytes', 'strokes', 'updatedAt', '$other']) assert.deepEqual(rule[key], sid.ink.$field[key]);
  const index = { fileId: 'page-ink', bytes: 42, strokes: 1, updatedAt: 20 };
  for (const place of ['a1', 'a6', 'Abc123Def456', 'a7', 'memo']) {
    for (const page of ['p1', 'p999', 'p0', 'p-1', 'p1.5', 'p1000', 'p01', '1', 'px']) {
      for (const pdf of [null, { type: 'pdf', fileId: 'pdf' }, { type: 'image', fileId: 'pdf' }, { type: 'pdf', fileId: 'other' }]) {
        for (const on of ['pdf', undefined, '', 1]) {
          const root = snapshot({ lessons: { c1: { l1: { materials: { Abc123Def456: pdf } } } } });
          const record = { attachments: { a1: pdf, a6: pdf }, inkPages: { [place]: { [page]: { ...index, ...(on === undefined ? {} : { on }) } } } };
          const next = snapshot(record).child('inkPages').child(place).child(page);
          const before = snapshot({}).child('inkPages').child(place).child(page);
          assert.equal(evaluatePageRule(rule['.validate'], place, page, next, before, root),
            ['a1', 'a6', 'Abc123Def456'].includes(place) && ['p1', 'p999'].includes(page) && pdf?.type === 'pdf' && pdf.fileId === on);
        }
      }
    }
  }
  const before = snapshot({ attachments: { a1: { type: 'pdf', fileId: 'pdf' } } }).child('inkPages').child('a1').child('p1');
  const next = snapshot({ inkPages: { a1: { p1: { ...index, on: 'pdf' } } } }).child('inkPages').child('a1').child('p1');
  assert.equal(evaluatePageRule(rule['.validate'], 'a1', 'p1', next, before), false);
});

test('PDF の規則: 同じページの目録・削除時刻の両方より新しい値だけが通る', () => {
  const sid = rules.records.$classId.$lessonId.$sid;
  const pdf = { type: 'pdf', fileId: 'pdf' };
  const root = snapshot({ lessons: { c1: { l1: { materials: { Abc123Def456: pdf } } } } });
  for (const place of ['a1', 'Abc123Def456']) {
    for (const [inkTime, clearedTime] of [[undefined, undefined], [20, undefined], [undefined, 20], [20, 30], [30, 20]]) {
      const record = { attachments: { a1: pdf }, inkPages: { [place]: { p2: { updatedAt: 1000 },
        ...(inkTime === undefined ? {} : { p1: { updatedAt: inkTime } }) } },
      inkPagesCleared: { [place]: { p2: 1000, ...(clearedTime === undefined ? {} : { p1: clearedTime }) } } };
      for (const time of [19, 20, 29, 30, 31]) {
        for (const kind of ['inkPages', 'inkPagesCleared']) {
          const value = kind === 'inkPages' ? { fileId: 'ink', bytes: 42, strokes: 1, updatedAt: time, on: 'pdf' } : time;
          const next = snapshot({ ...record, [kind]: { [place]: { p1: value } } }).child(kind).child(place).child('p1');
          assert.equal(evaluatePageRule(sid[kind].$place.$page['.validate'], place, 'p1', next,
            snapshot(record).child(kind).child(place).child('p1'), root),
          (inkTime === undefined || time > inkTime) && (clearedTime === undefined || time > clearedTime));
        }
      }
    }
  }
  for (const place of ['a1', 'a6', 'Abc123Def456', 'a7', 'memo', 'Missing00001']) {
    for (const page of ['p1', 'p999', 'p0', 'p01', 'p1000', '1']) {
      for (const time of [30, '30', Infinity, null]) {
        assert.equal(evaluatePageRule(sid.inkPagesCleared.$place.$page['.validate'], place, page, snapshot(time),
          snapshot({}).child('inkPagesCleared').child(place).child(page), root),
        ['a1', 'a6', 'Abc123Def456'].includes(place) && ['p1', 'p999'].includes(page) && time === 30);
      }
    }
  }
});

test('写真の手書き規則: 写真・on・所属する授業の資料を確かめ、同時削除後の写真では保存できない', () => {
  const sid = rules.records.$classId.$lessonId.$sid;
  const index = { fileId: 'ink-file', bytes: 42, strokes: 1, updatedAt: 20 };
  const fieldRule = sid.ink.$field;
  assert.equal(fieldRule.on['.validate'], 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 200');
  for (const on of ['', 'x'.repeat(201), 1, null]) {
    assert.equal(evaluateInkRule(fieldRule.on['.validate'], 'a1', snapshot(on), snapshot(null)), false);
  }
  for (const on of ['x', 'x'.repeat(200)]) {
    assert.equal(evaluateInkRule(fieldRule.on['.validate'], 'a1', snapshot(on), snapshot(null)), true);
  }
  for (const field of ['a1', 'Abc123Def456']) {
    for (const photo of [null, { type: 'image', fileId: 'photo' }, { type: 'pdf', fileId: 'photo' }, { type: 'image', fileId: 'other' }]) {
      for (const on of ['photo', undefined, '']) {
        const root = snapshot({ lessons: { c1: { l1: { materials: { Abc123Def456: photo } } } } });
        const record = { attachments: { a1: photo }, ink: { [field]: { ...index, ...(on !== undefined ? { on } : {}) } } };
        const next = snapshot(record).child('ink').child(field);
        const before = snapshot({}).child('ink').child(field);
        assert.equal(evaluateInkRule(fieldRule['.validate'], field, next, before, root),
          photo?.type === 'image' && photo.fileId === on);
      }
    }
  }
  for (const field of ['memo', 'learned', 'question', 'other', 'a2', 'Missing00001']) {
    const next = snapshot({ ink: { [field]: { ...index, on: 'photo' } } }).child('ink').child(field);
    assert.equal(evaluateInkRule(fieldRule['.validate'], field, next, snapshot({}).child('ink').child(field)), false);
  }
  const before = snapshot({ attachments: { a1: { type: 'image', fileId: 'photo' } } }).child('ink').child('a1');
  const next = snapshot({ ink: { a1: { ...index, on: 'photo' } } }).child('ink').child('a1');
  assert.equal(evaluateInkRule(fieldRule['.validate'], 'a1', next, before), false);
});

test('写真の手書き規則: 目録・削除時刻の両方より新しい値だけ通り、資料の削除時刻は実在する資料だけ', () => {
  const sid = rules.records.$classId.$lessonId.$sid;
  const root = snapshot({ lessons: { c1: { l1: { materials: { Abc123Def456: { type: 'image', fileId: 'photo' } } } } } });
  for (const field of ['a1', 'Abc123Def456']) {
    for (const [inkTime, clearedTime] of [[20, 30], [30, 20], [undefined, undefined]]) {
      const record = { ink: inkTime === undefined ? {} : { [field]: { updatedAt: inkTime } },
        inkCleared: clearedTime === undefined ? {} : { [field]: clearedTime },
        attachments: { a1: { type: 'image', fileId: 'photo' } } };
      for (const time of [19, 20, 29, 30, 31]) {
        for (const kind of ['ink', 'inkCleared']) {
          const value = kind === 'ink' ? { fileId: 'ink', bytes: 42, strokes: 1, updatedAt: time, on: 'photo' } : time;
          const next = snapshot({ ...record, [kind]: { [field]: value } }).child(kind).child(field);
          assert.equal(evaluateInkRule(sid[kind].$field['.validate'], field, next, snapshot(record).child(kind).child(field), root),
            (inkTime === undefined || time > inkTime) && (clearedTime === undefined || time > clearedTime));
        }
      }
    }
  }
  for (const field of ['a1', 'a6', 'Abc123Def456', 'a7', 'Missing00001']) {
    assert.equal(evaluateInkRule(sid.inkCleared.$field['.validate'], field, snapshot(40),
      snapshot({}).child('inkCleared').child(field), root), ['a1', 'a6', 'Abc123Def456'].includes(field));
  }
});

// 木をたどり、規則の式（キーが '.' で始まるもの）を [場所, キー, 値] で集める
function rulesIn(node, path = []) {
  const out = [];
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('.')) out.push([path.join('/'), k, v]);
    else if (v !== null && typeof v === 'object') out.push(...rulesIn(v, [...path, k]));
  }
  return out;
}

test('ルートでは、だれも読めず、だれも書けない', () => {
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
});

test('最上位の場所が決まりどおり', () => {
  const keys = Object.keys(rules).filter((k) => !k.startsWith('.')).sort();
  assert.deepEqual(keys, [
    'check', 'teacherList', 'gen', 'accounts', 'students', 'counters', 'initialPw', 'aiSummaries',
    'classes', 'members', 'memberOf', 'units', 'lessons', 'thumbs', 'records', 'recThumbs', 'inkThumbs', 'marks', 'terms', 'replies', 'replyMarks', 'rika', 'analytics', 'removed',
  ].sort());
});

test('check は段階 0 の規則と同じ', () => {
  assert.deepEqual(rules.check, check);
});

test('analytics・解決メモ・実験の追加箇所以外の規則は追加前と文字単位で同じ', () => {
  const text = readFileSync(at('docs/setup/rules.json'), 'utf8');
  const start = text.indexOf('    "analytics": {');
  const end = text.indexOf('\n    "removed": {', start) + 1;
  assert.ok(start >= 0 && end > start);
  const before = (text.slice(0, start) + text.slice(end)).replace(/\r\n/g, '\n')
    .replace(/^            "experiment": \{\n(?:              .*\n)+            \},\n/m, '')
    .replaceAll(" || $field === 'prediction' || $field === 'result' || $field === 'claim' || $field === 'evidence' || $field === 'reasoning' || $field === 'discussion'", '')
    .replace(/^            "resolution": \{\n(?:              .*\n){4}            \},\n/m, '');
  assert.equal(createHash('sha256').update(before).digest('hex'),
    '2fa5f6770292a68962929dca279322acf5300417a70caf36410a3f9b9674c1cf');
});

test('analytics は先生だけが読み書き・削除でき、下の階層に権限を足さない', () => {
  const permissions = rulesIn(rules.analytics).filter(([, k]) => ['.read', '.write'].includes(k));
  assert.deepEqual(permissions.map(([path, key]) => [path, key]), [['', '.read'], ['', '.write']]);
  const root = snapshot({ teacherList: { teacher: true, invalid: 'true' }, accounts: { student: 's00-001' } });
  for (const path of ['map', 'ai', 'manual']) {
    assert.ok(rules.analytics[path]);
    for (const uid of ['teacher', 'student', 'unknown', 'invalid', null]) {
      for (const operation of ['read', 'write', 'delete']) {
        const expression = rules.analytics[operation === 'read' ? '.read' : '.write'];
        const allowed = new Function('auth', 'root', 'newData', `return (${expression});`)(
          uid === null ? null : { uid }, root, snapshot(operation === 'delete' ? null : {}));
        assert.equal(allowed, uid === 'teacher', `${path}: ${uid}: ${operation}`);
      }
    }
  }
});

// Firebase の matches を JavaScript の正規表現に読み替え、子の検証もたどる。
function validAnalytics(value, node = rules.analytics, bindings = {}) {
  if (value === null) return true; // 削除時は .validate を評価しない。
  if (node['.validate'] !== undefined) {
    const expression = String(node['.validate']).replace(
      /(\$\w+|newData\.val\(\))\.matches\((\/(?:\\.|[^/])+\/)\)/g, '$2.test($1)');
    if (!new Function('newData', ...Object.keys(bindings), `return (${expression});`)(snapshot(value), ...Object.values(bindings))) return false;
  }
  if (typeof value !== 'object') return true;
  return Object.entries(value).every(([key, child]) => {
    if (node[key]) return validAnalytics(child, node[key], bindings);
    const wildcard = Object.keys(node).find((k) => k.startsWith('$') && k !== '$other');
    return wildcard ? validAnalytics(child, node[wildcard], { ...bindings, [wildcard]: key })
      : node.$other ? validAnalytics(child, node.$other, bindings) : true;
  });
}

test('analytics の案は必須項目・型・文字数・余分な欄を検証する', () => {
  const valid = { createdAt: 1, model: 'probe', result: '{}' };
  for (const kind of ['class', 'student']) {
    const accepts = (value, id = 'probe', unit = 'probe') => validAnalytics({ ai: { [kind]: { [id]: { [unit]: value } } } });
    assert.equal(accepts(valid), true);
    assert.equal(accepts(null), true);
    assert.equal(accepts({ ...valid, model: 'a'.repeat(100), result: 'あ'.repeat(60000) }, 'a'.repeat(100), 'a'.repeat(100)), true);
    for (const key of Object.keys(valid)) {
      const value = { ...valid }; delete value[key];
      assert.equal(accepts(value), false);
    }
    for (const value of [1, 'x', { ...valid, createdAt: '1' }, { ...valid, model: 1 }, { ...valid, result: 1 },
      { ...valid, model: 'a'.repeat(101) }, { ...valid, result: 'あ'.repeat(60001) }, { ...valid, extra: true }]) assert.equal(accepts(value), false);
    assert.equal(accepts(valid, 'a'.repeat(101)), false);
    assert.equal(accepts(valid, 'probe', 'a'.repeat(101)), false);
    for (const state of ['adopted', 'rejected']) assert.equal(accepts({ ...valid, review: { 'idea-1': { state, note: 'あ'.repeat(200) } } }), true);
    for (const review of [{ 'idea-1': { state: 'x' } }, { 'idea-1': { note: 'x' } }, { 'Idea-1': { state: 'adopted' } },
      { 'idea-100': { state: 'adopted' } }, { 'idea-1': { state: 'adopted', note: 'あ'.repeat(201) } },
      { 'idea-1': { state: 'adopted', extra: true } }]) assert.equal(accepts({ ...valid, review }), false);
  }
});

test('analytics のマップ・質問の鍵と値を検証し、知らない場所は拒む', () => {
  const link = { from: 'probe/a', to: 'probe/b', kind: 'prereq' };
  const links = (value, id = 'c-probe') => validAnalytics({ map: { links: { [id]: value } } });
  for (const kind of ['prereq', 'related', 'advanced']) assert.equal(links({ ...link, kind, by: 'probe', updatedAt: 1 }), true);
  for (const id of ['probe', 'c-Probe', 'c-', 'c-' + 'a'.repeat(61)]) assert.equal(links(link, id), false);
  for (const value of [{ ...link, kind: 'x' }, { ...link, from: 'probe' }, { ...link, to: 'a/' + 'b'.repeat(61) },
    { ...link, from: 'a'.repeat(41) + '/b' }, { ...link, by: 1 }, { ...link, updatedAt: '1' },
    { ...link, extra: true }, { from: 'probe/a', to: 'probe/b' }]) assert.equal(links(value), false);
  assert.equal(validAnalytics({ map: { removed: { 'b-probe~a': true }, unitOf: { probe: 'light' } } }), true);
  for (const map of [{ removed: { 'c-probe': true } }, { removed: { 'b-probe': false } },
    { unitOf: { probe: 'Light' } }, { unitOf: { ['a'.repeat(101)]: 'light' } }, { extra: true }]) assert.equal(validAnalytics({ map }), false);
  const question = { at: 1, question: 'あ'.repeat(500), answer: 'あ'.repeat(60000) };
  const chat = (value, id = 'q-probe') => validAnalytics({ ai: { chat: { probe: { probe: { [id]: value } } } } });
  assert.equal(chat(question), true);
  for (const id of ['q-', 'q-Probe', 'q-' + 'a'.repeat(41)]) assert.equal(chat(question, id), false);
  for (const value of [{ ...question, at: '1' }, { ...question, question: 'あ'.repeat(501) },
    { ...question, answer: 'あ'.repeat(60001) }, { ...question, extra: true }, { at: 1, question: 'x' }]) assert.equal(chat(value), false);
  assert.equal(validAnalytics({ manual: { probe: true } }), true);
  assert.equal(validAnalytics({ ai: { extra: true } }), false);
  assert.equal(validAnalytics({ extra: true }), false);
});

// Firebase そのものではなく、式と値の組み合わせをローカルの代役で確かめる。
function evaluateRikaRule(rule, { auth = null, uid = 'student', value = null, before = null, chunk = 'probe_01' } = {}) {
  const root = snapshot({ teacherList: { teacher: true }, accounts: { student: 's00-001', other: 's00-002', invalid: 1 } });
  const expression = String(rule).replace('$chunk.matches(/^[A-Za-z0-9_-]{8,40}$/)', '/^[A-Za-z0-9_-]{8,40}$/.test($chunk)');
  return new Function('auth', 'root', '$uid', 'newData', 'data', '$chunk', `return (${expression});`)(
    auth, root, uid, snapshot(value), snapshot(before), chunk);
}

test('理科のクラスの単元は先生と所属生徒だけが読み、先生だけが正しい値を書ける', () => {
  const rule = rules.rika.classUnit;
  const root = snapshot({ teacherList: { teacher: true }, accounts: { student: 's00-001', other: 's00-002' },
    memberOf: { 's00-001': { c1: true }, 's00-002': { c2: true } }, classes: { c1: { year: 2026 }, c2: { year: 2026 } } });
  const evaluate = (expression, uid, classId, value) => new Function('auth', 'root', '$classId', 'newData',
    `return (${String(expression).replace('newData.val().matches(/^[a-z0-9-]{1,40}$/)', '/^[a-z0-9-]{1,40}$/.test(newData.val())')});`)(
    uid === null ? null : { uid }, root, classId, snapshot(value));
  assert.equal(rule['.write'], undefined);
  assert.deepEqual(Object.keys(rule.$classId).sort(), ['.read', '.validate', '.write']);
  for (const uid of ['teacher', 'student', 'other', 'unknown', null]) {
    assert.equal(evaluate(rule['.read'], uid), uid === 'teacher');
    for (const classId of ['c1', 'c2', 'missing']) {
      assert.equal(evaluate(rule.$classId['.read'], uid, classId),
        uid === 'teacher' || uid === 'student' && classId === 'c1' || uid === 'other' && classId === 'c2');
      for (const value of [null, 'light', 'unknown-unit', 'a'.repeat(40), 'a'.repeat(41), '', 1, {}, 'Light', 'a_b']) {
        const write = evaluate(rule.$classId['.write'], uid, classId, value);
        assert.equal(write, uid === 'teacher' && (value === null || classId !== 'missing'));
        const valid = value === null || evaluate(rule.$classId['.validate'], uid, classId, value);
        assert.equal(valid, value === null || ['light', 'unknown-unit', 'a'.repeat(40)].includes(value));
        assert.equal(write && valid, uid === 'teacher' && (value === null
          || classId !== 'missing' && ['light', 'unknown-unit', 'a'.repeat(40)].includes(value)));
      }
    }
  }
});

test('理科クエストは本人と先生だけが読め、全体を読めるのは先生だけ', () => {
  assert.deepEqual(Object.keys(rules.rika).sort(), ['classUnit', 'log', 'state']);
  for (const kind of ['state', 'log']) {
    const rule = rules.rika[kind];
    assert.equal(rule['.write'], undefined);
    assert.deepEqual(rulesIn(rule).filter(([, k]) => k === '.read').map(([p]) => p), ['', '$uid']);
    for (const uid of [null, 'teacher', 'student', 'other', 'unknown']) {
      const auth = uid === null ? null : { uid };
      const whole = evaluateRikaRule(rule['.read'], { auth });
      const own = evaluateRikaRule(rule.$uid['.read'], { auth });
      assert.equal(whole, uid === 'teacher');
      assert.equal(whole || own, uid === 'teacher' || uid === 'student');
    }
  }
});

test('理科クエストの state は登録済みの本人が書け、先生はほかの人の削除だけできる', () => {
  const rule = rules.rika.state.$uid;
  assert.deepEqual(rulesIn(rules.rika.state).filter(([, k]) => k === '.write').map(([p]) => p), ['$uid']);
  for (const uid of [null, 'student', 'teacher', 'other', 'unknown', 'invalid']) {
    const auth = uid === null ? null : { uid };
    for (const value of [null, { v: 1, updatedAt: 1, json: '{}' }]) {
      assert.equal(evaluateRikaRule(rule['.write'], { auth, value }),
        uid === 'student' || uid === 'teacher' && value === null);
      if (auth) assert.equal(evaluateRikaRule(rule['.write'], { auth, uid, value }), ['student', 'teacher', 'other'].includes(uid));
    }
  }
});

test('理科クエストの state は必須項目・型・文字数を検証し、知らない項目は拒む', () => {
  const rule = rules.rika.state.$uid;
  assert.deepEqual(Object.keys(rule).filter((key) => !key.startsWith('.')).sort(), ['$other', 'base', 'json', 'updatedAt', 'v']);
  assert.equal(rule['.validate'], "newData.hasChildren(['v', 'updatedAt', 'json']) && (!data.exists() || (newData.child('base').val() === data.child('updatedAt').val() && newData.child('updatedAt').val() > data.child('updatedAt').val()))");
  assert.equal(rule.base['.validate'], 'newData.isNumber()');
  const valid = { v: 1, updatedAt: 1, json: '{}' };
  const accepts = (value) => evaluateRikaRule(rule['.validate'], { value })
    && Object.entries(value).every(([key, v]) => evaluateRikaRule((rule[key] || rule.$other)['.validate'], { value: v }));
  for (const json of ['{}', 'あ'.repeat(500000)]) assert.equal(accepts({ ...valid, json }), true);
  assert.equal(accepts({ ...valid, base: 0 }), true);
  for (const key of ['v', 'updatedAt', 'json']) {
    const value = { ...valid };
    delete value[key];
    assert.equal(accepts(value), false);
  }
  for (const value of [{ ...valid, v: 2 }, { ...valid, v: '1' }, { ...valid, updatedAt: '1' },
    { ...valid, json: 1 }, { ...valid, json: '' }, { ...valid, json: 'a' }, { ...valid, json: 'あ'.repeat(500001) },
    { ...valid, extra: true }, { ...valid, base: '1' }, { ...valid, base: true }, { ...valid, base: false }]) assert.equal(accepts(value), false);
});

test('理科クエストの state の更新は現在の時刻と同じ base と、より大きい時刻が必要', () => {
  const rule = rules.rika.state.$uid;
  for (const before of [{ v: 1, updatedAt: 1000, json: '{}' }, { v: 1, updatedAt: 1000, json: '{}', base: 999 }]) {
    for (const base of [undefined, 999, 1000, 1001, '1000', true, false]) {
      for (const updatedAt of [999, 1000, 1001]) {
        const value = { v: 1, updatedAt, json: '{}', ...(base === undefined ? {} : { base }) };
        const accepts = evaluateRikaRule(rule['.validate'], { value, before })
          && Object.entries(value).every(([key, v]) => evaluateRikaRule(rule[key]['.validate'], { value: v }));
        assert.equal(accepts, base === 1000 && updatedAt > 1000);
      }
    }
    // 削除時は .validate が実行されず、本人・先生の .write で許可される。
    for (const uid of ['student', 'teacher']) {
      assert.equal(evaluateRikaRule(rule['.write'], { auth: { uid }, value: null, before }), true);
    }
  }
});

test('理科クエストの log は新規のかたまりだけ書け、同じ内容の上書きと生徒の削除を拒む', () => {
  const rule = rules.rika.log.$uid;
  assert.deepEqual(rulesIn(rules.rika.log).filter(([, k]) => k === '.write').map(([p]) => p), ['$uid', '$uid/$chunk']);
  for (const uid of [null, 'teacher', 'student', 'other', 'unknown', 'invalid']) {
    const auth = uid === null ? null : { uid };
    for (const value of [null, { probe_01: '[]' }]) {
      assert.equal(evaluateRikaRule(rule['.write'], { auth, value }), uid === 'teacher' && value === null);
    }
    for (const before of [null, '[]']) {
      assert.equal(evaluateRikaRule(rule.$chunk['.write'], { auth, value: '[]', before }), uid === 'student' && before === null);
      if (auth) assert.equal(evaluateRikaRule(rule.$chunk['.write'], { auth, uid, value: '[]', before }),
        ['teacher', 'student', 'other'].includes(uid) && before === null);
    }
    assert.equal(evaluateRikaRule(rule.$chunk['.write'], { auth, value: null, before: '[]' }), false);
  }
});

test('理科クエストの log は 8〜40 文字の id と 2〜200000 文字の文字列だけ通す', () => {
  const rule = rules.rika.log.$uid.$chunk;
  for (const chunk of ['aB0_-123', 'a'.repeat(40)]) {
    for (const value of ['[]', 'あ'.repeat(200000)]) assert.equal(evaluateRikaRule(rule['.validate'], { chunk, value }), true);
  }
  for (const chunk of ['a.b', '1234567', 'a'.repeat(41), '1234567.', '1234567/', '1234567あ']) {
    assert.equal(evaluateRikaRule(rule['.validate'], { chunk, value: '[]' }), false);
  }
  for (const value of [1, {}, [], '', 'a', 'あ'.repeat(200001)]) {
    assert.equal(evaluateRikaRule(rule['.validate'], { value }), false);
  }
});

test('AI のまとめは先生だけが読み書きでき、版・時刻・600 文字以内の概要が必要', () => {
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
  const cls = rules.aiSummaries.$classId;
  const teacher = rules.replies.$classId['.read'];
  assert.deepEqual(rulesIn(rules.aiSummaries).filter(([, k]) => ['.read', '.write'].includes(k)), [
    ['$classId', '.read', teacher], ['$classId', '.write', teacher],
  ]);
  const root = snapshot({ teacherList: { teacher: true }, accounts: { student: 's00-001' }, memberOf: { 's00-001': { c1: true } } });
  for (const permission of ['.read', '.write']) {
    const allows = new Function('auth', 'root', `return (${cls[permission]});`);
    assert.equal(allows({ uid: 'teacher' }, root), true);
    assert.equal(allows({ uid: 'student' }, root), false);
    assert.equal(allows(null, root), false);
  }
  const accepts = new Function('newData', `return (${cls.$lessonId['.validate']});`);
  const valid = { v: 1, createdAt: 1, overview: 'あ'.repeat(600) };
  assert.equal(accepts(snapshot(valid)), true);
  for (const value of [{ v: 1, createdAt: 1 }, { ...valid, v: 2 }, { ...valid, createdAt: '1' },
    { ...valid, overview: 3 }, { ...valid, overview: 'あ'.repeat(601) }]) assert.equal(accepts(snapshot(value)), false);
});

test('返事の規則: 先生だけが書き、先生はクラス全体、本人は自分の返事と目印だけ読める', () => {
  const cls = rules.replies.$classId;
  const sid = cls.$lessonId.$sid;
  const mark = rules.replyMarks.$sid;
  const teacher = rules.records.$classId['.read'];
  assert.deepEqual(rulesIn(rules.replies).filter(([, k]) => k === '.write'), [['$classId', '.write', teacher]]);
  assert.deepEqual(rulesIn(rules.replies).filter(([, k]) => k === '.read'), [
    ['$classId', '.read', teacher], ['$classId/$lessonId/$sid', '.read', rules.records.$classId.$lessonId.$sid['.read']],
  ]);
  assert.deepEqual(rulesIn(rules.replyMarks).filter(([, k]) => k === '.write'), [['$sid', '.write', teacher]]);
  assert.deepEqual(rulesIn(rules.replyMarks).filter(([, k]) => k === '.read'), [['$sid', '.read', rules.marks.$sid['.read']]]);
  const root = snapshot({ teacherList: { teacher: true }, accounts: { own: 's00-001', other: 's00-002' } });
  const evaluate = (rule, auth) => new Function('root', 'auth', '$sid', `return (${rule});`)(root, auth, 's00-001');
  for (const uid of [null, 'teacher', 'own', 'other', 'unknown']) {
    const auth = uid === null ? null : { uid };
    assert.equal(evaluate(cls['.write'], auth), uid === 'teacher');
    assert.equal(evaluate(mark['.write'], auth), uid === 'teacher');
    assert.equal(evaluate(cls['.read'], auth), uid === 'teacher');
    assert.equal(evaluate(sid['.read'], auth), uid === 'own');
    assert.equal(evaluate(mark['.read'], auth), uid === 'teacher' || uid === 'own');
  }
});

test('返事の規則: 文は 1〜400 文字、印は true、時刻は数。文か印が必要で余分な項目は拒否', () => {
  const reply = rules.replies.$classId.$lessonId.$sid;
  const evaluate = (rule, value) => new Function('newData', `return (${rule});`)(snapshot(value));
  assert.deepEqual(Object.keys(reply).sort(), ['.read', '.validate', 'text', 'seen', 'updatedAt', '$other'].sort());
  assert.equal(reply.$other['.validate'], false);
  for (const value of [{ text: '文', updatedAt: 0 }, { seen: true, updatedAt: 10 }, { text: '文', seen: true, updatedAt: 20 }]) {
    assert.equal(evaluate(reply['.validate'], value), true);
    for (const [key, child] of Object.entries(value)) assert.equal(evaluate(reply[key]['.validate'], child), true);
  }
  for (const value of [null, 1, '文', {}, { updatedAt: 10 }, { text: '文' }, { seen: true }]) {
    assert.equal(evaluate(reply['.validate'], value), false);
  }
  for (const text of ['あ', 'あ'.repeat(400), '😀'.repeat(200)]) assert.equal(evaluate(reply.text['.validate'], text), true);
  for (const text of ['', 'あ'.repeat(401), null, 1, true, [], {}]) assert.equal(evaluate(reply.text['.validate'], text), false);
  for (const seen of [false, 'true', 1, null, [], {}]) assert.equal(evaluate(reply.seen['.validate'], seen), false);
  const mark = rules.replyMarks.$sid.$classId.$lessonId;
  assert.equal(mark['.validate'], 'newData.isNumber()');
  for (const value of [0, 10, -1, 0.5]) {
    assert.equal(evaluate(reply.updatedAt['.validate'], value), true);
    assert.equal(evaluate(mark['.validate'], value), true);
  }
  for (const value of ['10', null, true, NaN, Infinity, [], {}]) {
    assert.equal(evaluate(reply.updatedAt['.validate'], value), false);
    assert.equal(evaluate(mark['.validate'], value), false);
  }
});

test('スタンプの更新と取り消しは規則が許す形になり、時刻だけの書きこみは拒否される', async () => {
  const reply = rules.replies.$classId.$lessonId.$sid;
  const evaluate = (rule, value) => new Function('newData', `return (${rule});`)(snapshot(value));
  const mem = createMemoryNet({ onChange: (root) => {
    for (const value of Object.values(root?.replies?.c1?.l1 ?? {})) {
      assert.equal(evaluate(reply['.validate'], value), true, '返事の規則の式が拒否');
      for (const [key, child] of Object.entries(value)) assert.equal(evaluate(reply[key]['.validate'], child), true);
    }
  } });
  const repo = createRepo(mem);
  await repo.stampReplies('c1', 'l1', ['s26-001'], 10);
  assert.deepEqual(await mem.get('replies/c1/l1/s26-001'), { seen: true, updatedAt: 10 });
  await repo.stampReplies('c1', 'l1', ['s26-001'], 20);
  assert.deepEqual(await mem.get('replies/c1/l1/s26-001'), { seen: true, updatedAt: 20 });
  await repo.unstampReply('c1', 'l1', 's26-001', 25);
  assert.equal(await mem.get('replies/c1/l1/s26-001'), null);
  assert.deepEqual(await repo.getReplyMarks('s26-001', 'c1'), {});
  await repo.setReply('c1', 'l1', 's26-001', { text: '残す文', seen: true }, 30);
  await repo.unstampReply('c1', 'l1', 's26-001', 40);
  assert.deepEqual(await mem.get('replies/c1/l1/s26-001'), { text: '残す文', updatedAt: 40 });
  // 返事が無く、目印だけ残っている場合も取り消せる。
  await mem.remove('replies/c1/l1/s26-001');
  assert.deepEqual(await repo.getReplyMarks('s26-001', 'c1'), { l1: 40 });
  await repo.unstampReply('c1', 'l1', 's26-001', 50);
  assert.equal(await mem.get('replies/c1/l1/s26-001'), null);
  assert.deepEqual(await repo.getReplyMarks('s26-001', 'c1'), {});
  assert.equal(evaluate(reply['.validate'], { updatedAt: 60 }), false);
});

test('terms は先生と本人が読み、所属する本人だけが実在する授業に 8 個・20 文字まで書ける', () => {
  assert.ok(rules.terms);
  const sid = rules.terms.$sid;
  const cls = sid.$classId;
  assert.deepEqual(rulesIn(rules.terms).filter(([, k]) => k === '.read'), [
    ['$sid', '.read', rules.marks.$sid['.read']],
  ]);
  assert.deepEqual(rulesIn(rules.terms).filter(([, k]) => k === '.write'), [
    ['$sid/$classId', '.write', rules.marks.$sid.$classId['.write']],
    ['$sid', '.write', rules.marks.$sid['.write']],
  ]);
  for (const name of ['teacherList', 'accounts']) assert.ok(sid['.read'].includes(name));
  for (const name of ['accounts', 'memberOf']) assert.ok(cls['.write'].includes(name));
  assert.equal(cls['.write'].includes('teacherList'), false);
  assert.equal(cls['.validate'], 'newData.hasChildren()');
  assert.equal(cls.$lessonId['.validate'], "newData.hasChildren() && root.child('lessons').child($classId).child($lessonId).exists()");
  assert.equal(cls.$lessonId.$tid['.validate'], '$tid.matches(/^t[1-8]$/) && newData.isString() && newData.val().length >= 1 && newData.val().length <= 20');
});

test('teacherList のどこにも .write がない（コンソールでだけ書く）', () => {
  assert.deepEqual(rulesIn(rules.teacherList).filter(([, k]) => k === '.write'), []);
});

test('だれでも読めるのは check/ping と gen/$sid だけ', () => {
  const open = rulesIn(rules).filter(([, k, v]) => k === '.read' && v === true).map(([p]) => p).sort();
  assert.deepEqual(open, ['check/ping', 'gen/$sid']);
});

test('lessons の全体は先生だけが読め、組ごとの読み取りの規則はそのまま', () => {
  const teacher = "auth != null && root.child('teacherList').child(auth.uid).val() === true";
  assert.equal(rules.lessons['.read'], teacher);
  assert.equal(rules.lessons.$classId['.read'], "auth != null && (root.child('teacherList').child(auth.uid).val() === true || root.child('memberOf').child(root.child('accounts').child(auth.uid).val()).child($classId).val() === true)");
  assert.equal(rules.lessons['.write'], undefined);
  assert.equal(rules.thumbs['.read'], undefined);
});

test('lessons は組全体への書きこみを許さず、記録がある授業はまるごと消せない', () => {
  assert.equal(rules.lessons.$classId['.write'], undefined);
  const write = rules.lessons.$classId.$lessonId['.write'];
  assert.equal(typeof write, 'string');
  assert.ok(write.includes('teacherList'));
  assert.ok(write.includes('newData.exists()'));
  assert.ok(write.includes("root.child('records').child($classId).child($lessonId).exists()"));
  assert.equal(write, "auth != null && root.child('teacherList').child(auth.uid).val() === true && (newData.exists() || !root.child('records').child($classId).child($lessonId).exists())");
});

test('auth.uid を使う式は、すべて auth != null を含む', () => {
  for (const [p, k, v] of rulesIn(rules)) {
    if (typeof v === 'string' && v.includes('auth.uid')) {
      assert.ok(v.includes('auth != null'), `${p} の ${k} に auth != null がありません`);
    }
  }
});

test('式はすべて true・false か文字', () => {
  for (const [p, k, v] of rulesIn(rules)) {
    assert.ok(typeof v === 'boolean' || typeof v === 'string', `${p} の ${k} の値が不正です`);
  }
});

test('先生は消してある生徒のデータだけ削除でき、書きかえはできない', () => {
  const nodes = [rules.records.$classId.$lessonId.$sid, rules.recThumbs.$classId.$lessonId.$sid,
    rules.inkThumbs.$classId.$lessonId.$field.$sid, rules.terms.$sid, rules.marks.$sid];
  for (const node of nodes) for (const removed of [false, true]) for (const deleting of [false, true]) {
    const data = snapshot({ teacherList: { testTeacher: true }, removed: removed ? { 's26-001': { removedAt: 0 } } : {} });
    const evaluate = new Function('auth', 'root', 'newData', '$sid', '$classId', '$lessonId', '$field', `return (${node['.write']});`);
    assert.equal(evaluate({ uid: 'testTeacher' }, data, snapshot(deleting ? null : {}), 's26-001', 'c1', 'l1', 'learned'), removed && deleting);
    assert.equal(evaluate(null, data, snapshot(null), 's26-001', 'c1', 'l1', 'learned'), false);
  }
});

test('removed は先生だけが読み書きし、removedAt は数、uid は文字、ほかの項目は不可', () => {
  const node = rules.removed;
  for (const key of ['.read', '.write']) {
    const evaluate = new Function('auth', 'root', `return (${node[key]});`);
    const data = snapshot({ teacherList: { teacher: true } });
    assert.equal(evaluate({ uid: 'teacher' }, data), true);
    assert.equal(evaluate({ uid: 'student' }, data), false);
    assert.equal(evaluate(null, data), false);
  }
  const valid = (newData, data) => new Function('newData', 'data', 'root', '$sid', `return (${node.$sid['.validate']});`)(
    newData, data, snapshot({}), 's26-001');
  assert.equal(valid(snapshot({ removedAt: 0 }), snapshot(null)), true);
  for (const v of [{}, { removedAt: '0' }, { removedAt: null }]) assert.equal(valid(snapshot(v), snapshot(null)), false);
  assert.equal(node.$sid.uid['.validate'], 'newData.isString()');
  assert.equal(node.$sid.$other['.validate'], false);
});

test('完全削除の印は true だけ。印だけの解除とアカウント再接続を拒否し、丸ごとの削除は許す', async () => {
  const node = rules.removed.$sid;
  const validate = (newData, data) => new Function('newData', 'data', 'root', '$sid', `return (${node['.validate']});`)(
    newData, data, snapshot({ students: { 's26-001': { uid: 'test1' } } }), 's26-001');
  const flag = new Function('newData', `return (${node.purging['.validate']});`);
  const before = { removedAt: 1, uid: 'test1', purging: true };
  for (const purging of [true, undefined, null, false, 1, 'true', {}, []]) {
    assert.equal(flag(snapshot(purging)), purging === true);
    assert.equal(validate(snapshot({ ...before, purging }), snapshot(before)), purging === true);
  }
  const root = snapshot({ removed: { 's26-001': before }, teacherList: { teacher: true } });
  const account = new Function('newData', 'root', `return (${rules.accounts.$uid['.validate']});`);
  assert.equal(account(snapshot('s26-001'), root), false);
  assert.equal(account(snapshot('s26-002'), root), true);
  assert.equal(account(snapshot(1), root), false);
  const write = new Function('auth', 'root', `return (${rules.removed['.write']});`);
  assert.equal(write({ uid: 'teacher' }, root), true);
  // 削除時は validate が走らない。復元・出し直しの update は更新前の root で全体を拒否する。
  const mem = createMemoryNet({ initial: { removed: { 's26-001': before } } });
  const repo = createRepo({ ...mem, update: async (path, patch) => {
    for (const [p, value] of Object.entries(patch)) if (p.startsWith('accounts/') && value !== null) {
      if (!account(snapshot(value), snapshot({ removed: await mem.get('removed') }))) throw new Error('denied');
    }
    await mem.update(path, patch);
  } });
  await assert.rejects(repo.restoreStudents([{ id: 's26-001', uid: 'test1' }]), /denied/);
  await assert.rejects(repo.linkAccount('s26-001', { uid: 'test2', generation: 2, password: 'test-value' }), /denied/);
  assert.deepEqual(await mem.get('removed/s26-001'), before);
  assert.equal(await mem.get('accounts'), null);
  await mem.remove('removed/s26-001');
  assert.equal(await mem.get('removed'), null);
});

// removed に触れる update だけで、本番の式に書きこみ前の root と書きこみ後の newData を渡す。
function removedSetup(initial) {
  const mem = createMemoryNet({ initial });
  const calls = [];
  const validate = new Function('newData', 'data', 'root', '$sid', `return (${rules.removed.$sid['.validate']});`);
  const repo = createRepo({ ...mem, update: async (path, patch) => {
    assert.equal(path, '');
    const before = snapshot(mem.dump());
    const next = createMemoryNet({ initial: mem.dump() });
    await next.update(path, patch);
    const after = snapshot(next.dump());
    const touched = new Set(Object.keys(patch).filter((p) => p.startsWith('removed/')).map((p) => p.split('/')[1]));
    for (const sid of touched) {
      const newData = after.child('removed').child(sid);
      if (newData.exists() && !validate(newData, before.child('removed').child(sid), before, sid)) throw new NetError('denied');
    }
    calls.push(patch);
    await mem.update(path, patch);
  } });
  return { mem, repo, calls };
}

test('removed の uid は書く前の台帳と一致する場合だけ許し、両方なしも通る', async () => {
  for (const current of [null, 'test1']) for (const uid of [null, 'test1', 'test2']) {
    const h = removedSetup({ students: { 's26-001': { createdAt: 1, uid: current } }, accounts: { test1: 's26-001' } });
    const before = h.mem.dump();
    const operation = h.repo.removeStudents([{ id: 's26-001', uid }], 42);
    if (uid === current) {
      await operation;
      assert.deepEqual(await h.mem.get('removed/s26-001'), { removedAt: 42, ...(uid ? { uid } : {}) });
    } else {
      await assert.rejects(operation, { code: 'denied' });
      assert.deepEqual(h.mem.dump(), before);
    }
  }
});

test('読み取り後に出し直すと学年全体の削除を拒否し、読み直した後は未発行の生徒も一緒に消す', async () => {
  const h = removedSetup({ students: { 's26-001': { uid: 'test1', createdAt: 1 }, 's26-002': { createdAt: 1 } },
    accounts: { test1: 's26-001' } });
  const cohort = { active: await h.repo.listStudents() };
  await h.repo.linkAccount('s26-001', { uid: 'test2', generation: 2, password: 'test-value' }, 'test1');
  const before = h.mem.dump();
  await assert.rejects(removeCohort({ repo: h.repo, cohort, now: 42 }), { code: 'changed' });
  assert.deepEqual(h.mem.dump(), before);
  assert.equal(await h.mem.get('accounts/test2'), 's26-001');
  assert.equal(await h.mem.get('removed'), null);
  cohort.active = await h.repo.listStudents();
  assert.equal(await removeCohort({ repo: h.repo, cohort, now: 43 }), 2);
  assert.equal(await h.mem.get('accounts'), null);
  assert.deepEqual(await h.mem.get('removed'), { 's26-001': { removedAt: 43, uid: 'test2' }, 's26-002': { removedAt: 43 } });
});

test('purging だけを足せる。台帳の削除では removed を再検査せず、最後の片付けも通る', async () => {
  for (const uid of ['test1', null]) {
    const h = removedSetup({ students: { 's26-001': { createdAt: 1, uid } } });
    await h.repo.removeStudents([{ id: 's26-001', uid }], 42);
    await h.repo.markPurging(['s26-001']);
    assert.equal(await h.mem.get('removed/s26-001/purging'), true);
    await h.repo.purgeStudent({ id: 's26-001', uid, classIds: [] });
    assert.ok(Object.keys(h.calls.at(-2)).every((p) => !p.startsWith('removed/')));
    assert.deepEqual(h.calls.at(-1), { 'removed/s26-001': null });
    assert.equal(await h.mem.get('students'), null);
    assert.equal(await h.mem.get('removed'), null);
  }
});

test('台帳を消した直後に止まったら、再開時に purging を書き直さず最後の removed を片付ける', async () => {
  const h = removedSetup({ students: { 's26-001': { uid: 'test1', createdAt: 1 } } });
  await h.repo.removeStudents([{ id: 's26-001', uid: 'test1' }], 0);
  await h.repo.markPurging(['s26-001']);
  const controller = new AbortController();
  const repo = createRepo({ get: h.mem.get, update: async (...args) => {
    await h.mem.update(...args); controller.abort();
  } });
  await assert.rejects(repo.purgeStudent({ id: 's26-001', uid: 'test1', classIds: [] }, controller.signal), { name: 'AbortError' });
  assert.equal(await h.mem.get('students'), null);
  assert.equal(await h.mem.get('removed/s26-001/purging'), true);
  // この状態で印を書き直すと、新しい uid 検査で拒否される。
  await assert.rejects(h.repo.markPurging(['s26-001']), { code: 'denied' });
  const cohort = cohorts({ students: await h.repo.listStudents(), removed: await h.repo.listRemoved(), now: 1, graceDays: 30 })[0];
  const start = h.calls.length;
  assert.deepEqual(await purgeCohort({ repo: h.repo, cohort, files: {} }), { students: 1, files: 0, unknownFiles: 0 });
  assert.ok(h.calls.slice(start).every((patch) => !Object.keys(patch).some((p) => p.endsWith('/purging'))));
  assert.equal(await h.mem.get('removed'), null);
});

test('理科クエストの state・log は消した生徒の本人でも読めず、先生と使用中の本人は読める', () => {
  for (const kind of ['state', 'log']) {
    const rule = rules.rika[kind];
    for (const uid of [null, 'teacher', 'student', 'unknown', 'invalid']) {
      const auth = uid === null ? null : { uid };
      const own = evaluateRikaRule(rule.$uid['.read'], { auth, uid });
      assert.equal(own, uid === 'teacher' || uid === 'student');
    }
    const read = new Function('auth', 'root', '$uid', `return (${rule.$uid['.read']});`);
    const root = snapshot({ removed: { 's26-001': { removedAt: 1, uid: 'student' } } });
    assert.equal(read({ uid: 'student' }, root, 'student'), false);
  }
});

test('records の中身は決まった項目だけ', () => {
  const sid = rules.records.$classId.$lessonId.$sid;
  const fields = Object.keys(sid).filter((k) => !k.startsWith('.')).sort();
  assert.deepEqual(fields, ['$other', 'attachments', 'experiment', 'ink', 'inkCleared', 'inkPages', 'inkPagesCleared', 'learned', 'level', 'memo', 'question', 'resolution', 'updatedAt']);
  assert.equal(sid.resolution['.validate'], "newData.hasChildren(['solved', 'memo'])");
  assert.equal(sid.resolution.solved['.validate'], 'newData.isBoolean()');
  assert.equal(sid.resolution.memo['.validate'], 'newData.isString() && newData.val().length <= 1200');
  assert.equal(sid.resolution.$other['.validate'], false);
  assert.deepEqual(rulesIn(sid.resolution).filter(([, k]) => ['.read', '.write'].includes(k)), []);
  assert.equal(sid.$other['.validate'], false);
});

test('添付は a1〜a6 の置き場所に、決まった 4 項目だけを保存する', () => {
  const attachments = rules.records.$classId.$lessonId.$sid.attachments;
  assert.equal(attachments['.validate'], 'newData.hasChildren()');
  const aid = attachments.$aid;
  assert.equal(aid['.validate'], "$aid.matches(/^a[1-6]$/) && newData.hasChildren(['type', 'fileId', 'bytes', 'addedAt']) && (!data.exists() || newData.child('fileId').val() === data.child('fileId').val())");
  assert.deepEqual(Object.keys(aid).filter((k) => !k.startsWith('.')).sort(), ['$other', 'addedAt', 'bytes', 'fileId', 'type']);
  assert.equal(aid.type['.validate'], "newData.isString() && (newData.val() === 'image' || newData.val() === 'pdf')");
  assert.equal(aid.fileId['.validate'], 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 200');
  assert.equal(aid.bytes['.validate'], 'newData.isNumber() && newData.val() >= 0');
  assert.equal(aid.addedAt['.validate'], 'newData.isNumber()');
  assert.equal(aid.$other['.validate'], false);
});

test('手書き目録は必須 4 項目と写真用の on。bytes と strokes の上限を含み、不正値は拒否する', () => {
  const ink = rules.records.$classId.$lessonId.$sid.ink;
  const field = ink.$field;
  assert.equal(ink['.validate'], 'newData.hasChildren()');
  assert.ok(field['.validate'].endsWith(" && newData.hasChildren(['fileId', 'bytes', 'strokes', 'updatedAt']) && (!data.exists() || newData.child('updatedAt').val() > data.child('updatedAt').val()) && (!data.parent().parent().child('inkCleared').child($field).exists() || newData.child('updatedAt').val() > data.parent().parent().child('inkCleared').child($field).val())"));
  assert.deepEqual(Object.keys(field).filter((k) => !k.startsWith('.')).sort(), ['$other', 'bytes', 'fileId', 'on', 'strokes', 'updatedAt']);
  assert.equal(field.fileId['.validate'], 'newData.isString() && newData.val().length >= 1 && newData.val().length <= 200');
  assert.equal(field.bytes['.validate'], 'newData.isNumber() && newData.val() >= 0 && newData.val() <= 400000');
  assert.equal(field.strokes['.validate'], 'newData.isNumber() && newData.val() >= 1 && newData.val() <= 2000 && newData.val() % 1 === 0');
  assert.equal(field.updatedAt['.validate'], 'newData.isNumber()');
  assert.equal(field.$other['.validate'], false);
  assert.deepEqual(rulesIn(ink).filter(([, k]) => k === '.read' || k === '.write'), []);
  // 形の式を小さい代役で評価する。権限の実動作は公開後の規則の確認で試す。
  const accepts = (rule, value, name = 'memo') => evaluateInkRule(rule, name, snapshot(value), snapshot({}).child('ink').child(name));
  const index = { fileId: 'file', bytes: 400000, strokes: 2000, updatedAt: 1 };
  for (const name of ['memo', 'learned', 'question', 'prediction', 'result', 'claim', 'evidence', 'reasoning', 'discussion']) assert.equal(accepts(field['.validate'], index, name), true);
  assert.equal(accepts(field['.validate'], index, 'other'), false);
  const { strokes, ...missing } = index;
  assert.equal(accepts(field['.validate'], missing), false);
  for (const value of [0, 400000]) assert.equal(accepts(field.bytes['.validate'], value), true);
  for (const value of [-1, 400001, '1', null]) assert.equal(accepts(field.bytes['.validate'], value), false);
  for (const value of [1, 2000]) assert.equal(accepts(field.strokes['.validate'], value), true);
  for (const value of [0, 1.5, 2001, '1', null]) assert.equal(accepts(field.strokes['.validate'], value), false);
  for (const value of ['', 'x'.repeat(201), 1]) assert.equal(accepts(field.fileId['.validate'], value), false);
});

test('手書きの削除時刻は数だけ。権限は records から引き継ぐ', () => {
  const cleared = rules.records.$classId.$lessonId.$sid.inkCleared;
  assert.equal(cleared['.validate'], 'newData.hasChildren()');
  assert.deepEqual(Object.keys(cleared).sort(), ['.validate', '$field'].sort());
  assert.ok(cleared.$field['.validate'].endsWith(" && newData.isNumber() && (!data.exists() || newData.val() > data.val()) && (!data.parent().parent().child('ink').child($field).exists() || newData.val() > data.parent().parent().child('ink').child($field).child('updatedAt').val())"));
  assert.deepEqual(rulesIn(cleared).filter(([, k]) => k === '.read' || k === '.write'), []);
  const accepts = (field, value) => evaluateInkRule(cleared.$field['.validate'], field, snapshot(value), snapshot({}).child('inkCleared').child(field));
  for (const field of ['memo', 'learned', 'question', 'prediction', 'result', 'claim', 'evidence', 'reasoning', 'discussion']) {
    for (const value of [0, 20]) assert.equal(accepts(field, value), true);
    for (const value of ['20', false, {}, [], null, NaN, Infinity]) assert.equal(accepts(field, value), false);
  }
  assert.equal(accepts('other', 20), false);
});

test('手書きと全消去は、書きこむ前の目録・削除時刻の両方より新しい時刻だけを受けつける', () => {
  const sid = rules.records.$classId.$lessonId.$sid;
  const index = { fileId: 'file', bytes: 42, strokes: 1 };
  for (const field of ['memo', 'learned', 'question', 'prediction', 'result', 'claim', 'evidence', 'reasoning', 'discussion']) {
    for (const [inkTime, clearedTime] of [[undefined, undefined], [20, undefined], [undefined, 20], [20, 30], [30, 20]]) {
      const record = snapshot({
        ink: inkTime === undefined ? {} : { [field]: { ...index, updatedAt: inkTime } },
        inkCleared: clearedTime === undefined ? {} : { [field]: clearedTime },
      });
      for (const time of [-1, 0, 19, 20, 21, 29, 30, 31]) {
        const expected = (inkTime === undefined || time > inkTime) && (clearedTime === undefined || time > clearedTime);
        for (const kind of ['ink', 'inkCleared']) {
          const accepts = new Function('$field', 'newData', 'data', `return (${sid[kind].$field['.validate']});`);
          const next = snapshot(kind === 'ink' ? { ...index, updatedAt: time } : time);
          assert.equal(accepts(field, next, record.child(kind).child(field)), expected,
            `${kind}/${field}: 目録 ${inkTime}, 削除 ${clearedTime}, 書きこみ ${time}`);
        }
      }
    }
  }
});

test('recThumbs は先生と本人だけが読み、所属と授業を確かめて本人だけが書く', () => {
  const records = rules.records.$classId.$lessonId.$sid;
  assert.equal(rules.recThumbs['.read'], undefined);
  assert.equal(rules.recThumbs.$classId['.read'], "auth != null && root.child('teacherList').child(auth.uid).val() === true");
  const sid = rules.recThumbs.$classId.$lessonId.$sid;
  assert.equal(sid['.read'], records['.read']);
  assert.equal(sid['.write'], records['.write']);
  assert.equal(sid['.validate'], 'newData.hasChildren()');
  for (const name of ['accounts', 'memberOf', 'lessons']) assert.ok(sid['.write'].includes(name));
  assert.equal(sid.$aid['.validate'], "$aid.matches(/^a[1-6]$/) && newData.isString() && newData.val().length <= 20000");
  assert.deepEqual(rulesIn(rules.recThumbs).filter(([, k]) => k === '.write'), [['$classId/$lessonId/$sid', '.write', records['.write']]]);
});

test('inkThumbs は欄ごとに先生が読み、本人だけが所属と授業を確かめて書く。画像は 20000 文字まで', () => {
  const records = rules.records.$classId.$lessonId.$sid;
  const field = rules.inkThumbs.$classId.$lessonId.$field;
  assert.deepEqual(rulesIn(rules.inkThumbs).filter(([, k]) => k === '.read'), [
    ['$classId/$lessonId/$field', '.read', "auth != null && root.child('teacherList').child(auth.uid).val() === true"],
    ['$classId/$lessonId/$field/$sid', '.read', records['.read']],
  ]);
  assert.deepEqual(rulesIn(rules.inkThumbs).filter(([, k]) => k === '.write'), [
    ['$classId/$lessonId/$field/$sid', '.write', records['.write']],
  ]);
  assert.equal(field['.validate'], "$field === 'learned' || $field === 'question'");
  assert.equal(field.$sid['.validate'], 'newData.isString() && newData.val().length <= 20000');
  const acceptsField = new Function('$field', `return (${field['.validate']});`);
  for (const name of ['learned', 'question']) assert.equal(acceptsField(name), true);
  for (const name of ['memo', 'other', '', null]) assert.equal(acceptsField(name), false);
  const accepts = (value) => new Function('newData', `return (${field.$sid['.validate']});`)({
    isString: () => typeof value === 'string', val: () => value,
  });
  assert.equal(accepts('x'.repeat(20000)), true);
  for (const value of ['x'.repeat(20001), 1, false, {}, [], null]) assert.equal(accepts(value), false);
});

test('理解度（records の level と marks）は 1〜4 の整数だけ（小数を受けつけない）', () => {
  const rules = JSON.parse(readFileSync(new URL('../docs/setup/rules.json', import.meta.url), 'utf8')).rules;
  const level = rules.records.$classId.$lessonId.$sid.level['.validate'];
  const mark = rules.marks.$sid.$classId.$lessonId['.validate'];
  for (const expr of [level, mark]) {
    assert.match(expr, /newData\.isNumber\(\)/);
    assert.match(expr, /newData\.val\(\) >= 1/);
    assert.match(expr, /newData\.val\(\) <= 4/);
    assert.match(expr, /newData\.val\(\) % 1 === 0/);
  }
});

test('下書きと小さい画像は所属先と別の場所に置き、組の生徒が直接指定しても読めない', async () => {
  const net = createMemoryNet({ initial: { teacherList: { t: true }, accounts: { s: 's26-001' },
    memberOf: { 's26-001': { c1: true } } } });
  const repo = createRepo(net).forDrafts();
  const target = { classId: 'c1', lessonId: 'l1', date: '2026-12-17', title: '実験' };
  await repo.createLessons([target], 1);
  await repo.addMaterial([{ ...target, order: 0 }], 'm1', { fileId: 'photo' }, 'preview', 2);
  const root = snapshot(net.dump());
  for (const name of ['lessons', 'thumbs']) {
    const read = new Function('auth', 'root', '$classId', `return (${rules[name].$classId['.read']});`);
    const id = draftClassId('c1');
    assert.ok(root.child(name).child(id).child('l1').exists());
    assert.equal(root.child(name).child('c1').exists(), false);
    assert.equal(read({ uid: 's' }, root, 'c1'), true);
    assert.equal(read({ uid: 's' }, root, id), false);
    assert.equal(read(null, root, id), false);
    assert.equal(read({ uid: 't' }, root, id), true);
  }
  assert.equal(rules.memberOf['.write'], rules.lessons['.read']);
});

test('実験の記録では権限を追加せず、入力形式、種類、行番号、長さを制限する', () => {
  const exp = rules.records.$classId.$lessonId.$sid.experiment;
  assert.deepEqual(rulesIn(exp).filter(([, k]) => ['.read', '.write'].includes(k)), []);
  assert.deepEqual(Object.keys(exp).sort(), ['.validate', '$other', 'mode', 'freeEdited', 'prediction', 'result',
    'claim', 'evidence', 'reasoning', 'discussion', 'table'].sort());
  assert.equal(exp.$other['.validate'], false);
  assert.equal(exp['.validate'], "newData.hasChildren(['mode', 'freeEdited'])");
  assert.equal(exp.freeEdited['.validate'], 'newData.isBoolean()');
  const run = (node, value) => new Function('newData', `return (${node['.validate']});`)(snapshot(value));
  for (const value of ['cer', 'free', 'other', '', 1, false]) {
    assert.equal(run(exp.mode, value), value === 'cer' || value === 'free');
  }
  for (const key of ['prediction', 'result', 'claim', 'evidence', 'reasoning', 'discussion']) {
    const max = key === 'discussion' ? 6200 : 2000;
    assert.equal(run(exp[key], 'あ'.repeat(max)), true);
    assert.equal(run(exp[key], 'あ'.repeat(max + 1)), false);
    assert.equal(run(exp[key], {}), false);
  }
  const row = exp.table.$row;
  assert.equal(exp.table['.validate'], "newData.hasChildren(['headings', 'r1'])");
  assert.equal(row.$other['.validate'], false);
  const rule = row['.validate'].replace('$row.matches(/^r([1-9]|1[0-9]|20)$/)', '/^r([1-9]|1[0-9]|20)$/.test($row)');
  const accepts = new Function('$row', 'newData', `return (${rule});`);
  const complete = snapshot({ left: '値', right: '' });
  for (const name of ['headings', 'r1', 'r9', 'r10', 'r20']) assert.equal(accepts(name, complete), true);
  for (const name of ['r0', 'r01', 'r21', 'r200', 'unused']) assert.equal(accepts(name, complete), false);
  assert.equal(accepts('r1', snapshot({ left: '値' })), false);
  for (const key of ['left', 'right']) {
    assert.equal(run(row[key], 'あ'.repeat(72)), true);
    assert.equal(run(row[key], 'あ'.repeat(73)), false);
    assert.equal(run(row[key], 42), false);
  }
});
