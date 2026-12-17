// 生徒の授業一覧。読めた授業は残し、印や単元の読みこみだけ失敗したときは知らせる。
import { el, confirmDialog, toast } from '../ui.js';
import { CONFIG } from '../config.js';
import { rikaEntryUrl } from '../rika-link.js';
import { rikaUnitLabel } from '../rika-units.js';
import { sortUnits } from '../lesson-logic.js';
import { cleanTerm, termKey, matchLessons, frequentTerms } from '../term-logic.js';
import { classLabel, groupByDate, groupByUnit, todoLessons } from '../student-list-logic.js';
import { tileMark } from '../record-logic.js';
import { pendingLessonCount, pendingLessons, resendDrafts } from '../record-flow.js';
import { resendInkDrafts } from '../ink-flow.js';
import { warmLessons } from '../offline-warm.js';
import { inkThumb } from '../ink-thumb.js';
import { lessonIcon } from './parts/lesson-icon.js';
import { lessonDisplay, brand } from './parts/lesson-display.js';
import { studentNotebook } from './parts/student-notebook.js';
import { lessonTile } from './parts/lesson-tile.js';

export function mount(root, ctx) {
  let alive = true;
  let loadId = 0;
  let classes = null;
  let current = null;
  let lessons = [];
  let units = [];
  let marks = null;
  let replyMarks = {};
  let page = 'lessons';
  const records = new Map();
  let myTerms = {};
  let termsReady = false;
  let query = '';
  let searchTimer = null;
  let unitsReady = false;
  let ready = false;
  let order = 'date';
  let onlyTodo = false;
  let tiles = [];
  let navigating = false;
  let signingOut = false;
  let leaving = false;
  let resendStarted = false;
  let resending = null;
  const studentId = ctx.session.studentId;
  const setTimer = ctx.timers?.setTimeout || setTimeout;
  const clearTimer = ctx.timers?.clearTimeout || clearTimeout;
  const sub = el('span', { class: 'topbar-sub' });
  const message = el('div', { class: 'page-message', 'aria-live': 'polite' });
  const pendingArea = el('div', { class: 'pending-area', role: 'status' });
  const listArea = el('div', { class: 'student-lessons' });
  function readRecord(id) {
    if (!records.has(id)) {
      const request = ctx.repo.getRecord(current.id, id, studentId);
      records.set(id, request);
      request.catch(() => { if (records.get(id) === request) records.delete(id); });
    }
    return records.get(id);
  }
  const notebook = studentNotebook({ ctx, studentId, readRecord, invalidate: (id) => records.delete(id),
    openLesson: (lessonId) => go('lesson', { classId: current.id, lessonId }) });
  const display = lessonDisplay(() => { if (ready && page === 'lessons') renderLessons(); });
  const yearSelect = el('select', {
    'aria-label': '年度',
    onchange: async () => {
      const classId = yearSelect.value;
      if (classId !== current?.id) await go('home', { classId });
      if (alive && current) yearSelect.value = current.id;
    },
  });
  const dateButton = el('button', { type: 'button', class: 'btn', text: '日付順', onclick: () => changeOrder('date') });
  const unitButton = el('button', { type: 'button', class: 'btn', text: '単元別', onclick: () => changeOrder('unit') });
  const exportButton = el('button', { type: 'button', class: 'btn', text: '記録をまとめて保存',
    onclick: () => { if (current) go('export', { classId: current.id }); } });
  const filters = el('div', { class: 'student-filters', hidden: true },
    el('label', { class: 'field' }, el('span', { class: 'label', text: '年度' }), yearSelect),
    el('div', { class: 'student-order', role: 'group', 'aria-label': '授業の並べ方' }, dateButton, unitButton), exportButton);
  const searchInput = el('input', { id: 'lesson-term-search', type: 'search', placeholder: '授業名・単元・用語で検索',
    oninput: () => {
      searchClear.hidden = searchInput.value === '';
      clearTimer(searchTimer);
      searchTimer = setTimer(applySearch, 200);
    } });
  const searchClear = el('button', { type: 'button', class: 'btn', text: '消す', hidden: true,
    onclick: () => chooseSearch('') });
  const searchStatus = el('p', { class: 'term-message', role: 'status', 'aria-live': 'polite' });
  const frequentArea = el('div', { class: 'term-list term-frequent', hidden: true });
  const searchArea = el('section', { class: 'term-search', hidden: true, 'aria-label': '用語でさがす' },
    el('label', { class: 'label', for: 'lesson-term-search' }, lessonIcon('Search', 18), ' 授業を検索'),
    el('div', { class: 'term-input-row' }, searchInput, searchClear), searchStatus, frequentArea);
  const allCount = el('span', { class: 'lesson-filter-count' });
  const todoCount = el('span', { class: 'lesson-filter-count' });
  function filterTodo(value) {
    if (!ready || navigating || signingOut) return;
    onlyTodo = value;
    renderLessons();
  }
  const allButton = el('button', { type: 'button', class: 'lesson-filter', onclick: () => filterTodo(false) }, 'すべて', allCount);
  const todoButton = el('button', { type: 'button', class: 'lesson-filter', onclick: () => filterTodo(true) }, '理解度が未選択', todoCount);
  const todoArea = el('div', { class: 'list-tools', hidden: true },
    el('div', { class: 'lesson-status-filters', role: 'group', 'aria-label': '今日までの理解度で絞り込む' }, allButton, todoButton),
    display.node);
  const rikaUrl = rikaEntryUrl(CONFIG.rika?.url);
  const rikaText = el('div', { class: 'rika-entry-text' },
    el('h2', { text: '理科クエスト' }),
    el('p', { text: '理科の問題に、自分のペースで取り組めます。' }));
  let rikaUnitLine = null;
  const rikaEntry = rikaUrl === null ? null : el('section', { class: 'rika-entry', 'aria-label': '理科クエスト' },
    rikaText,
    el('a', { class: 'btn btn-primary rika-entry-link', href: rikaUrl, text: 'ひらく' }));

  async function logout() {
    if (!alive || signingOut || navigating) return;
    signingOut = true;
    syncControls();
    try {
      const count = pendingLessonCount(ctx.drafts, studentId, ctx.inkDrafts);
      const ok = await confirmDialog({
        title: 'ログアウトしますか？',
        body: 'もう一度使うときは、ID とパスワードを入れます。'
          + (count > 0 ? `まだ保存できていない記録が ${count} 件あります。ログアウトすると消えます。` : ''),
        okLabel: 'ログアウト', danger: count > 0,
      });
      if (!ok || !alive) return;
      leaving = true;
      clearTiles();
      await ctx.signOutAll();
      if (alive) await ctx.navigate('login', {}, { confirmed: true });
    } catch {
      if (alive) {
        if (ready) renderLessons();
        toast('ログアウトできませんでした。もう一度ためしてください。');
      }
    } finally {
      signingOut = false;
      leaving = false;
      if (alive) syncControls();
    }
  }

  const tabs = [['lessons', '授業一覧', 'BookOpen'], ['questions', '自分の疑問', 'Lightbulb'],
    ['messages', '先生から', 'MessageCircle']].map(([key, label, icon]) => {
    const button = el('button', { type: 'button', class: 'btn', onclick: () => showPage(key) }, lessonIcon(icon), label);
    return { key, button };
  });
  function showPage(value) {
    if (!ready || !current || navigating || signingOut || page === value) return;
    page = value;
    const home = page === 'lessons';
    if (rikaEntry) rikaEntry.hidden = !home;
    dateButton.parentNode.hidden = exportButton.hidden = listArea.hidden = !home;
    clearTiles();
    notebook.hide();
    if (home) renderLessons();
    else {
      searchArea.hidden = todoArea.hidden = true;
      void notebook.load(page, current.id, lessons, replyMarks);
    }
    syncControls();
  }
  const bar = el('header', { class: 'topbar' },
    el('div', { class: 'topbar-title' },
      brand(),
      sub),
    el('nav', { class: 'topbar-menu notebook-tabs', 'aria-label': 'メニュー' }, tabs.map(({ button }) => button)),
    el('div', { class: 'student-account' },
      el('button', { type: 'button', class: 'btn', onclick: () => go('password') }, lessonIcon('KeyRound', 16), 'パスワードを変える'),
      el('button', { type: 'button', class: 'btn', onclick: logout }, lessonIcon('LogOut', 16), 'ログアウト')));

  root.replaceChildren(el('div', { class: 'student-page' }, el('div', { class: 'student-home-page' },
    bar, el('main', { class: 'page-main' }, rikaEntry, filters, searchArea, todoArea, message, pendingArea, listArea, notebook.node))));

  // 再送を待たずに移り、移ったあとの応答では一覧を描き直さない。
  ctx.setLeaveGuard(async () => {
    if (!await notebook.canLeave()) return false;
    if (signingOut) return false;
    leaving = true;
    return true;
  });

  function syncControls() {
    const busy = navigating || signingOut;
    yearSelect.disabled = busy;
    exportButton.disabled = busy || !current;
    dateButton.disabled = busy || !ready;
    unitButton.disabled = busy || !ready;
    allButton.disabled = busy || !ready;
    todoButton.disabled = busy || !ready || marks === null;
    for (const button of display.node.querySelectorAll('button')) button.disabled = busy || !ready;
    searchInput.disabled = busy || !ready;
    for (const button of searchArea.querySelectorAll('button')) button.disabled = busy || !ready;
    dateButton.setAttribute('aria-pressed', String(order === 'date'));
    unitButton.setAttribute('aria-pressed', String(order === 'unit'));
    for (const button of bar.querySelectorAll('button')) button.disabled = busy;
    for (const { key, button } of tabs) {
      if (page === key) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
      button.disabled = busy || !ready;
    }
  }

  async function go(name, params = {}) {
    if (!alive || navigating || signingOut) return 'stayed';
    navigating = true;
    syncControls();
    try {
      return await ctx.navigate(name, params);
    } finally {
      navigating = false;
      leaving = false;
      if (alive) syncControls();
    }
  }

  function clearTiles() {
    for (const tile of tiles) tile.destroy();
    tiles = [];
  }

  function changeOrder(value) {
    if (!ready || navigating || signingOut || order === value) return;
    order = value;
    syncControls();
    renderLessons();
  }

  function applySearch() {
    searchTimer = null;
    if (!alive || leaving || !ready || page !== 'lessons') return;
    query = cleanTerm(searchInput.value);
    renderLessons();
  }

  function chooseSearch(text) {
    if (!alive || !ready || navigating || signingOut) return;
    clearTimer(searchTimer);
    searchInput.value = text;
    searchClear.hidden = text === '';
    applySearch();
    searchInput.focus();
  }

  function renderFrequent() {
    const texts = frequentTerms(lessons, myTerms, CONFIG.frequentTerms);
    frequentArea.hidden = texts.length === 0;
    frequentArea.replaceChildren(...(texts.length ? [el('span', { class: 'small', text: 'よく使う用語:' }),
      ...texts.map((text) => el('button', { type: 'button', class: 'term-pill', text, onclick: () => chooseSearch(text) })),
    ] : []));
  }

  function renderPending() {
    const count = pendingLessonCount(ctx.drafts, studentId, ctx.inkDrafts);
    pendingArea.replaceChildren(...(count > 0 ? [el('p', {
      class: 'notice',
      text: `まだ保存できていない記録が ${count} 件あります。`
        + (resending ? '送り直しています…' : '電波のよい所で、もう一度開いてください。'),
    })] : []));
  }

  function renderPartial() {
    message.replaceChildren();
    if (marks === null || !unitsReady || !termsReady) message.append(
      el('p', { class: 'notice', text: '一部を読みこめませんでした。' }),
      el('button', { type: 'button', class: 'btn', text: 'もう一度', onclick: load }));
  }

  function renderLessons() {
    clearTiles();
    if (page !== 'lessons') return;
    const today = ctx.now();
    const unitNames = new Map(units.map((unit) => [unit.id, unit.name]));
    const key = termKey(query);
    const matches = new Set(matchLessons(lessons, myTerms, query));
    const found = lessons.filter((lesson) => matches.has(lesson) || (key && termKey(unitNames.get(lesson.unitId)).includes(key)));
    const todo = todoLessons(found, marks, today);
    if (marks === null) onlyTodo = false;
    todoArea.hidden = lessons.length === 0;
    allCount.textContent = String(found.length);
    todoCount.textContent = marks === null ? '—' : String(todo.length);
    allButton.setAttribute('aria-pressed', String(!onlyTodo));
    todoButton.setAttribute('aria-pressed', String(onlyTodo));
    searchArea.hidden = lessons.length === 0;
    searchStatus.textContent = '';
    if (lessons.length === 0) {
      listArea.replaceChildren(el('p', { class: 'home-empty', text: 'まだ授業がありません。' }));
      return;
    }
    const classId = current.id;
    const pending = pendingLessons(ctx.drafts, studentId, classId, ctx.inkDrafts);
    const visible = onlyTodo ? todo : found;
    if (termKey(query)) searchStatus.textContent = visible.length
      ? `『${query}』の授業が ${visible.length} つ見つかりました。`
      : `『${query}』の授業は見つかりませんでした。`;
    const groups = order === 'date' ? groupByDate(visible, today) : groupByUnit(visible, units);
    if (!visible.length && !key) searchStatus.textContent = '今日までの授業で、理解度が未選択のものはありません。';
    if (display.ascending) {
      if (order === 'date') groups.reverse();
      for (const group of groups) group.lessons.reverse();
    }
    listArea.replaceChildren(...groups.map((group) => el('section', { class: 'lesson-group' },
      el('h2', { text: group.label }),
      el('div', { class: `lesson-grid ${display.list ? 'compact-list' : ''}` }, group.lessons.map((lesson) => {
        const tile = lessonTile({
          lesson, unit: unitNames.get(lesson.unitId), readRecord: () => readRecord(lesson.id),
          myTerms: myTerms[lesson.id], query,
          mark: marks !== null ? tileMark(marks[lesson.id]) : undefined,
          hasReply: replyMarks && Object.hasOwn(replyMarks, lesson.id),
          pending: pending.has(lesson.id),
          loadThumbs: () => ctx.thumbs.load(lesson),
          onOpen: () => go('lesson', { classId, lessonId: lesson.id }),
          swipe: CONFIG.swipe,
        });
        tiles.push(tile);
        return tile.node;
      })))));
  }

  function startResend() {
    if (resendStarted || leaving) return;
    resendStarted = true;
    resending = Promise.allSettled([
      resendDrafts({ repo: ctx.liveRepo ?? ctx.repo, drafts: ctx.drafts, studentId, max: CONFIG.recordTextMax, queue: ctx.recordQueue }),
      resendInkDrafts({ repo: ctx.liveRepo ?? ctx.repo, files: ctx.files, inkDrafts: ctx.inkDrafts, studentId,
        queue: ctx.recordQueue, makeThumb: inkThumb }),
    ]).then((results) => {
      const total = { sent: 0, kept: 0, dropped: 0 };
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        for (const { classId, lessonId } of result.value.sentLessons) ctx.offline?.touch?.(classId, lessonId, studentId);
      }
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
        for (const key of Object.keys(total)) total[key] += result.value[key];
      }
      return total;
    });
    renderPending();
    resending = resending.then(async ({ sent, kept, dropped }) => {
      if (!alive || leaving) return;
      const id = loadId;
      if (sent || dropped) records.clear();
      if (sent > 0) {
        try {
          const latest = await ctx.repo.getMarks(studentId, current.id);
          if (!alive || leaving || id !== loadId) return;
          marks = latest;
        } catch {
          if (!alive || leaving || id !== loadId) return;
          marks = null;
        }
      }
      if (ready && (sent > 0 || kept > 0 || dropped > 0)) {
        renderPartial();
        renderLessons();
      }
    }).catch(() => {
      // 下書きは消さず、下の件数で知らせる。
    }).finally(() => {
      resending = null;
      if (alive && !leaving) renderPending();
    });
  }

  async function load() {
    // 再送後の新しい印を、再送前に読み始めた結果で戻さない。
    if (resending) await resending;
    if (!alive || leaving || signingOut) return;
    const id = ++loadId;
    const stale = () => !alive || leaving || id !== loadId;
    rikaUnitLine?.remove();
    rikaUnitLine = null;
    if (page !== 'lessons') showPage('lessons');
    records.clear();
    ready = false;
    todoArea.hidden = true;
    searchArea.hidden = true;
    clearTimer(searchTimer);
    searchTimer = null;
    clearTiles();
    message.replaceChildren();
    listArea.replaceChildren(el('p', { class: 'loading', role: 'status', text: '読みこんでいます…' }));
    syncControls();
    try {
      if (classes === null) {
        const loaded = await ctx.repo.myClasses(studentId);
        if (stale()) return;
        classes = loaded;
        current = classes.find((cls) => cls.id === ctx.params.classId) || classes[0];
        yearSelect.replaceChildren(...classes.map((cls) => el('option', { value: cls.id, text: classLabel(cls) })));
      }
      if (!current) {
        sub.textContent = '';
        listArea.replaceChildren(el('p', { class: 'home-empty notice', text: 'まだクラスに入っていません。先生に聞いてください。' }));
        return;
      }
      sub.textContent = current.number === null ? current.name : `${current.name}　出席番号 ${current.number}`;
      yearSelect.value = current.id;
      filters.hidden = false;
      const [lessonResult, markResult, unitResult, termResult, replyMarkResult, classUnitResult] = await Promise.allSettled([
        ctx.repo.listLessons(current.id), ctx.repo.getMarks(studentId, current.id), ctx.repo.listUnits(current.year),
        ctx.repo.getMyTerms(studentId, current.id),
        ctx.repo.getReplyMarks(studentId, current.id),
        ctx.repo.getClassUnit ? ctx.repo.getClassUnit(current.id) : Promise.resolve(null),
      ]);
      if (stale()) return;
      const unitLabel = classUnitResult.status === 'fulfilled' ? rikaUnitLabel(classUnitResult.value) : null;
      if (rikaEntry && unitLabel !== null) {
        rikaUnitLine = el('p', { class: 'rika-entry-unit', text: `今の単元: ${unitLabel}` });
        rikaText.append(rikaUnitLine);
      }
      if (lessonResult.status === 'rejected') throw lessonResult.reason;
      lessons = lessonResult.value;
      marks = markResult.status === 'fulfilled' ? markResult.value : null;
      replyMarks = replyMarkResult.status === 'fulfilled' ? replyMarkResult.value : null;
      unitsReady = unitResult.status === 'fulfilled';
      units = unitsReady ? sortUnits(unitResult.value) : [];
      termsReady = termResult.status === 'fulfilled';
      myTerms = termsReady ? termResult.value : {};
      ready = true;
      query = cleanTerm(searchInput.value);
      renderPartial();
      renderFrequent();
      renderLessons();
      renderPending();
      startResend();
      if (!ctx.offline?.down) void warmLessons({ repo: { ...ctx.repo, getRecord: (_, id) => readRecord(id) }, classId: current.id, studentId,
        lessons, max: CONFIG.offline.warmLessons, isStopped: stale });
    } catch {
      if (stale()) return;
      listArea.replaceChildren(
        el('p', { class: 'error', role: 'alert', text: 'つながりません。電波を確かめて、もう一度ためしてください。' }),
        el('p', {}, el('button', { type: 'button', class: 'btn btn-primary', text: 'もう一度ためす', onclick: load })));
    } finally {
      if (!stale()) syncControls();
    }
  }

  renderPending();
  load();
  return () => {
    alive = false;
    notebook.hide();
    loadId += 1;
    clearTimer(searchTimer);
    clearTiles();
  };
}
