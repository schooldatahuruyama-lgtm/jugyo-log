// 理科クエストが同期した本問の初回集計と、端末別の累積時間だけを使う。
import { shift, periodData, metrics } from './study-period.js';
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
  // 表示用の集計だけを画面内に保持。日付を変えても生徒ごとの通信をやり直さない。
  const summary = {};
  for (const key of ['studyCounts', 'studyTime', 'studyDays', 'studyWeeks', 'studyIndex']) {
    if (object(rec[key])) summary[key] = rec[key];
  }
  if (monday === null) return { kind: 'summary', summary };
  const result = periodData(summary, monday, shift(monday, 6));
  if (result.kind !== 'ok') return result;
  return { kind: result.kind, counts: result.counts, times: result.times };
}

export const weekMetrics = metrics;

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
