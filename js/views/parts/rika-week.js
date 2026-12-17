// 先生のクラス一覧で開く、理科クエストの週別集計。開いている間だけ保持する。
import { el } from '../../ui.js';
import { RIKA_UNITS, rikaUnitLabel } from '../../rika-units.js';
import { RIKA_AREAS } from '../../rika-areas.js';
import { loadStudyWeek, studyWeek, studyStages, weekMetrics } from '../../rika-week.js';

const reasons = {
  noAccount: 'アカウント未登録', duplicate: 'アカウント重複', empty: '記録なし',
  unavailable: '週集計なし', stale: '今週の集計なし', broken: 'データを確認できません', failed: '読み込み失敗',
};

function table(rows, stages, label) {
  const header = ['生徒', '学習時間', '問題数', '初回正答率'];
  return el('table', { class: 'rika-week-table', 'aria-label': label },
    el('thead', {}, el('tr', {}, header.map(text => el('th', { scope: 'col', text })))),
    el('tbody', {}, rows.map(({ number, studentId, data }) => {
      const name = el('th', { scope: 'row' }, number + '番', el('small', { text: studentId }));
      if (data.kind !== 'ok') return el('tr', {}, name,
        el('td', { colspan: 3, class: 'muted', text: reasons[data.kind] }));
      const { time, questions, rate } = weekMetrics(data, stages);
      return el('tr', {}, name, el('td', { text: time }), el('td', { text: questions }), el('td', { text: rate }));
    })));
}

export function createWeekPanel(ctx) {
  let closeCurrent = null;

  function close() {
    closeCurrent?.();
    closeCurrent = null;
  }

  function control(cls, currentUnit) {
    if (ctx.session?.role !== 'teacher') return null;
    const id = 'rika-week-' + cls.id;
    const panel = el('section', { class: 'rika-week', id, 'aria-label': cls.name + ' の今週の学習', hidden: true });
    const toggle = el('button', { type: 'button', class: 'btn rika-week-button', text: '今週の学習を見る',
      'aria-controls': id, 'aria-expanded': 'false', 'aria-label': cls.name + ' の今週の学習を見る',
      onclick: () => {
        const opening = panel.hidden;
        close();
        if (!opening) return;
        panel.hidden = false;
        toggle.setAttribute('aria-expanded', 'true');
        toggle.setAttribute('aria-label', cls.name + ' の今週の学習を閉じる');
        toggle.textContent = '今週の学習を閉じる';
        const dispose = open(ctx, panel, cls, currentUnit);
        closeCurrent = () => {
          dispose();
          panel.hidden = true;
          panel.replaceChildren();
          toggle.setAttribute('aria-expanded', 'false');
          toggle.setAttribute('aria-label', cls.name + ' の今週の学習を見る');
          toggle.textContent = '今週の学習を見る';
        };
      } });
    return [toggle, panel];
  }
  return { control, close };
}

function open(ctx, panel, cls, currentUnit) {
  let alive = true;
  let rows = null;
  let week;
  const active = () => alive && ctx.session.role === 'teacher' && !!ctx.session.uid && ctx.auth.user?.uid === ctx.session.uid;
  const dates = el('p', { class: 'small muted' });
  const output = el('div', { class: 'rika-week-output' });
  const status = el('p', { class: 'small muted', role: 'status' });
  const refresh = el('button', { class: 'btn', type: 'button', text: '更新', onclick: load });
  const unit = el('select', { 'aria-label': '集計する単元' },
    el('option', { value: '', text: '全単元' }),
    RIKA_UNITS.map(u => el('option', { value: u.id, text: rikaUnitLabel(u.id) })));
  const area = el('select', { 'aria-label': '集計する領域' });
  unit.value = rikaUnitLabel(currentUnit) ? currentUnit : '';
  function areas() {
    const choices = RIKA_AREAS[unit.value] || [];
    area.replaceChildren(el('option', { value: '', text: '全領域' }),
      ...choices.map(a => el('option', { value: a.id, text: a.title })));
    area.value = '';
    area.disabled = !choices.length;
  }
  areas();
  unit.addEventListener('change', () => { areas(); draw(); });
  area.addEventListener('change', draw);
  panel.replaceChildren(
    el('div', { class: 'rika-week-top' },
      el('div', {}, el('h3', { text: cls.name + ' ｜ 今週の理科クエスト' }), dates), refresh),
    el('div', { class: 'rika-week-selects' },
      el('label', {}, '単元', unit), el('label', {}, '領域', area)),
    status, output,
    el('details', {}, el('summary', { text: '集計方法と「—」の意味' }),
      el('p', { text: '授業中も含め、理科クエストで同期された今週の記録を表示します。ここで範囲を変えても、生徒の指定単元は変わりません。' }),
      el('p', { text: '学習時間は問題や解説を開いている時間の目安です。非表示の間や最後の操作から１分を過ぎた時間は含みません。' }),
      el('p', { text: '同じ本問は週の最初の１回だけ数えます。初回正答率は、そのうち正解した割合です。予想・類題・確認・復習は問題数と正答率に含みません。' }),
      el('p', { text: '時間の記録がない場合と、正答率を計算できない場合は「—」です。未同期の学習は、生徒がオンラインで同期したあとに「更新」で確認できます。' })));
  function draw() {
    if (!active() || !rows?.length) return;
    output.replaceChildren(table(rows, studyStages(unit.value, area.value), cls.name + ' の学習記録'));
  }
  async function load() {
    if (!active() || refresh.disabled) return;
    refresh.disabled = true;
    rows = null;
    output.replaceChildren();
    week = studyWeek(ctx.now());
    dates.textContent = week.label;
    status.textContent = '記録を読み込んでいます…';
    try {
      rows = await loadStudyWeek(ctx.liveRepo, cls.id, week.monday, active);
      if (!active()) return;
      if (studyWeek(ctx.now()).monday !== week.monday) {
        rows = null;
        status.textContent = '週が変わりました。「更新」を押してください。';
        return;
      }
      const failed = rows.filter(r => ['broken', 'failed'].includes(r.data.kind)).length;
      status.textContent = !rows.length ? 'このクラスに生徒はまだいません。'
        : '出席番号順・' + rows.length + '人' + (failed ? '　' + failed + '人分を読み込めませんでした。「更新」で再試行できます。' : '');
      draw();
    } catch {
      if (active()) status.textContent = '記録を読み込めませんでした。通信とログインを確かめて「更新」を押してください。';
    } finally {
      if (active()) refresh.disabled = false;
    }
  }
  load();
  return () => { alive = false; rows = null; };
}
