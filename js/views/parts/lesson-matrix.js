// 先生が年度内のクラスごとに配信状況を確かめ、同じ授業の配信先を選ぶ。
import { el } from '../../ui.js';
import { dateLabel } from '../../lesson-logic.js';
import { distributionSource, readDistributions } from '../../lesson-distribution.js';
import { unmadeStatus } from './lesson-distribution.js';
import { lessonStatus } from './lesson-status.js';
import { lessonCover } from './lesson-display.js';
import { lessonIcon } from './lesson-icon.js';

export async function lessonMatrix({ repo, classes, isCurrent, choose, publish, review, retry }) {
  const data = await readDistributions(repo, classes, isCurrent);
  if (!data) return null;
  const { rows, failed } = data;
  const counts = [];
  function cell({ cls, lesson: item, state }, first, source) {
    const label = el('span', { class: 'cell-name', text: cls.name });
    if (state === 'unknown') return el('td', {}, label, el('span', { class: 'muted', text: '未確認' }));
    if (state === 'new') return el('td', {}, label, el('button', { type: 'button', class: 'matrix-add',
      'aria-label': `${cls.name}に「${source.lesson.title}」を追加する`,
      onclick: () => publish(source.cls, source.lesson, cls.id) }, unmadeStatus(),
    el('span', { class: 'matrix-action' }, '追加する', lessonIcon('ChevronRight', 15))));
    const action = item.draft ? '配信先を選ぶ（複数クラスに配信する）' : '記録を見る';
    const count = el('span', { class: 'small', text: '記録を見る' });
    if (!item.draft) counts.push({ count, item });
    return el('td', {}, label, el('button', { type: 'button', class: 'matrix-choice',
      'aria-label': `${cls.name} ${dateLabel(item.date)} ${item.title} ${action}`,
      onclick: () => item.draft ? publish(cls, item) : review(item) },
    lessonStatus(item.draft),
    item.title !== first.title ? el('span', { text: item.title }) : null,
    item.date !== first.date ? el('span', { text: dateLabel(item.date) }) : null,
    el('span', { class: 'matrix-action' }, item.draft ? '配信先を選ぶ' : count, lessonIcon('ChevronRight', 15))));
  }
  const node = el('section', { class: 'matrix-panel' },
    failed.size ? el('div', { class: 'notice' }, '一部のクラスを確認できませんでした。',
      el('button', { type: 'button', class: 'btn', text: '読み直す', onclick: retry })) : null,
    el('div', { class: 'matrix-legend' }, lessonStatus(true), lessonStatus(false), unmadeStatus(),
      el('p', { text: '下書きを選ぶと、ほかのクラスにもまとめて配信できます。' })),
    rows.length ? el('div', { class: 'matrix-scroll' },
      el('table', { class: 'distribution', 'aria-label': 'クラス別の配信状況' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: '授業名' }),
          classes.map((cls) => el('th', { scope: 'col' },
            el('button', { type: 'button', class: 'matrix-class', onclick: () => choose(cls.id) },
              cls.name, lessonIcon('ChevronRight', 16)))))),
        el('tbody', {}, rows.map((group) => {
          const targets = data.destinations(group);
          const source = distributionSource(targets);
          const first = source.lesson;
          const total = targets.filter((r) => r.state === 'sent').length;
          const unknown = targets.some((r) => r.state === 'unknown');
          return el('tr', {},
            el('th', { scope: 'row' }, el('div', { class: 'matrix-title' }, lessonCover(first),
              el('div', {}, el('strong', { text: first.title }), el('div', { class: 'small', text: dateLabel(first.date) }),
                el('div', { class: 'small', text: unknown ? '一部未確認' : `${total} / ${classes.length} クラスに配信済み` })))),
            targets.map((row) => cell(row, first, source)));
        })))) : el('p', { text: failed.size ? '確認できた授業はありません。' : 'この年度にはまだ授業がありません。' }));
  // 人数の読み込みを待たずに操作できるようにする。名簿は組ごとに一度だけ読む。
  const sizes = new Map();
  async function loadCounts() {
    while (counts.length && isCurrent()) {
      const { count, item: { classId, id } } = counts.shift();
      try {
        if (!sizes.has(classId)) sizes.set(classId, repo.getMembers(classId).then((members) => members.length));
        const [total, n] = await Promise.all([sizes.get(classId), repo.countRecords(classId, id)]);
        if (isCurrent()) count.textContent = `記録 ${n} / ${total}人`;
      } catch { /* 人数が分からなくても記録は開ける。 */ }
    }
  }
  void loadCounts(); void loadCounts();
  return node;
}
