// 生徒本人の記録だけを、選んだ年度・クラスで読み返す。授業一覧の表示時は全件を読まない。
import { el, confirmDialog, registerDialog } from '../../ui.js';
import { dateLabel } from '../../lesson-logic.js';
import { pickInitial } from '../../record-logic.js';
import { CONFIG } from '../../config.js';
import { pendingLessons } from '../../record-flow.js';
import { lessonIcon } from './lesson-icon.js';

export function studentNotebook({ ctx, studentId, openLesson, readRecord, invalidate }) {
  const node = el('section', { class: 'student-notebook', hidden: true });
  const status = el('div', { role: 'status', class: 'page-message' });
  const items = el('div', { class: 'notebook-items' });
  const bar = el('div', { class: 'lesson-status-filters', role: 'group', 'aria-label': '疑問を絞り込む' });
  let revision = 0;
  let filter = 'all';
  let entries = [];
  let questions = false;
  let edit = null;

  async function canLeave() {
    if (!edit) return true;
    if (edit.saving) return false;
    if (edit.input.value === edit.initial) return true;
    return confirmDialog({ title: '解決のメモを保存せずに閉じますか？', body: '書きかけの解決のメモは残りません。',
      okLabel: '閉じる', cancelLabel: '書き続ける', danger: true });
  }

  function changeResolution(entry) {
    if (edit || entry.pending) return;
    const { lesson, record } = entry;
    const undo = !!record.resolution?.solved;
    const input = el('textarea', { rows: 4, maxlength: 1200, value: record.resolution?.memo || '',
      placeholder: 'どんなことが分かった？' });
    const error = el('p', { class: 'error', role: 'alert' });
    const submit = el('button', { type: 'button', class: 'btn btn-primary', text: undo ? '未解決に戻す' : '解決済みにする',
      onclick: save });
    const cancel = el('button', { type: 'button', class: 'btn', text: 'やめる', onclick: close });
    const modal = el('dialog', { class: 'confirm notebook-dialog', 'aria-labelledby': 'solve-title',
      oncancel: (e) => { e.preventDefault(); void close(); } },
      el('h2', { id: 'solve-title', text: undo ? '考え中に戻しますか？' : '疑問を解決済みにする' }),
      el('p', { text: record.question || '手書きの疑問' }),
      undo ? el('p', { text: '解決のメモは残ります。' }) :
        el('label', { class: 'field' }, '解決のメモ（任意・先生も読めます）', input),
      error, el('div', { class: 'dialog-actions' }, cancel, submit));
    const unregister = registerDialog(dispose);
    const current = { input, initial: input.value, saving: false, dispose };
    edit = current;
    const warnIfDirty = (event) => {
      if (current.saving || input.value !== current.initial) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warnIfDirty);
    function dispose() {
      if (edit !== current) return;
      edit = null;
      window.removeEventListener('beforeunload', warnIfDirty);
      unregister();
      modal.close();
      modal.remove();
    }
    async function close() {
      if (await canLeave()) dispose();
    }
    async function save() {
      if (current.saving || edit !== current) return;
      current.saving = submit.disabled = input.disabled = cancel.disabled = true;
      const resolution = { solved: !undo, memo: input.value.trim() };
      try {
        await ctx.repo.saveResolution(lesson.classId, lesson.id, studentId, resolution);
        if (edit !== current) return;
        record.resolution = resolution;
        invalidate(lesson.id);
        ctx.offline?.touch?.(lesson.classId, lesson.id, studentId);
        dispose();
        render();
      } catch {
        error.textContent = '保存できませんでした。書きかけを残しています。もう一度ためしてください。';
        current.saving = submit.disabled = input.disabled = cancel.disabled = false;
      }
    }
    document.body.append(modal);
    modal.showModal();
    if (!undo) input.focus();
  }

  function card(entry) {
    const { lesson, record, reply, thumb, pending } = entry;
    const solved = !!record?.resolution?.solved;
    const question = record?.question.trim();
    return el('article', { class: 'notebook-entry' },
      el('div', { class: 'note-body' },
        el('div', { class: 'note-meta' },
          questions ? el('span', { class: `note-state ${solved ? 'solved' : ''}` },
            lessonIcon(solved ? 'CircleCheck' : 'Lightbulb', 16), solved ? '解決済み' : '考え中') : null,
          el('span', { text: dateLabel(lesson.date) }), el('span', { text: lesson.title }),
          pending ? el('span', { text: '未送信' }) : null),
        question ? el('h2', { text: question }) : null,
        thumb ? el('img', { class: 'review-ink-thumb', src: thumb, alt: '手書きの疑問' })
          : record?.ink?.question ? el('p', { text: '手書きの疑問があります。授業を開くと読めます。' }) : null,
        reply?.text ? el('div', { class: 'note-comment' },
          el('strong', {}, lessonIcon('MessageCircle', 17), ' 先生からのコメント'), el('p', { text: reply.text })) : null,
        record?.resolution?.memo ? el('div', { class: 'solution-note' },
          el('strong', { text: '解決のメモ' }), el('p', { text: record.resolution.memo })) : null),
      el('div', { class: 'note-actions' },
        el('button', { type: 'button', class: 'btn', onclick: () => openLesson(lesson.id) }, lessonIcon('BookOpen', 17), '授業を見返す'),
        questions && !pending ? el('button', { type: 'button', class: 'btn solve-btn', onclick: () => changeResolution(entry) },
          lessonIcon(solved ? 'Undo2' : 'CircleCheck', 17), solved ? '未解決に戻す' : '解決した！') : null));
  }

  const filters = [['all', 'すべて'], ['open', '考え中'], ['done', '解決済み']].map(([key, label]) => {
    const count = el('span', { class: 'lesson-filter-count' });
    const button = el('button', { type: 'button', class: 'lesson-filter', onclick: () => { filter = key; render(); } }, label, count);
    bar.append(button);
    return { key, count, button };
  });
  function render() {
    const match = (entry, key) => key === 'all' || !!entry.record?.resolution?.solved === (key === 'done');
    for (const { key, button, count } of filters) {
      count.textContent = String(entries.filter((entry) => match(entry, key)).length);
      button.setAttribute('aria-pressed', String(filter === key));
    }
    const visible = entries.filter((entry) => match(entry, filter));
    items.replaceChildren(...visible.map(card));
    if (!visible.length && !status.textContent) items.append(el('p', { class: 'home-empty',
      text: questions ? 'ここに表示する疑問はありません。' : '先生からのコメントはまだありません。' }));
  }

  async function load(page, classId, lessons, replyMarks) {
    const id = ++revision;
    questions = page === 'questions';
    filter = 'all';
    node.hidden = false;
    bar.hidden = !questions;
    entries = [];
    items.replaceChildren();
    status.textContent = '読みこんでいます…';
    node.replaceChildren(el('h1', { text: questions ? '自分の疑問' : '先生からのコメント' }), bar, status, items);
    const pending = pendingLessons(ctx.drafts, studentId, classId, ctx.inkDrafts);
    const queue = lessons.filter((l) => questions || replyMarks === null || Object.hasOwn(replyMarks, l.id));
    const results = new Map();
    let failed = false;
    async function read() {
      while (revision === id && queue.length) {
        const lesson = queue.shift();
        try {
          // 記録を読めなくても、受け取ったコメントは表示する。
          const server = await readRecord(lesson.id).catch(() => { failed = true; return null; });
          if (revision !== id) return;
          const draft = ctx.drafts.get(studentId, classId, lesson.id);
          const { record: text } = pickInitial(server, draft, { max: CONFIG.recordTextMax });
          const record = { ...server, ...text };
          const hand = record.ink?.question;
          if (questions && !record.question.trim() && !hand) continue;
          const reply = replyMarks === null || Object.hasOwn(replyMarks, lesson.id)
            ? await ctx.repo.getReply(classId, lesson.id, studentId).catch(() => { failed = true; return null; }) : null;
          if (id !== revision || (!questions && !reply?.text)) continue;
          const thumb = hand ? await ctx.repo.getQuestionThumb(classId, lesson.id, studentId).catch(() => null) : null;
          if (id !== revision) return;
          results.set(lesson.id, { lesson, record, reply, thumb, pending: pending.has(lesson.id) });
        } catch { failed = true; }
      }
    }
    render();
    await Promise.all([read(), read(), read()]);
    if (id !== revision) return;
    status.replaceChildren();
    if (failed) status.append(el('span', { text: '一部を読みこめませんでした。' }),
      el('button', { type: 'button', class: 'btn', text: '読み直す', onclick: () => load(page, classId, lessons, replyMarks) }));
    entries = lessons.map((lesson) => results.get(lesson.id)).filter(Boolean);
    render();
  }

  function hide() { revision++; node.hidden = true; edit?.dispose(); node.replaceChildren(); }
  return { node, load, hide, canLeave };
}
