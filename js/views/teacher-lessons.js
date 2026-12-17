// 先生の授業の一覧（#/t/lessons）。選んだ年度とクラスは、この画面にいる間だけ持つ。
import { el, confirmDialog, toast, statusChip } from '../ui.js';
import { CONFIG } from '../config.js';
import { newId } from '../ids.js';
import { schoolYear } from '../roster-logic.js';
import { checkLesson, sortLessons, sortUnits, materialList, todayString, dateLabel } from '../lesson-logic.js';
import { deleteLessonFlow } from '../lesson-flow.js';
import { lessonStatus } from './parts/lesson-status.js';
import { teacherNav } from './parts/teacher-nav.js';

function lessonError(code) {
  if (code === 'bad-date') return '日付を正しく入れてください。';
  if (code === 'no-title') return '授業名を入れてください。';
  return `授業名は ${CONFIG.lessonTitleMax} 文字までです。`;
}

export function mount(root, ctx) {
  let alive = true;
  let loading = false;
  let busy = false;
  let classesReady = false;
  let ready = false;
  const currentYear = schoolYear(ctx.now());
  let year = currentYear;
  let classId = '';
  let classes = [];
  let units = [];
  let lessons = [];
  const drafts = ctx.repo.forDrafts();
  let draftsReady = false;
  let filter = 'all';
  let editor = null;
  let countState = null;
  let countObserver = null;
  let activeCounts = 0;
  const yearClasses = () => classes.filter((c) => c.year === year);
  const dirty = () => editor !== null && editor.dirty();

  async function okToLeave() {
    if (busy) { toast('処理しています。終わるまで待ってください。'); return false; }
    if (!dirty()) return true;
    return confirmDialog({
      title: '保存していない変更があります',
      body: '授業の入力が、まだ保存されていません。保存しないで進むと、変更は消えます。進みますか？',
      okLabel: '保存しないで進む', cancelLabel: 'この画面に残る',
    });
  }
  if (ctx.setLeaveGuard) ctx.setLeaveGuard(okToLeave);
  const onBeforeUnload = (ev) => {
    if (!dirty() && !busy) return;
    ev.preventDefault();
    ev.returnValue = '';
  };
  window.addEventListener('beforeunload', onBeforeUnload);

  const yearSelect = el('select', { id: 'lesson-year', onchange: () => changeSelection('year') });
  const classSelect = el('select', { id: 'lesson-class', onchange: () => changeSelection('class') });
  const createBtn = el('button', { type: 'button', class: 'btn btn-primary lesson-create', text: '授業を作る', onclick: showCreateForm });
  const formArea = el('div', { class: 'form-area' });
  const progress = el('div', { class: 'page-message', role: 'status', 'aria-live': 'polite' });
  const message = el('div', { class: 'page-message', role: 'status', 'aria-live': 'polite' });
  const filters = [['all', 'すべて'], ['draft', '下書き'], ['published', '配信済み']].map(([key, label]) => {
    const count = el('span', { class: 'lesson-filter-count' });
    const button = el('button', { type: 'button', class: 'lesson-filter', onclick: () => {
      if (!ready || loading || busy || filter === key) return;
      filter = key;
      renderLessons();
    } }, label, count);
    return { key, label, button, count };
  });
  const filterBar = el('div', { class: 'lesson-status-filters', role: 'group', 'aria-label': '配信状況で絞り込む', hidden: true },
    filters.map((item) => item.button));
  const draftWarning = el('div', { class: 'notice lesson-draft-warning', role: 'status', hidden: true },
    el('span', { text: '下書きを読みこめませんでした。配信済みの授業だけを表示しています。' }),
    el('button', { type: 'button', class: 'btn', text: '読み直す', onclick: () => load() }));
  const listArea = el('div');
  root.replaceChildren(teacherNav({ ...ctx, okToLeave }, 'lessons'),
    el('main', { class: 'page-main teacher-lessons' },
      el('div', { class: 'lesson-toolbar' },
        el('h1', { text: '授業' }),
        el('div', { class: 'lesson-filters' },
          el('div', { class: 'field' }, el('label', { class: 'label', for: 'lesson-year', text: '年度' }), yearSelect),
          el('div', { class: 'field' }, el('label', { class: 'label', for: 'lesson-class', text: 'クラス' }), classSelect)),
        createBtn),
      formArea, progress, message, draftWarning, filterBar, listArea));

  function syncControls() {
    if (!alive) return;
    const locked = loading || busy;
    for (const control of root.querySelectorAll('button, input, select')) control.disabled = locked;
    yearSelect.disabled = locked || !classesReady;
    classSelect.disabled = locked || !classesReady || yearClasses().length === 0;
    createBtn.disabled = locked || !ready || !classId;
  }

  function closeForm() {
    editor = null;
    formArea.replaceChildren();
  }

  function fillClasses() {
    const choices = yearClasses();
    classId = choices[0]?.id || '';
    classSelect.replaceChildren(...(choices.length
      ? choices.map((c) => el('option', { value: c.id, text: c.name }))
      : [el('option', { value: '', text: 'クラスがありません' })]));
    classSelect.value = classId;
  }

  async function changeSelection(kind) {
    const next = kind === 'year' ? Number(yearSelect.value) : classSelect.value;
    yearSelect.value = String(year);
    classSelect.value = classId;
    if (loading || !(await okToLeave()) || !alive) return;
    closeForm();
    filter = 'all';
    message.replaceChildren();
    if (kind === 'year') {
      year = next;
      yearSelect.value = String(year);
      fillClasses();
    } else {
      classId = next;
      classSelect.value = classId;
    }
    await load();
  }

  async function showCreateForm() {
    if (loading || !ready || !classId || !(await okToLeave()) || !alive) return;
    const date = el('input', { id: 'lesson-date', type: 'date', value: todayString(ctx.now()) });
    const title = el('input', { id: 'lesson-title', type: 'text', autocomplete: 'off' });
    const unit = el('select', { id: 'lesson-unit' },
      el('option', { value: '', text: '（なし）' }),
      units.map((u) => el('option', { value: u.id, text: u.name })));
    const targets = yearClasses().map((c) => ({
      cls: c, input: el('input', { type: 'checkbox', checked: c.id === classId }),
      lessonId: newId(ctx.random, CONFIG.idLength),
    }));
    const snapshot = () => JSON.stringify([date.value, title.value, unit.value, targets.map((t) => t.input.checked)]);
    const baseline = snapshot();
    const error = el('div', { class: 'error', role: 'alert', hidden: true });
    const showError = (text) => { error.textContent = text; error.hidden = false; };
    // 授業名の入力中に Enter を押しても、配信しない。
    const save = el('button', { type: 'submit', class: 'btn', text: '下書きに保存' });
    const publish = el('button', { type: 'button', class: 'btn btn-primary', text: '今すぐ配信',
      onclick: () => create(false) });
    const cancel = el('button', {
      type: 'button', class: 'btn', text: 'やめる',
      onclick: async () => { if (await okToLeave() && alive) closeForm(); },
    });
    const form = el('form', { class: 'card inline-form', novalidate: true, 'aria-label': '授業を作る' },
      el('h2', { text: '授業を作る' }),
      el('div', { class: 'field' }, el('label', { class: 'label', for: 'lesson-date', text: '日付' }), date),
      el('div', { class: 'field' },
        el('label', { class: 'label', for: 'lesson-title', text: '授業名' }),
        el('p', { class: 'small muted field-hint', text: `${CONFIG.lessonTitleMax} 文字まで` }), title),
      el('div', { class: 'field' }, el('label', { class: 'label', for: 'lesson-unit', text: '単元' }), unit),
      el('fieldset', { class: 'lesson-targets' }, el('legend', { class: 'label', text: '対象のクラス' }),
        el('div', { class: 'check-list' }, targets.map(({ cls, input }) =>
          el('label', { class: 'check-row' }, input, el('span', { text: cls.name }))))),
      el('p', { class: 'small muted', text: '下書きは先生だけが見られます。あとでクラスごとに配信できます。' }),
      error, el('div', { class: 'dialog-actions' }, cancel, save, publish));
    editor = { dirty: () => snapshot() !== baseline };
    form.addEventListener('submit', (ev) => { ev.preventDefault(); void create(true); });

    async function create(draft) {
      if (busy || loading || !alive) return;
      if (draft && !draftsReady) { showError('下書きを読みこめません。授業の一覧を開き直してください。'); return; }
      error.hidden = true;
      const values = { date: date.value, title: title.value.trim(), unitId: unit.value };
      const code = checkLesson(values, { titleMax: CONFIG.lessonTitleMax });
      if (code) { showError(lessonError(code)); return; }
      const selected = targets.filter((t) => t.input.checked);
      if (selected.length === 0) { showError('対象のクラスを 1 つ以上選んでください。'); return; }
      busy = true;
      syncControls();
      progress.replaceChildren(statusChip('info', '保存しています…'));
      try {
        const repo = draft ? drafts : ctx.repo;
        await repo.createLessons(selected.map((t) => ({
          classId: t.cls.id, lessonId: t.lessonId, ...values,
        })), ctx.now());
        if (!alive) return;
        closeForm();
        if (!selected.some((t) => t.cls.id === classId)) {
          classId = selected[0].cls.id;
          classSelect.value = classId;
        }
        // 絞り込み中も、今作った授業を一覧に出す。
        if (filter !== 'all') filter = draft ? 'draft' : 'published';
        toast(draft ? '下書きに保存しました。生徒には配信していません。' : '授業を配信しました。');
        await load();
      } catch {
        if (alive) showError('つながりません。もう一度ためしてください。');
      } finally {
        busy = false;
        if (alive) { progress.replaceChildren(); syncControls(); }
      }
    }
    formArea.replaceChildren(form);
    title.focus();
  }

  async function removeLesson(lesson) {
    if (busy || loading) return;
    const cid = classId;
    const draft = lesson.draft;
    const repo = draft ? drafts : ctx.repo;
    busy = true;
    syncControls();
    message.replaceChildren();
    if (!draft) progress.replaceChildren(statusChip('info', '生徒の記録を確かめています…'));
    try {
      const count = draft ? 0 : await repo.countRecords(cid, lesson.id);
      if (!alive) return;
      if (count > 0) {
        message.replaceChildren(el('p', { class: 'notice', text: '生徒の記録がある授業は消せません。' }));
        return;
      }
      const ok = await confirmDialog({
        title: `${draft ? '下書き' : '配信済みの授業'}「${lesson.title}」を消しますか？`,
        body: 'この授業と、置いてある資料の一覧を消します。', okLabel: '消す', danger: true,
      });
      if (!ok || !alive) return;
      progress.replaceChildren(statusChip('info', '消しています…'));
      const result = await deleteLessonFlow({ repo, draft, files: ctx.files, classId: cid, lesson });
      if (!alive) return;
      if (!result.deleted && result.reason === 'has-records') {
        message.replaceChildren(el('p', { class: 'notice', text: '生徒の記録がある授業は消せません。' }));
        return;
      }
      if (result.leftover > 0) {
        message.replaceChildren(el('p', { class: 'notice', text: '授業を消しました。一部のファイルを片付けられませんでした（Drive に残っています）。' }));
      } else {
        toast(draft ? '下書きを消しました。' : '授業を消しました。');
      }
      await load();
    } catch {
      if (alive) message.replaceChildren(el('p', { class: 'error', role: 'alert', text: 'つながりません。消せませんでした。もう一度ためしてください。' }));
    } finally {
      busy = false;
      if (alive) { progress.replaceChildren(); syncControls(); }
    }
  }

  function updateRecordCount(state, entry) {
    if (!alive || state !== countState || !entry.node) return;
    const denominator = state.members === null ? '' : ` / ${state.members}`;
    entry.node.textContent = `記録 ${entry.value}${denominator} 人`;
  }

  function prepareCounts() {
    if (countState?.classId === classId) return;
    countObserver?.disconnect();
    countObserver = null;
    countState = classId ? { classId, members: null, entries: new Map(), queue: [] } : null;
    if (!countState) return;
    const state = countState;
    void (async () => {
      try {
        const members = await ctx.repo.getMembers(state.classId);
        if (!alive || state !== countState) return;
        state.members = members.length;
      } catch {
        // 名簿を読めないときは、人数を推測せず分母を省く。
        if (!alive || state !== countState) return;
      }
      for (const entry of state.entries.values()) updateRecordCount(state, entry);
    })();
  }

  function readQueuedCounts() {
    if (!alive || !countState) return;
    const state = countState;
    while (activeCounts < 4 && state.queue.length > 0) {
      const entry = state.queue.shift();
      activeCounts += 1;
      void (async () => {
        try {
          const count = await ctx.repo.countRecords(state.classId, entry.lessonId);
          if (alive && state === countState) entry.value = count;
        } catch {
          if (alive && state === countState) entry.value = '?';
        } finally {
          updateRecordCount(state, entry);
          activeCounts -= 1;
          readQueuedCounts();
        }
      })();
    }
  }

  function queueCount(state, entry) {
    if (!alive || state !== countState || entry.requested) return;
    entry.requested = true;
    state.queue.push(entry);
    readQueuedCounts();
  }

  function renderLessons() {
    countObserver?.disconnect();
    countObserver = null;
    if (countState) for (const entry of countState.entries.values()) entry.node = null;
    if (!classId) {
      listArea.replaceChildren(el('p', { class: 'home-empty', text: '先にクラスを作ってください。' }));
      return;
    }
    draftWarning.hidden = draftsReady;
    filterBar.hidden = !draftsReady;
    const draftCount = lessons.filter((lesson) => lesson.draft).length;
    const counts = { all: lessons.length, draft: draftCount, published: lessons.length - draftCount };
    for (const { key, label, button, count } of filters) {
      count.textContent = String(counts[key]);
      button.setAttribute('aria-label', `${label} ${counts[key]}件`);
      button.setAttribute('aria-pressed', String(filter === key));
    }
    const visible = filter === 'all' ? lessons : lessons.filter((lesson) => Boolean(lesson.draft) === (filter === 'draft'));
    if (!visible.length) {
      const text = filter === 'draft' ? '下書きはありません。'
        : filter === 'published' || !draftsReady ? '配信済みの授業はありません。'
          : 'まだ授業がありません。「授業を作る」で作ってください。';
      listArea.replaceChildren(el('p', { class: 'home-empty', role: 'status', text }));
      return;
    }
    const unitNames = new Map(units.map((u) => [u.id, u.name]));
    const state = countState;
    const visibleRows = new Map();
    listArea.replaceChildren(el('ul', { class: 'lesson-rows' }, visible.map((lesson) => {
      const materials = materialList(lesson.materials);
      const boards = materials.filter((m) => m.kind === 'board').length;
      const handouts = materials.filter((m) => m.kind === 'handout').length;
      let entry = null;
      if (!lesson.draft) {
        entry = state.entries.get(lesson.id);
        if (!entry) {
          entry = { lessonId: lesson.id, value: '…', requested: false, node: null };
          state.entries.set(lesson.id, entry);
        }
        entry.node = el('span', { class: 'lesson-record-count' });
        updateRecordCount(state, entry);
      }
      const status = lesson.draft ? '下書き' : '配信済み';
      const title = lesson.title || '（授業名なし）';
      const label = `${status} ${dateLabel(lesson.date)}「${title}」`;
      const row = el('li', { class: `lesson-row ${lesson.draft ? 'is-draft' : 'is-published'}` },
        el('button', {
          type: 'button', class: 'lesson-open', 'aria-label': `${label}を開く`,
          onclick: () => ctx.navigate('t-lesson', { classId, lessonId: lesson.id, draft: lesson.draft }),
        },
        lessonStatus(lesson.draft),
        el('span', { class: 'lesson-date', text: dateLabel(lesson.date) }),
        el('span', { class: 'lesson-summary' },
          el('span', { class: 'lesson-title', text: title }),
          el('span', { class: 'lesson-details' },
            el('span', { text: unitNames.get(lesson.unitId) || '（単元なし）' }),
            el('span', { class: 'lesson-count', text: `板書 ${boards}・資料 ${handouts}` })))),
        el('div', { class: 'lesson-actions' },
          lesson.draft ? el('span', { class: 'lesson-private', text: '先生のみ' }) :
            el('div', { class: 'lesson-review' }, entry.node,
              el('button', { type: 'button', class: 'btn', text: '記録を見る ›',
                'aria-label': `${label}の記録を見る`,
                onclick: () => ctx.navigate('t-review', { classId: state.classId, lessonId: lesson.id }) })),
          el('button', { type: 'button', class: 'btn btn-danger-text', text: '消す',
            'aria-label': `${label}を消す`, onclick: () => removeLesson(lesson) })));
      if (entry) visibleRows.set(row, entry);
      return row;
    })));
    if (typeof window.IntersectionObserver === 'function') {
      countObserver = new window.IntersectionObserver((entries, observer) => {
        if (!alive || state !== countState || observer !== countObserver) return;
        for (const item of entries) {
          if (!item.isIntersecting) continue;
          observer.unobserve(item.target);
          const entry = visibleRows.get(item.target);
          if (entry) queueCount(state, entry);
        }
      });
      for (const [row, entry] of visibleRows) if (!entry.requested) countObserver.observe(row);
    } else {
      for (const entry of visibleRows.values()) queueCount(state, entry);
    }
  }

  async function load() {
    countObserver?.disconnect();
    countObserver = null;
    loading = true;
    ready = false;
    filterBar.hidden = true;
    draftWarning.hidden = true;
    listArea.replaceChildren(el('p', { class: 'loading', role: 'status', text: '読みこんでいます…' }));
    syncControls();
    try {
      if (!classesReady) {
        classes = await ctx.repo.listClasses();
        if (!alive) return;
        const years = [...new Set([currentYear, ...classes.map((c) => c.year)])].sort((a, b) => b - a);
        yearSelect.replaceChildren(...years.map((y) => el('option', { value: String(y), text: `${y} 年度` })));
        yearSelect.value = String(year);
        fillClasses();
        classesReady = true;
      }
      prepareCounts();
      if (classId) {
        const [loadedUnits, loadedLessons, loadedDrafts] = await Promise.all([
          ctx.repo.listUnits(year), ctx.repo.listLessons(classId), drafts.listLessons(classId).catch(() => null),
        ]);
        if (!alive) return;
        units = sortUnits(loadedUnits);
        draftsReady = loadedDrafts !== null;
        if (!draftsReady) filter = 'all';
        lessons = [...(loadedDrafts || []).map((lesson) => ({ ...lesson, draft: true })), ...sortLessons(loadedLessons)];
      } else {
        units = [];
        lessons = [];
      }
      ready = true;
      renderLessons();
    } catch {
      if (alive) listArea.replaceChildren(
        el('p', { class: 'error', role: 'alert', text: 'つながりません。もう一度ためしてください。' }),
        el('button', { type: 'button', class: 'btn', text: 'もう一度ためす', onclick: () => load() }));
    } finally {
      loading = false;
      syncControls();
    }
  }

  load();
  return () => {
    alive = false;
    countObserver?.disconnect();
    countObserver = null;
    countState = null;
    window.removeEventListener('beforeunload', onBeforeUnload);
  };
}
