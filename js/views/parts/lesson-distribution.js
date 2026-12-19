// 一覧・編集・配信状況で共用する、先生専用の配信画面。
import { el, registerDialog } from '../../ui.js';
import { dateLabel, materialList } from '../../lesson-logic.js';
import { lessonTerms } from '../../term-logic.js';
import { linkList, linkLabel } from '../../link-logic.js';
import { readDistributions, lessonDifferences } from '../../lesson-distribution.js';
import { brand, lessonCover } from './lesson-display.js';
import { lessonIcon as icon } from './lesson-icon.js';
import { lessonStatus } from './lesson-status.js';

const button = (label, onclick, style = 'send-link', props = {}) =>
  el('button', { type: 'button', class: style, onclick, ...props }, label);
const nameList = (rows) => rows.map((r) => r.cls.name).join('、');
const count = (n) => el('span', { class: 'send-total' }, el('strong', { text: n }), 'クラス');

export function unmadeStatus() {
  return el('span', { class: 'lesson-status is-new' }, icon('Plus', 15), '未作成');
}

function steps(current) {
  return el('ol', { class: 'send-steps', 'aria-label': '配信の手順' },
    ['クラス選択', '内容の確認', '完了'].map((name, i) => el('li', {
      class: current === i ? 'current' : current > i ? 'past' : '', 'aria-current': current === i ? 'step' : null,
      'aria-label': name,
    }, el('b', {}, current > i ? icon('Check', 16) : i + 1), el('span', { text: name }))));
}

function stats(lesson) {
  return el('div', { class: 'send-stats' },
    lesson.experiment ? el('span', {}, icon('ChartNoAxesColumn', 16), '実験') : null,
    el('span', {}, icon('Paperclip', 16), `資料 ${materialList(lesson.materials).length}`),
    el('span', {}, icon('Bookmark', 16), `用語 ${lessonTerms(lesson).length}`),
    el('span', {}, icon('Layers', 16), `リンク ${linkList(lesson.links).length}`));
}

function detailSection(name, symbol, entries) {
  return el('section', {}, el('h3', {}, icon(symbol), name, el('small', { text: `${entries.length}件` })),
    entries.length ? el('ul', {}, entries.map((text) => el('li', { text }))) : null);
}

