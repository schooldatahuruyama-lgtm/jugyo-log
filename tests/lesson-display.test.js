import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distributionRows } from '../js/lesson-logic.js';
import { matchesReview } from '../js/review-logic.js';

const lesson = { id: 'l1', date: '2026-12-15', title: '電流', classId: 'c1', createdAt: 10 };

test('配信状況は同時に作った授業をまとめ、配信済みと下書きをクラスごとに保つ', () => {
  const draft = { ...lesson, id: 'l2', classId: 'c2', draft: true, date: '2026-12-16' };
  const another = { ...lesson, id: 'l3', createdAt: 20 };
  const rows = distributionRows([lesson, another, draft]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].get('c1'), lesson);
  assert.equal(rows[0].get('c2'), draft);
  assert.equal(rows[1].get('c1'), another);
  assert.equal(rows[1].has('c2'), false);
});

test('作成時刻が不明な授業や、同じクラスの作成時刻が重なる授業を隠さない', () => {
  const items = [lesson, { ...lesson, id: 'l2' }, { ...lesson, classId: 'c2', id: 'l3' },
    { ...lesson, id: 'l4', createdAt: 0 }, { ...lesson, id: 'l5', createdAt: 0, classId: 'c2' }];
  const rows = distributionRows(items);
  assert.deepEqual(rows.map((row) => row.size), [1, 1, 1, 1, 1]);
  assert.deepEqual(rows.map((row) => [...row.values()][0].id).sort(), items.map((item) => item.id));
});

test('「疑問あり」は理解度の有無にかかわらず、手書きだけの疑問も対象にする', () => {
  assert.equal(matchesReview({ question: 'なぜ？', level: null }, 'question'), true);
  assert.equal(matchesReview({ ink: { question: { fileId: 'ink' } } }, 'question'), true);
  assert.equal(matchesReview({ question: '　', level: 2 }, 'question'), false);
  assert.equal(matchesReview({ level: 1 }, 'low'), true);
  assert.equal(matchesReview({ level: 2 }, 'low'), true);
  assert.equal(matchesReview({ level: 3 }, 'low'), false);
  assert.equal(matchesReview({ level: null }, 'low'), false);
  assert.equal(matchesReview({ level: 4 }, 'level'), true);
  assert.equal(matchesReview({ memo: 'メモ' }, 'level'), false);
  assert.equal(matchesReview({ memo: 'メモ' }, 'saved'), true);
  assert.equal(matchesReview(null, 'saved'), false);
});
