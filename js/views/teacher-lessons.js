// 先生の授業の一覧（#/t/lessons）。選んだ年度とクラスは、この画面にいる間だけ持つ。
import { el, confirmDialog, toast, statusChip } from '../ui.js';
import { CONFIG } from '../config.js';
import { experimentSettingField } from './parts/experiment-setting.js';
import { newId } from '../ids.js';
import { schoolYear } from '../roster-logic.js';
import { checkLesson, sortLessons, sortUnits, materialList, todayString, dateLabel } from '../lesson-logic.js';
import { deleteLessonFlow } from '../lesson-flow.js';
import { lessonStatus } from './parts/lesson-status.js';
import { lessonDisplay, lessonCover } from './parts/lesson-display.js';
import { lessonIcon } from './parts/lesson-icon.js';
import { lessonMatrix } from './parts/lesson-matrix.js';
import { chooseDistribution } from './parts/lesson-distribution.js';
import { readDistributions } from '../lesson-distribution.js';
import { termKey } from '../term-logic.js';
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
  let matrix = Boolean(ctx.params?.matrix);
  let matrixId = 0;
  let distribution = null;
  const strips = new Map();
  const dialogs = new AbortController();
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
  const createBtn = el('button', { type: 'button', class: 'btn btn-primary lesson-create', text: '授業を作る', onclick: () => showCreateForm() });
  const view = lessonDisplay(() => { if (ready && !matrix) renderLessons(); });
  const search = el('input', { type: 'search', placeholder: '授業名・単元で検索', 'aria-label': '授業を検索',
    oninput: () => { if (ready && !matrix) renderLessons(); } });
  const searchBar = el('label', { class: 'lesson-search' }, lessonIcon('Search', 18), search);
  const matrixButton = el('button', { type: 'button', class: 'btn matrix-switch',
    onclick: () => changePage(!matrix) });
  const heading = el('h1', { text: '授業一覧', tabindex: '-1' });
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
  const tools = el('div', { class: 'list-tools', hidden: true }, filterBar, view.node);
  const classField = el('div', { class: 'field' }, el('label', { class: 'label', for: 'lesson-class', text: 'クラス' }), classSelect);
  root.replaceChildren(teacherNav({ ...ctx, okToLeave }, 'lessons'),
    el('main', { class: 'page-main teacher-lessons' },
      el('div', { class: 'lesson-toolbar' },
        heading,
        el('div', { class: 'lesson-filters' },
          el('div', { class: 'field' }, el('label', { class: 'label', for: 'lesson-year', text: '年度' }), yearSelect),
          classField),
        searchBar, matrixButton, createBtn),
      formArea, progress, message, draftWarning, tools, listArea));

  async function changePage(showMatrix, nextClass = classId) {
    if (loading || busy || !(await okToLeave()) || !alive) return;
    closeForm();
    matrix = showMatrix;
    classId = nextClass;
    classSelect.value = classId;
    filter = 'all';
    search.value = '';
    message.replaceChildren();
    await load();
  }

  async function publish(cls, item, initialId) {
    if (loading || busy || !alive) return;
    if (editor) { toast('先に作成中の授業を保存するか、やめてください。'); return; }
    const opener = document.activeElement;
    busy = true;
    syncControls();
    try {
      if (yearClasses().length > 1) {
        const result = await chooseDistribution({ ctx, cls, lesson: item, units, initialId, signal: dialogs.signal });
        if (!alive) return;
        if (result.action !== 'return') {
          matrix = result.action === 'matrix';
          filter = 'all';
          search.value = '';
        } else if (filter === 'draft' && result.sentIds.has(classId) && item.classId === classId) {
          filter = 'published';
        }
        if (result.refresh || result.action !== 'return') {
          message.replaceChildren();
          await load();
          heading.focus();
        }
        return;
      }
      if (!item.draft) return;
      const ok = await confirmDialog({ title: '授業を配信しますか？',
        body: `${cls.name} の生徒に、${dateLabel(item.date)}「${item.title}」とその資料・用語・リンクが見えるようになります。`,
        okLabel: '配信する', signal: dialogs.signal });
      if (!ok || !alive) return;
      progress.replaceChildren(statusChip('info', '配信しています…'));
      await ctx.repo.publishDraft(cls.id, item.id, ctx.now());
      if (!alive) return;
      if (filter === 'draft') filter = 'published';
      toast(`${cls.name} に配信しました。`);
      await load();
    } catch {
      if (alive) message.replaceChildren(el('p', { class: 'error', role: 'alert',
        text: '配信を確認できませんでした。一覧を読み直してください。' }),
      el('button', { type: 'button', class: 'btn', text: '読み直す', onclick: () => load() }));
    } finally {
      busy = false;
      if (alive) { progress.replaceChildren(); syncControls(); }
      if (alive && opener?.isConnected) opener.focus();
    }
  }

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

  function fillClasses(preferred = '') {
    const choices = yearClasses();
    classId = choices.find((c) => c.id === preferred)?.id || choices[0]?.id || '';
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
    search.value = '';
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

  async function showCreateForm(original = null) {
    if (loading || !ready || !classId || !(await okToLeave()) || !alive) return;
    const date = el('input', { id: 'lesson-date', type: 'date', value: todayString(ctx.now()) });
    const title = el('input', { id: 'lesson-title', type: 'text', autocomplete: 'off' });
    const unit = el('select', { id: 'lesson-unit' },
      el('option', { value: '', text: '（なし）' }),
      units.map((u) => el('option', { value: u.id, text: u.name })));
    if (original) {
      title.value = original.title;
      unit.value = original.unitId;
    }
    const targets = yearClasses().map((c) => ({
      cls: c, input: el('input', { type: 'checkbox', checked: c.id === classId }),
      lessonId: newId(ctx.random, CONFIG.idLength),
    }));
    const batchId = newId(ctx.random, CONFIG.idLength);
    const experiment = experimentSettingField();
    const snapshot = () => JSON.stringify([date.value, title.value, unit.value, experiment.get(), targets.map((t) => t.input.checked)]);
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
      el('h2', { text: original ? '授業名と単元を複製' : '授業を作る' }),
      original ? el('p', { class: 'small', text: '資料、用語、リンク、生徒の記録は引き継ぎません。' }) : null,
      el('div', { class: 'field' }, el('label', { class: 'label', for: 'lesson-date', text: '日付' }), date),
      el('div', { class: 'field' },
        el('label', { class: 'label', for: 'lesson-title', text: '授業名' }),
        el('p', { class: 'small muted field-hint', text: `${CONFIG.lessonTitleMax} 文字まで` }), title),
      el('div', { class: 'field' }, el('label', { class: 'label', for: 'lesson-unit', text: '単元' }), unit),
      experiment.node,
      el('fieldset', { class: 'lesson-targets' }, el('legend', { class: 'label', text: '対象のクラス' }),
        el('div', { class: 'check-list' }, targets.map(({ cls, input }) =>
          el('label', { class: 'check-row' }, input, el('span', { text: cls.name }))))),
      el('p', { class: 'small muted', text: '下書きは先生だけが見られます。あとで複数のクラスにまとめて配信できます。' }),
      error, el('div', { class: 'dialog-actions' }, cancel, save, publish));
    editor = { dirty: () => snapshot() !== baseline };
    form.addEventListener('submit', (ev) => { ev.preventDefault(); void create(true); });

    async function create(draft) {
      if (busy || loading || !alive) return;
      if (draft && !draftsReady) { showError('下書きを読みこめません。授業の一覧を開き直してください。'); return; }
      error.hidden = true;
      const values = { date: date.value, title: title.value.trim(), unitId: unit.value, experiment: experiment.get() };
      const code = checkLesson(values, { titleMax: CONFIG.lessonTitleMax });
      if (code) { showError(lessonError(code)); return; }
      const selected = targets.filter((t) => t.input.checked);
      if (selected.length === 0) { showError('対象のクラスを 1 つ以上選んでください。'); return; }
      busy = true;
      syncControls();
      try {
        if (!draft) {
          const ok = await confirmDialog({ title: '授業を配信しますか？',
            body: `${selected.map(({ cls }) => cls.name).join('、')} の生徒に「${values.title}」が見えるようになります。`,
            okLabel: '配信する', signal: dialogs.signal });
          if (!ok || !alive) return;
        }
        progress.replaceChildren(statusChip('info', '保存しています…'));
        const repo = draft ? drafts : ctx.repo;
        await repo.createLessons(selected.map((t) => ({
          classId: t.cls.id, lessonId: t.lessonId, ...values,
        })), ctx.now(), batchId);
        if (!alive) return;
        closeForm();
        search.value = '';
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
    entry.progress.hidden = !Number.isInteger(entry.value) || !state.members;
    if (!entry.progress.hidden) entry.progress.style.width = `${Math.min(100, 100 * entry.value / state.members)}%`;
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

  function updateStrips() {
    if (!distribution) return;
    const choices = yearClasses();
    const grade = choices[0].name.match(/^[0-9０-９]+年/)?.[0];
    const shorten = grade && choices.every((c) => c.name.startsWith(grade) && c.name.length > grade.length);
    for (const [lesson, strip] of strips) {
      const group = distribution.groups.get(lesson);
      const rows = distribution.destinations(group);
      const n = (state) => rows.filter((r) => r.state === state).length;
      const labels = { draft: '下書き', sent: '配信済み', new: '未作成' };
      const icons = { draft: 'Pencil', sent: 'Check', new: 'Plus' };
      strip.replaceChildren(
        el('div', { class: 'batch-counts' },
          n('draft') ? el('span', {}, lessonIcon('Pencil', 14), `下書き ${n('draft')}`) : null,
          n('sent') ? el('span', { class: 'batch-sent' }, lessonIcon('CircleCheck', 15), `配信済み ${n('sent')}`) : null,
          n('unknown') ? el('span', { class: 'muted', text: `未確認 ${n('unknown')}` }) : null),
        el('div', { class: shorten ? 'batch-classes' : 'batch-classes full-names' }, rows.map(({ cls, lesson: item, state }) => {
          if (state === 'unknown') return el('span', { class: 'muted', text: `${cls.name} 未確認` });
          const action = state === 'sent' ? '記録を見る' : state === 'draft' ? '配信先を選ぶ' : '追加する';
          return el('button', { type: 'button', class: `batch-${state}`, disabled: busy,
            title: `${cls.name}・${labels[state]}・${action}`, 'aria-label': `${cls.name} ${item?.title || lesson.title} ${labels[state]} ${action}`,
            onclick: () => {
              if (state === 'sent') ctx.navigate('t-review', { classId: cls.id, lessonId: item.id });
              else if (item) publish(cls, item);
              else publish(yearClasses().find((c) => c.id === classId), lesson, cls.id);
            } }, lessonIcon(icons[state], 14), shorten ? cls.name.slice(grade.length) : cls.name);
        })));
    }
  }

  function renderLessons() {
    strips.clear();
    countObserver?.disconnect();
    countObserver = null;
    if (countState) for (const entry of countState.entries.values()) entry.node = null;
    if (!classId) {
      listArea.replaceChildren(el('p', { class: 'home-empty', text: '先にクラスを作ってください。' }));
      return;
    }
    draftWarning.hidden = draftsReady;
    filterBar.hidden = !draftsReady;
    tools.hidden = false;
    const unitNames = new Map(units.map((u) => [u.id, u.name]));
    const query = termKey(search.value);
    const found = lessons.filter((l) => !query || termKey(l.title).includes(query) || termKey(unitNames.get(l.unitId)).includes(query));
    const draftCount = found.filter((lesson) => lesson.draft).length;
    const counts = { all: found.length, draft: draftCount, published: found.length - draftCount };
    for (const { key, label, button, count } of filters) {
      count.textContent = String(counts[key]);
      button.setAttribute('aria-label', `${label} ${counts[key]}件`);
      button.setAttribute('aria-pressed', String(filter === key));
    }
    const visible = sortLessons(filter === 'all' ? found : found.filter((lesson) => Boolean(lesson.draft) === (filter === 'draft')));
    if (view.ascending) visible.reverse();
    if (!visible.length) {
      const text = query ? '一致する授業がありません。' : filter === 'draft' ? '下書きはありません。'
        : filter === 'published' || !draftsReady ? '配信済みの授業はありません。'
          : 'まだ授業がありません。「授業を作る」で作ってください。';
      listArea.replaceChildren(el('p', { class: 'home-empty', role: 'status', text }));
      return;
    }
    const state = countState;
    const multiple = yearClasses().length > 1;
    const visibleRows = new Map();
    listArea.replaceChildren(el('ul', { class: `lesson-rows ${view.list ? 'compact-list' : 'lesson-cards'}` }, visible.map((lesson) => {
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
        entry.progress = el('span', { class: 'count-fill', hidden: true });
        updateRecordCount(state, entry);
      }
      const status = lesson.draft ? '下書き' : '配信済み';
      const title = lesson.title || '（授業名なし）';
      const label = `${status} ${dateLabel(lesson.date)}「${title}」`;
      const edit = () => ctx.navigate('t-lesson', { classId, lessonId: lesson.id, draft: lesson.draft });
      const select = () => publish(yearClasses().find((c) => c.id === classId), lesson);
      const strip = multiple && !view.list && draftsReady
        ? el('div', { class: 'batch-strip' }, el('span', { class: 'muted', text: '配信状況を確認中…' })) : null;
      if (strip) strips.set(lesson, strip);
      const row = el('li', { class: `lesson-row ${lesson.draft ? 'is-draft' : 'is-published'}` },
        el('button', {
          type: 'button', class: 'lesson-open', 'aria-label': `${label}を開く`,
          onclick: edit,
        },
        view.list ? null : lessonCover(lesson, unitNames.get(lesson.unitId)),
        lessonStatus(lesson.draft),
        el('span', { class: 'lesson-date' }, lessonIcon('CalendarDays', 15), dateLabel(lesson.date)),
        el('span', { class: 'lesson-summary' },
          el('span', { class: 'lesson-title', text: title }),
          lesson.experiment ? el('span', { class: 'experiment-mark', text: '実験' }) : null,
          el('span', { class: 'lesson-details' },
            el('span', { text: unitNames.get(lesson.unitId) || '（単元なし）' }),
            el('span', { class: 'lesson-count', text: `板書 ${boards}・資料 ${handouts}` })))),
        strip, el('div', { class: 'lesson-actions' },
          lesson.draft ? el('div', { class: 'lesson-review' },
            el('span', { class: 'lesson-private', text: '先生のみ' }),
            el('button', { type: 'button', class: 'btn btn-primary', 'aria-label': `${label}${multiple ? 'の配信先を選ぶ' : 'を配信する'}`,
              onclick: select }, lessonIcon('Send', 16), multiple ? '配信先を選ぶ' : '配信する')) :
            el('div', { class: 'lesson-review' }, el('div', { class: 'count-summary' }, entry.node,
              el('div', { class: 'count-track', 'aria-hidden': 'true' }, entry.progress)),
              el('button', { type: 'button', class: 'btn', text: '記録を見る ›',
                'aria-label': `${label}の記録を見る`,
                onclick: () => ctx.navigate('t-review', { classId: state.classId, lessonId: lesson.id }) })),
          el('details', { class: 'lesson-more' },
            el('summary', { 'aria-label': `${label}のメニュー` }, lessonIcon('Ellipsis', 21)),
            el('div', { class: 'lesson-more-body' },
              el('button', { type: 'button', class: 'btn', onclick: edit }, lessonIcon('SquarePen', 16), '編集する'),
              multiple && !lesson.draft ? el('button', { type: 'button', class: 'btn', onclick: select },
                lessonIcon('Send', 16), '別のクラスに配信') : null,
              el('button', { type: 'button', class: 'btn', onclick: () => showCreateForm(lesson) }, lessonIcon('Copy', 16), '授業名と単元を複製'),
              el('button', { type: 'button', class: 'btn btn-danger-text', 'aria-label': `${label}を消す`,
                onclick: () => removeLesson(lesson) }, lessonIcon('Trash2', 16), '消す')))));
      const menu = row.querySelectorAll('details')[0];
      menu.addEventListener('click', (event) => { if (event.target.closest('button')) menu.open = false; });
      menu.addEventListener('keydown', (event) => { if (event.key === 'Escape') menu.open = false; });
      menu.addEventListener('focusout', (event) => { if (!menu.contains(event.relatedTarget)) menu.open = false; });
      if (entry) visibleRows.set(row, entry);
      return row;
    })));
    updateStrips();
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
    const current = ++matrixId;
    distribution = null;
    strips.clear();
    tools.hidden = true;
    classField.hidden = searchBar.hidden = matrix;
    heading.textContent = matrix ? '配信状況' : '授業一覧';
    matrixButton.replaceChildren(lessonIcon(matrix ? 'ArrowLeft' : 'Layers'), document.createTextNode(matrix ? '授業一覧' : '配信状況'));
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
        year = classes.find((c) => c.id === ctx.params?.classId)?.year ?? year;
        const years = [...new Set([currentYear, ...classes.map((c) => c.year)])].sort((a, b) => b - a);
        yearSelect.replaceChildren(...years.map((y) => el('option', { value: String(y), text: `${y} 年度` })));
        yearSelect.value = String(year);
        fillClasses(ctx.params?.classId);
        classesReady = true;
      }
      if (matrix) {
        units = await ctx.repo.listUnits(year);
        const isCurrent = () => alive && current === matrixId;
        const table = await lessonMatrix({ repo: ctx.repo, classes: yearClasses(), isCurrent, publish,
          choose: (id) => changePage(false, id), review: (item) => ctx.navigate('t-review', { classId: item.classId, lessonId: item.id }),
          retry: load });
        if (!isCurrent()) return;
        draftsReady = true;
        ready = true;
        listArea.replaceChildren(table);
        return;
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
      if (yearClasses().length > 1 && draftsReady && lessons.length) {
        const active = () => alive && current === matrixId;
        void readDistributions(ctx.repo, yearClasses(), active, { classId, lessons }).then((data) => {
          if (!active()) return;
          distribution = data;
          updateStrips();
        });
      }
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
    dialogs.abort();
    countObserver?.disconnect();
    countObserver = null;
    countState = null;
    window.removeEventListener('beforeunload', onBeforeUnload);
  };
}
