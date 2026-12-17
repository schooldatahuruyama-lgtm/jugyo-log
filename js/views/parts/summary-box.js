// 読みこんだ一覧だけで作るまとめ。画面が替わったらコピーの結果も破棄する。
import { el, toast, registerDialog } from '../../ui.js';
import { lessonIcon } from './lesson-icon.js';
import { normalizeText, extractWords, summarize, summaryText } from '../../summary-logic.js';

export function summaryBox({ students, records, terms, openRecord }) {
  let alive = true;
  let copying = false;
  let selected = null;
  const summary = summarize({ students, records, terms });
  const labelOf = (student) => !student.inRoster ? '名簿にいない' : student.number === null ? '出席番号なし' : `${student.number} 番`;
  const fields = [['question', '疑問', 'MessageCircleQuestion'], ['learned', '分かったこと', 'Lightbulb']];
  const copyArea = el('div', { class: 'review-copy-area' });
  const copy = el('button', { type: 'button', class: 'btn', onclick: copySummary }, lessonIcon('Copy', 17), 'まとめをコピー');
  const node = el('section', { id: 'review-summary-view', class: 'summary-box', 'aria-labelledby': 'review-summary-heading' });
  const details = el('dialog', { id: 'review-summary-details', class: 'summary-details', hidden: true,
    'aria-labelledby': 'summary-word-heading', oncancel: (event) => { event.preventDefault(); closeDetails(); },
    onclick: (event) => { if (event.target === details) closeDetails(); } });
  let unregister;

  function bar(count, className) {
    const fill = el('span', { class: className });
    fill.style.width = students.length ? `${100 * count / students.length}%` : '0%';
    return fill;
  }

  const modes = [['text', '文字'], ['ink', '手書きのみ'], ['none', '未記入']];
  const participation = el('section', { class: 'review-block summary-participation' },
    el('div', { class: 'review-block-heading' }, el('h2', {}, lessonIcon('NotebookPen', 21), '振り返りの記入状況')),
    fields.map(([field, label, icon]) => {
      const counts = summary.counts[field];
      return el('div', { class: 'summary-part' },
        el('div', { class: 'summary-part-title' }, el('h3', { class: `field-${field}` }, lessonIcon(icon), label),
          el('strong', {}, String(counts.text + counts.ink), el('small', { text: ` / ${students.length} 人` }))),
        el('div', { class: 'summary-track', 'aria-hidden': 'true' },
          modes.map(([key]) => bar(counts[key], `mode-${key}`))),
        el('div', { class: 'summary-legend' }, modes.map(([key, name]) =>
          el('span', {}, el('i', { class: `mode-${key}` }), name, el('b', { text: `${counts[key]} 人` })))));
    }));

  function excerpts(items) {
    return items.length ? el('ul', { class: 'summary-excerpts' }, items.map(({ student, text }) => el('li', {},
      el('button', { type: 'button', onclick: () => openRecord(student.studentId) },
        el('span', { class: 'review-person', text: labelOf(student) }),
        el('span', { class: 'summary-text', text }), lessonIcon('ChevronRight', 16)))))
      : el('p', { class: 'review-caption', text: '（ありません）' });
  }

  function closeDetails() {
    if (!selected) return;
    unregister();
    const opener = selected;
    selected = null;
    opener.setAttribute('aria-expanded', 'false');
    details.close();
    details.hidden = true;
    details.replaceChildren();
    if (alive) opener.focus();
  }

  // 選んだ欄の文章を先に出す。同じ言葉をもう一方の欄で探し直す必要はない。
  function showDetails(button, word, matches, initialField) {
    if (!alive) return;
    if (selected === button) { closeDetails(); return; }
    if (selected) closeDetails();
    selected = button;
    button.setAttribute('aria-expanded', 'true');
    const close = el('button', { type: 'button', class: 'btn', 'aria-label': '閉じる', onclick: closeDetails }, lessonIcon('CircleX'));
    const body = el('div', { class: 'summary-dialog-body', id: 'summary-originals' });
    const controls = el('div', { class: 'review-choices', role: 'group', 'aria-label': '文章の種類' });
    const choices = fields.map(([field, label, icon]) => {
      const count = matches[field].length;
      const choice = el('button', { type: 'button', class: 'btn', 'aria-controls': 'summary-originals',
        disabled: !count, onclick: () => read(field) }, lessonIcon(icon, 17), `${label}（${count} 人）`);
      controls.append(choice);
      return { field, choice };
    });
    function read(field) {
      for (const item of choices) item.choice.setAttribute('aria-pressed', String(item.field === field));
      body.replaceChildren(excerpts(matches[field].map((student) => ({ student, text: student.record[field] }))));
      body.scrollTop = 0;
    }
    if (matches.question.length || matches.learned.length) {
      read(initialField || (matches.question.length ? 'question' : 'learned'));
    } else {
      controls.hidden = true;
      body.append(el('p', { class: 'review-caption', text: 'この用語を書いた生徒はいません。' }));
    }
    details.append(el('div', { class: 'summary-dialog-title' },
      el('h3', { id: 'summary-word-heading', text: `「${word}」を書いた生徒` }), close), controls, body);
    details.hidden = false;
    unregister = registerDialog(closeDetails);
    details.showModal();
    close.focus();
  }

  function disclosure(text, word, matches, field) {
    const button = el('button', { type: 'button', 'aria-haspopup': 'dialog',
      'aria-expanded': 'false', 'aria-controls': 'review-summary-details',
      onclick: () => showDetails(button, word, matches(), field) }, text, lessonIcon('ChevronRight', 15));
    return button;
  }

  function termTable() {
    return el('section', { class: 'review-block' }, el('h3', {}, lessonIcon('Bookmark'), '重要用語'),
      el('table', { class: 'summary-table', 'aria-label': '重要用語を書いた人数' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: '用語' }),
          fields.map(([field, label]) => el('th', { scope: 'col', class: `field-${field}`, text: label })))),
        el('tbody', {}, summary.terms.map((item) => {
          const button = disclosure(item.term, item.term, () => item);
          return el('tr', {}, el('th', { scope: 'row' }, button), fields.map(([field, label]) => {
            const count = item[field].length;
            const cell = el(count ? 'button' : 'div', { class: 'summary-count',
              ...(count ? { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
                'aria-controls': 'review-summary-details', 'aria-label': `${item.term}の${label}を読む（${count} 人）`,
                onclick: () => showDetails(cell, item.term, item, field) } : {}) },
            el('span', { 'aria-hidden': 'true' }, bar(count, `bar-${field}`)), `${count} 人`);
            return el('td', {}, cell);
          }));
        }))));
  }

  function frequentWords() {
    return el('section', { class: 'review-block summary-frequent' },
      el('h3', {}, lessonIcon('MessageCircle'), 'よく出た言葉'),
      fields.map(([field, label, icon]) => {
        const words = summary.words[field];
        return el('section', { class: `field-${field}` }, el('h4', {}, lessonIcon(icon, 17), label), words.length
          ? el('div', { class: 'summary-words' }, words.map(({ word, students: writers }) =>
            disclosure(`${word}（${writers.length} 人）`, word, () => Object.fromEntries(fields.map(([name]) =>
              [name, students.filter((student) => extractWords(student.record?.[name]).includes(normalizeText(word)))])), field)))
          : el('p', { class: 'review-caption', text: '2 人以上が書いた言葉はありません。' }));
      }));
  }

  async function copySummary() {
    if (!alive || copying) return;
    copying = true;
    copy.disabled = true;
    copyArea.replaceChildren();
    const value = summaryText(summary, labelOf);
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') throw new Error('コピーを使えません');
      await navigator.clipboard.writeText(value);
      if (alive) toast('まとめをコピーしました。');
    } catch {
      if (!alive) return;
      const text = el('textarea', { id: 'summary-copy-text', rows: 8, readonly: true, value });
      copyArea.replaceChildren(el('div', { class: 'notice' },
        el('p', { role: 'status', text: 'コピーできませんでした。下の文章を選んで、コピーしてください。' }),
        el('label', { class: 'label', for: 'summary-copy-text', text: 'コピーする文章' }), text,
        el('button', { type: 'button', class: 'btn', text: '閉じる', onclick: () => { copyArea.replaceChildren(); copy.focus(); } })));
      text.focus();
      text.select();
    } finally {
      if (alive) { copying = false; copy.disabled = false; }
    }
  }

  if (!students.some((student) => student.record)) {
    node.append(el('div', { class: 'review-block' }, el('h2', { id: 'review-summary-heading', text: 'まとめ（自動）' }),
      el('p', { text: 'まだ記録がありません。' })));
  } else {
    node.append(el('div', { class: 'review-block-heading' }, el('div', {},
      el('h2', { id: 'review-summary-heading', text: '振り返りの内容' }),
      el('p', { class: 'review-caption', text: '文字で書いた記録を集計しています。言葉を選ぶと生徒の文章を読めます。' })), copy),
    copyArea, el('div', { class: 'summary-analysis' }, summary.terms.length ? termTable() : null, frequentWords()),
    el('section', { class: 'review-block summary-low' },
      el('h3', {}, lessonIcon('MessageCircleQuestion'), '理解度が低い生徒の疑問'),
      summary.low.items.length || !summary.low.ink ? excerpts(summary.low.items) : null,
      summary.low.ink ? el('p', { class: 'review-caption', text: `手書きのみで疑問を書いた生徒が ${summary.low.ink} 人います。` }) : null),
    details);
  }
  return { node, participation, destroy: () => { alive = false; closeDetails(); } };
}
