// 先生が生徒の記録を読む一覧。読み直すまでは、同じ記録を表示する。
import { el, registerDialog, toast, statusChip, confirmDialog } from '../ui.js';
import { isStudentId } from '../ids.js';
import { experimentEntries } from '../experiment-logic.js';
import { schoolYear } from '../roster-logic.js';
import { dateLabel, sortLessons } from '../lesson-logic.js';
import { lessonIcon, levelFace } from './parts/lesson-icon.js';
import { replyBox } from './parts/reply-box.js';
import { matchesReview, reviewPeople, reviewRows, levelCounts, levelShares, filterRows, levelLabel, defaultLesson, copyText } from '../review-logic.js';
import { teacherNav } from './parts/teacher-nav.js';
import { replyMarkLabel, stampKind, stampTargets } from '../reply-logic.js';
import { lessonTerms } from '../term-logic.js';
import { summaryBox } from './parts/summary-box.js';
import { aiSummaryBox, createAiSummarySession } from './parts/ai-summary-box.js';

// 選択欄から同じ記録ページへ移る間だけ、作りかけを次の画面へ渡す。
const aiTransfers = new WeakMap();
// 個人の記録から戻ったときは同じ表示へ。生徒の文章や ID は持たない。
const returnViews = new WeakMap();

export function mount(root, ctx) {
  let alive = true;
  let loading = false;
  let ready = false;
  let copying = false;
  let stamping = false;
  let repliesReady = false;
  const dialogs = new AbortController();
  let navigatePending = false;
  let loadId = 0;
  let copyId = 0;
  const currentYear = schoolYear(ctx.now());
  let year = currentYear;
  let classId = ctx.params.classId || '';
  let lessonId = ctx.params.lessonId || '';
  let classes = [];
  let lessons = [];
  let people = [];
  let countedIds = new Set();
  let replies = {};
  let records = {};
  let attachmentCounts = new Map();
  let rows = [];
  const previous = returnViews.get(ctx.repo);
  returnViews.delete(ctx.repo);
  const restored = classId && lessonId && previous?.classId === classId && previous.lessonId === lessonId ? previous : null;
  let page = restored?.page || 'summary';
  let field = restored?.field || 'question';
  let sort = restored?.sort || 'level';
  let levelKey = restored?.levelKey ?? null;
  let category = restored?.category ?? null;
  let activeReply = null;
  const metrics = el('div', { class: 'review-metrics', role: 'group', 'aria-label': '生徒の記録を絞り込む' });
  const categories = [
    ['saved', '記録あり', 'NotebookText'], ['level', '理解度を選択', 'CircleCheck'],
    ['question', '疑問あり', 'MessageCircleQuestion'], ['low', '理解度が低い', 'Lightbulb'],
  ];
  const metricButtons = categories.map(([key, text, icon]) => {
    const number = el('strong');
    const button = el('button', { type: 'button', class: `review-metric metric-${key}`, onclick: () => {
      if (!ready || loading) return;
      category = page === 'records' && category === key ? null : key;
      levelKey = null;
      if (category === 'question') { field = 'question'; void loadInkThumbs(field); }
      showRecords();
    } }, el('span', { class: 'metric-icon' }, lessonIcon(icon, 21)),
    el('span', { class: 'metric-body' }, el('span', { text }), number), lessonIcon('ChevronRight', 16));
    metrics.append(button);
    return { key, text, number, button };
  });
  let summary = null;
  let aiSummary = null;
  let transferringAi = false;
  const aiSession = aiTransfers.get(ctx.repo) || createAiSummarySession({ repo: ctx.repo, now: ctx.now,
    request: typeof ctx.ai?.summarize === 'function' ? (request) => ctx.ai.summarize(request) : null });
  aiTransfers.delete(ctx.repo);
  const fieldButtons = new Map();
  const sortButtons = new Map();
  const levelButtons = new Map();
  const inkThumbs = new Map();
  const inkViews = new Map();
  const yearSelect = el('select', { id: 'review-year', onchange: () => changeSelection('year') });
  const classSelect = el('select', { id: 'review-class', onchange: () => changeSelection('class') });
  const lessonSelect = el('select', { id: 'review-lesson', onchange: () => changeSelection('lesson') });
  const reload = el('button', { type: 'button', class: 'btn review-reload', onclick: () => load({ chooseClass: !classId }) }, lessonIcon('RotateCcw', 17), '読み直す');
  const copy = el('button', { type: 'button', class: 'btn', text: '全員分をコピー', onclick: copyAll });
  const stampAll = el('button', { type: 'button', class: 'btn', text: '全員にスタンプを押す', onclick: stampAllReplies });
  const stampEmpty = el('span', { class: 'small', text: '（押す相手がいません）', hidden: true });
  const stampStatus = el('p', { class: 'reply-status', role: 'status', 'aria-live': 'polite' });
  const pageMessage = el('div', { class: 'page-message', role: 'status', 'aria-live': 'polite' });
  const chartArea = el('div', { class: 'review-distribution' });
  const overview = el('div', { class: 'review-overview' });
  const sectionSwitch = el('div', { class: 'review-switch', role: 'group', 'aria-label': '記録の表示', hidden: true });
  const sections = [
    ['summary', '記録のまとめ', 'ChartNoAxesColumn'], ['ai', 'AIのまとめ', 'Sparkles'], ['records', '生徒別の記録', 'Users'],
  ].map(([key, label, icon]) => {
    const button = el('button', { type: 'button', 'aria-controls': `review-${key}-view`,
      onclick: () => { if (ready && !loading) showPage(key); } }, lessonIcon(icon), label);
    sectionSwitch.append(button);
    return { key, button };
  });
  const summaryArea = el('div', { class: 'review-summary' });
  const listArea = el('div');
  const replyMessage = el('p', { class: 'notice', role: 'status', hidden: true });
  const filterStatus = el('div', { class: 'review-filter-status', role: 'status' });
  const showAll = el('button', { type: 'button', class: 'btn', text: '全員を出す', onclick: () => {
    const selected = metricButtons.find(({ key }) => key === category)?.button;
    selectLevel(null);
    (selected || recordHeading).focus();
  } });
  const copyArea = el('div', { class: 'review-copy-area' });

  function choices(label, items, buttons, change) {
    return el('div', { class: 'review-choices', role: 'group', 'aria-label': label }, items.map(([value, text]) => {
      const button = el('button', { type: 'button', class: 'btn', text, 'aria-pressed': 'false',
        onclick: () => { if (!loading && ready) { change(value); renderRows(); syncControls(); } } });
      buttons.set(value, button);
      return button;
    }));
  }

  const recordHeading = el('h2', { id: 'review-records-heading', tabindex: '-1', text: '生徒別の記録' });
  const recordArea = el('section', { id: 'review-records-view', class: 'review-records', 'aria-labelledby': 'review-records-heading' },
    el('div', { class: 'review-record-tools' },
      recordHeading, filterStatus,
      el('div', { class: 'review-read-options' },
        choices('読む項目', [['question', '疑問'], ['learned', '分かったこと']], fieldButtons, (value) => {
          field = value;
          void loadInkThumbs(field);
        }),
        choices('並び順', [['level', '理解度が低い順'], ['number', '出席番号順']], sortButtons, (value) => { sort = value; })),
      el('div', { class: 'page-actions' }, copy, stampAll, stampEmpty), stampStatus, copyArea, replyMessage),
    listArea);
  const chart = el('section', { class: 'review-chart', 'aria-label': 'クラス全体の記録' }, metrics, overview);
  const content = el('div', { class: 'review-columns', hidden: true }, chart, summaryArea, recordArea);
  root.replaceChildren(teacherNav(ctx, 'review'),
    el('main', { class: 'page-main review-page' },
      el('div', { class: 'review-title' }, el('h1', { text: '生徒の記録' }),
        el('button', { type: 'button', class: 'btn', onclick: () => ctx.navigate('t-lessons') },
          lessonIcon('ArrowLeft'), '授業一覧に戻る')),
      el('div', { class: 'review-filters' },
        el('div', { class: 'field' }, el('label', { class: 'label', for: 'review-year', text: '年度' }), yearSelect),
        el('div', { class: 'field' }, el('label', { class: 'label', for: 'review-class', text: 'クラス' }), classSelect),
        el('div', { class: 'field review-lesson-filter' }, el('label', { class: 'label', for: 'review-lesson', text: '授業' }), lessonSelect), reload),
      pageMessage, sectionSwitch, content));

  function showPage(next) {
    page = next;
    const isSummary = page === 'summary';
    for (const { key, button } of sections) button.setAttribute('aria-pressed', String(page === key));
    chart.hidden = page === 'ai';
    overview.hidden = !isSummary;
    summaryArea.hidden = page === 'records';
    summary.node.hidden = !isSummary;
    aiSummary.node.hidden = page !== 'ai';
    recordArea.hidden = page !== 'records';
    syncControls();
  }

  function showRecords() {
    renderRows();
    showPage('records');
    // グラフが消えても、移動先と選んだ条件が分かるようにする。
    recordHeading.focus({ preventScroll: true });
    const rect = recordArea.getBoundingClientRect();
    if (rect.top < 0 || rect.top > window.innerHeight - 260 || sectionSwitch.getBoundingClientRect().top < 0) {
      sectionSwitch.scrollIntoView?.({ block: 'start' });
    }
  }

  function openRecord(studentId) {
    if (!alive || !ready || loading) return;
    returnViews.set(ctx.repo, { classId, lessonId, page, category, levelKey, field, sort });
    return ctx.navigate('t-record', { classId, lessonId, studentId });
  }

  function syncControls() {
    if (!alive) return;
    yearSelect.disabled = loading || stamping;
    classSelect.disabled = loading || stamping || !classes.some((c) => c.year === year);
    lessonSelect.disabled = loading || stamping || lessons.length === 0;
    reload.disabled = loading || stamping;
    const targets = stampTargets({ students: people, records, replies });
    stampAll.disabled = loading || !ready || !repliesReady || stamping || targets.length === 0;
    stampEmpty.hidden = !ready || !repliesReady || targets.length !== 0;
    copy.disabled = loading || !ready || copying;
    showAll.disabled = loading || !ready;
    for (const { key, button } of metricButtons) {
      button.disabled = loading || !ready;
      button.setAttribute('aria-pressed', String(page === 'records' && key === category));
    }
    for (const button of levelButtons.values()) {
      button.disabled = loading || !ready;
    }
    for (const [value, button] of fieldButtons) {
      button.disabled = loading || !ready;
      button.setAttribute('aria-pressed', String(value === field));
    }
    for (const [value, button] of sortButtons) {
      button.disabled = loading || !ready;
      button.setAttribute('aria-pressed', String(value === sort));
    }
    for (const button of listArea.querySelectorAll('button')) button.disabled = loading || !ready;
  }

  function fillSelections() {
    const years = [...new Set([currentYear, ...classes.map((c) => c.year)])].sort((a, b) => b - a);
    yearSelect.replaceChildren(...years.map((y) => el('option', { value: String(y), text: `${y} 年度` })));
    yearSelect.value = String(year);
    const available = classes.filter((c) => c.year === year);
    const hasClass = available.some((c) => c.id === classId);
    classSelect.replaceChildren(...(hasClass ? [] : [el('option', { value: '', text: '（クラスを選んでください）' })]),
      ...available.map((c) => el('option', { value: c.id, text: c.name })));
    classSelect.value = hasClass ? classId : '';
    const hasLesson = lessons.some((l) => l.id === lessonId);
    lessonSelect.replaceChildren(...(hasLesson ? [] : [el('option', { value: '', text: '（授業を選んでください）' })]),
      ...lessons.map((l) => el('option', { value: l.id, text: `${dateLabel(l.date)} ${l.title || '（授業名なし）'}` })));
    lessonSelect.value = hasLesson ? lessonId : '';
  }

  function changeSelection(which) {
    if (!alive || loading || stamping) return;
    levelKey = null;
    category = null;
    if (which === 'lesson') {
      if (lessonSelect.value) void changeReview({ classId, lessonId: lessonSelect.value });
      return;
    }
    if (which === 'year') {
      year = Number(yearSelect.value);
      classId = '';
    } else classId = classSelect.value;
    lessonId = '';
    navigatePending = true;
    void load({ chooseClass: which === 'year' });
  }

  async function changeReview(params) {
    transferringAi = true;
    aiTransfers.set(ctx.repo, aiSession);
    returnViews.set(ctx.repo, { ...params, page, field, sort });
    try { await ctx.navigate('t-review', params); }
    finally {
      transferringAi = false;
      // 遷移が止まった・画面を読みこめなかった場合は、引き継ぎを残さない。
      if (aiTransfers.get(ctx.repo) === aiSession) {
        aiTransfers.delete(ctx.repo);
        if (!alive) aiSession.destroy();
      }
    }
  }

  const levelName = (key) => key === 'none' ? '未選択' : levelLabel(key);

  function renderChart() {
    levelButtons.clear();
    const counts = levelCounts(people.filter((person) => countedIds.has(person.studentId)));
    if (!counts.total) {
      chartArea.replaceChildren(el('p', { text: 'このクラスには、まだ生徒がいません。' }));
      return;
    }
    const levels = levelShares(counts).map(({ key, count, percent }) => {
      const fill = el('span');
      fill.style.width = `${100 * count / counts.total}%`;
      const label = levelName(key);
      const row = el(count ? 'button' : 'div', {
        class: `review-scale review-level-${key}${count ? ' review-segment' : ' is-empty'}`,
        ...(count ? { type: 'button', 'aria-label': `${label} ${count} 人 ${percent}% の記録を見る`,
          onclick: () => selectLevel(key) } : {}),
      }, el('span', { class: 'level-name' }, key === 'none' ? lessonIcon('CircleHelp', 21) : levelFace(key), label),
      el('span', { class: 'level-track', 'aria-hidden': 'true' }, fill),
      el('strong', {}, String(count), el('small', { text: '人' })), el('span', { class: 'level-share', text: `${percent}%` }),
      count ? lessonIcon('ChevronRight', 16) : null);
      if (count) levelButtons.set(key, row);
      return row;
    });
    chartArea.replaceChildren(...levels);
  }

  function selectLevel(value) {
    if (!alive || loading || !ready) return;
    category = null;
    levelKey = value;
    showRecords();
  }

  function renderFilterStatus() {
    filterStatus.replaceChildren();
    if (category) {
      const item = metricButtons.find(({ key }) => key === category);
      filterStatus.append(el('span', { text: `「${item.text}」の ${rows.length} 人を出しています。` }), showAll);
      return;
    }
    if (levelKey === null) return;
    const count = rows.filter((row) => countedIds.has(row.studentId)).length;
    const extra = rows.length - count;
    filterStatus.append(el('span', { text: `『${levelName(levelKey)}』の ${count} 人を出しています。`
      + (extra ? `ほかに、返事のみの生徒が ${extra} 人います。` : '') }), showAll);
  }

  function clearCopy() {
    copyId += 1;
    copying = false;
    copyArea.replaceChildren();
  }

  function showInkThumb(area, studentId) {
    const thumbs = inkThumbs.get(field)?.thumbs;
    const thumb = thumbs?.[studentId];
    const fallback = () => area.replaceChildren(el('span', { class: 'small', text: '（手書きがあります。開くと見られます）' }));
    if (typeof thumb !== 'string' || !thumb.startsWith('data:image/')) { fallback(); return; }
    const image = el('img', { class: 'review-ink-thumb', src: thumb, alt: '手書き' });
    const current = loadId;
    const currentField = field;
    image.addEventListener('error', () => {
      if (!alive || current !== loadId || currentField !== field || inkViews.get(studentId) !== area) return;
      delete thumbs[studentId];
      fallback();
    }, { once: true });
    area.replaceChildren(image);
  }

  function loadInkThumbs(name) {
    if (inkThumbs.has(name)) return inkThumbs.get(name).promise;
    const current = loadId;
    const currentClass = classId;
    const currentLesson = lessonId;
    const entry = { thumbs: {}, promise: null };
    inkThumbs.set(name, entry);
    entry.promise = (async () => {
      try { entry.thumbs = { ...await ctx.repo.listInkThumbs(currentClass, currentLesson, name) }; }
      catch { /* 一覧は使えるままにして、手書きを開く案内を出す。 */ }
      if (!alive || current !== loadId || name !== field || !ready) return;
      for (const [studentId, area] of inkViews) showInkThumb(area, studentId);
    })();
    return entry.promise;
  }

  function renderRows() {
    clearCopy();
    inkViews.clear();
    const all = reviewRows(people, { field, sort });
    let sorted = category ? all.filter(({ studentId }) => matchesReview(records[studentId], category))
      : filterRows(all, levelKey);
    if (levelKey !== null && sorted.length === 0) {
      levelKey = null;
      sorted = all;
    }
    // 名簿にいない人は、どちらの並び順でも最後に残す。
    rows = [...sorted.filter((row) => row.inRoster), ...sorted.filter((row) => !row.inRoster)];
    recordHeading.textContent = `生徒別の記録（${rows.length}人）`;
    renderFilterStatus();
    if (rows.length === 0) {
      listArea.replaceChildren(el('p', { text: category ? '該当する記録はありません。' : 'このクラスには、まだ生徒がいません。' }));
      return;
    }
    listArea.replaceChildren(el('ul', { class: 'review-rows' }, rows.map((row) => {
      const label = !row.inRoster ? '名簿にいない' : row.number === null ? '出席番号なし' : `${row.number} 番`;
      const name = !row.inRoster || row.number === null ? `${label} ${row.studentId}` : label;
      const kind = row.level === null ? 'info' : row.level >= 3 ? 'ok' : 'warn';
      const reply = replies[row.studentId];
      const record = records[row.studentId];
      const extra = (title, text) => text?.trim() ? el('span', { class: 'review-extra' },
        el('strong', { text: title }), el('span', { text })) : null;
      const replyLabel = reply?.text ? replyMarkLabel(reply) : '';
      const ink = row.hasInk ? el('span', { class: 'review-ink' }) : null;
      if (ink) {
        inkViews.set(row.studentId, ink);
        showInkThumb(ink, row.studentId);
      }
      return el('li', {}, el('button', { type: 'button', class: `review-row review-level-${row.level ?? 'none'}`,
        'aria-label': `${name}の記録を開く`,
        onclick: () => openRecord(row.studentId) },
      el('span', { class: 'review-row-heading' },
        el('span', { class: 'review-person', text: label }),
        row.level ? levelFace(row.level) : null, statusChip(kind, row.level || !record ? levelLabel(row.level) : '理解度 未選択'),
        record?.resolution?.solved ? statusChip('ok', '疑問を解決') : null,
        experimentEntries(record?.experiment, record?.ink).length
          ? el('span', { class: 'experiment-mark', text: '実験の記録あり' }) : null,
        replyLabel ? el('span', { class: 'reply-mark', text: replyLabel }) : null,
        reply?.seen ? el('span', { class: 'reply-mark reply-stamp-mark' },
          el('img', { src: `assets/stamps/seen-${stampKind({ studentId: row.studentId, lessonId, updatedAt: reply.updatedAt })}.svg`,
            width: 24, height: 24, alt: '' }), el('span', { text: 'スタンプ' })) : null,
        attachmentCounts.get(row.studentId) > 0 ? el('span', { class: 'small', text: `添付 ${attachmentCounts.get(row.studentId)}` }) : null,
        !row.inRoster || row.number === null ? el('span', { class: 'small', text: row.studentId }) : null),
      row.text.trim() || !row.hasInk ? el('span', { class: 'review-text', text: row.text.trim() ? row.text : '（まだ書いていません）' }) : null,
      ink,
      extra(field === 'question' ? '分かったこと' : '疑問', field === 'question' ? record?.learned : record?.question),
      extra('メモ', record?.memo), extra('解決のメモ', record?.resolution?.memo),
      extra('先生のコメント', reply?.text)),
      el('button', { type: 'button', class: 'btn comment-link', onclick: () => comment(row.studentId, name) },
        lessonIcon('MessageCircle', 17), reply?.text ? 'コメントを編集' : 'コメントする'));
    })));
  }

  // 個別画面と同じ返事の保存・スタンプ・書きかけの確認を使う。
  function comment(studentId, name) {
    if (activeReply || !ready || loading || stamping) return;
    const box = replyBox({ ctx, classId, lessonId, studentId });
    const modal = el('dialog', { class: 'confirm notebook-dialog', 'aria-labelledby': 'comment-title',
      oncancel: (event) => { event.preventDefault(); void close(); } },
      el('h2', { id: 'comment-title', text: `${name}へのコメント` }), box.node,
      el('div', { class: 'dialog-actions' }, el('button', { type: 'button', class: 'btn', text: '閉じる', onclick: close })));
    const unregister = registerDialog(dispose);
    const warnIfDirty = (event) => {
      if (box.dirty) { event.preventDefault(); event.returnValue = ''; }
    };
    function dispose() {
      if (activeReply?.box !== box) return;
      activeReply = null;
      window.removeEventListener('beforeunload', warnIfDirty);
      unregister();
      box.destroy();
      modal.close();
      modal.remove();
    }
    async function close() {
      if (!await box.okToLeave() || activeReply?.box !== box) return;
      dispose();
      const id = loadId;
      try {
        const value = await ctx.repo.getReply(classId, lessonId, studentId);
        if (!alive || id !== loadId) return;
        if (value) replies[studentId] = value;
        else delete replies[studentId];
        renderRows();
        syncControls();
      } catch {
        if (alive && id === loadId) toast('返事を確認できませんでした。「読み直す」を押してください。');
      }
    }
    activeReply = { box, dispose };
    window.addEventListener('beforeunload', warnIfDirty);
    document.body.append(modal);
    modal.showModal();
  }

  async function stampAllReplies() {
    if (!alive || loading || !ready || !repliesReady || stamping) return;
    const targets = stampTargets({ students: people, records, replies });
    if (targets.length === 0) return;
    stampStatus.textContent = '';
    stampStatus.setAttribute('role', 'status');
    if (targets.length > 60) {
      stampStatus.textContent = '一度に押せるのは 60 人までです。';
      stampStatus.setAttribute('role', 'alert');
      return;
    }
    const current = loadId;
    stamping = true;
    syncControls();
    try {
      const ok = await confirmDialog({ title: 'スタンプを押しますか？',
        body: `振り返りを書いた ${targets.length} 人に、スタンプを押します。`, okLabel: '押す', signal: dialogs.signal });
      if (!ok || !alive || current !== loadId) return;
      stampStatus.textContent = 'スタンプを押しています…';
      const now = ctx.now();
      await ctx.repo.stampReplies(classId, lessonId, targets, now);
      if (!alive || current !== loadId) return;
      for (const id of targets) replies[id] = { ...replies[id], seen: true, updatedAt: now };
      renderRows();
      stampStatus.textContent = `${targets.length} 人にスタンプを押しました。`;
    } catch {
      if (!alive || current !== loadId) return;
      stampStatus.textContent = 'スタンプを押せませんでした。もう一度押してください。';
      stampStatus.setAttribute('role', 'alert');
    } finally {
      if (alive && current === loadId) { stamping = false; syncControls(); }
    }
  }

  async function copyAll() {
    if (!alive || loading || !ready || copying) return;
    const result = copyText(rows.filter((row) => countedIds.has(row.studentId)));
    if (result.count === 0) {
      toast(result.inkCount > 0 ? `コピーできる文章がありません（手書き ${result.inkCount} 件）。` : 'コピーする文章がありません。');
      return;
    }
    const current = ++copyId;
    copying = true;
    copyArea.replaceChildren();
    syncControls();
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') throw new Error('コピーを使えません');
      await navigator.clipboard.writeText(result.text);
      if (alive && current === copyId) toast(`${result.count} 人分をコピーしました。`
        + (result.inkCount > 0 ? `手書き ${result.inkCount} 件は含まれていません。` : ''));
    } catch {
      if (!alive || current !== copyId) return;
      const text = el('textarea', { id: 'review-copy-text', rows: 8, readonly: true, value: result.text });
      copyArea.replaceChildren(el('div', { class: 'notice' },
        el('p', { role: 'status', text: 'コピーできませんでした。下の文章を選んで、コピーしてください。' }),
        el('label', { class: 'label', for: 'review-copy-text', text: 'コピーする文章' }), text,
        el('button', { type: 'button', class: 'btn', text: '閉じる', onclick: () => { clearCopy(); syncControls(); copy.focus(); } })));
      text.focus();
      text.select();
    } finally {
      if (alive && current === copyId) { copying = false; syncControls(); }
    }
  }

  async function load(options = {}) {
    if (!alive || stamping) return;
    const current = ++loadId;
    const stale = () => !alive || current !== loadId;
    loading = true;
    ready = false;
    repliesReady = false;
    stampStatus.textContent = '';
    inkThumbs.clear();
    inkViews.clear();
    sectionSwitch.hidden = content.hidden = true;
    summary?.destroy();
    summary = null;
    aiSummary?.destroy();
    aiSummary = null;
    summaryArea.replaceChildren();
    overview.replaceChildren();
    clearCopy();
    pageMessage.textContent = '読みこんでいます…';
    syncControls();
    try {
      const loadedClasses = await ctx.repo.listClasses();
      if (stale()) return;
      classes = loadedClasses;
      if (options.chooseClass) classId = classes.find((c) => c.year === year)?.id || '';
      const cls = classes.find((c) => c.id === classId);
      if (cls) year = cls.year;
      lessons = [];
      fillSelections();
      if (!cls) {
        pageMessage.textContent = classId ? 'この授業は見つかりません。' : '先にクラスを作ってください。';
        return;
      }
      const loadedLessons = await ctx.repo.listLessons(classId);
      if (stale()) return;
      lessons = sortLessons(loadedLessons);
      if (!lessonId) lessonId = defaultLesson(lessons, ctx.now()) || '';
      fillSelections();
      if (!lessons.some((l) => l.id === lessonId)) {
        pageMessage.textContent = lessonId ? 'この授業は見つかりません。' : 'このクラスには、まだ授業がありません。';
        return;
      }
      // 切りかえ先は、どちらの読み直しでもハッシュに反映する。
      if (navigatePending && (classId !== ctx.params.classId || lessonId !== ctx.params.lessonId)) {
        await changeReview({ classId, lessonId });
        return;
      }
      navigatePending = false;
      void loadInkThumbs(field);
      const [lessonResult, membersResult, recordsResult, repliesResult] = await Promise.allSettled([
        ctx.repo.getLesson(classId, lessonId), ctx.repo.getMembers(classId), ctx.repo.listRecords(classId, lessonId),
        Promise.resolve().then(() => ctx.repo.listReplies(classId, lessonId)),
      ]);
      if (stale()) return;
      if (lessonResult.status === 'fulfilled' && !lessonResult.value) {
        pageMessage.textContent = 'この授業は見つかりません。';
        return;
      }
      if ([lessonResult, membersResult, recordsResult].some((result) => result.status === 'rejected')) throw new Error('読みこめませんでした');
      people = reviewPeople(membersResult.value, recordsResult.value);
      records = recordsResult.value;
      for (const { key, number } of metricButtons) {
        const count = people.filter((person) => matchesReview(person.record, key)).length;
        number.replaceChildren(document.createTextNode(String(count)),
          el('small', { text: key === 'saved' ? ` / ${people.length} 人` : ' 人' }));
      }
      // 返事だけの生徒は表示するが、人数とコピーの対象は名簿と記録のままにする。
      countedIds = new Set(people.map((person) => person.studentId));
      summary = summaryBox({ students: people, records: recordsResult.value, openRecord,
        terms: lessonTerms(lessonResult.value).map((term) => term.text) });
      replies = repliesResult.status === 'fulfilled' ? repliesResult.value : {};
      repliesReady = repliesResult.status === 'fulfilled';
      const outside = people.filter((person) => !person.inRoster);
      for (const studentId of Object.keys(replies)) {
        if (isStudentId(studentId) && !countedIds.has(studentId)) {
          outside.push({ studentId, number: null, inRoster: false, record: null });
        }
      }
      outside.sort((a, b) => a.studentId < b.studentId ? -1 : a.studentId > b.studentId ? 1 : 0);
      people = [...people.filter((person) => person.inRoster), ...outside];
      aiSummary = aiSummaryBox({ session: aiSession, classId, lessonId, lesson: lessonResult.value,
        students: people, records, navigate: (_, params) => openRecord(params.studentId) });
      overview.replaceChildren(el('section', { class: 'review-block review-levels', 'aria-labelledby': 'review-level-heading' },
        el('div', { class: 'review-block-heading' }, el('h2', { id: 'review-level-heading' }, lessonIcon('Gauge', 21), '理解度の内訳'),
          el('span', { class: 'review-caption', text: `全 ${countedIds.size} 人` })), chartArea), summary.participation);
      summaryArea.replaceChildren(summary.node, aiSummary.node);
      replyMessage.hidden = repliesResult.status === 'fulfilled';
      replyMessage.textContent = repliesResult.status === 'rejected' ? '返事の印を読みこめませんでした。' : '';
      attachmentCounts = new Map(people.map((person) => {
        const attachments = recordsResult.value?.[person.studentId]?.attachments;
        return [person.studentId, Array.isArray(attachments) ? attachments.length : 0];
      }));
      ready = true;
      renderChart();
      renderRows();
      pageMessage.replaceChildren();
      showPage(page);
      sectionSwitch.hidden = content.hidden = false;
    } catch {
      if (!stale()) pageMessage.replaceChildren(
        el('p', { class: 'error', text: 'つながりません。もう一度ためしてください。' }),
        el('button', { type: 'button', class: 'btn', text: 'もう一度ためす', onclick: () => load(options) }));
    } finally {
      if (!stale()) { loading = false; syncControls(); }
    }
  }

  ctx.setLeaveGuard?.(() => activeReply ? activeReply.box.okToLeave() : true);
  void load({ chooseClass: !classId });
  return () => {
    alive = false; loadId += 1; copyId += 1; dialogs.abort(); summary?.destroy(); aiSummary?.destroy();
    activeReply?.dispose();
    if (!transferringAi) aiSession.destroy();
  };
}
