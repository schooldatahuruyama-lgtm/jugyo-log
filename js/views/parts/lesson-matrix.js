// 先生が年度内のクラスごとに配信状況を確かめる。配信は必ず選んだ1組ずつ。
import { el } from '../../ui.js';
import { distributionRows, dateLabel } from '../../lesson-logic.js';
import { lessonStatus } from './lesson-status.js';
import { lessonCover } from './lesson-display.js';
import { lessonIcon } from './lesson-icon.js';

export async function lessonMatrix({ repo, classes, isCurrent, choose, publish, review, retry }) {
  const drafts = repo.forDrafts();
  const failed = new Set();
  const all = [];
  // 全校の全授業を一度に読まない。選択した年度だけを順に読む。
  for (const cls of classes) {
    if (!isCurrent()) return null;
    try {
      const [saved, unsent] = await Promise.all([repo.listLessons(cls.id), drafts.listLessons(cls.id)]);
      all.push(...saved, ...unsent.map((lesson) => ({ ...lesson, draft: true })));
    } catch { failed.add(cls.id); }
  }
  if (!isCurrent()) return null;
  const rows = distributionRows(all);
  const counts = [];
  function cell(cls, group, first) {
    const item = group.get(cls.id);
    const label = el('span', { class: 'cell-name', text: cls.name });
    if (!item) return el('td', {}, label, el('span', { class: 'muted', text: failed.has(cls.id) ? '未確認' : '対象外' }));
    const action = item.draft ? '配信する' : '記録を見る';
    const count = el('span', { class: 'small', text: '記録を見る' });
    if (!item.draft) counts.push({ count, item });
    return el('td', {}, label, el('button', { type: 'button', class: 'matrix-choice',
      'aria-label': `${cls.name} ${dateLabel(item.date)} ${item.title} ${action}`,
      onclick: () => item.draft ? publish(cls, item) : review(item) },
    lessonStatus(item.draft),
    item.title !== first.title ? el('span', { text: item.title }) : null,
    item.date !== first.date ? el('span', { text: dateLabel(item.date) }) : null,
    el('span', { class: 'matrix-action' }, item.draft ? action : count, lessonIcon('ChevronRight', 15))));
  }
  const node = el('section', { class: 'matrix-panel' },
    failed.size ? el('div', { class: 'notice' }, '一部のクラスを確認できませんでした。',
      el('button', { type: 'button', class: 'btn', text: '読み直す', onclick: retry })) : null,
    el('p', { class: 'muted', text: '同時に作った授業を、クラスごとに確認できます。' }),
    rows.length ? el('div', { class: 'matrix-scroll' },
      el('table', { class: 'distribution', 'aria-label': 'クラス別の配信状況' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: '授業名' }),
          classes.map((cls) => el('th', { scope: 'col' },
            el('button', { type: 'button', class: 'matrix-class', onclick: () => choose(cls.id) },
              cls.name, lessonIcon('ChevronRight', 16)))))),
        el('tbody', {}, rows.map((group) => {
          const first = group.values().next().value;
          return el('tr', {},
            el('th', { scope: 'row' }, el('div', { class: 'matrix-title' }, lessonCover(first),
              el('div', {}, el('strong', { text: first.title }), el('div', { class: 'small', text: dateLabel(first.date) })))),
            classes.map((cls) => cell(cls, group, first)));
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
