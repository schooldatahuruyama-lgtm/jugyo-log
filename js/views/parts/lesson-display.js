// 先生・生徒の一覧で共通の表紙、並べ方と表示切り替え。
import { el } from '../../ui.js';
import { lessonIcon } from './lesson-icon.js';

export function lessonCover(lesson, unit = '') {
  const topic = lesson.title + ' ' + unit;
  const kind = /磁石|磁界|磁力/.test(topic) ? 'magnet'
    : /電圧計|電流計|電流と電圧/.test(topic) ? 'current'
    : /電流|電圧|回路|オーム|電気|光|エネルギー/.test(topic) ? 'circuit'
    : /植物|生物|細胞|動物|生命|葉|遺伝|生態/.test(topic) ? 'plant'
    : /気象|雲|大気|天気|惑星|地球|天体|気温|地震/.test(topic) ? 'sky'
    : 'flask';
  return el('span', { class: `lesson-art art-${kind}`, 'aria-hidden': 'true' });
}

export function brand() {
  return el('span', { class: 'topbar-brand' }, el('span', { class: 'brand-symbol', 'aria-hidden': 'true' }), '授業ログ');
}

export function lessonDisplay(onChange) {
  const order = el('select', { 'aria-label': '日付の並び順', onchange: () => onChange() },
    el('option', { value: 'desc', text: '新しい順' }), el('option', { value: 'asc', text: '古い順' }));
  let list = false;
  function switchMode(next) {
    if (list === next) return;
    list = next;
    grid.setAttribute('aria-pressed', String(!list));
    row.setAttribute('aria-pressed', String(list));
    onChange();
  }
  const grid = el('button', { type: 'button', 'aria-pressed': 'true', 'aria-label': 'カード表示', title: 'カード表示',
    onclick: () => switchMode(false) }, lessonIcon('LayoutGrid'));
  const row = el('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': 'リスト表示', title: 'リスト表示',
    onclick: () => switchMode(true) }, lessonIcon('List'));
  const node = el('div', { class: 'display-tools' },
    el('label', { class: 'sort-control' }, lessonIcon('ArrowDownUp', 16), order),
    el('div', { class: 'layout-switch', role: 'group', 'aria-label': '表示形式' }, grid, row));
  return { node, get list() { return list; }, get ascending() { return order.value === 'asc'; } };
}
