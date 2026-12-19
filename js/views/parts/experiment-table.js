// 表は列名・単位も生徒が決める。行削除で入力済みの測定値は消さない。
import { el } from '../../ui.js';
import { CONFIG } from '../../config.js';
import { emptyTable, tableRows, rowFilled } from '../../experiment-logic.js';
import { lessonIcon } from './lesson-icon.js';

const columns = ['left', 'right'];

export function resultsTable(value) {
  const row = (v, n) => el('tr', {}, el('th', { scope: n ? 'row' : 'col', text: n || '回' }),
    columns.map((key) => el(n ? 'td' : 'th', { text: v[key] || '—' })));
  return el('table', { class: 'measurement', 'aria-label': '実験の結果' },
    el('thead', {}, row(value.headings, 0)),
    el('tbody', {}, tableRows(value).map((r, i) => rowFilled(r) ? row(r, i + 1) : null)));
}

export function experimentTable(onEdit) {
  let value = emptyTable();
  const toggle = el('button', { type: 'button', class: 'lab-button table-button', 'aria-controls': 'result-table',
    onclick: () => { box.hidden = !box.hidden; controls(); } });
  const table = el('table', { class: 'measurement', 'aria-label': '実験の結果' });
  const body = el('tbody');
  const add = el('button', { type: 'button', class: 'lab-button', onclick: () => {
    const n = tableRows(value).length + 1;
    if (n > CONFIG.experiment.rows) return;
    value['r' + n] = { left: '', right: '' };
    const first = appendRow(n);
    save();
    first.focus();
  } }, lessonIcon('Plus', 16), '行を追加');
  const remove = el('button', { type: 'button', class: 'lab-button', text: '空の行を削除', onclick: () => {
    const rows = tableRows(value);
    if (rows.length <= 1 || rowFilled(rows.at(-1))) return;
    delete value['r' + rows.length];
    body.lastElementChild.remove();
    save();
  } });
  const box = el('div', { id: 'result-table', class: 'lab-grid-wrap', hidden: true },
    el('p', { text: '一番上の行に、測るものと単位を書けます。' }), table,
    el('div', { class: 'grid-actions' }, add, remove));
  function controls() {
    const rows = tableRows(value);
    remove.disabled = rows.length <= 1 || rowFilled(rows.at(-1));
    add.disabled = rows.length >= CONFIG.experiment.rows;
    toggle.replaceChildren(lessonIcon('LayoutGrid', 16), document.createTextNode(
      box.hidden ? rows.some(rowFilled) ? '表を見る ●' : '表で記録' : '表を閉じる'));
    toggle.setAttribute('aria-expanded', String(!box.hidden));
  }
  function save() { controls(); onEdit(value); }
  function input(row, key, label) {
    return el('input', { type: 'text', maxlength: CONFIG.experiment.cellMax, autocomplete: 'off',
      'aria-label': label, value: row[key], oninput: (ev) => { row[key] = ev.target.value; save(); } });
  }
  function appendRow(n) {
    const cells = columns.map((key, i) => input(value['r' + n], key, `${n}回目の${i + 1}列目`));
    body.append(el('tr', {}, el('th', { scope: 'row', text: n }), cells.map((cell) => el('td', {}, cell))));
    return cells[0];
  }
  function set(data) {
    value = data || emptyTable();
    box.hidden = !data;
    table.replaceChildren(el('thead', {}, el('tr', {}, el('th', { text: '回' }),
      columns.map((key, i) => el('th', {}, input(value.headings, key, `${i + 1}列目の項目と単位`))))), body);
    body.replaceChildren();
    tableRows(value).forEach((_, i) => appendRow(i + 1));
    controls();
  }
  return { box, toggle, set };
}
