// 理科クエストが同期した本問の初回集計と、端末別の累積時間だけを使う。
import { RIKA_AREAS } from './rika-areas.js';

const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const two = (n) => String(n).padStart(2, '0');

export function studyWeek(now) {
  const d = new Date(now);
  d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  const monday = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-');
  const from = monday.slice(5).replace('-', '/');
  d.setDate(d.getDate() + 6);
  return { monday, label: from + '（月）〜' + two(d.getMonth() + 1) + '/' + two(d.getDate()) + '（日）' };
}

export function studyStages(unitId, areaId) {
  const areas = !unitId ? Object.values(RIKA_AREAS).flat() :
    Object.hasOwn(RIKA_AREAS, unitId) ? RIKA_AREAS[unitId] : [];
  return new Set(areas.filter(a => !areaId || a.id === areaId).flatMap(a => a.stages));
}

export function readStudyWeek(value, monday) {
  if (value === null) return { kind: 'empty' };
  const broken = { kind: 'broken' };
  if (!object(value) || value.v !== 1 || !Number.isFinite(value.updatedAt) ||
      typeof value.json !== 'string' || value.json.length > 500000) return broken;
  let rec;
  try { rec = JSON.parse(value.json)?.record; } catch { return broken; }
  if (!object(rec)) return broken;
  const c = rec.studyCounts, t = rec.studyTime;
  if (!c && !t) return { kind: 'unavailable' };
  if (c?.monday !== monday && t?.monday !== monday) return { kind: 'stale' };
  const counts = new Map(), times = new Map();
  if (c?.monday === monday) {
    if (!object(c.rows)) return broken;
    for (const [id, row] of Object.entries(c.rows)) {
      if (!Array.isArray(row) || !Number.isSafeInteger(row[0]) || !Number.isSafeInteger(row[1]) ||
          row[1] < 0 || row[1] > row[0]) return broken;
      counts.set(id, [row[0], row[1]]);
    }
  }
  if (t?.monday === monday) {
    if (!object(t.rows)) return broken;
    for (const [key, ms] of Object.entries(t.rows)) {
      if (!Number.isSafeInteger(ms) || ms < 0) return broken;
      const id = key.slice(key.indexOf(':') + 1);
      times.set(id, (times.get(id) || 0) + ms);
    }
  }
  return { kind: 'ok', counts: c?.monday === monday ? counts : null, times };
}

export function weekMetrics(data, stages) {
  let total = 0, right = 0, ms = 0;
  for (const id of stages) {
    const row = data.counts?.get(id);
    if (row) { total += row[0]; right += row[1]; }
    ms += data.times.get(id) || 0;
  }
  return {
    time: ms === 0 ? '—' : ms < 60000 ? '１分未満' : Math.round(ms / 60000) + '分',
    questions: data.counts ? total + '問' : '—',
    rate: total ? Math.round(100 * right / total) + '%（' + right + '/' + total + '）' : '—',
  };
}

// 画面を閉じたら次の生徒の読み込みを止める。１件の失敗で他の生徒の結果を隠さない。
export async function loadStudyWeek(repo, classId, monday, active) {
  const [members, accounts] = await Promise.all([repo.getMembers(classId), repo.rikaAccounts()]);
  let index = 0;
  const rows = [];
  async function worker() {
    while (active() && index < members.length) {
      const i = index++;
      const member = members[i];
      const uid = accounts.get(member.studentId);
      let data;
      if (!uid) data = { kind: uid === null ? 'duplicate' : 'noAccount' };
      else {
        try { data = await repo.getRikaWeek(uid, monday); }
        catch { data = { kind: 'failed' }; }
      }
      rows[i] = { ...member, data };
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, members.length) }, worker));
  return active() ? rows : [];
}
