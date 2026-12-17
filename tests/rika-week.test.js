import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRepo } from '../js/repo.js';
import { RIKA_UNITS } from '../js/rika-units.js';
import { RIKA_AREAS } from '../js/rika-areas.js';
import { loadStudyWeek, readStudyWeek, studyStages, studyWeek, weekMetrics } from '../js/rika-week.js';
import { createWeekPanel } from '../js/views/parts/rika-week.js';
import { installDom, byClass, buttons, settle } from './helpers/picture-dom.js';

const now = new Date(2026, 0, 4, 23, 59).getTime();
const monday = '2025-12-29';
const state = record => ({ v: 1, updatedAt: now, json: JSON.stringify({ profile: { id: 'fixture' }, record }) });
const data = state({
  studyCounts: { monday, rows: { 'reflect-1': [3,2], 'light-mp1': [1,1], 'straight-1': [1,1], 'bas-1': [2,0] } },
  studyTime: { monday, rows: { 'a:reflect-1': 120000, 'b:reflect-1': 60000, 'a:straight-1': 45000 } },
  history: [{ unrelated: '集計の対象外' }],
});

test('理科の週集計は年をまたぐ日曜まで。同じ端末の月曜０時で切り替わる', () => {
  assert.deepEqual(studyWeek(now), { monday, label:'12/29（月）〜01/04（日）' });
  assert.equal(studyWeek(now + 60000).monday, '2026-01-05');
  assert.equal(readStudyWeek(data, '2026-01-05').kind, 'stale');
});

test('20単元42領域のステージに重複がなく、全単元・単元・領域で絞り込める', () => {
  assert.deepEqual(Object.keys(RIKA_AREAS), RIKA_UNITS.map(u => u.id));
  const areas = Object.values(RIKA_AREAS).flat();
  assert.equal(areas.length, 42);
  assert.equal(studyStages().size, areas.flatMap(a => a.stages).length);
  const rec = readStudyWeek(data, monday);
  assert.deepEqual(Object.keys(rec), ['kind','counts','times']);
  assert.deepEqual(weekMetrics(rec, studyStages('light','reflect')), { time:'3分', questions:'4問', rate:'75%（3/4）' });
  assert.deepEqual(weekMetrics(rec, studyStages('light')), { time:'4分', questions:'5問', rate:'80%（4/5）' });
  assert.deepEqual(weekMetrics(rec, studyStages()), { time:'4分', questions:'7問', rate:'57%（4/7）' });
  assert.deepEqual(weekMetrics(rec, studyStages('sound')), { time:'—', questions:'0問', rate:'—' });
});

test('今週の時間・件数を独立に扱い、欠損・不正・旧版と０問を混同しない', () => {
  const time = { monday, rows: { 'a:reflect-1': 500 } };
  const parsed = readStudyWeek(state({ studyTime:time }), monday);
  assert.deepEqual(weekMetrics(parsed, studyStages()), { time:'１分未満', questions:'—', rate:'—' });
  const counts = { monday, rows: { 'reflect-1':[1,0] } };
  const stale = readStudyWeek(state({studyCounts:counts,studyTime:{...time,monday:'2025-12-22'}}),monday);
  assert.deepEqual(weekMetrics(stale, studyStages()), { time:'—', questions:'1問', rate:'0%（0/1）' });
  assert.equal(readStudyWeek(null, monday).kind, 'empty');
  assert.equal(readStudyWeek(state({}), monday).kind, 'unavailable');
  for (const bad of [{...data,json:'{'}, {...data,json:'0'.repeat(500001)}, {...data,v:2},
    state({studyTime:{monday,rows:{'a:id':-3}}}), state({studyCounts:{monday,rows:{id:[2,3]}}})]) {
    assert.equal(readStudyWeek(bad, monday).kind, 'broken');
  }
});

test('選択クラスの生徒だけを番号順に読み、重複・未登録・個別の通信失敗を表示用に区別する', async () => {
  const reads = [];
  const store = {
    'members/c1': { s4:4, s2:2, s3:3, s1:1 }, accounts: { u1:'s1', u2:'s2', u3:'s2', u4:'s4', u5:'s5' },
    'rika/state/u1': data,
  };
  const repo = createRepo({get:async path => {
    reads.push(path);
    if (path === 'rika/state/u4') throw new Error('offline');
    return store[path];
  }});
  const rows = await loadStudyWeek(repo, 'c1', monday, () => true);
  assert.deepEqual(rows.map(r => r.data.kind), ['ok','duplicate','noAccount','failed']);
  assert.deepEqual(reads.sort(), ['accounts','members/c1','rika/state/u1','rika/state/u4']);
});

test('生徒には入口なし。先生が開いたときだけ取得し、他クラスに切り替えた後の応答を破棄する', async t => {
  const dom = installDom();
  t.after(() => dom.restore());
  const cls = {id:'c1',name:'１組'};
  assert.equal(createWeekPanel({session:{role:'student'}}).control(cls), null);
  let end;
  const pending = new Promise(resolve => { end = resolve; });
  const calls = [];
  const ctx = {
    now: () => now, session:{role:'teacher',uid:'t'}, auth:{user:{uid:'t'}},
    liveRepo: {
      getMembers:async id => { calls.push(id); return [{studentId:id,number:1}]; },
      rikaAccounts:async () => new Map([['c1','u1'],['c2','u2']]),
      getRikaWeek:async uid => uid === 'u1' ? pending : {kind:'empty'},
    },
  };
  const weekly = createWeekPanel(ctx);
  const [first, a] = weekly.control(cls, 'light');
  const [second, b] = weekly.control({id:'c2',name:'２組'}, null);
  assert.deepEqual(calls, []);
  first.click(); await settle();
  second.click(); await settle();
  end(readStudyWeek(data, monday)); await settle();
  assert.equal(a.hidden, true); assert.equal(a.textContent, '');
  assert.match(b.textContent, /記録なし/);
  assert.deepEqual(calls, ['c1','c2']);
  ctx.liveRepo.getRikaWeek = async () => readStudyWeek(data,monday);
  buttons(b,'更新')[0].click(); await settle();
  assert.match(byClass(b,'rika-week-table')[0].textContent,/57%/);
  weekly.close();
  assert.equal(b.textContent, '');
});