// 配信前の確認だけを行う。資料本体や生徒の記録は読み込まない。
function detailDialog(row, lesson, unit, note, signal) {
  const opener = document.activeElement;
  const close = () => {
    unregister();
    signal.removeEventListener('abort', close);
    if (dialog.open) dialog.close();
    dialog.remove();
    if (opener?.isConnected) opener.focus();
  };
  const unregister = registerDialog(close);
  const dialog = el('dialog', { class: 'send-detail', 'aria-labelledby': 'send-detail-title',
    oncancel(ev) { ev.preventDefault(); close(); },
    onclick(ev) {
      if (ev.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) close();
    } },
  el('header', {}, el('h2', { id: 'send-detail-title',
    text: `${row.cls.name}の${row.state === 'sent' ? '配信済みの内容' : '配信内容'}` }),
  button(icon('CircleX', 22), close, 'send-link', { 'aria-label': '閉じる' })),
  el('div', { class: 'send-detail-body' },
    el('div', { class: 'matrix-title' }, lessonCover(lesson, unit),
      el('div', {}, el('strong', { text: lesson.title }), el('p', { text: `${dateLabel(lesson.date)}　${unit}` }))),
    note ? el('p', { class: 'send-note', text: note }) : null,
    lesson.experiment ? detailSection('実験の記録', 'ChartNoAxesColumn', [lesson.experiment.question || '予想・結果・考察']) : null,
    detailSection('資料', 'Paperclip', materialList(lesson.materials).map((m) => `${m.kind === 'board' ? '板書' : '配布資料'}　${m.name}`)),
    detailSection('重要用語', 'Bookmark', lessonTerms(lesson).map((t) => t.text)),
    detailSection('リンク', 'Layers', linkList(lesson.links).map((link) => link.ok
      ? `${linkLabel(link)}　${link.url}` : '開けないリンクがあります。'))),
  el('footer', {}, button('閉じる', close, 'btn')));
  signal.addEventListener('abort', close, { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

// 最後に開いた画面だけが次の操作へ進む。画面を破棄したら、遅れて届く応答は表示しない。
export function chooseDistribution({ ctx, cls, lesson, units, initialId, signal }) {
  const repo = ctx.liveRepo || ctx.repo;
  const names = new Map(units.map((u) => [u.id, u.name]));
  const unit = (item) => item.unitId ? names.get(item.unitId) || '（見つからない単元）' : '（単元なし）';
  const controller = new AbortController();
  const active = () => !controller.signal.aborted;
  let source, rows, sending = false, refresh = false;
  let picked = new Set();
  const sentIds = new Set();
  const drafts = () => rows.filter((r) => r.state === 'draft');
  const selected = () => rows.filter((r) => picked.has(r.cls.id) && ['draft', 'new'].includes(r.state));
  const remaining = () => drafts().filter((r) => !picked.has(r.cls.id));
  const copyFrom = () => `${source.cls.name}の${source.lesson.draft ? '下書き' : '配信済みの授業'}`;
  const content = (row) => row.lesson || source.lesson;
  const differences = (row) => row.state === 'draft' ? lessonDifferences(source.lesson, row.lesson) : [];
  const showDetails = (row) => {
    const note = row.state === 'new' ? `${copyFrom()}をコピーします。`
      : differences(row).length ? `${row.cls.name}用に保存した下書きをそのまま配信します。` : '';
    detailDialog(row, content(row), unit(content(row)), note, controller.signal);
  };
  const dialog = el('dialog', { class: 'dispatch', 'aria-labelledby': 'dispatch-title' });
  const main = el('div', { class: 'send-main' });
  const live = el('div', { class: 'send-live', role: 'status', 'aria-live': 'polite' });
  let resolve;
  const result = new Promise((done) => { resolve = done; });
  function finish(action = 'return') {
    if (!active()) return;
    controller.abort();
    signal.removeEventListener('abort', abort);
    unregister();
    if (dialog.open) dialog.close();
    dialog.remove();
    resolve({ action, refresh, sentIds });
  }
  const abort = () => finish();
  const unregister = registerDialog(abort);
  const leave = (action) => { if (!sending) finish(action); };
  dialog.addEventListener('cancel', (ev) => { ev.preventDefault(); leave(); });
  dialog.addEventListener('close', abort);
  signal.addEventListener('abort', abort, { once: true });
  const back = button([icon('ArrowLeft', 16), '元の画面へ'], () => leave());
  const list = button([icon('NotebookText', 17), '授業一覧'], () => leave('list'));
  const matrix = button([icon('LayoutGrid', 17), '配信状況'], () => leave('matrix'));
  dialog.append(el('header', { class: 'send-bar' }, el('div', {}, brand(),
    el('nav', { 'aria-label': '授業メニュー' }, list, el('span', {}, icon('Send', 17), '授業の配信'), matrix), back)),
  main, live);
  document.body.append(dialog);
  dialog.showModal();

  function render(title, stage, body) {
    const heading = el('h1', { id: 'dispatch-title', text: title, tabindex: '-1' });
    main.replaceChildren(el('div', { class: 'send-heading' }, heading, stage == null ? null : steps(stage)), body);
    dialog.scrollTop = 0;
    heading.focus({ preventScroll: true });
  }

  function errorScreen(text) {
    refresh = true;
    render('配信状況の確認', null, el('section', { class: 'send-panel send-result' },
      el('p', { class: 'error', role: 'alert', text }),
      el('div', { class: 'send-end' }, button('元の画面へ戻る', () => leave(), 'btn'),
        button('配信状況を見る', () => leave('matrix'), 'btn btn-primary'))));
  }

  async function load(from, requestedId) {
    render('配信先を確認しています', null, el('p', { role: 'status', text: 'クラスと授業を読みこんでいます…' }));
    try {
      const classes = (await repo.listClasses()).filter((c) => c.year === cls.year);
      if (!active()) return;
      const data = await readDistributions(repo, classes, active);
      if (!active()) return;
      const group = data.rows.find((g) => g.get(from.classId)?.id === from.id
        && Boolean(g.get(from.classId).draft) === Boolean(from.draft));
      if (!group) {
        errorScreen('元の授業を確認できませんでした。配信状況を読み直してください。');
        return;
      }
      rows = data.destinations(group);
      source = rows.find((r) => r.cls.id === from.classId);
      const target = rows.find((r) => r.cls.id === requestedId);
      // 未作成から開いた直後、別の先生が用意した下書きを勝手に選択しない。
      picked = new Set(target && (target.state === 'new' || (target === source && target.state === 'draft'))
        ? [requestedId] : []);
      choose();
    } catch {
      if (active()) errorScreen('授業を読みこめませんでした。通信を確かめてください。');
    }
  }

  function sourceCard() {
    const { cls, lesson } = source;
    return el('section', { class: 'send-panel send-source' },
      el('div', { class: 'send-cover' }, lessonCover(lesson, unit(lesson)), lessonStatus(lesson.draft)),
      el('div', { class: 'send-info' },
        el('div', { class: 'send-meta' }, el('b', { text: cls.name }), el('span', {}, icon('CalendarDays', 15), dateLabel(lesson.date))),
        el('h2', { text: lesson.title }), el('div', { class: 'send-unit', text: unit(lesson) }),
        stats(lesson), button([icon('BookOpen', 16), lesson.draft ? '下書きの内容を見る' : 'コピー元の内容を見る',
          icon('ChevronRight', 15)], () => showDetails(source), 'send-link send-preview')));
  }

  function summary(confirming) {
    const items = selected();
    const remove = (id) => {
      picked.delete(id);
      update();
      inputs.get(id).input.focus();
    };
    return [
      el('div', { class: 'send-total-row' }, el('h2', {}, icon('Send'), '今回の配信先'), count(items.length)),
      el('div', { class: 'send-tags' }, items.length ? items.map(({ cls }) => confirming
        ? el('span', { text: cls.name })
        : button([cls.name, icon('CircleX', 15)], () => remove(cls.id), 'send-tag', { 'aria-label': `${cls.name}を配信先から外す` }))
        : el('small', { text: 'クラスを選んでください' })),
      confirming
        ? button([icon('Send', 18), `${items.length}クラスに配信する`], send, 'btn btn-primary')
        : button(['配信内容を確認する', icon('ArrowRight', 18)], review, 'btn btn-primary', { disabled: !items.length }),
      confirming ? button([icon('ArrowLeft', 16), '選び直す'], choose) : null,
    ].filter(Boolean);
  }

  const inputs = new Map();
  const cart = el('section', { class: 'send-panel send-cart', 'aria-label': '今回の配信先' });
  const toggle = button('', () => {
    const all = drafts().every((r) => picked.has(r.cls.id));
    for (const { cls } of drafts()) all ? picked.delete(cls.id) : picked.add(cls.id);
    update();
  });
  function update() {
    for (const [id, { input, row }] of inputs) {
      input.checked = picked.has(id);
      row.classList.toggle('is-selected', input.checked);
    }
    toggle.hidden = drafts().length < 2;
    toggle.textContent = drafts().every((r) => picked.has(r.cls.id)) ? '下書きの選択を解除' : '下書きをすべて選択';
    cart.replaceChildren(...summary(false));
    live.textContent = `${selected().length}クラス選択中。${nameList(selected())}`;
  }

  function choice(row) {
    const { cls, state } = row;
    const input = el('input', { type: 'checkbox', value: cls.id, 'aria-label': `${cls.name}を配信先に選ぶ`,
      'aria-describedby': `send-desc-${cls.id}`, onchange: () => {
        input.checked ? picked.add(cls.id) : picked.delete(cls.id);
        update();
      } });
    const diff = differences(row);
    const desc = state === 'new' ? [icon('Copy', 15), `${source.cls.name}からコピー`] : row === source ? 'この下書き'
      : diff.length ? [icon('CircleAlert', 16), el('span', {}, `${diff.join('・')}が異なります`,
        el('small', { text: `${dateLabel(row.lesson.date)}・資料 ${materialList(row.lesson.materials).length}件` }))]
        : `${source.cls.name}と同じ内容`;
    const node = el('div', { class: 'send-row' },
      el('label', {}, input, el('b', { text: cls.name }),
        state === 'new' ? unmadeStatus() : lessonStatus(true),
        el('span', { class: `send-desc${diff.length ? ' is-different' : ''}`, id: `send-desc-${cls.id}` }, desc)),
      button(icon('ChevronRight'), () => showDetails(row), 'send-link send-chevron',
        { 'aria-label': `${cls.name}の配信内容を見る`, title: '内容を見る' }));
    inputs.set(cls.id, { input, row: node });
    return node;
  }

  function choose() {
    const available = rows.filter((r) => r.state === 'draft' || r.state === 'new');
    const sent = rows.filter((r) => r.state === 'sent');
    const unknown = rows.filter((r) => r.state === 'unknown');
    inputs.clear();
    const panel = el('section', { class: 'send-panel send-roster' },
      el('div', { class: 'send-group' }, el('h2', {}, icon('Users', 22), '配信できるクラス'), toggle),
      el('p', { text: !available.length ? '選択できるクラスがありません。' : drafts().length
        ? '複数選べます。各クラスの下書きを使います。' : `${copyFrom()}をコピーします。` }),
      el('div', { class: 'send-choices' }, available.map(choice)),
      unknown.length ? el('p', { class: 'send-note', text: `${nameList(unknown)} は同じ授業か確認できないため選択できません。` }) : null,
      sent.length ? el('section', { class: 'send-sent' },
        el('div', { class: 'send-group' }, el('h3', {}, icon('CircleCheck', 19), '配信済み', el('small', { text: `${sent.length}クラス` })),
          el('span', { text: '再配信されません' })),
        el('div', {}, sent.map((r) => button([icon('Check', 16), r.cls.name], () => showDetails(r), 'send-sent-chip',
          { 'aria-label': `${r.cls.name}の配信済みの内容を見る` })))) : null);
    update();
    render(source.lesson.draft ? '配信先を選ぶ' : '配信先を追加', 0,
      el('div', { class: 'send-layout' }, sourceCard(), panel, cart));
  }

  function review(event) {
    if (!selected().length || sending) return;
    const sameTitle = selected().every((r) => content(r).title === source.lesson.title);
    const panel = el('section', { class: 'send-panel send-roster send-review' },
      el('h2', {}, icon('NotebookText', 22), 'クラスごとの配信内容'),
      el('p', { text: `${sameTitle ? '「' + source.lesson.title + '」' : '各授業'}の資料・用語・リンクを、次のクラスの生徒に公開します。` }),
      selected().map((r) => {
        const item = content(r);
        const diff = differences(r);
        return el('div', { class: 'send-review-row' }, el('div', {},
          el('h3', {}, icon('CircleCheck', 18), r.cls.name),
          sameTitle ? null : el('b', { text: item.title }),
          diff.includes('単元') ? el('p', { class: 'send-unit-name', text: unit(item) }) : null,
          el('div', { class: 'send-meta' }, el('span', {}, icon('CalendarDays', 15), dateLabel(item.date)),
            el('span', {}, icon('Paperclip', 15), `資料 ${materialList(item.materials).length}件`)),
          r.state === 'new' ? el('p', { class: 'send-desc' }, icon('Copy', 15), `${copyFrom()}をコピー`)
            : diff.length ? el('p', { class: 'send-desc is-different' }, icon('CircleAlert', 15),
              `${r.cls.name}用の${diff.join('・')}で配信`) : null),
        button(['内容を見る', icon('ChevronRight', 15)], () => showDetails(r), 'send-link',
          { 'aria-label': `${r.cls.name}の配信内容を見る` }));
      }),
      remaining().length ? el('p', { class: 'send-note' }, icon('Pencil', 16), `${nameList(remaining())} は下書きのまま残ります。`) : null);
    cart.replaceChildren(...summary(true));
    // 同じ位置に出る確定ボタンを、確認ボタンのダブルタップで押さないようにする。
    if (event.detail > 0) {
      const submit = cart.querySelectorAll('.btn-primary')[0];
      submit.disabled = true;
      setTimeout(() => { submit.disabled = false; }, 450);
    }
    render('配信内容を確認', 1, el('div', { class: 'send-layout' }, sourceCard(), panel, cart));
  }

  async function send(event) {
    const targets = selected();
    if (event.detail > 1 || sending || !active() || !targets.length) return;
    sending = true;
    for (const item of [back, list, matrix]) item.disabled = true;
    render('配信しています', 1, el('p', { role: 'status', text: '配信が終わるまでお待ちください。' }));
    try {
      await repo.publishDistribution(source, targets, ctx.now());
    } catch (error) {
      if (active()) errorScreen(error.code === 'distribution-changed'
        ? '配信先か授業の内容が変わったため、配信を中止しました。配信状況を確認してください。'
        : '配信結果を確認できませんでした。もう一度配信する前に、配信状況を確認してください。');
      return;
    } finally {
      sending = false;
      for (const item of [back, list, matrix]) item.disabled = false;
    }
    if (!active()) return;
    refresh = true;
    for (const r of targets) sentIds.add(r.cls.id);
    const left = remaining();
    const more = rows.some((r) => r.state === 'new' && !picked.has(r.cls.id));
    const next = left[0]?.lesson || { ...source.lesson, draft: false };
    const title = content(targets[0]).title;
    const sameTitle = targets.every((r) => content(r).title === title);
    render('配信完了', 2, el('section', { class: 'send-panel send-result' },
      el('div', { class: 'send-success' }, icon('CircleCheck', 42)),
      el('h2', { text: `${targets.length}クラスに配信しました` }),
      sameTitle ? el('p', { class: 'send-lesson-title', text: title }) : null,
      el('div', { class: 'send-result-rows' }, targets.map((r) => el('div', {}, icon('CircleCheck', 18),
        el('b', { text: r.cls.name }), el('span', {}, sameTitle ? null : el('div', { text: content(r).title }),
          dateLabel(content(r).date)), lessonStatus(false)))),
      left.length ? el('p', { class: 'send-note', text: `${nameList(left)} は下書きのままです。` }) : null,
      el('div', { class: 'send-end' },
        left.length || more ? button(left.length ? '残りの下書きを開く' : '別のクラスに追加配信',
          () => load(next, left.length ? next.classId : null), 'btn') : button('授業一覧へ', () => leave('list'), 'btn'),
        button([icon('LayoutGrid', 17), '配信状況を見る'], () => leave('matrix'), 'btn btn-primary'))));
  }

  void load(lesson, initialId === undefined && lesson.draft ? cls.id : initialId);
  return result;
}
