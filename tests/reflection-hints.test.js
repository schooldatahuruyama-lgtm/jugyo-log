import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reflectionPrompts } from '../js/reflection-logic.js';

for (const [title, clue] of [
  ['電流と電圧の関係', '電流計'], ['オームの法則', '抵抗器'], ['磁石と磁界', '方位磁針'],
  ['化学変化と質量', '質量'], ['植物のつくりとはたらき', '植物'], ['雲のでき方', '温度'],
]) {
  test(`ヒント: ${title} でそれぞれの欄に問いと書き出しを用意する`, () => {
    const hints = reflectionPrompts({ title });
    assert.ok(hints.learned[0].includes(clue));
    for (const [prompt, start] of [hints.learned, hints.question]) {
      assert.match(prompt, /？$/);
      assert.match(start, /…$/);
    }
    assert.notDeepEqual(hints.learned, hints.question);
  });
}

test('ヒント: 授業名が異なっても先生の用語から選べる', () => {
  const terms = { a: '電流計', b: '電圧計' };
  const hints = reflectionPrompts({ title: '実験２', terms });
  assert.match(hints.learned[0], /電圧計/);
  assert.match(hints.question[0], /つなぎ方/);
  assert.doesNotMatch(reflectionPrompts({ title: '電流の大きさ' }).learned[0], /電圧計/);
});

test('ヒント: ほかの題材では先生の用語、短い授業名、共通の問いの順で選ぶ', () => {
  const hints = reflectionPrompts({ title: '地震', terms: { b: '震源', a: '震度' }, memo: '個人のメモ' });
  assert.match(hints.learned[0], /「震度」/);
  assert.match(hints.question[0], /「震源」/);
  assert.doesNotMatch(JSON.stringify(hints), /個人のメモ/);
  assert.match(reflectionPrompts({ title: '地震' }).learned[0], /地震/);
  assert.deepEqual(reflectionPrompts({ title: '長い題名'.repeat(10), terms: null }), reflectionPrompts(null));
});
