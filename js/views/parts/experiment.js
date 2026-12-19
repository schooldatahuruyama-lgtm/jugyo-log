// 実験の記録。タブ切り替えでは入力欄・手書きの紙を作り直さない。
import { el, registerDialog } from '../../ui.js';
import { CER, FIELD_LABELS, changeForm, combinedText, discussionFields,
  normalizeExperiment, rowFilled, tableRows } from '../../experiment-logic.js';
import { lessonIcon as icon } from './lesson-icon.js';
import { experimentField, fieldBadge } from './experiment-field.js';
import { experimentTable, resultsTable } from './experiment-table.js';

const tabs = [['メモ', 'NotebookPen'], ['予想', 'Lightbulb'], ['結果', 'ChartNoAxesColumn'], ['考察', 'Search']];
const button = (label, onclick, name = '', attrs = {}) => el('button', {
  type: 'button', class: 'lab-button ' + name, onclick, ...attrs,
}, label);

export function experimentEditor({ question, memo, memoFilled, inkFields, onEdit, reflect }) {
  let data, current = 1;
  const inputs = {};
  const groups = {};
  const tablist = el('div', { class: 'lab-tabs', role: 'tablist', 'aria-label': '自分の記録の種類' });
  const marks = tabs.map(() => el('i', { 'aria-hidden': 'true' }));
  const buttons = tabs.map(([label, symbol], i) => {
    const item = button([icon(symbol, 19), el('span', { text: label }), marks[i]], () => select(i), 'lab-tab', {
      id: 'lab-tab-' + i, role: 'tab', 'aria-controls': 'lab-pane-' + i,
      onkeydown: (ev) => {
        const next = { ArrowRight: (i + 1) % 4, ArrowLeft: (i + 3) % 4, Home: 0, End: 3 }[ev.key];
        if (next !== undefined) { ev.preventDefault(); select(next, true); }
      },
    });
    tablist.append(item);
    return item;
  });
  const panes = tabs.map((_, i) => el('div', { id: 'lab-pane-' + i, class: 'lab-pane', role: 'tabpanel',
    'aria-labelledby': 'lab-tab-' + i }));
  panes[0].append(memo);
  const node = el('div', { class: 'lab-book' }, tablist, panes);
  const overview = button([icon('BookOpen', 17), '実験を見返す'], summary, 'lab-overview');
  const before = el('div', { class: 'lab-readback' });
  const table = experimentTable((value) => { data.table = value; save(); });
  const split = button([icon('List', 17), '3つに分ける（CER）'], () => switchForm('cer'), '', { 'aria-controls': 'cer-split' });
  const essay = button([icon('SquarePen', 16), '自由記述'], () => switchForm('free'), '', { 'aria-controls': 'cer-essay' });
  const formats = el('div', { class: 'cer-formats', role: 'group', 'aria-label': '考察の書き方' }, split, essay);
  const note = el('p', { class: 'cer-note', role: 'status' });
  const alternate = el('details', { class: 'cer-other' });
  const splitBox = el('div', { id: 'cer-split' });
  const essayBox = el('div', { id: 'cer-essay' });

  function filled(key) {
    return Boolean(data[key].trim() || inkFields[key].hasInk() || (key === 'result' && tableRows(data.table).some(rowFilled)));
  }
  function save() {
    // エディターが次に書き換えても、保存中のスナップショットには影響しない。
    onEdit(normalizeExperiment(data));
    syncMarks();
  }
  function syncMarks() {
    if (!data) return;
    const written = discussionFields(data).filter(filled).length;
    const values = [memoFilled(), filled('prediction'), filled('result'), written > 0];
    buttons.forEach((tab, i) => {
      const partial = i === 3 && data.mode === 'cer' && written > 0 && written < 3;
      const label = partial ? `（3欄のうち${written}欄に記入）` : values[i] ? '（記入あり）' : '';
      if (tab.getAttribute('aria-label') === tabs[i][0] + label) return;
      tab.setAttribute('aria-label', tabs[i][0] + label);
      marks[i].hidden = !values[i];
      marks[i].classList.toggle('cer-partial', partial);
      marks[i].replaceChildren(partial ? document.createTextNode(written + '/3') : icon('Check', 12));
    });
  }

  function writingGroup(id, keys, pane) {
    let hand = false;
    const typeLabel = el('span'), penLabel = el('span');
    const type = el('button', { type: 'button', onclick: () => show(false) }, icon('Keyboard', 17), typeLabel);
    const pen = el('button', { type: 'button', onclick: () => show(true) }, icon('PenLine', 17), penLabel);
    const control = el('div', { class: 'student-writing-switch', role: 'group', 'aria-label': tabs[pane][0] + 'の入力方法' }, type, pen);
    const visible = () => current === pane && (pane !== 3 || id === data.mode);
    function show(isHand = hand) {
      hand = isHand;
      type.setAttribute('aria-pressed', String(!hand));
      pen.setAttribute('aria-pressed', String(hand));
      typeLabel.textContent = hand && keys.some((k) => data[k].trim()) ? '文字 ●' : '文字';
      penLabel.textContent = !hand && keys.some((k) => inkFields[k].hasInk()) ? '手書き ●' : '手書き';
      control.hidden = !visible();
      for (const k of keys) inputs[k].showInk(hand, visible());
    }
    groups[id] = { control, show, init: () => show(keys.some((k) => inkFields[k].hasInk()) && !keys.some((k) => data[k].trim())) };
    for (const key of keys) {
      inputs[key] = experimentField({
        key, ink: inkFields[key], writeText: () => show(false),
        tools: pane === 3 ? null : el('div', { class: 'lab-tools' }, control, pane === 2 ? table.toggle : null),
        table: pane === 2 ? table.box : null,
        onEdit: (value) => {
          data[key] = value;
          if (key === 'discussion') data.freeEdited = true;
          save();
        },
      });
      (pane !== 3 ? panes[pane] : id === 'cer' ? splitBox : essayBox).append(inputs[key].node);
    }
  }
  writingGroup('prediction', ['prediction'], 1);
  writingGroup('result', ['result'], 2);
  writingGroup('cer', CER, 3);
  writingGroup('free', ['discussion'], 3);
  panes[3].append(before, el('div', { class: 'cer-editor' },
    el('div', { class: 'cer-toolbar' }, formats, groups.cer.control, groups.free.control), note, alternate, splitBox, essayBox));
  for (const i of [1, 2, 3]) {
    panes[i].append(el('div', { class: 'lab-foot' },
      button([icon('ArrowLeft', 15), tabs[i - 1][0] + 'へ'], () => select(i - 1, true), 'lab-prev'),
      button([i === 3 ? '振り返りへ' : tabs[i + 1][0] + 'へ', icon('ArrowRight', 16)],
        () => i === 3 ? reflect() : select(i + 1, true), 'lab-next')));
  }

  function reading(key) {
    const body = el('div', { class: 'readback-body' });
    if (data[key].trim()) body.append(el('p', { text: data[key] }));
    if (key === 'result' && tableRows(data.table).some(rowFilled)) body.append(resultsTable(data.table));
    if (inkFields[key].hasInk()) {
      const ink = el('div', { class: 'small', text: '手書きを読みこんでいます…' });
      body.append(ink);
      void inkFields[key].preview().then((paper) => {
        if (paper) ink.replaceChildren(paper);
        else ink.textContent = '手書きは元の欄で確認できます。';
      });
    }
    if (!filled(key)) body.append(el('span', { class: 'lab-blank', text: 'まだ書いていません' }));
    return body;
  }

  function discussionView(keys) {
    return el('div', { class: 'cer-review' }, keys.map((key) => el('div', { class: 'cer-entry' },
      key === 'discussion' ? null : fieldBadge(key), reading(key))));
  }

  function readBack() {
    before.replaceChildren(question ? el('div', { class: 'cer-topic', text: question }) : null,
      ...['prediction', 'result'].map((key, i) => el('div', { class: 'readback-line' },
        button(FIELD_LABELS[key], () => select(i + 1, true), 'readback-link', { 'aria-label': FIELD_LABELS[key] + 'の欄へ' }),
        reading(key))));
  }

  function showForm() {
    const structured = data.mode === 'cer';
    split.setAttribute('aria-pressed', String(structured));
    essay.setAttribute('aria-pressed', String(!structured));
    splitBox.hidden = !structured;
    essayBox.hidden = structured;
    const other = structured ? ['discussion'] : CER;
    const joined = combinedText(data);
    const differs = data.freeEdited && data.discussion !== joined;
    alternate.hidden = !other.some((k) => inkFields[k].hasInk() || (differs && data[k].trim()));
    alternate.open = false;
    alternate.replaceChildren();
    if (!alternate.hidden) {
      alternate.append(el('summary', { text: structured ? '自由記述の下書きを見る' : '3つの欄の下書きを見る' }),
        discussionView(other));
    }
    note.textContent = !structured && !data.freeEdited && joined
      ? '書いた文を引き継ぎました。元の欄を残したまま、書き直せます。'
      : !alternate.hidden ? '両方の下書きが残ります。先生には選んでいる書き方の考察が表示されます。' : '';
    note.hidden = !note.textContent;
  }

  function switchForm(mode) {
    if (data.mode === mode) return;
    data = changeForm(data, mode);
    inputs.discussion.set(data.discussion);
    showForm();
    groups.cer.show();
    groups.free.show();
    save();
  }

  function select(i, focus = false, initial = false) {
    current = i;
    buttons.forEach((tab, n) => {
      tab.tabIndex = i === n ? 0 : -1;
      tab.setAttribute('aria-selected', String(i === n));
      panes[n].hidden = i !== n;
    });
    if (i === 3) { readBack(); showForm(); }
    for (const group of Object.values(groups)) group.show();
    syncMarks();
    if (focus) buttons[i].focus({ preventScroll: true });
    if (!initial && (focus || i === 3)) node.scrollIntoView?.({ block: 'start' });
  }

  function summary() {
    const dlg = el('dialog', { class: 'lab-summary', 'aria-labelledby': 'summary-name' });
    const close = () => { unregister(); if (dlg.open) dlg.close(); dlg.remove(); };
    const unregister = registerDialog(close);
    dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); close(); });
    dlg.append(el('header', {}, el('h2', { id: 'summary-name' }, icon('BookOpen', 21), '実験の記録'),
      button(icon('CircleX', 22), close, '', { 'aria-label': '閉じる' })),
    el('p', { class: 'lab-question', text: question }));
    for (const i of [1, 2, 3]) {
      const label = tabs[i][0];
      dlg.append(el('section', {}, el('h3', {}, icon(tabs[i][1], 19), label,
        button([icon('SquarePen', 15), '書く'], () => { close(); select(i, true); }, 'lab-jump', { 'aria-label': label + 'を書く' })),
      i === 3 ? discussionView(discussionFields(data)) : reading(i === 1 ? 'prediction' : 'result')));
    }
    dlg.append(button('記録に戻る', close, 'lab-return'));
    document.body.append(dlg);
    dlg.showModal();
  }

  return {
    node, overview, syncMarks,
    syncInk() {
      if (!data) return;
      syncMarks();
      for (const group of Object.values(groups)) group.show();
    },
    set(value) {
      const initial = !data;
      data = normalizeExperiment(value || {});
      for (const [key, field] of Object.entries(inputs)) field.set(data[key]);
      table.set(data.table);
      if (initial) {
        if (['discussion', ...CER].some(filled) || data.mode === 'free') current = 3;
        else if (filled('result')) current = 2;
        for (const group of Object.values(groups)) group.init();
      }
      select(current, false, true);
    },
  };
}
