import test from 'node:test';
import assert from 'node:assert/strict';
import { preset, dateError, periodData, metrics } from '../js/study-period.js';
import { readStudyWeek } from '../js/rika-week.js';

test('期間の候補は年をまたぐ月曜始まりと今月の初日から今日まで', () => {
  const now = new Date(2026,0,4,23,59);
  assert.deepEqual(preset('week',now),{from:'2025-12-29',to:'2026-01-04'});
  assert.deepEqual(preset('last',now),{from:'2025-12-22',to:'2025-12-28'});
  assert.deepEqual(preset('month',now),{from:'2026-01-01',to:'2026-01-04'});
  assert.deepEqual(preset('today',now),{from:'2026-01-04',to:'2026-01-04'});
  assert.ok(dateError('2026-02-29','2026-03-01'));
  assert.ok(dateError('2026-01-02','2026-01-01'));
  assert.ok(dateError('','2026-01-01'));
  assert.equal(dateError('2024-02-29','2024-02-29'),'');
});

test('表示に必要な項目だけ残し、同じ問題は期間内の最初の解答だけを数える', () => {
  const sun = '2026-01-04', mon = '2026-01-05';
  const record = { history:[{answer:'private'}], xp:20,
    studyIndex:{a:[[sun,'',1,0],[mon,sun,1,1],[mon,'',2,1]]},
    studyDays:{[sun]:{'d:a':120000},[mon]:{'d:a':180000,'d:b':100000}} };
  const {summary} = readStudyWeek({v:1,updatedAt:1,json:JSON.stringify({record})},null);
  assert.deepEqual(Object.keys(summary).sort(),['studyDays','studyIndex']);
  const show = (from,to) => metrics(periodData(summary,from,to),new Set(['a']));
  assert.deepEqual(show(sun,mon),{time:'5分',questions:'3問',rate:'33%（1/3）'});
  assert.deepEqual(show(mon,mon),{time:'3分',questions:'3問',rate:'67%（2/3）'});
  assert.deepEqual(show('2026-01-01','2026-01-03'),{time:'—',questions:'0問',rate:'—'});
  summary.studyIndex.a[1][3] = 2;
  assert.equal(periodData(summary,sun,mon).kind,'broken');
});

test('週計だけある場合は週全体で集計し、１日だけなら時間を推定しない', () => {
  const monday = '2026-01-05';
  const record = {studyCounts:{monday,rows:{a:[2,1]}},studyTime:{monday,rows:{'d:a':120000}}};
  const show = to => metrics(periodData(record,monday,to),new Set(['a']));
  assert.deepEqual(show(monday),{time:'—※',questions:'—',rate:'—'});
  assert.deepEqual(show('2026-01-11'),{time:'2分',questions:'2問',rate:'50%（1/2）'});
});
