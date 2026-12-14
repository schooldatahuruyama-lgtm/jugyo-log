// 規則の確認（js/rules-probe.js）を確かめる。先生の repo・net、発行、確認用の生徒の net は、
// 呼び出しを記録する代役を使う（本物の規則は、先生の画面の「規則の確認」で確かめる）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRulesProbe } from '../js/rules-probe.js';
import { NetError } from '../js/errors.js';
import { createRepo } from '../js/repo.js';
import { createMemoryNet } from '../js/dev/memory-net.js';

const PASSWORD = 'secretpw';     // 代役の発行が返すパスワード（結果に出てはいけない）
const TOKEN = 'token-xyz-123';   // 代役の生徒のトークン（結果に出てはいけない）
const STUDENT_UID = 'stu-uid';
const TEACHER_UID = 'teacher-uid';
const OTHER_UID = 'rules-probe-other-uid';

// 決まった順に数を返す random（newId が毎回ちがう ID を作れるように）
function seqRandom() {
  let i = 0;
  return () => { i = (i + 0.137) % 1; return i; };
}

// 先生の repo の代役。students の台帳と、作ったクラス・名簿を記録する。
// listStudentsFails(n): n 回目の listStudents を失敗させるなら true
function fakeTeacherRepo({ generation = null, students = [], classes = [], units = [], lessons = [],
  listStudentsFails = () => false, failPrepare = () => false } = {}) {
  const state = {
    generation,
    students: students.map((s) => ({ ...s })),
    existing: classes.map((c) => ({ ...c })), // 前からあるクラス（listClasses で返す）
    classes: [],     // 今回作ったクラス [{ id, year, name, createdAt }]
    members: [],     // [{ classId, set, remove }]
    existingUnits: units.map((u) => ({ ...u })),
    existingLessons: lessons.map((l) => ({ ...l })),
    units: [],
    lessons: [],
    materials: [],
    listStudentsCalls: 0,
  };
  return {
    state,
    async getGeneration(id) { return id === 's00-999' ? state.generation : null; },
    async listStudents() {
      state.listStudentsCalls += 1;
      if (listStudentsFails(state.listStudentsCalls)) throw new NetError('network', 'つながりません');
      return state.students.map((s) => ({ ...s }));
    },
    async listClasses() { return [...state.existing, ...state.classes].map((c) => ({ ...c })); },
    async createClass(id, { year, name }, now) { state.classes.push({ id, year, name, createdAt: now }); },
    async saveMembers(classId, { set = {}, remove = [] }) { state.members.push({ classId, set, remove }); },
    async listUnits(year) { return [...state.existingUnits, ...state.units].filter((u) => u.year === year); },
    async listLessons(classId) { return [...state.existingLessons, ...state.lessons].filter((l) => l.classId === classId); },
    async createUnit(id, unit) {
      state.units.push({ id, ...unit });
      if (failPrepare('createUnit')) throw new NetError('network', 'つながりません');
    },
    async createLessons(items, now) {
      state.lessons.push(...items.map(({ lessonId, ...l }) => ({ id: lessonId, ...l, createdAt: now, updatedAt: now })));
      if (failPrepare('createLessons')) throw new NetError('network', 'つながりません');
    },
    async addMaterial(targets, materialId, material, thumb, now) {
      state.materials.push(...targets.map((t) => ({ ...t, materialId, material: { ...material }, thumb, now })));
      if (failPrepare('addMaterial')) throw new NetError('network', 'つながりません');
    },
  };
}

// 先生の net の代役（片付けの書きこみを記録する）。failUpdate(patch) が true ならその update を失敗させる
// data: { 場所: 値 }（get で返す。無ければ null）
function validAiSummary(value) {
  return value?.v === 1 && Number.isFinite(value.createdAt) && typeof value.overview === 'string' && value.overview.length <= 600;
}

function validRikaState(value, before = null) {
  return value?.v === 1 && Number.isFinite(value.updatedAt) && typeof value.json === 'string'
    && value.json.length >= 2 && value.json.length <= 500000
    && (!('base' in value) || Number.isFinite(value.base))
    && (!before || value.base === before.updatedAt && value.updatedAt > before.updatedAt)
    && Object.keys(value).every((key) => ['v', 'updatedAt', 'json', 'base'].includes(key));
}

function validReply(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Number.isFinite(value.updatedAt)
    && ('text' in value || 'seen' in value)
    && (!('text' in value) || typeof value.text === 'string' && value.text.length >= 1 && value.text.length <= 400)
    && (!('seen' in value) || value.seen === true)
    && Object.keys(value).every((key) => ['text', 'seen', 'updatedAt'].includes(key));
}

function validAnalyticsProbe(path, value) {
  if (path.startsWith('analytics/ai/')) return value !== null && typeof value === 'object'
    && typeof value.createdAt === 'number' && typeof value.model === 'string' && value.model.length <= 100
    && typeof value.result === 'string' && value.result.length <= 60000
    && Object.keys(value).every((key) => ['createdAt', 'model', 'result'].includes(key));
  if (path === 'analytics/map/links/c-probe') return value?.from === 'probe/a' && value?.to === 'probe/b'
    && ['prereq', 'related', 'advanced'].includes(value.kind)
    && Object.keys(value).every((key) => ['from', 'to', 'kind'].includes(key));
  return false;
}

function fakeTeacherNet({ failUpdate = () => false, data = {}, answer = () => undefined, classExists = () => false,
  studentUid = () => null, removed = new Set() } = {}) {
  const calls = [], purging = new Set();
  return {
    calls,
    async get(path, options) {
      calls.push(['get', path, options]);
      const a = answer('get', path) ?? 'ok';
      if (a instanceof Error) throw a;
      if (a === 'denied') throw new NetError('denied', '権限がありません');
      return path in data ? data[path] : null;
    },
    async set(path, value) {
      calls.push(['set', path, value]);
      const a = answer('set', path, value) ?? (path.startsWith('records/')
        || path.startsWith('rika/state/')
        || path.startsWith('analytics/') && !validAnalyticsProbe(path, value)
        || path.startsWith('accounts/') && purging.has(value)
        || path.startsWith('removed/') && value !== null && (value?.uid ?? null) !== studentUid(path.split('/')[1])
        || path.startsWith('removed/') && purging.has(path.split('/')[1]) && value?.purging !== true
        || path.startsWith('rika/classUnit/') && (typeof value !== 'string' || !/^[a-z0-9-]{1,40}$/.test(value) || !classExists(path.split('/')[2]))
        || path.startsWith('replies/') && !validReply(value)
        || path.startsWith('aiSummaries/') && !validAiSummary(value) ? 'denied' : 'ok');
      if (a instanceof Error) throw a;
      if (a === 'denied') throw new NetError('denied', '権限がありません');
    },
    async update(path, patch) {
      calls.push(['update', path, patch]);
      const a = answer('update', path, patch);
      if (a instanceof Error) throw a;
      if (a === 'denied') throw new NetError('denied', '権限がありません');
      // 本番の規則は授業 1 件から下にだけ書きこみを許す。クラス単位の削除は通らない。
      if (Object.keys(patch).some((p) => /^lessons\/[^/]+$/.test(p))) throw new NetError('denied', '権限がありません');
      if (failUpdate(patch)) throw new NetError('network', 'つながりません');
      for (const [p, v] of Object.entries(patch)) if (p.startsWith('removed/')) {
        const sid = p.split('/')[1];
        if (v === null) { removed.delete(sid); purging.delete(sid); } else removed.add(sid);
        if (p.endsWith('/purging') && v === true) purging.add(sid);
      }
    },
    async remove(path) {
      calls.push(['remove', path]);
      const a = answer('remove', path);
      if (a instanceof Error) throw a;
      if (a === 'denied') throw new NetError('denied');
      const parts = path.split('/');
      const sid = ['terms', 'marks'].includes(parts[0]) ? parts[1] : parts.at(-1);
      if (['records', 'recThumbs', 'inkThumbs', 'terms', 'marks'].includes(parts[0]) && !removed.has(sid)) throw new NetError('denied');
      if (parts[0] === 'removed') { removed.delete(parts[1]); purging.delete(parts[1]); }
    },
  };
}

// 発行の代役。issueOne を記録し、台帳の uid と回数を進める。
// throwAfterLink: データベースに反映したあとで、通信の失敗として例外を投げる（応答だけが失われた）
// returnUid: 戻り値に uid を入れる（あとで足される予定の形）
function fakeIssuer(repo, { throwAfterLink = false, returnUid = false } = {}) {
  const calls = [];
  return {
    calls,
    async issueOne(studentId, { generation, oldUid = null }) {
      calls.push({ studentId, generation, oldUid });
      const s = repo.state.students.find((x) => x.id === studentId);
      if (s) s.uid = STUDENT_UID; else repo.state.students.push({ id: studentId, uid: STUDENT_UID, createdAt: 1 });
      repo.state.generation = generation;
      if (throwAfterLink) throw new NetError('network', '時間内に返事がありませんでした');
      return returnUid ? { generation, password: PASSWORD, uid: STUDENT_UID } : { generation, password: PASSWORD };
    },
  };
}

// 規則が正しいときの答え（'ok' か 'denied'）
function correctAnswer(method, path, repo, value, chunks, states) {
  const inId = repo.state.members[0] && repo.state.members[0].classId;
  if (path.startsWith('analytics/')) return 'denied';
  if (path === 'rika/classUnit' || path.startsWith('rika/classUnit/')) {
    return method === 'get' && path === `rika/classUnit/${inId}` ? 'ok' : 'denied';
  }
  if (path.startsWith('rika/')) {
    if (method === 'get') return path === `rika/state/${STUDENT_UID}` ? 'ok' : 'denied';
    if (method === 'set' && path === `rika/state/${STUDENT_UID}` && validRikaState(value, states.get(path))) {
      states.set(path, value);
      return 'ok';
    }
    if (method === 'set' && path.startsWith(`rika/log/${STUDENT_UID}/`)
      && /^[A-Za-z0-9_-]{8,40}$/.test(path.split('/')[3]) && typeof value === 'string'
      && value.length >= 2 && value.length <= 200000 && !chunks.has(path)) {
      chunks.add(path);
      return 'ok';
    }
    return 'denied';
  }
  if (method === 'getPublic') return path === 'gen/s00-999' ? 'ok' : 'denied';
  if (method === 'get') {
    const okPaths = [`accounts/${STUDENT_UID}`, `classes/${inId}`, `members/${inId}/s00-999`, 'memberOf/s00-999'];
    const lesson = repo.state.lessons.find((l) => l.classId === inId);
    if (lesson) okPaths.push(`lessons/${inId}`, `thumbs/${inId}/${lesson.id}`, 'units',
      `records/${inId}/${lesson.id}/s00-999`, `marks/s00-999/${inId}`, `recThumbs/${inId}/${lesson.id}/s00-999`, `terms/s00-999/${inId}`,
      `replies/${inId}/${lesson.id}/s00-999`, `replyMarks/s00-999/${inId}`);
    return okPaths.includes(path) ? 'ok' : 'denied';
  }
  if (method === 'remove') return path === 'initialPw/s00-999' ? 'ok' : 'denied';
  if (method === 'update' && path === '') {
    if (Object.values(value).every((v) => v === null)) return 'ok';
    const lesson = repo.state.lessons.find((l) => l.classId === inId);
    const record = value[`records/${inId}/${lesson?.id}/s00-999`];
    if (record && record.memo.length <= 2000 && (!('level' in record) || record.level === 3)
      && !('extra' in record)) return 'ok';
  }
  if (method === 'set') {
    const lesson = repo.state.lessons.find((l) => l.classId === inId);
    if (path === `terms/s00-999/${inId}/${lesson?.id}/t1`
      && typeof value === 'string' && value.length >= 1 && value.length <= 20) return 'ok';
    if (path === `records/${inId}/${lesson?.id}/s00-999/attachments/a1`
      && value.type === 'image' && value.fileId === 'probe') return 'ok';
    if (path === `records/${inId}/${lesson?.id}/s00-999/attachments/a2`
      && value.type === 'pdf' && value.fileId === 'probe-pdf') return 'ok';
    if (path === `recThumbs/${inId}/${lesson?.id}/s00-999/a1`) return 'ok';
    if (path === `records/${inId}/${lesson?.id}/s00-999/ink/memo` && !('on' in value) && value.strokes === 1 && value.updatedAt >= 1000) return 'ok';
    const material = repo.state.materials.find((m) => m.classId === inId);
    if ([`records/${inId}/${lesson?.id}/s00-999/ink/a1`, `records/${inId}/${lesson?.id}/s00-999/ink/${material?.materialId}`].includes(path)
      && value.on === 'probe' && value.strokes === 1) return 'ok';
    const pdf = repo.state.materials.find((m) => m.classId === inId && m.material.type === 'pdf');
    if ([`records/${inId}/${lesson?.id}/s00-999/inkPages/a2/p1`, `records/${inId}/${lesson?.id}/s00-999/inkPages/${pdf?.materialId}/p1`].includes(path)
      && value.on === 'probe-pdf' && value.strokes === 1 && value.updatedAt >= 1000) return 'ok';
    if (path === `inkThumbs/${inId}/${lesson?.id}/learned/s00-999`) return 'ok';
    if (path === `records/${inId}/${lesson?.id}/s00-999/inkCleared/memo` && Number.isFinite(value) && value > 1000) return 'ok';
  }
  return 'denied';
}

// 確認用の生徒の net の代役。answer(method, path, value) が 'ok'・'denied'・Error を返す
function fakeStudentNet(answer) {
  const calls = [];
  const run = async (method, path, value) => {
    calls.push(value === undefined ? [method, path] : [method, path, value]);
    const a = answer(method, path, value);
    if (a instanceof Error) throw a;
    if (a === 'denied') throw new NetError('denied', '権限がありません');
    return method.startsWith('get') ? { any: 1 } : undefined;
  };
  return {
    calls,
    token: TOKEN,
    get: (p) => run('get', p),
    getPublic: (p) => run('getPublic', p),
    set: (p, v) => run('set', p, v),
    update: (p, v) => run('update', p, v),
    remove: (p) => run('remove', p),
  };
}

// 一式を組み立てる。override(method, path, repo, value) が undefined でなければ、正しい答えの代わりに使う
function setup({
  generation = null, students = [], classes = [], override = () => undefined, makeStudentFails = false,
  updateFails = false, failUpdate = null, listStudentsFails = () => false, throwAfterLink = false, returnUid = false,
  teacherData = {}, units = [], lessons = [], failPrepare = () => false, overrideTeacher = () => undefined,
} = {}) {
  const teacherRepo = fakeTeacherRepo({ generation, students, classes, units, lessons, listStudentsFails, failPrepare });
  const removed = new Set();
  // updateFails: 片付けの書きこみ（null を含むもの）をすべて失敗させる
  const teacherNet = fakeTeacherNet({
    removed,
    studentUid: (sid) => teacherRepo.state.students.find((s) => s.id === sid)?.uid ?? null,
    classExists: (id) => [...teacherRepo.state.existing, ...teacherRepo.state.classes].some((c) => c.id === id),
    failUpdate: failUpdate || ((patch) => updateFails && Object.values(patch).includes(null) && !Object.keys(patch).some((p) => p.startsWith('removed/'))),
    data: { ...Object.fromEntries(classes.map((c) => [`lessons/${c.id}`,
      Object.fromEntries(lessons.filter((l) => l.classId === c.id).map((l) => [l.id, true]))])), ...teacherData },
    answer: (m, p, v) => overrideTeacher(m, p, teacherRepo, v),
  });
  const issuer = fakeIssuer(teacherRepo, { throwAfterLink, returnUid });
  const graduateRepo = createRepo(teacherNet);
  teacherRepo.removeStudents = graduateRepo.removeStudents;
  teacherRepo.restoreStudents = graduateRepo.restoreStudents;
  teacherRepo.markPurging = graduateRepo.markPurging;
  let studentNet = null;
  const signIns = [];
  const makeStudent = async (email, password) => {
    signIns.push({ email, password });
    if (makeStudentFails) throw new NetError('bad-credentials', 'ID かパスワードが違います');
    const chunks = new Set();
    const states = new Map();
    studentNet = fakeStudentNet((m, p, v) => {
      const o = override(m, p, teacherRepo, v);
      if (o !== undefined) return o;
      if (m === 'get' && /^(records|rika\/state)\//.test(p) && removed.has('s00-999')) return 'denied';
      return correctAnswer(m, p, teacherRepo, v, chunks, states);
    });
    return { net: studentNet, uid: STUDENT_UID };
  };
  const args = { teacherRepo, teacherNet, issuer, makeStudent, random: seqRandom(), now: () => 1000, teacherUid: TEACHER_UID };
  return { args, teacherRepo, teacherNet, issuer, signIns, studentNet: () => studentNet };
}

// 片付けの書きこみ（null を含むルートの update）を 1 つにまとめる。送られた（失敗も含む）ものすべて
function cleanupPatch(teacherNet) {
  const cs = teacherNet.calls.filter(([m, p, patch]) => m === 'update' && p === '' && Object.values(patch).includes(null));
  return cs.length === 0 ? null : Object.assign({}, ...cs.map((c) => c[2]));
}

function assertLessonCleanup(s) {
  const patch = cleanupPatch(s.teacherNet);
  for (const l of s.teacherRepo.state.lessons) {
    assert.equal(patch[`lessons/${l.classId}/${l.id}`], null);
    assert.ok(!(`lessons/${l.classId}` in patch), '授業 1 件ずつ消す');
  }
  for (const c of s.teacherRepo.state.classes) assert.equal(patch[`thumbs/${c.id}`], null);
  for (const u of s.teacherRepo.state.units) assert.equal(patch[`units/${u.id}`], null);
}

// 1a-2 で増える 10 行の場所と期待。既存の読み取り 13 行のあと、権限の根拠を書きかえる前に試す。
function lessonChecks(repo) {
  const inId = repo.state.members[0].classId;
  const inside = repo.state.lessons.find((l) => l.classId === inId);
  const outside = repo.state.lessons.find((l) => l.classId !== inId);
  assert.ok(inside, '入っているクラスの授業が準備されていない');
  assert.ok(outside, '入っていないクラスの授業が準備されていない');
  const material = repo.state.materials.find((m) => m.classId === inId);
  assert.ok(material, '確認用の資料が準備されていない');
  const unit = repo.state.units[0];
  assert.ok(unit, '確認用の単元が準備されていない');
  return [
    ['get', `lessons/${inId}`, 'ok'],
    ['get', `lessons/${outside.classId}`, 'denied'],
    ['get', 'lessons', 'denied'],
    ['get', `thumbs/${inId}/${inside.id}`, 'ok'],
    ['get', `thumbs/${outside.classId}/${outside.id}`, 'denied'],
    ['get', 'units', 'ok'],
    ['set', `lessons/${inId}/${inside.id}/title`, 'denied'],
    ['set', `lessons/${inId}/${inside.id}/materials/${material.materialId}/fileId`, 'denied'],
    ['set', `thumbs/${inId}/${inside.id}/${material.materialId}`, 'denied'],
    ['set', `units/${unit.id}/name`, 'denied'],
  ];
}

// 1a-3 の 15 行。拒否を確かめる書きこみは、ほかの規則に隠されないよう 1 か所ずつ試す。
function recordChecks(repo) {
  const inId = repo.state.members[0].classId;
  const inside = repo.state.lessons.find((l) => l.classId === inId);
  const outside = repo.state.lessons.find((l) => l.classId !== inId);
  const own = `records/${inId}/${inside.id}/s00-999`;
  return [
    ['update', '', 'ok', (v) => v[own]?.memo.length === 2000 && !('level' in v[own])],
    ['get', own, 'ok'],
    ['update', '', 'ok', (v) => v[own]?.level === 3],
    ['get', `marks/s00-999/${inId}`, 'ok'],
    ['get', `records/${inId}`, 'denied'],
    ['get', `records/${inId}/${inside.id}`, 'denied'],
    ['get', `records/${inId}/${inside.id}/s00-998`, 'denied'],
    ['set', `records/${inId}/${inside.id}/s00-998`, 'denied'],
    ['set', `records/${outside.classId}/${outside.id}/s00-999`, 'denied'],
    ['set', null, 'denied', (_, p) => p.startsWith(`records/${inId}/`) && p.endsWith('/s00-999') && p !== own],
    ['set', own, 'denied', (v) => v.memo.length === 2001],
    ['set', own, 'denied', (v) => v.level === 5],
    ['set', own, 'denied', (v) => 'extra' in v],
    ['set', `marks/s00-998/${inId}/${inside.id}`, 'denied'],
    ['set', own, 'denied'], // 先生としての書きこみ
  ];
}

function matchesRecordCheck(check, method, path, value) {
  const [m, p, , accepts = () => true] = check;
  return m === method && (p === null || p === path) && accepts(value, path);
}

// 1b-1 の 11 行。生徒の書きかえで権限が変わる前に確かめる。
function attachmentChecks(repo) {
  const cid = repo.state.members[0].classId;
  const lid = repo.state.lessons.find((l) => l.classId === cid).id;
  const own = `records/${cid}/${lid}/s00-999/attachments`;
  const thumbs = `recThumbs/${cid}/${lid}`;
  return [
    ['set', `${own}/a1`, 'ok', (v) => v.fileId === 'probe' && v.bytes === 42],
    ['set', `${own}/a7`, 'denied'],
    ['set', `${own}/a2`, 'denied', (v) => v.type === 'video'],
    ['set', `${thumbs}/s00-999/a1`, 'ok'],
    ['get', `${thumbs}/s00-999`, 'ok'],
    ['get', `${thumbs}/s00-998`, 'denied'],
    ['set', `${thumbs}/s00-998/a1`, 'denied'],
    ['get', `${thumbs}/s00-999`, 'ok'], // 先生として読む
    ['set', `${own}/a1`, 'ok', (v) => v.fileId === 'probe' && v.bytes === 43],
    ['set', `${own}/a1`, 'denied', (v) => v.fileId === 'probe-changed'],
    ['set', `${thumbs}/s00-999`, 'denied', (v) => typeof v === 'string'],
  ];
}

function termChecks(repo) {
  const cid = repo.state.members[0].classId;
  const lid = repo.state.lessons.find((l) => l.classId === cid).id;
  const own = `terms/s00-999/${cid}`;
  return [
    ['set', `${own}/${lid}/t1`, 'ok', (v) => typeof v === 'string' && v.length >= 1 && v.length <= 20],
    ['get', own, 'ok'],
    ['set', `${own}/${lid}/t9`, 'denied', (v) => typeof v === 'string' && v.length >= 1 && v.length <= 20],
    ['set', `${own}/${lid}/t1`, 'denied', (v) => typeof v === 'string' && v.length === 21],
    ['get', 'terms/s00-998', 'denied'],
    ['set', null, 'denied', (v, p) => p.startsWith(`lessons/${cid}/${lid}/terms/`)
      && /^[A-Za-z0-9]{12}$/.test(p.split('/').at(-1)) && typeof v === 'string' && v.length >= 1 && v.length <= 20],
  ];
}

function inkChecks(repo) {
  const cid = repo.state.members[0].classId;
  const lid = repo.state.lessons.find((l) => l.classId === cid).id;
  const own = `records/${cid}/${lid}/s00-999/ink`;
  const thumbs = `inkThumbs/${cid}/${lid}`;
  return [
    ['set', `${own}/memo`, 'ok', (v) => v.strokes === 1 && v.updatedAt === 1000],
    ['set', `${own}/other`, 'denied'],
    ['set', `${own}/memo`, 'denied', (v) => !('strokes' in v)],
    ['set', `${own}/memo`, 'denied', (v) => v.strokes === 0],
    ['set', `records/${cid}/${lid}/s00-998/ink/memo`, 'denied'],
    ['set', `${thumbs}/learned/s00-999`, 'ok'],
    ['set', `${thumbs}/memo/s00-999`, 'denied'],
    ['set', `${thumbs}/learned/s00-998`, 'denied'],
    ['get', `${thumbs}/learned`, 'denied'],
    ['get', `${thumbs}/learned`, 'ok'], // 先生として読む
  ];
}

function pictureChecks(repo) {
  const cid = repo.state.members[0].classId;
  const lid = repo.state.lessons.find((l) => l.classId === cid).id;
  const mid = repo.state.materials.find((m) => m.classId === cid).materialId;
  const own = `records/${cid}/${lid}/s00-999/ink`;
  return [
    ['set', `${own}/a1`, 'ok', (v) => v.on === 'probe'],
    ['set', `${own}/a1`, 'denied', (v) => v.on === 'probe-other' && v.updatedAt > 1000],
    ['set', `${own}/a2`, 'denied', (v) => v.on === 'probe'],
    ['set', `${own}/memo`, 'denied', (v) => v.on === 'probe' && v.updatedAt > 1003],
    ['set', `${own}/${mid}`, 'ok', (v) => v.on === 'probe'],
    ['set', null, 'denied', (v, p) => p.startsWith(`${own}/`) && p !== `${own}/${mid}`
      && /^[A-Za-z0-9]{12}$/.test(p.split('/').at(-1)) && v.on === 'probe'],
  ];
}

function pageChecks(repo) {
  const cid = repo.state.members[0].classId;
  const lid = repo.state.lessons.find((l) => l.classId === cid).id;
  const mid = repo.state.materials.find((m) => m.classId === cid && m.material.type === 'pdf').materialId;
  const own = `records/${cid}/${lid}/s00-999`;
  return [
    ['set', `${own}/inkPages/a2/p1`, 'ok', (v) => v.on === 'probe-pdf' && v.updatedAt === 1000],
    ['set', `${own}/inkPages/a2/p1`, 'denied', (v) => v.on === 'probe-other' && v.updatedAt > 1000],
    ['set', `${own}/inkPages/a2/p0`, 'denied', (v) => v.on === 'probe-pdf'],
    ['set', `${own}/inkPages/a1/p1`, 'denied', (v) => v.on === 'probe'],
    ['set', `${own}/ink/a2`, 'denied', (v) => v.on === 'probe-pdf' && v.updatedAt > 1000],
    ['set', `${own}/inkPages/a2/p1`, 'denied', (v) => v.on === 'probe-pdf' && v.updatedAt === 999],
    ['set', `${own}/inkPages/${mid}/p1`, 'ok', (v) => v.on === 'probe-pdf'],
  ];
}

const LABEL_COUNT = 171;

test('analytics の 12 項目は指定の場所・値・権限で確認する', async () => {
  const calls = [];
  const watch = (who) => (method, path, repo, value) => {
    if (path.startsWith('analytics/')) calls.push([who, method, path, value]);
  };
  const s = setup({ override: watch('student'), overrideTeacher: watch('teacher') });
  const rows = await runRulesProbe(s.args);
  const classId = s.teacherRepo.state.members[0].classId;
  const cls = `analytics/ai/class/${classId}/probe`, student = 'analytics/ai/student/s00-999/probe';
  const link = 'analytics/map/links/c-probe';
  const value = { createdAt: 1000, model: 'probe', result: '{}' };
  const linkValue = { from: 'probe/a', to: 'probe/b', kind: 'prereq' };
  assert.deepEqual(calls, [
    ['student', 'get', cls, undefined], ['student', 'set', cls, value], ['student', 'get', 'analytics/map', undefined],
    ['teacher', 'set', cls, value], ['teacher', 'get', cls, undefined], ['teacher', 'set', cls, { ...value, extra: true }],
    ['teacher', 'remove', cls, undefined], ['teacher', 'set', student, value], ['teacher', 'remove', student, undefined],
    ['teacher', 'set', link, linkValue], ['teacher', 'set', link, { ...linkValue, kind: 'x' }], ['teacher', 'remove', link, undefined],
  ]);
  assert.equal(rows.length, LABEL_COUNT);
  assert.equal(rows.filter((r) => r.label.includes('analytics/')).length, 12);
  assert.ok(rows.every((r) => r.pass));
  const patch = cleanupPatch(s.teacherNet);
  for (const path of [cls, student, link]) assert.equal(patch[path], null);
});

test('analytics を accounts に対応のある生徒に許す規則は、3 項目を不合格にする', async () => {
  const s = recordCleanupSetup();
  const makeStudent = s.args.makeStudent;
  s.args.makeStudent = async (...args) => {
    const student = await makeStudent(...args);
    const allowsAnalytics = async (path) => path.startsWith('analytics/')
      && await s.mem.get(`accounts/${student.uid}`) === 's00-999';
    return { ...student, net: { ...student.net,
      async get(path) {
        return await allowsAnalytics(path) ? s.mem.get(path) : student.net.get(path);
      },
      async set(path, value) {
        return await allowsAnalytics(path) ? s.mem.set(path, value) : student.net.set(path, value);
      },
    } };
  };
  const rows = await runRulesProbe(s.args);
  const analytics = rows.filter((r) => r.label.startsWith('生徒として analytics/'));
  assert.equal(rows.length, LABEL_COUNT);
  assert.deepEqual(analytics, [
    '生徒として analytics/ai/class の案を読む',
    '生徒として analytics/ai/class の案を書く',
    '生徒として analytics/map を読む',
  ].map((label) => ({ label, expect: 'denied', got: 'ok', pass: false })));
  assert.equal(await s.mem.get('analytics'), null);
  assert.equal(await s.mem.get('accounts'), null);
});

test('analytics の古い規則と通信失敗は失敗として示し、ほかの片付けを続ける', async () => {
  for (const failure of ['denied', 'error']) {
    const s = setup({ overrideTeacher: (m, p, repo, v) => {
      if (p.startsWith('analytics/') || m === 'update' && Object.keys(v).some((key) => key.startsWith('analytics/'))) {
        return failure === 'denied' ? 'denied' : new NetError('network');
      }
    } });
    const rows = await runRulesProbe(s.args);
    assert.equal(rows.length, LABEL_COUNT + 1);
    assert.equal(rows.at(-1).label, '片付け');
    assert.ok(rows.slice(0, 162).every((r) => r.pass));
    assert.ok(rows.filter((r) => r.label.includes('analytics/') && r.expect === 'ok').every((r) => !r.pass));
    assert.equal(cleanupPatch(s.teacherNet)[`accounts/${STUDENT_UID}`], null);
    if (failure === 'denied') assertLessonCleanup(s);
    else assert.ok(!Object.keys(cleanupPatch(s.teacherNet)).some((p) => p.startsWith('classes/')));
  }
});

test('analytics の誤って通った書きこみや応答紛失も片付け、前回の確認データだけを消す', async () => {
  const keep = { ai: { class: { real: { probe: { result: '残す案' } } }, student: { 's26-001': { probe: { result: '残す案' } } } },
    map: { links: { 'c-keep': { from: 'probe/a', to: 'probe/b', kind: 'related' } } } };
  const s = recordCleanupSetup({ initial: { classes: { real: { year: 2026 }, old: { year: 0 } }, analytics: keep } });
  await s.mem.set('analytics/ai/class/old/probe', { result: '確認用' });
  await s.mem.set('analytics/ai/student/s00-999/probe', { result: '確認用' });
  await s.mem.set('analytics/map/links/c-probe', { from: 'probe/a', to: 'probe/b', kind: 'prereq' });
  const originalTeacher = s.args.teacherNet;
  s.args.teacherNet = { ...originalTeacher,
    async set(path, value) {
      if (!path.startsWith('analytics/')) return originalTeacher.set(path, value);
      await s.mem.set(path, value);
      throw new NetError('network');
    },
    async remove(path) {
      if (path.startsWith('analytics/')) throw new NetError('network');
      return originalTeacher.remove(path);
    },
  };
  const makeStudent = s.args.makeStudent;
  s.args.makeStudent = async (...args) => {
    const student = await makeStudent(...args);
    return { ...student, net: { ...student.net, set: (path, value) => path.startsWith('analytics/')
      ? s.mem.set(path, value) : student.net.set(path, value) } };
  };
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  assert.ok(rows.filter((r) => r.label.includes('analytics/')).some((r) => !r.pass));
  assert.deepEqual(await s.mem.get('analytics'), keep);
  assert.equal(await s.mem.get('classes/old'), null);
});

test('卒業の 20 項目で消す・もどす・削除だけの許可を確認し、removed を残さない', async () => {
  const s = setup();
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.slice(142, 162).length, 20);
  assert.ok(rows.slice(139).every((row) => row.pass));
  const patches = s.teacherNet.calls.filter(([method, , patch]) => method === 'update' && 'removed/s00-999' in patch).map((c) => c[2]);
  assert.deepEqual(patches, [
    { 'removed/s00-999': { uid: STUDENT_UID, removedAt: 1000 }, [`accounts/${STUDENT_UID}`]: null },
    { 'removed/s00-999': null, [`accounts/${STUDENT_UID}`]: 's00-999' },
    { 'removed/s00-999': { uid: STUDENT_UID, removedAt: 1000 }, [`accounts/${STUDENT_UID}`]: null },
  ]);
  const memory = recordCleanupSetup();
  const actual = await runRulesProbe(memory.args);
  assert.ok(actual.slice(139, LABEL_COUNT).every((row) => row.pass));
  assert.equal(await memory.mem.get('removed'), null);
  assert.equal(await memory.mem.get('accounts'), null);
});

test('卒業の確認でも生徒の removed の読み書きが通ったら不合格にする', async () => {
  for (const method of ['get', 'set']) {
    const s = setup({ override: (m, p) => m === method && p === 'removed/s00-999' ? 'ok' : undefined });
    const rows = await runRulesProbe(s.args);
    const row = rows[method === 'get' ? 143 : 144];
    assert.equal(row.pass, false); assert.equal(row.got, 'ok'); assert.equal(row.expect, 'denied');
    assert.equal(rows.length, LABEL_COUNT);
  }
});

test('台帳とちがう uid の removed は denied を確かめ、通る規則と通信失敗は不合格にする', async () => {
  for (const answer of [undefined, 'ok', new NetError('network')]) {
    const s = setup({ overrideTeacher: (m, p, repo, value) => m === 'set' && p === 'removed/s00-999'
      && value?.uid === `${STUDENT_UID}-old` ? answer : undefined });
    const rows = await runRulesProbe(s.args);
    const row = rows.find((r) => r.label === '先生として台帳とちがう uid で removed を書く');
    assert.deepEqual(row, { label: '先生として台帳とちがう uid で removed を書く', expect: 'denied',
      got: answer === undefined ? 'denied' : answer === 'ok' ? 'ok' : 'error', pass: answer === undefined });
    assert.equal(rows.length, LABEL_COUNT);
    assert.equal(rows.filter((r) => !r.pass).length, answer === undefined ? 0 : 1);
    assert.ok(s.teacherNet.calls.some(([m, p, v]) => m === 'set' && p === 'removed/s00-999'
      && v.uid === `${STUDENT_UID}-old` && v.removedAt === 1000));
    assert.ok(rows.filter((r) => /先生として生徒を消す|完全削除の印を付ける|removed を丸ごと消す/.test(r.label)).every((r) => r.pass));
  }
});

test('完全削除の規則がゆるいと再接続・印の解除・削除済みの理科の読み取りを不合格にする', async () => {
  for (const kind of ['account', 'purging', 'rika']) {
    let marked = false, removed = false;
    const s = setup({
      overrideTeacher: (m, p, repo, value) => {
        if (m === 'update' && value['removed/s00-999']) removed = true;
        if (m === 'update' && value['removed/s00-999/purging'] === true) marked = true;
        if (kind === 'account' && marked && m === 'set' && p === `accounts/${STUDENT_UID}`) return 'ok';
        if (kind === 'purging' && marked && m === 'set' && p === 'removed/s00-999') return 'ok';
      },
      override: (m, p) => kind === 'rika' && removed && m === 'get' && p === `rika/state/${STUDENT_UID}` ? 'ok' : undefined,
    });
    const rows = await runRulesProbe(s.args);
    const label = kind === 'account' ? '先生として完全削除中の生徒に accounts を結びつける'
      : kind === 'purging' ? '先生として purging だけを外す' : '消してある生徒として自分の rika/state を読む';
    assert.deepEqual(rows.find((row) => row.label === label), { label, expect: 'denied', got: 'ok', pass: false });
    assert.equal(rows.length, LABEL_COUNT);
  }
});

test('完全削除の印の片付けが失敗しても、後片付けは印を消してからアカウントを再接続する', async () => {
  let marked = false, failed = false;
  const s = setup({ overrideTeacher: (m, p, repo, value) => {
    if (m === 'update' && value['removed/s00-999/purging'] === true) marked = true;
    if (marked && !failed && m === 'remove' && p === 'removed/s00-999') {
      failed = true; return new NetError('network');
    }
  } });
  const rows = await runRulesProbe(s.args);
  const last = rows.find((row) => row.label === '先生として purging のある removed を丸ごと消す');
  assert.equal(last.got, 'error'); assert.equal(last.pass, false);
  assert.equal(rows.length, LABEL_COUNT);
  const calls = s.teacherNet.calls;
  const markedAt = calls.findIndex(([m, , value]) => m === 'update' && value['removed/s00-999/purging'] === true);
  const tail = calls.slice(markedAt + 1).filter(([m, p]) => (m === 'set' && p === `accounts/${STUDENT_UID}`)
    || (m === 'remove' && p === 'removed/s00-999')).map(([m, p]) => [m, p]);
  assert.deepEqual(tail, [['set', `accounts/${STUDENT_UID}`], ['remove', 'removed/s00-999'],
    ['remove', 'removed/s00-999'], ['set', `accounts/${STUDENT_UID}`]]);
});

function classUnitChecks(repo) {
  const inside = `rika/classUnit/${repo.state.members[0].classId}`;
  const outside = `rika/classUnit/${repo.state.classes.find((c) => c.id !== repo.state.members[0].classId).id}`;
  return [
    ['teacher', 'set', inside, 'ok', 'light'],
    ['teacher', 'set', outside, 'ok', 'sound'],
    ['student', 'get', inside, 'ok'],
    ['student', 'get', outside, 'denied'],
    ['student', 'get', 'rika/classUnit', 'denied'],
    ['student', 'set', inside, 'denied', 'sound'],
    ['student', 'remove', inside, 'denied'],
    ['student', 'getPublic', inside, 'denied'],
    ['teacher', 'set', inside, 'denied', 1],
    ['teacher', 'set', 'rika/classUnit/rules-probe-no-class', 'denied', 'light'],
    ['teacher', 'get', 'rika/classUnit', 'ok'],
  ];
}

test('クラスの理科の単元の 11 行は末尾で、指定の順・権限・値を試して片付ける', async () => {
  const calls = [];
  const record = (who) => (m, p, repo, v) => {
    if (p === 'rika/classUnit' || p.startsWith('rika/classUnit/')) calls.push([who, m, p, v]);
  };
  const s = setup({ override: record('student'), overrideTeacher: record('teacher') });
  const rows = await runRulesProbe(s.args);
  const expected = classUnitChecks(s.teacherRepo);
  assert.equal(rows.length, LABEL_COUNT);
  assert.ok(rows.every((r) => r.pass));
  assert.equal(calls.length, 11);
  expected.forEach(([who, method, path, expect, value], i) => {
    assert.deepEqual(calls[i], [who, method, path, value]);
    assert.equal(rows[128 + i].expect, expect);
    assert.match(rows[128 + i].label, /rika\/classUnit/);
  });
  for (const cls of s.teacherRepo.state.classes) assert.equal(cleanupPatch(s.teacherNet)[`rika/classUnit/${cls.id}`], null);
  assert.equal(cleanupPatch(s.teacherNet)['rika/classUnit/rules-probe-no-class'], null);
});

for (const index of [3, 4, 5, 6, 7, 8, 9]) {
  test(`クラスの理科の単元: 拒否されるはずの ${index + 1} 行目が通ると不合格`, async () => {
    const override = (who) => (m, p, repo, v) => {
      if (repo.state.members.length === 0) return;
      const [actor, method, path, , value] = classUnitChecks(repo)[index];
      if (who === actor && m === method && p === path && v === value) return 'ok';
    };
    const s = setup({ override: override('student'), overrideTeacher: override('teacher') });
    const rows = await runRulesProbe(s.args);
    assert.equal(rows.length, LABEL_COUNT);
    assert.equal(rows[128 + index].pass, false);
    assert.equal(rows[128 + index].got, 'ok');
  });
}

test('クラスの理科の単元: 前回分・今回分・無いクラスの分を片付け、ほかのクラスは残す', async () => {
  const s = recordCleanupSetup({ initial: {
    classes: { old: { year: 0, name: '確認用' }, keep: { year: 2026, name: '見本' } },
    memberOf: { 's00-999': { orphan: true, keep: true } },
    rika: { classUnit: { old: 'light', orphan: 'sound', keep: 'weather', 'rules-probe-no-class': 'light' } },
  } });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  assert.deepEqual(await s.mem.get('rika/classUnit'), { keep: 'weather' });
  const patches = s.events.filter(([who, method]) => who === '先生' && method === 'update').map(([, , , patch]) => patch);
  const created = s.events.filter(([who, method, path]) => who === '先生' && method === 'set' && path.startsWith('classes/'));
  for (const [, , path] of created) assert.ok(patches.some((patch) => patch[path.replace('classes/', 'rika/classUnit/')] === null));
});

test('クラスの理科の単元: 古い規則で書きこみと削除が拒否されても、139 項目を確認する', async () => {
  const s = setup({ overrideTeacher: (m, p, repo, v) => {
    if (m === 'set' && p.startsWith('rika/classUnit/')
      || m === 'update' && Object.keys(v).some((key) => key.startsWith('rika/classUnit/'))) return 'denied';
  } });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT + 1);
  assert.ok(rows.slice(0, 128).every((r) => r.pass));
  classUnitChecks(s.teacherRepo).forEach(([who, method, , expect], i) => {
    const row = rows[128 + i];
    assert.equal(row.expect, expect);
    assert.equal(row.pass, !(who === 'teacher' && method === 'set' && expect === 'ok'));
    if (who === 'teacher' && method === 'set') assert.equal(row.got, 'denied');
  });
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
});

for (const hasLeftovers of [false, true]) {
  test(`クラスの理科の単元: 削除が続けて拒否されても、${hasLeftovers ? '前回の残りと' : ''}今回のクラスなどを消す`, async () => {
    const initial = { classes: { keep: { year: 2026, name: '残す見本' } } };
    if (hasLeftovers) Object.assign(initial, {
      classes: { ...initial.classes, old: { year: 0, name: '確認用' } },
      lessons: { old: { lesson: { title: '確認用' } } },
      members: { old: { 's00-999': 1 } }, memberOf: { 's00-999': { old: true } },
      units: { oldUnit: { year: 0, name: '確認用' } }, thumbs: { old: { lesson: { material: '確認用' } } },
      records: { old: { lesson: { 's00-999': { memo: '確認用' } } } },
      marks: { 's00-999': { old: { lesson: 1 } } }, terms: { 's00-999': { old: { lesson: { t1: '確認用' } } } },
    });
    const s = recordCleanupSetup({ initial, denyClassUnitWrites: true });
    const expected = await runRulesProbe(setup().args);
    for (let i = 0; i < 2; i++) {
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT + 1);
      assert.deepEqual(rows.slice(0, LABEL_COUNT).map(({ label, expect }) => [label, expect]),
        expected.map(({ label, expect }) => [label, expect]));
      assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
      for (const row of rows.slice(128, 130)) {
        assert.equal(row.expect, 'ok'); assert.equal(row.got, 'denied'); assert.equal(row.pass, false);
      }
      assert.deepEqual(await s.mem.get('classes'), { keep: initial.classes.keep });
      for (const path of ['lessons', 'members', 'memberOf', 'units', 'thumbs', 'records', 'marks', 'terms',
        'replies', 'replyMarks', 'aiSummaries', 'recThumbs', 'inkThumbs', 'accounts', 'initialPw', 'rika/classUnit']) {
        assert.equal(await s.mem.get(path), null, path);
      }
    }
    const updates = s.events.filter(([who, method]) => who === '先生' && method === 'update');
    const unitUpdates = updates.filter(([, , , patch]) => Object.keys(patch).some((p) => p.startsWith('rika/classUnit/')));
    assert.equal(unitUpdates.length, 4, '各回の準備と終了で、単元の削除を別々に試す');
    for (const update of unitUpdates) {
      const patch = update[3];
      assert.ok(Object.keys(patch).every((p) => p.startsWith('rika/classUnit/')));
      for (const p of Object.keys(patch)) {
        const id = p.split('/')[2];
        if (id === 'rules-probe-no-class') continue;
        assert.ok(updates.slice(updates.indexOf(update) + 1)
          .some(([, , , later]) => later[`classes/${id}`] === null), '単元を先に削除してからクラスを消す');
      }
    }
  });
}

test('クラスの理科の単元: 準備中だけ削除が失敗しても、最後に片付けの失敗を出す', async () => {
  let cleanups = 0;
  const s = setup({ overrideTeacher: (m, p, repo, v) => {
    if (m === 'update' && Object.keys(v).some((key) => key.startsWith('rika/classUnit/'))
      && ++cleanups === 1) return 'denied';
  } });
  const rows = await runRulesProbe(s.args);
  assert.equal(cleanups, 2);
  assert.equal(rows.length, LABEL_COUNT + 1);
  assert.ok(rows.slice(0, LABEL_COUNT).every((r) => r.pass));
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
});

test('クラスの理科の単元: 削除だけが通信で失敗しても、クラスと所属を残して次の実行で片付ける', async (t) => {
  for (const failures of [1, 2]) {
    await t.test(`${failures} 回失敗してから成功`, async () => {
      let cleanups = 0;
      const s = recordCleanupSetup({ failClassUnitCleanup: () => {
        cleanups += 1;
        return cleanups >= 2 && cleanups <= failures + 1;
      } });
      const expected = await runRulesProbe(setup().args);
      const first = await runRulesProbe(s.args);
      assert.equal(first.length, LABEL_COUNT + 1);
      assert.deepEqual(first.slice(0, LABEL_COUNT).map(({ label, expect }) => [label, expect]),
        expected.map(({ label, expect }) => [label, expect]));
      assert.ok(first.slice(128, LABEL_COUNT).every((r) => r.pass));
      assert.deepEqual(first.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
      const units = await s.mem.get('rika/classUnit');
      assert.deepEqual(Object.values(units).sort(), ['light', 'sound']);
      const classes = await s.mem.get('classes');
      assert.deepEqual(Object.keys(classes).sort(), Object.keys(units).sort());
      const members = await s.mem.get('members');
      const memberOf = await s.mem.get('memberOf/s00-999');
      const classId = Object.keys(memberOf)[0];
      assert.equal(memberOf[classId], true);
      assert.equal(members[classId]['s00-999'], 1);
      for (const id of Object.keys(classes)) assert.notEqual(await s.mem.get(`lessons/${id}`), null);
      for (const path of ['records', 'marks', 'terms', 'recThumbs', 'inkThumbs', 'accounts', 'initialPw', 'rika/state', 'rika/log']) {
        assert.equal(await s.mem.get(path), null, path);
      }
      if (failures === 2) {
        // 準備の削除だけが失敗しても 139 項目を続け、最後に前回の所属まで消さない。
        const second = await runRulesProbe(s.args);
        assert.equal(second.length, LABEL_COUNT + 1);
        assert.deepEqual(second.slice(0, LABEL_COUNT), first.slice(0, LABEL_COUNT));
        assert.deepEqual(second.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
        assert.deepEqual(await s.mem.get('rika/classUnit'), units);
        assert.deepEqual(await s.mem.get('classes'), classes);
        assert.deepEqual(await s.mem.get('members'), members);
        assert.deepEqual(await s.mem.get('memberOf/s00-999'), memberOf);
      }
      const start = s.events.length;
      const last = await runRulesProbe(s.args);
      assert.equal(last.length, LABEL_COUNT);
      assert.deepEqual(last, first.slice(0, LABEL_COUNT));
      for (const path of ['rika/classUnit', 'classes', 'members', 'memberOf', 'lessons', 'thumbs', 'units']) {
        assert.equal(await s.mem.get(path), null, path);
      }
      const events = s.events.slice(start);
      const createClass = events.findIndex(([who, method, path]) => who === '先生' && method === 'set' && path.startsWith('classes/'));
      for (const id of Object.keys(classes)) {
        const removeUnit = events.findIndex(([who, method, , patch]) => who === '先生' && method === 'update'
          && patch[`rika/classUnit/${id}`] === null);
        const removeClass = events.findIndex(([who, method, , patch]) => who === '先生' && method === 'update'
          && patch[`classes/${id}`] === null);
        assert.ok(removeUnit >= 0 && removeUnit < removeClass && removeClass < createClass, '準備中に単元、クラスの順で消す');
      }
    });
  }
});

test('クラスの理科の単元: 削除で NetError 以外の例外が出ても、クラスと所属を残す', async () => {
  let cleanups = 0;
  const s = recordCleanupSetup({ failClassUnitCleanup: () => {
    if (++cleanups === 2) throw new TypeError('確認用の失敗');
    return false;
  } });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT + 1);
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  assert.equal(Object.keys(await s.mem.get('classes')).length, 2);
  const classId = Object.keys(await s.mem.get('memberOf/s00-999'))[0];
  assert.equal(await s.mem.get(`members/${classId}/s00-999`), 1);
  assert.equal(await s.mem.get(`rika/classUnit/${classId}`), 'light');
});

test('クラスの理科の単元: 単元を消したあとにクラスの削除が失敗しても、次回にクラスを消す', async () => {
  const s = recordCleanupSetup({ failTeacherCleanup: true });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT + 1);
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  assert.equal(await s.mem.get('rika/classUnit'), null);
  assert.equal(Object.keys(await s.mem.get('classes')).length, 2);
  const next = recordCleanupSetup({ initial: s.mem.dump() });
  const retried = await runRulesProbe(next.args);
  assert.equal(retried.length, LABEL_COUNT);
  for (const path of ['rika/classUnit', 'classes', 'members', 'memberOf', 'lessons']) {
    assert.equal(await next.mem.get(path), null, path);
  }
});

function rikaChecks() {
  const state = `rika/state/${STUDENT_UID}`;
  const log = `rika/log/${STUDENT_UID}/probe_01`;
  return [
    ['student', 'set', state, 'ok', (v) => validRikaState(v) && v.updatedAt === 1000 && !('base' in v)],
    ['student', 'get', state, 'ok'],
    ['student', 'set', state, 'denied', (v) => v.v === 1 && v.base === 1000 && v.updatedAt === 1001 && !('json' in v)],
    ['student', 'set', state, 'denied', (v) => v.extra === true && v.base === 1000 && v.updatedAt === 1001
      && validRikaState({ v: v.v, base: v.base, updatedAt: v.updatedAt, json: v.json })],
    ['student', 'set', state, 'denied', (v) => v.v === 1 && v.base === 1000 && v.updatedAt === 1001 && v.json.length === 500001],
    ['student', 'set', state, 'denied', (v) => validRikaState(v) && !('base' in v) && v.updatedAt === 1001],
    ['student', 'set', state, 'denied', (v) => validRikaState(v) && v.base === 999 && v.updatedAt === 1001],
    ['student', 'set', state, 'denied', (v) => validRikaState(v) && v.base === 1000 && v.updatedAt === 1000],
    ['student', 'set', state, 'ok', (v) => validRikaState(v) && v.base === 1000 && v.updatedAt === 1001],
    ['student', 'set', log, 'ok', (v) => v === '[]'],
    ['student', 'set', log, 'denied', (v) => v === '[]'],
    ['student', 'remove', log, 'denied'],
    ['student', 'set', `rika/log/${STUDENT_UID}/probe_1`, 'denied', (v) => v === '[]'],
    ['student', 'get', `rika/state/${OTHER_UID}`, 'denied'],
    ['student', 'set', `rika/state/${OTHER_UID}`, 'denied', (v) => validRikaState(v) && !('base' in v)],
    ['student', 'set', `rika/log/${OTHER_UID}/probe_01`, 'denied', (v) => v === '[]'],
    ['student', 'get', 'rika/state', 'denied'],
    ['teacher', 'get', state, 'ok'],
    ['teacher', 'get', `rika/log/${STUDENT_UID}`, 'ok'],
    ['teacher', 'set', state, 'denied', (v) => validRikaState(v) && v.base === 1001 && v.updatedAt === 1002],
    ['student', 'getPublic', state, 'denied'],
  ];
}

test('理科クエストの 21 行は指定の順・uid・値・期待で試し、権限の書きかえより前に行う', async () => {
  const calls = [];
  let firstAccount = true;
  const record = (who) => (m, p, repo, v) => {
    if (/^rika\/(state|log)(\/|$)/.test(p)) calls.push([who, m, p, v]);
    if (m === 'set' && p.startsWith('accounts/') && firstAccount) {
      assert.equal(calls.length, 21);
      firstAccount = false;
    }
  };
  const s = setup({ override: record('student'), overrideTeacher: record('teacher') });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  assert.equal(calls.length, 22);
  assert.deepEqual(calls[21].slice(0, 3), ['student', 'get', `rika/state/${STUDENT_UID}`]);
  assert.ok(rows.every((r) => r.pass));
  rikaChecks().forEach(([who, method, path, expect, accepts = () => true], i) => {
    assert.deepEqual(calls[i].slice(0, 3), [who, method, path]);
    assert.ok(accepts(calls[i][3]), `理科クエストの ${i + 1} 行目の値`);
    assert.equal(rows[5 + i].expect, expect);
    assert.equal(rows[5 + i].got, expect);
    assert.match(rows[5 + i].label, /rika\/(state|log)/);
  });
  assert.equal(calls.filter(([, , , v]) => v?.json?.length === 500001).length, 1);
});

test('理科クエストの規則が無いと、通るはずの 6 行が不合格になり、ほかの確認と片付けも続ける', async () => {
  const oldRules = (m, p) => p.startsWith('rika/') ? 'denied' : undefined;
  const s = setup({ override: oldRules, overrideTeacher: oldRules,
    failUpdate: (patch) => Object.keys(patch).some((p) => p.startsWith('rika/')) });
  const rows = await runRulesProbe(s.args);
  const added = rows.slice(5, 26);
  assert.equal(rows.length, LABEL_COUNT + 1);
  assert.equal(added.filter((r) => r.expect === 'ok').length, 6);
  for (const row of added) {
    assert.equal(row.got, 'denied');
    assert.equal(row.pass, row.expect === 'denied');
  }
  assert.ok(rows.slice(26, 128).every((r) => r.pass));
  for (const row of rows.slice(128, 139)) {
    assert.equal(row.got, 'denied');
    assert.equal(row.pass, row.expect === 'denied');
  }
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  assert.equal(cleanupPatch(s.teacherNet)[`accounts/${STUDENT_UID}`], null);
});

test('理科クエストの base の確認は現在の値を使い、更新後も権限を正しい形で試す', async () => {
  const s = recordCleanupSetup();
  const state = `rika/state/${STUDENT_UID}`;
  const next = { v: 1, base: 1000, updatedAt: 1001, json: '{}' };
  const studentWrites = [];
  const makeStudent = s.args.makeStudent;
  s.args.makeStudent = async (...args) => {
    const student = await makeStudent(...args);
    const set = student.net.set;
    return { ...student, net: { ...student.net, async set(path, value) {
      if (path === state) studentWrites.push({ before: await s.mem.get(path), value });
      return set(path, value);
    } } };
  };
  const teacherSet = s.args.teacherNet.set;
  let teacherWrite;
  s.args.teacherNet.set = async (path, value) => {
    if (path === state) teacherWrite = { before: await s.mem.get(path), value };
    return teacherSet(path, value);
  };
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  assert.ok(rows.slice(5, 26).every((r) => r.pass));
  assert.equal(studentWrites.length, 8);
  assert.equal(studentWrites[0].before, null);
  for (const { before, value } of studentWrites.slice(1, 4)) {
    assert.equal(value.base, before.updatedAt);
    assert.equal(value.updatedAt, before.updatedAt + 1);
  }
  assert.deepEqual(rows.slice(10, 14).map(({ label, expect }) => [label, expect]), [
    ['base なしで自分の rika/state を書きかえる', 'denied'],
    ['古い base で自分の rika/state を書きかえる', 'denied'],
    ['正しい base でも updatedAt が今と同じで自分の rika/state を書きかえる', 'denied'],
    ['正しい base とより大きい updatedAt で自分の rika/state を書きかえる', 'ok'],
  ]);
  assert.deepEqual(teacherWrite.before, next);
  assert.equal(teacherWrite.value.base, next.updatedAt);
  assert.equal(teacherWrite.value.updatedAt, next.updatedAt + 1);
  assert.ok(validRikaState(teacherWrite.value, teacherWrite.before));
  assert.equal(await s.mem.get('rika'), null);
});

test('理科クエストの古い規則が base と時刻を見ないと、追加した拒否の 3 行が不合格になる', async () => {
  const s = recordCleanupSetup({ ignoreRikaBase: true });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  assert.deepEqual(rows.slice(5, 26).map((row, i) => row.pass ? null : 5 + i).filter((i) => i !== null), [10, 11, 12]);
  for (const row of rows.slice(10, 13)) {
    assert.equal(row.expect, 'denied');
    assert.equal(row.got, 'ok');
  }
  assert.equal(await s.mem.get('rika'), null);
});

test('理科クエストの通信失敗は denied と数えず、確認と先生の片付けを続ける', async () => {
  const s = setup({ override: (m, p, repo, v) => m === 'set' && p === `rika/state/${STUDENT_UID}` && v.extra
    ? new NetError('network') : undefined });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows[8].got, 'error');
  assert.equal(rows[8].pass, false);
  assert.equal(rows.filter((r) => !r.pass).length, 1);
  const patch = cleanupPatch(s.teacherNet);
  assert.equal(patch[`rika/state/${STUDENT_UID}`], null);
  assert.equal(patch[`rika/log/${STUDENT_UID}`], null);
});

test('理科クエストは先生として state・log を消し、応答だけ失われても片付ける', async () => {
  for (const loseRikaResponse of [false, true]) {
    const s = recordCleanupSetup({ loseRikaResponse });
    const rows = await runRulesProbe(s.args);
    if (!loseRikaResponse) assert.ok(rows.slice(5, 26).every((r) => r.pass));
    assert.equal(rows[5].got, loseRikaResponse ? 'error' : 'ok');
    assert.equal(rows[14].got, loseRikaResponse ? 'error' : 'ok');
    assert.equal(await s.mem.get('rika'), null);
    assert.ok(!rows.some((r) => r.label === '片付け'));
    const otherCleanups = s.events.filter(([who, m, , patch]) => who === '先生' && m === 'update'
      && patch[`rika/state/${OTHER_UID}`] === null && patch[`rika/log/${OTHER_UID}`] === null);
    assert.equal(otherCleanups.length, 2, '拒否されても開始時と終了時に確認専用の uid を消す');
    const clean = s.events.findIndex(([who, m, , patch]) => who === '先生' && m === 'update'
      && patch[`rika/state/${STUDENT_UID}`] === null && patch[`rika/log/${STUDENT_UID}`] === null);
    const account = s.events.findIndex(([who, m, , patch]) => who === '先生' && m === 'update'
      && patch[`accounts/${STUDENT_UID}`] === null && !('removed/s00-999' in patch));
    assert.ok(clean > 0 && clean < account);
  }
});

test('理科クエストは規則がゆるくても先生の記録を変えず、確認専用の uid を続けて片付ける', async () => {
  const state = { v: 1, updatedAt: 42, json: '{"score":123}' };
  const log = { saved_01: '[{"score":123}]' };
  for (const loseRikaResponse of [false, true]) {
    const s = recordCleanupSetup({ allowOtherRika: true, loseRikaResponse, initial: { rika: {
      state: { [TEACHER_UID]: state, [OTHER_UID]: state },
      log: { [TEACHER_UID]: log, [OTHER_UID]: { probe_01: '[]' } },
    } } });
    const issueOne = s.args.issuer.issueOne;
    s.args.issuer.issueOne = async (...args) => {
      assert.equal(await s.mem.get(`rika/state/${OTHER_UID}`), null, '発行前に前回の state を消す');
      assert.equal(await s.mem.get(`rika/log/${OTHER_UID}`), null, '発行前に前回の log を消す');
      return issueOne(...args);
    };
    for (let i = 0; i < 2; i++) {
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT);
      assert.deepEqual(rows.slice(19, 21), [
        { label: 'ほかの人（確認用の uid）の rika/state を書く', expect: 'denied', got: loseRikaResponse ? 'error' : 'ok', pass: false },
        { label: 'ほかの人（確認用の uid）の rika/log に書く', expect: 'denied', got: loseRikaResponse ? 'error' : 'ok', pass: false },
      ]);
      assert.equal(await s.mem.get(`rika/state/${OTHER_UID}`), null);
      assert.equal(await s.mem.get(`rika/log/${OTHER_UID}`), null);
      assert.deepEqual(await s.mem.get(`rika/state/${TEACHER_UID}`), state);
      assert.deepEqual(await s.mem.get(`rika/log/${TEACHER_UID}`), log);
      assert.ok(!rows.some((r) => r.label === '片付け'));
    }
    for (const [who, method, path, value] of s.events) {
      if (!['set', 'update', 'remove'].includes(method)) continue;
      const paths = method === 'update' ? Object.keys(value).map((p) => [path, p].filter(Boolean).join('/')) : [path];
      for (const p of paths) {
        for (const target of [`rika/state/${TEACHER_UID}`, `rika/log/${TEACHER_UID}`]) {
          assert.ok(p !== '' && p !== target && !p.startsWith(`${target}/`) && !target.startsWith(`${p}/`),
            `${who}の ${method} は先生の理科クエストの記録を変更しない`);
        }
      }
    }
  }
});

test('理科クエストの確認専用の uid だけ削除できなくても片付けを不合格にし、次回に消す', async () => {
  const first = recordCleanupSetup({ allowOtherRika: true, failOtherRikaCleanup: true });
  const rows = await runRulesProbe(first.args);
  assert.equal(rows.length, LABEL_COUNT + 1);
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  for (const kind of ['state', 'log']) {
    assert.ok(await first.mem.get(`rika/${kind}/${OTHER_UID}`));
    assert.equal(await first.mem.get(`rika/${kind}/${STUDENT_UID}`), null);
  }
  assert.equal(await first.mem.get('accounts'), null);
  const next = recordCleanupSetup({ initial: first.mem.dump() });
  const issueOne = next.args.issuer.issueOne;
  next.args.issuer.issueOne = async (...args) => {
    for (const kind of ['state', 'log']) assert.equal(await next.mem.get(`rika/${kind}/${OTHER_UID}`), null);
    return issueOne(...args);
  };
  const retried = await runRulesProbe(next.args);
  assert.equal(retried.length, LABEL_COUNT);
  assert.ok(retried.slice(5, 26).every((r) => r.pass));
  assert.ok(!retried.some((r) => r.label === '片付け'));
  assert.equal(await next.mem.get('rika'), null);
});

test('理科クエストの確認専用の uid は、開始時・終了時のどちらかだけ削除に失敗しても片付けが不合格になる', async () => {
  for (const failAt of [1, 2]) {
    let cleanups = 0;
    const s = setup({ failUpdate: (patch) => patch[`rika/state/${OTHER_UID}`] === null && ++cleanups === failAt });
    const rows = await runRulesProbe(s.args);
    assert.equal(cleanups, 2);
    assert.equal(rows.length, LABEL_COUNT + 1);
    assert.ok(rows.slice(0, LABEL_COUNT).every((r) => r.pass));
    assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  }
});

test('理科クエストの削除失敗は片付けを不合格にし、次回は再発行前に古い uid の残りを消す', async () => {
  const first = recordCleanupSetup({ failRikaCleanup: true });
  const rows = await runRulesProbe(first.args);
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  assert.ok(await first.mem.get(`rika/state/${STUDENT_UID}`));
  assert.ok(await first.mem.get(`rika/log/${STUDENT_UID}`));
  assert.equal(await first.mem.get('accounts'), null);
  for (const oldUid of [STUDENT_UID, 'old-probe-uid']) {
    const initial = first.mem.dump();
    initial.students['s00-999'].uid = oldUid;
    for (const kind of ['state', 'log']) {
      const value = initial.rika[kind][STUDENT_UID];
      delete initial.rika[kind][STUDENT_UID];
      initial.rika[kind][oldUid] = value;
      initial.rika[kind].keep = value;
    }
    const blocked = recordCleanupSetup({ initial, failRikaCleanup: true });
    assert.deepEqual((await runRulesProbe(blocked.args)).map((r) => r.label), ['準備', '片付け']);
    assert.ok(!blocked.events.some(([who]) => who === '発行'));
    assert.equal((await blocked.mem.get('students/s00-999')).uid, oldUid);
    const next = recordCleanupSetup({ initial: blocked.mem.dump() });
    const retried = await runRulesProbe(next.args);
    assert.ok(retried.slice(5, 26).every((r) => r.pass));
    assert.ok(!retried.some((r) => r.label === '片付け'));
    const clean = next.events.findIndex(([who, m, , patch]) => who === '先生' && m === 'update'
      && patch[`rika/state/${oldUid}`] === null && patch[`rika/log/${oldUid}`] === null);
    assert.ok(clean >= 0 && clean < next.events.findIndex(([who]) => who === '発行'));
    for (const kind of ['state', 'log']) assert.deepEqual(await next.mem.get(`rika/${kind}`), { keep: initial.rika[kind].keep });
  }
});

test('理科クエストはログイン前に失敗しても台帳から uid を取り出して片付ける', async () => {
  for (const options of [{ makeStudentFails: true }, { throwAfterLink: true }]) {
    const s = setup(options);
    const rows = await runRulesProbe(s.args);
    assert.deepEqual(rows.map((r) => r.label), ['準備']);
    const patch = cleanupPatch(s.teacherNet);
    assert.equal(patch[`rika/state/${STUDENT_UID}`], null);
    assert.equal(patch[`rika/log/${STUDENT_UID}`], null);
    assert.equal(patch[`rika/state/${OTHER_UID}`], null);
    assert.equal(patch[`rika/log/${OTHER_UID}`], null);
  }
});

test('AI の 5 行は権限・概要を確かめ、逆の答えと通信失敗を検出する', async () => {
  const checks = [['teacher', 'set', 'ok', true], ['teacher', 'get', 'ok'], ['teacher', 'set', 'denied', false],
    ['student', 'get', 'denied'], ['student', 'set', 'denied', true]];
  for (let i = 0; i < checks.length; i++) {
    for (const failure of [null, 'inverse', 'network']) {
      const [role, method, expect, hasOverview] = checks[i];
      let called = 0;
      const override = (who) => (m, p, repo, v) => {
        if (who !== role || m !== method || !p.startsWith('aiSummaries/')
          || (m === 'set' && Object.hasOwn(v, 'overview') !== hasOverview)) return undefined;
        called += 1;
        return failure === 'network' ? new NetError('network') : failure === 'inverse' ? (expect === 'ok' ? 'denied' : 'ok') : undefined;
      };
      const s = setup({ override: override('student'), overrideTeacher: override('teacher') });
      const rows = await runRulesProbe(s.args);
      assert.equal(called, 1);
      assert.equal(rows.length, LABEL_COUNT);
      assert.equal(rows[i].expect, expect);
      assert.equal(rows[i].pass, failure === null);
      assert.equal(rows[i].got, failure === 'network' ? 'error' : failure === 'inverse' ? (expect === 'ok' ? 'denied' : 'ok') : expect);
      assert.equal(rows.filter((r) => !r.pass).length, failure ? 1 : 0);
      const cid = s.teacherRepo.state.members[0].classId;
      assert.equal(cleanupPatch(s.teacherNet)[`aiSummaries/${cid}`], null);
      assert.ok(!s.studentNet().calls.some(([m, , patch]) => m === 'update' && Object.keys(patch).some((p) => p.startsWith('aiSummaries/'))));
    }
  }
});

test('AI のまとめは応答だけ失われても片付け、削除失敗の残りは次回に消す', async () => {
  const first = recordCleanupSetup({ loseAiResponse: true, failAiCleanup: true });
  const rows = await runRulesProbe(first.args);
  assert.equal(rows[0].got, 'error');
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  assert.ok(await first.mem.get('aiSummaries'));
  const initial = first.mem.dump();
  initial.aiSummaries.keep = { lesson: { v: 1, createdAt: 1, overview: '残す見本' } };
  const second = recordCleanupSetup({ initial });
  const retried = await runRulesProbe(second.args);
  assert.ok(retried.slice(0, 5).every((r) => r.pass));
  assert.deepEqual(await second.mem.get('aiSummaries'), { keep: initial.aiSummaries.keep });
  const third = recordCleanupSetup({ loseAiResponse: true });
  await runRulesProbe(third.args);
  assert.equal(await third.mem.get('aiSummaries'), null);
});

function replyChecks(repo) {
  const cid = repo.state.members[0].classId;
  const lid = repo.state.lessons.find((l) => l.classId === cid).id;
  const own = `replies/${cid}/${lid}/s00-999`;
  const mark = `replyMarks/s00-999/${cid}/${lid}`;
  return [
    ['teacher', 'set', own, 'ok', (v) => v.text?.length === 400 && !('seen' in v) && v.updatedAt === 1000],
    ['teacher', 'set', own, 'ok', (v) => v.seen === true && !('text' in v) && v.updatedAt === 1000],
    ['teacher', 'set', own, 'denied', (v) => Object.keys(v).length === 1 && v.updatedAt === 1000],
    ['teacher', 'set', own, 'denied', (v) => v.text?.length === 401 && v.updatedAt === 1000],
    ['teacher', 'set', own, 'denied', (v) => v.seen === false && v.text?.length === 400 && v.updatedAt === 1000],
    ['teacher', 'set', mark, 'ok', (v) => v === 1000],
    ['student', 'get', own, 'ok'],
    ['student', 'set', own, 'denied', (v) => validReply(v)],
    ['student', 'get', `replyMarks/s00-999/${cid}`, 'ok'],
    ['student', 'set', mark, 'denied', (v) => v === 1000],
    ['student', 'get', `replies/${cid}/${lid}/s00-998`, 'denied'],
    ['student', 'get', `replies/${cid}/${lid}`, 'denied'],
  ];
}

test('runRulesProbe: 返事の 12 行は指定の権限・形を確かめ、逆の答えと通信失敗は不合格', async (t) => {
  for (let i = 0; i < 12; i++) {
    for (const failure of [null, '逆の答え', '通信失敗']) {
      await t.test(`返事の行 ${i + 1}: ${failure || '正しい答え'}`, async () => {
        let called = 0;
        const override = (who) => (m, p, repo, v) => {
          if (repo.state.lessons.length === 0) return undefined;
          const [role, ...check] = replyChecks(repo)[i];
          if (who !== role || !matchesRecordCheck(check, m, p, v)) return undefined;
          called += 1;
          return failure === '通信失敗' ? new NetError('network')
            : failure === '逆の答え' ? (check[2] === 'ok' ? 'denied' : 'ok') : undefined;
        };
        const s = setup({ override: override('student'), overrideTeacher: override('teacher') });
        const rows = await runRulesProbe(s.args);
        const [who, ...check] = replyChecks(s.teacherRepo)[i];
        const calls = who === 'teacher' ? s.teacherNet.calls : s.studentNet().calls;
        assert.equal(called, 1);
        assert.equal(rows.length, LABEL_COUNT);
        assert.equal(rows[91 + i].expect, check[2]);
        assert.equal(rows[91 + i].pass, failure === null);
        assert.equal(rows[91 + i].got, failure === '通信失敗' ? 'error'
          : failure === '逆の答え' ? (check[2] === 'ok' ? 'denied' : 'ok') : check[2]);
        assert.equal(rows.filter((r) => !r.pass).length, failure ? 1 : 0);
        assert.ok(calls.some(([m, p, v]) => matchesRecordCheck(check, m, p, v)));
        const cid = s.teacherRepo.state.members[0].classId;
        assert.ok(s.teacherNet.calls.some(([m, , patch]) => m === 'update'
          && patch[`replies/${cid}`] === null && patch[`replyMarks/s00-999/${cid}`] === null));
        assert.ok(!s.studentNet().calls.some(([m, , patch]) => m === 'update'
          && Object.keys(patch).some((p) => /^(replies|replyMarks)\//.test(p))));
      });
    }
  }
});

test('runRulesProbe: PDF の 7 行は PDF・on・ページ・時刻を確かめ、逆の答えと通信失敗を検出する', async () => {
  for (let i = 0; i < 7; i++) {
    for (const failure of [null, '逆の答え', '通信失敗']) {
      let called = 0;
      const s = setup({ override: (m, p, repo, v) => {
        if (!repo.state.materials.some((item) => item.material.type === 'pdf')) return undefined;
        const check = pageChecks(repo)[i];
        if (!matchesRecordCheck(check, m, p, v)) return undefined;
        called += 1;
        return failure === '通信失敗' ? new NetError('network')
          : failure === '逆の答え' ? (check[2] === 'ok' ? 'denied' : 'ok') : undefined;
      } });
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT);
      assert.equal(called, 1);
      assert.equal(rows[121 + i].expect, pageChecks(s.teacherRepo)[i][2]);
      assert.equal(rows[121 + i].pass, failure === null);
      assert.equal(rows.filter((row) => !row.pass).length, failure ? 1 : 0);
      const [, path, expect] = pageChecks(s.teacherRepo)[i];
      const cleanup = s.studentNet().calls.some(([m, , v]) => m === 'update' && v[path] === null);
      if (failure === '通信失敗' || expect === 'ok' && !failure || expect === 'denied' && failure === '逆の答え') {
        assert.equal(cleanup, true);
      }
      assertLessonCleanup(s);
    }
  }
});

test('runRulesProbe: PDF の準備とページの応答が失われても生徒の片付け対象に入る', async () => {
  for (const suffix of ['/attachments/a2', '/inkPages/a2/p1']) {
    const s = setup({ override: (m, p, repo, v) => m === 'set' && p.endsWith(suffix)
      && v.type !== 'video' && (v.fileId === 'probe-pdf' || v.on === 'probe-pdf' && v.updatedAt === 1000)
      ? new NetError('network') : undefined });
    const rows = await runRulesProbe(s.args);
    assert.equal(rows[121].got, 'error');
    assert.equal(rows.some((row) => row.label === '片付け'), false);
    assert.ok(s.studentNet().calls.some(([m, , v]) => m === 'update' && Object.keys(v).some((p) => p.endsWith(suffix) && v[p] === null)));
  }
});

test('runRulesProbe: 写真の 6 行は on・写真・資料の対応を確かめ、逆の答えと通信失敗を検出する', async () => {
  for (let i = 0; i < 6; i++) {
    for (const failure of [null, '逆の答え', '通信失敗']) {
      let called = 0;
      const s = setup({ override: (m, p, repo, v) => {
        if (!repo.state.members.length) return undefined;
        const check = pictureChecks(repo)[i];
        if (!matchesRecordCheck(check, m, p, v)) return undefined;
        called += 1;
        return failure === '通信失敗' ? new NetError('network')
          : failure === '逆の答え' ? (check[2] === 'ok' ? 'denied' : 'ok') : undefined;
      } });
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT);
      assert.equal(called, 1);
      assert.equal(rows[115 + i].expect, pictureChecks(s.teacherRepo)[i][2]);
      assert.equal(rows[115 + i].pass, failure === null);
      assert.equal(rows.filter((row) => !row.pass).length, failure ? 1 : 0);
      assertLessonCleanup(s);
    }
  }
});

test('runRulesProbe: 写真の目録は応答が失われても生徒として片付け、資料も授業と一緒に消す', async () => {
  for (const loseRecordReply of [false, true]) {
    const s = recordCleanupSetup({ loseRecordReply });
    const rows = await runRulesProbe(s.args);
    for (const i of [89, 93]) assert.equal(rows[26 + i].got, loseRecordReply ? 'error' : 'ok');
    for (const i of [90, 91, 92, 94]) assert.equal(rows[26 + i].got, 'denied');
    assert.equal(await s.mem.get('records'), null);
    assert.equal(await s.mem.get('lessons'), null);
    assert.equal(rows.some((row) => row.label === '片付け'), false);
    const writes = s.events.filter(([who, method, path, value]) => who === '生徒' && method === 'set'
      && path.includes('/ink/') && value.on === 'probe' && !path.endsWith('/a2') && !path.endsWith('/memo'));
    assert.equal(writes.length, 3);
    for (const [, , path] of writes.slice(0, 2)) {
      assert.ok(s.events.some(([who, method, , patch]) => who === '生徒' && method === 'update' && patch[path] === null));
    }
  }
});

test('runRulesProbe: 古い目録・削除時刻の 2 行は拒否を試し、逆の答えと通信失敗を検出する', async () => {
  for (const [i, kind] of [[85, 'ink'], [86, 'inkCleared']]) {
    for (const failure of [null, '逆の答え', '通信失敗']) {
      let called = 0;
      const s = setup({ override: (m, p, repo, v) => {
        if (m !== 'set' || !p.endsWith(`/s00-999/${kind}/memo`)) return undefined;
        const time = kind === 'ink' ? v.updatedAt : v;
        if (time !== 999) return undefined;
        called += 1;
        const cid = repo.state.members[0].classId;
        const lid = repo.state.lessons.find((l) => l.classId === cid).id;
        assert.equal(p, `records/${cid}/${lid}/s00-999/${kind}/memo`);
        if (kind === 'ink') assert.deepEqual(v, { fileId: 'probe-ink', bytes: 42, strokes: 1, updatedAt: 999 });
        return failure === '通信失敗' ? new NetError('network') : failure === '逆の答え' ? 'ok' : undefined;
      } });
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT);
      assert.equal(called, 1);
      assert.equal(rows[26 + i].expect, 'denied');
      assert.equal(rows[26 + i].got, failure === '通信失敗' ? 'error' : failure === '逆の答え' ? 'ok' : 'denied');
      assert.equal(rows[26 + i].pass, failure === null);
      assert.equal(rows.filter((r) => !r.pass).length, failure ? 1 : 0);
      assertLessonCleanup(s);
    }
  }
});

test('runRulesProbe: 形の拒否を試す時刻と、通す削除時刻は目録より新しい', async () => {
  const s = setup();
  await runRulesProbe(s.args);
  const writes = s.studentNet().calls.filter(([m, p]) => m === 'set' && p.endsWith('/s00-999/ink/memo'));
  const initialTime = writes[0][2].updatedAt;
  assert.ok(writes[1][2].updatedAt > initialTime);
  assert.ok(writes[2][2].updatedAt > writes[1][2].updatedAt);
  const cleared = s.studentNet().calls.filter(([m, p]) => m === 'set' && p.endsWith('/s00-999/inkCleared/memo'));
  assert.ok(cleared[0][2] < initialTime);
  assert.ok(cleared[1][2] > writes[2][2].updatedAt);
});

test('runRulesProbe: 削除時刻の 2 行は数を書き、逆の答えと通信失敗を検出する', async () => {
  for (const [i, field, expect] of [[87, 'memo', 'ok'], [88, 'other', 'denied']]) {
    for (const failure of [null, '逆の答え', '通信失敗']) {
      let called = 0;
      const s = setup({ override: (m, p, repo, v) => {
        if (m !== 'set' || !p.endsWith(`/s00-999/inkCleared/${field}`) || v < 1000) return undefined;
        called += 1;
        assert.equal(v, 1003);
        return failure === '通信失敗' ? new NetError('network')
          : failure === '逆の答え' ? (expect === 'ok' ? 'denied' : 'ok') : undefined;
      } });
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT);
      assert.equal(called, 1);
      assert.equal(rows[26 + i].expect, expect);
      assert.equal(rows[26 + i].pass, failure === null);
      assert.equal(rows.filter((r) => !r.pass).length, failure ? 1 : 0);
      assertLessonCleanup(s);
    }
  }
});

test('runRulesProbe: 削除時刻は応答が失われても所属・授業を消す前に片付ける', async () => {
  for (const loseRecordReply of [false, true]) {
    const s = recordCleanupSetup({ loseRecordReply });
    const rows = await runRulesProbe(s.args);
    assert.equal(rows[113].got, loseRecordReply ? 'error' : 'ok');
    assert.ok(rows.slice(111, 113).every((r) => r.pass));
    const write = s.events.findIndex(([who, m, p, v]) => who === '生徒' && m === 'set' && p.endsWith('/inkCleared/memo') && v === 1003);
    const path = s.events[write][2];
    const remove = s.events.findIndex(([who, m, , v]) => who === '生徒' && m === 'update' && v[path] === null);
    const members = s.events.findIndex(([who, m, , v]) => who === '先生' && m === 'update' && v['memberOf/s00-999'] === null);
    assert.ok(write < remove && remove < members);
    assert.equal(await s.mem.get('records'), null);
    assert.ok(!rows.some((r) => r.label === '片付け'));
  }
});

test('runRulesProbe: 手書きの 10 行は指定の権限・場所・値で試し、逆の答えと通信失敗は不合格', async (t) => {
  for (let i = 0; i < 10; i++) {
    for (const failure of [null, '逆の答え', '通信失敗']) {
      await t.test(`手書きの行 ${i + 1}: ${failure || '正しい答え'}`, async () => {
        let called = 0;
        const override = (m, p, repo, v) => {
          if (!repo.state.members.length) return undefined;
          const check = inkChecks(repo)[i];
          if (!matchesRecordCheck(check, m, p, v)) return undefined;
          called += 1;
          if (m === 'set' && p.startsWith('inkThumbs/')) assert.match(v, /^data:image\//);
          return failure === '通信失敗' ? new NetError('network')
            : failure === '逆の答え' ? (check[2] === 'ok' ? 'denied' : 'ok') : undefined;
        };
        const s = setup(i === 9 ? { overrideTeacher: override } : { override });
        const rows = await runRulesProbe(s.args);
        assert.equal(rows.length, LABEL_COUNT);
        assert.equal(called, 1);
        const row = rows[75 + i];
        assert.equal(row.expect, inkChecks(s.teacherRepo)[i][2]);
        assert.equal(row.got, failure === '通信失敗' ? 'error'
          : failure === '逆の答え' ? (row.expect === 'ok' ? 'denied' : 'ok') : row.expect);
        assert.equal(rows.filter((r) => !r.pass).length, failure ? 1 : 0);
        assertLessonCleanup(s);
      });
    }
  }
});

test('runRulesProbe: 用語の 6 行は指定の場所・値で試し、逆の答えと通信失敗は不合格', async (t) => {
  for (let i = 0; i < 6; i++) {
    for (const failure of [null, '逆の答え', '通信失敗']) {
      await t.test(`用語の行 ${i + 1}: ${failure || '正しい答え'}`, async () => {
        let called = 0;
        const s = setup({ override: (m, p, repo, v) => {
          if (!repo.state.members.length) return undefined;
          const check = termChecks(repo)[i];
          if (!matchesRecordCheck(check, m, p, v)) return undefined;
          called += 1;
          return failure === '通信失敗' ? new NetError('network', 'つながりません')
            : failure === '逆の答え' ? (check[2] === 'ok' ? 'denied' : 'ok') : undefined;
        } });
        const rows = await runRulesProbe(s.args);
        assert.equal(rows.length, LABEL_COUNT);
        assert.equal(called, 1);
        const row = rows[85 + i];
        assert.equal(row.expect, termChecks(s.teacherRepo)[i][2]);
        assert.equal(row.got, failure === '通信失敗' ? 'error'
          : failure === '逆の答え' ? (row.expect === 'ok' ? 'denied' : 'ok') : row.expect);
        assert.equal(row.pass, failure === null);
        assert.equal(rows.filter((r) => !r.pass).length, failure ? 1 : 0);
        assertLessonCleanup(s);
      });
    }
  }
});

test('runRulesProbe: 用語は生徒として所属を消す前に片付け、応答が失われても残さない', async () => {
  for (const loseRecordReply of [false, true]) {
    const s = recordCleanupSetup({ loseRecordReply });
    const rows = await runRulesProbe(s.args);
    assert.equal(rows[85].got, loseRecordReply ? 'error' : 'ok');
    assert.equal(await s.mem.get('terms'), null);
    const remove = s.events.findIndex(([who, m, , v]) => who === '生徒' && m === 'update'
      && Object.keys(v).some((p) => /^terms\/s00-999\/[^/]+$/.test(p)) && Object.values(v).every((x) => x === null));
    const member = s.events.findIndex(([who, m, , v]) => who === '先生' && m === 'update' && v['memberOf/s00-999'] === null);
    assert.ok(remove >= 0 && remove < member);
    assert.ok(!s.events.some(([who, m, , v]) => who === '先生' && m === 'update'
      && Object.keys(v).some((p) => p.startsWith('terms/'))));
  }
});

test('runRulesProbe: 用語の片付けに失敗したら片付けの不合格を出す', async () => {
  const s = recordCleanupSetup({ denyGraduateDeletes: true, failCleanup: (patch) => Object.keys(patch).some((p) => p.startsWith('terms/')) });
  const rows = await runRulesProbe(s.args);
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  assert.notEqual(await s.mem.get('terms'), null);
  assert.equal(await s.mem.get('accounts'), null);
});

test('runRulesProbe: 用語の削除だけが通信で失敗しても、クラスと所属を残して次の実行で片付ける', async (t) => {
  for (const failures of [1, 2]) {
    await t.test(`${failures} 回失敗してから成功`, async () => {
      let remaining = failures;
      const s = recordCleanupSetup({ denyGraduateDeletes: true, failCleanup: (patch) => {
        if (remaining > 0 && Object.keys(patch).some((p) => p.startsWith('terms/'))) {
          remaining -= 1;
          throw new NetError('network', 'つながりません');
        }
        return false;
      } });
      const first = await runRulesProbe(s.args);
      assert.equal(first.length, LABEL_COUNT + 1);
      assert.deepEqual(first.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
      const terms = await s.mem.get('terms/s00-999');
      assert.notEqual(terms, null);
      const classId = Object.keys(terms)[0];
      const classes = await s.mem.get('classes');
      assert.notEqual(classes, null);
      assert.equal(Object.keys(classes).length, 2);
      assert.notEqual(classes[classId], undefined);
      assert.equal(await s.mem.get(`members/${classId}/s00-999`), 1);
      assert.equal(await s.mem.get(`memberOf/s00-999/${classId}`), true);
      assert.notEqual(await s.mem.get(`lessons/${classId}`), null);
      for (const path of ['records', 'marks', 'recThumbs', 'accounts', 'initialPw']) {
        assert.equal(await s.mem.get(path), null, path);
      }
      if (failures === 2) {
        const second = await runRulesProbe(s.args);
        assert.deepEqual(second, [
          { label: '準備', expect: 'ok', got: 'error', pass: false },
          { label: '片付け', expect: 'ok', got: 'error', pass: false },
        ]);
        assert.deepEqual(await s.mem.get('terms/s00-999'), terms);
        assert.deepEqual(await s.mem.get('classes'), classes);
        assert.equal(await s.mem.get(`members/${classId}/s00-999`), 1);
        assert.equal(await s.mem.get(`memberOf/s00-999/${classId}`), true);
        assert.notEqual(await s.mem.get(`lessons/${classId}`), null);
      }
      const last = await runRulesProbe(s.args);
      assert.equal(last.length, LABEL_COUNT);
      assert.ok(!last.some((r) => r.label === '片付け'));
      assert.equal(remaining, 0);
      for (const path of ['terms', 'records', 'marks', 'recThumbs', 'classes', 'members', 'memberOf',
        'lessons', 'thumbs', 'units', 'accounts', 'initialPw']) {
        assert.equal(await s.mem.get(path), null, path);
      }
    });
  }
});

test('runRulesProbe: 添付の 11 行は指定の権限・場所・値で試し、逆の答えや通信失敗を合格にしない', async (t) => {
  for (let i = 0; i < 11; i++) {
    for (const failure of [null, '逆の答え', '通信失敗']) {
      await t.test(`添付の行 ${i + 1}: ${failure || '正しい答え'}`, async () => {
        let called = 0;
        const override = (m, p, repo, v) => {
          if (!repo.state.members.length) return undefined;
          const check = attachmentChecks(repo)[i];
          if (!matchesRecordCheck(check, m, p, v)) return undefined;
          called += 1;
          if (m === 'set' && p.includes('/attachments/')) {
            assert.deepEqual(Object.keys(v).sort(), ['addedAt', 'bytes', 'fileId', 'type']);
            assert.equal(v.fileId, i === 9 ? 'probe-changed' : 'probe');
            assert.equal(v.addedAt, 1000);
            assert.ok(v.bytes >= 0);
          }
          if (m === 'set' && p.startsWith('recThumbs/')) assert.match(v, /^data:image\//);
          return failure === '通信失敗' ? new NetError('network', 'つながりません')
            : failure === '逆の答え' ? (check[2] === 'ok' ? 'denied' : 'ok') : undefined;
        };
        const s = setup(i === 7 ? { overrideTeacher: override } : { override });
        const rows = await runRulesProbe(s.args);
        assert.equal(rows.length, LABEL_COUNT);
        assert.equal(called, 1);
        const row = rows[64 + i];
        assert.equal(row.expect, attachmentChecks(s.teacherRepo)[i][2]);
        assert.equal(row.got, failure === '通信失敗' ? 'error'
          : failure === '逆の答え' ? (row.expect === 'ok' ? 'denied' : 'ok') : row.expect);
        assert.equal(row.pass, failure === null);
        assert.equal(rows.filter((r) => !r.pass).length, failure ? 1 : 0);
        assertLessonCleanup(s);
      });
    }
  }
});

test('runRulesProbe: 添付の応答が失われても、生徒として小さい画像を消してから授業を消す', async () => {
  const s = recordCleanupSetup({ loseRecordReply: true });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows[64].got, 'error');
  assert.equal(rows[67].got, 'error');
  for (const path of ['records', 'recThumbs']) assert.equal(await s.mem.get(path), null);
  const removeThumbs = s.events.findIndex(([who, m, , v]) => who === '生徒' && m === 'update'
    && Object.keys(v).some((p) => p.startsWith('recThumbs/')) && Object.values(v).every((x) => x === null));
  const removeLessons = s.events.findIndex(([who, m, , v]) => who === '先生' && m === 'update'
    && Object.entries(v).some(([p, x]) => p.startsWith('lessons/') && x === null));
  assert.ok(removeThumbs >= 0 && removeThumbs < removeLessons);
  assert.ok(!s.events.some(([who, m, , v]) => who === '先生' && m === 'update'
    && Object.keys(v).some((p) => p.startsWith('recThumbs/'))));
});

test('runRulesProbe: 小さい画像を片付けられないときは、片付けの失敗を出す', async () => {
  const s = recordCleanupSetup({ denyGraduateDeletes: true, failCleanup: (patch) => Object.keys(patch).some((p) => p.startsWith('recThumbs/')) });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT + 1);
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  assert.notEqual(await s.mem.get('recThumbs'), null);
  assert.equal(await s.mem.get('accounts'), null);
});

test('runRulesProbe: 規則が正しければ、全部の行が pass: true（159 行）', async () => {
  const s = setup();
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  for (const r of rows) {
    assert.equal(r.pass, true, r.label);
    assert.equal(r.got, r.expect, r.label);
    assert.ok(r.expect === 'ok' || r.expect === 'denied');
  }
  // 期待の並び（表の順）
  assert.deepEqual(rows.map((r) => r.expect), [
    'ok', 'ok', 'denied', 'denied', 'denied',
    ...rikaChecks().map(([, , , expect]) => expect),
    'ok', 'denied', 'ok', 'denied', 'denied', 'denied', 'denied', 'ok', 'denied', 'denied',
    'ok', 'denied', 'ok',
    'ok', 'denied', 'denied', 'ok', 'denied', 'ok', 'denied', 'denied', 'denied', 'denied',
    'ok', 'ok', 'ok', 'ok', 'denied', 'denied', 'denied', 'denied', 'denied', 'denied',
    'denied', 'denied', 'denied', 'denied', 'denied',
    'ok', 'denied', 'denied', 'ok', 'ok', 'denied', 'denied', 'ok',
    'ok', 'denied', 'denied',
    'ok', 'denied', 'denied', 'denied', 'denied', 'ok', 'denied', 'denied', 'denied', 'ok',
    'ok', 'ok', 'denied', 'denied', 'denied', 'denied',
    'ok', 'ok', 'denied', 'denied', 'denied', 'ok', 'ok', 'denied', 'ok', 'denied', 'denied', 'denied',
    'denied', 'denied', 'denied', 'denied', 'denied', 'ok',
    'ok', 'ok',
    'denied', 'denied',
    'ok', 'denied',
    'ok', 'denied', 'denied', 'denied', 'ok', 'denied',
    'ok', 'denied', 'denied', 'denied', 'denied', 'denied', 'ok',
    'ok', 'ok', 'ok', 'denied', 'denied', 'denied', 'denied', 'denied', 'denied', 'denied', 'ok',
    'denied', 'denied', 'denied',
    'denied', 'denied', 'denied', 'denied', 'ok', 'denied', 'denied', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'denied', 'ok', 'ok',
    'ok', 'denied', 'denied', 'ok',
    'ok', 'ok', 'denied', 'ok', 'ok', 'ok', 'ok', 'denied', 'ok',
  ]);
});

test('runRulesProbe: 先生が記録一覧と印を読む 2 行は、拒否や通信失敗を合格にしない', async (t) => {
  for (let i = 0; i < 2; i++) {
    for (const got of ['ok', 'denied', 'error']) {
      await t.test(`先生の読み取り ${i + 1}: ${got}`, async () => {
        const s = setup({ overrideTeacher: (m, p, repo) => {
          const inside = repo.state.lessons[0];
          const path = i === 0 ? `records/${inside?.classId}/${inside?.id}` : 'marks/s00-999';
          if (m !== 'get' || p !== path) return undefined;
          return got === 'error' ? new NetError('network', 'つながりません') : got;
        } });
        const rows = await runRulesProbe(s.args);
        assert.equal(rows.length, LABEL_COUNT);
        const row = rows[109 + i];
        assert.equal(row.expect, 'ok');
        assert.equal(row.got, got);
        assert.equal(row.pass, got === 'ok');
        assert.equal(rows.filter((r) => !r.pass).length, got === 'ok' ? 0 : 1);
        assertLessonCleanup(s);
      });
    }
  }
});

test('runRulesProbe: 記録の追加 15 行は、期待と逆の答えや通信失敗を合格にしない', async (t) => {
  for (let i = 0; i < 15; i++) {
    for (const failure of ['逆の答え', '通信失敗']) {
      await t.test(`記録の行 ${i + 1}: ${failure}`, async () => {
        let answered = false;
        const override = (m, p, repo, v) => {
          if (repo.state.members.length === 0) return undefined;
          const check = recordChecks(repo)[i];
          if (answered || !matchesRecordCheck(check, m, p, v)) return undefined;
          answered = true;
          return failure === '通信失敗' ? new NetError('network', 'つながりません')
            : check[2] === 'ok' ? 'denied' : 'ok';
        };
        const s = setup(i === 14 ? { overrideTeacher: override } : { override });
        const rows = await runRulesProbe(s.args);
        assert.equal(rows.length, LABEL_COUNT);
        const row = rows[49 + i];
        assert.equal(row.expect, recordChecks(s.teacherRepo)[i][2]);
        assert.equal(row.got, failure === '通信失敗' ? 'error' : row.expect === 'ok' ? 'denied' : 'ok');
        assert.equal(row.pass, false);
        assert.equal(rows.filter((r) => !r.pass).length, 1);
        assertLessonCleanup(s);
      });
    }
  }
});

test('runRulesProbe: メモは 2000 文字・level なし、理解度は records と marks を同じ update で書く', async () => {
  const s = setup();
  await runRulesProbe(s.args);
  const cid = s.teacherRepo.state.members[0].classId;
  const lid = s.teacherRepo.state.lessons.find((l) => l.classId === cid).id;
  const own = `records/${cid}/${lid}/s00-999`;
  const mark = `marks/s00-999/${cid}/${lid}`;
  const writes = s.studentNet().calls.filter(([m, p, v]) => m === 'update' && p === '' && v[own]);
  assert.equal(writes.length, 2);
  const memo = writes[0][2];
  assert.deepEqual(Object.keys(memo).sort(), [own, mark].sort());
  assert.deepEqual(Object.keys(memo[own]).sort(), ['learned', 'memo', 'question', 'updatedAt']);
  assert.equal(memo[own].memo.length, 2000);
  assert.equal(memo[own].updatedAt, 1000);
  assert.equal(memo[mark], null);
  assert.equal(writes[1][2][own].level, 3);
  assert.equal(writes[1][2][mark], 3);
  assert.deepEqual(Object.keys(writes[1][2]).sort(), [own, mark].sort());
  const cleanups = s.studentNet().calls.filter(([m, , v]) => m === 'update' && Object.values(v).every((x) => x === null));
  assert.deepEqual(cleanups, [
    ['update', '', { [own]: null, [mark]: null }],
    ['update', '', { [`${own}/attachments/a1`]: null }],
    ['update', '', { [`recThumbs/${cid}/${lid}/s00-999`]: null }],
    ['update', '', { [`${own}/ink/memo`]: null }],
    ['update', '', { [`inkThumbs/${cid}/${lid}/learned/s00-999`]: null }],
    ['update', '', { [`terms/s00-999/${cid}`]: null }],
    ['update', '', { [`${own}/inkCleared/memo`]: null }],
    ['update', '', { [`${own}/ink/a1`]: null }],
    ['update', '', { [`${own}/ink/${s.teacherRepo.state.materials.find((m) => m.classId === cid).materialId}`]: null }],
    ['update', '', { [`${own}/attachments/a2`]: null }],
    ['update', '', { [`${own}/inkPages/a2/p1`]: null }],
    ['update', '', { [`${own}/inkPages/${s.teacherRepo.state.materials.find((m) => m.classId === cid && m.material.type === 'pdf').materialId}/p1`]: null }],
  ], '同じ組は 1 回だけ消し、拒否された場所は足さない');
  for (const [m, p, , accepts = () => true] of recordChecks(s.teacherRepo).slice(7, 14)) {
    assert.ok(s.studentNet().calls.some(([cm, cp, v]) => cm === m && (p === null || cp === p) && accepts(v, cp)));
  }
  const missing = s.studentNet().calls.find(([m, p, v]) => matchesRecordCheck(recordChecks(s.teacherRepo)[9], m, p, v));
  assert.ok(!s.teacherRepo.state.lessons.some((l) => l.classId === cid && l.id === missing[1].split('/')[2]));
});

// 実際にデータを残す代役。先生は記録を消せず、記録のある授業も消せない。
function recordCleanupSetup({ initial = {}, failStudentCleanup = false, failTeacherCleanup = false,
  allowForbidden = false, loseRecordReply = false, allowRecords = false, allowMarks = false,
  failCleanup = () => false, loseReplyResponse = false, failReplyCleanup = false, allowStudentReply = false,
  loseAiResponse = false, failAiCleanup = false, loseRikaResponse = false, failRikaCleanup = false,
  allowOtherRika = false, failOtherRikaCleanup = false, ignoreRikaBase = false, denyClassUnitWrites = false,
  failClassUnitCleanup = () => false, denyGraduateDeletes = false } = {}) {
  const mem = createMemoryNet({ now: () => 1000, initial });
  const events = [];
  const denied = () => { throw new NetError('denied', '権限がありません'); };
  async function validateRemoved(path, value) {
    if (!path.startsWith('removed/')) return;
    const sid = path.split('/')[1];
    const next = createMemoryNet({ initial: mem.dump() });
    await next.set(path, value);
    const after = await next.get(`removed/${sid}`);
    if (after !== null && (after.uid ?? null) !== await mem.get(`students/${sid}/uid`)) denied();
  }
  const teacherNet = { ...mem,
    async get(path, options) { events.push(['先生', 'get', path, options]); return mem.get(path, options); },
    async set(path, value) {
      events.push(['先生', 'set', path, value]);
      await validateRemoved(path, value);
      if (path.startsWith('accounts/') && await mem.get(`removed/${value}/purging`) !== null) denied();
      if (path.startsWith('removed/') && await mem.get(`${path}/purging`) !== null && value?.purging !== true) denied();
      if (path.startsWith('records/')) denied();
      if (path.startsWith('rika/state/')) denied();
      if (path.startsWith('analytics/') && !validAnalyticsProbe(path, value)) denied();
      if (denyClassUnitWrites && path.startsWith('rika/classUnit/')) denied();
      if (path.startsWith('rika/classUnit/') && (typeof value !== 'string' || !/^[a-z0-9-]{1,40}$/.test(value)
        || !await mem.get(`classes/${path.split('/')[2]}`))) denied();
      if (path.startsWith('replies/') && !validReply(value)) denied();
      if (path.startsWith('aiSummaries/') && !validAiSummary(value)) denied();
      await mem.set(path, value);
      if (loseReplyResponse && /^(replies|replyMarks)\//.test(path)) throw new NetError('network');
      if (loseAiResponse && path.startsWith('aiSummaries/')) throw new NetError('network');
    },
    async update(path, patch) {
      events.push(['先生', 'update', path, patch]);
      if (Object.keys(patch).some((p) => p.startsWith('rika/classUnit/')) && failClassUnitCleanup(patch)) throw new NetError('network');
      for (const [p, v] of Object.entries(patch)) {
        await validateRemoved(p, v);
        if (denyClassUnitWrites && p.startsWith('rika/classUnit/')) denied();
        if (failRikaCleanup && /^rika\/(state|log)\//.test(p) && v === null) throw new NetError('network');
        if (failOtherRikaCleanup && p.startsWith('rika/') && p.split('/')[2] === OTHER_UID && v === null) throw new NetError('network');
        if (failAiCleanup && p.startsWith('aiSummaries/') && v === null) throw new NetError('network');
        if (failReplyCleanup && /^(replies|replyMarks)\//.test(p) && v === null) throw new NetError('network');
        if (p.startsWith('records/')) denied();
        if (p.startsWith('lessons/') && v === null
          && (failTeacherCleanup || await mem.get(p.replace('lessons/', 'records/')))) denied();
      }
      return mem.update(path, patch);
    },
    async remove(path) {
      events.push(['先生', 'remove', path]);
      if (denyClassUnitWrites && path.startsWith('rika/classUnit/')) denied();
      const parts = path.split('/');
      if (['records', 'recThumbs', 'inkThumbs', 'terms', 'marks'].includes(parts[0])) {
        if (denyGraduateDeletes) denied();
        const sid = ['terms', 'marks'].includes(parts[0]) ? parts[1] : parts.at(-1);
        if (!await mem.get(`removed/${sid}`)) denied();
      }
      return mem.remove(path);
    },
  };
  const teacherRepo = createRepo(teacherNet);
  async function canWrite(path, value) {
    const parts = path.split('/');
    const [kind] = parts;
    if (kind === 'rika') {
      if (parts[1] === 'classUnit') return false;
      if ((!allowOtherRika && parts[2] !== STUDENT_UID) || typeof await mem.get(`accounts/${STUDENT_UID}`) !== 'string') return false;
      if (parts[1] === 'state') return parts.length === 3
        && (value === null || validRikaState(value, ignoreRikaBase ? null : await mem.get(path)));
      return parts[1] === 'log' && parts.length === 4 && /^[A-Za-z0-9_-]{8,40}$/.test(parts[3])
        && typeof value === 'string' && value.length >= 2 && value.length <= 200000 && await mem.get(path) === null;
    }
    if (allowStudentReply && ['replies', 'replyMarks'].includes(kind)) return true;
    if ((kind === 'records' && allowRecords) || (kind === 'marks' && allowMarks)) return true;
    const byStudent = kind === 'marks' || kind === 'terms';
    const sid = byStudent ? parts[1] : kind === 'inkThumbs' ? parts[4] : parts[3];
    const cid = byStudent ? parts[2] : parts[1];
    const lid = byStudent ? parts[3] : parts[2];
    if (!['records', 'marks', 'recThumbs', 'inkThumbs', 'terms'].includes(kind) || sid !== await mem.get(`accounts/${STUDENT_UID}`)
      || await mem.get(`memberOf/${sid}/${cid}`) !== true) return false;
    if (['records', 'inkThumbs'].includes(kind) && !await mem.get(`lessons/${cid}/${lid}`)) return false;
    if (value === null) return true;
    if (kind === 'terms') return /^t[1-8]$/.test(parts[4]) && typeof value === 'string'
      && value.length >= 1 && value.length <= 20 && !!await mem.get(`lessons/${cid}/${lid}`);
    if (kind === 'marks') return Number.isInteger(value) && value >= 1 && value <= 4;
    if (kind === 'recThumbs') return /^a[1-6]$/.test(parts[4]) && typeof value === 'string';
    if (kind === 'inkThumbs') return ['learned', 'question'].includes(parts[3]) && typeof value === 'string' && value.length <= 20000;
    if (['inkPages', 'inkPagesCleared'].includes(parts[4])) {
      const place = parts[5];
      const page = parts[6];
      if (!/^p[1-9][0-9]{0,2}$/.test(page)) return false;
      const record = await mem.get(parts.slice(0, 4).join('/'));
      const previous = record?.inkPages?.[place]?.[page];
      const cleared = record?.inkPagesCleared?.[place]?.[page];
      const time = parts[4] === 'inkPages' ? value.updatedAt : value;
      if (previous && !(time > previous.updatedAt) || cleared !== undefined && !(time > cleared)) return false;
      const material = await mem.get(`lessons/${cid}/${lid}/materials/${place}`);
      if (parts[4] === 'inkPagesCleared') return (/^a[1-6]$/.test(place) || !!material) && Number.isFinite(value);
      const pdf = /^a[1-6]$/.test(place) ? record?.attachments?.[place] : material;
      return pdf?.type === 'pdf' && value.on === pdf.fileId && typeof value.on === 'string'
        && typeof value.fileId === 'string' && value.fileId.length > 0 && value.fileId.length <= 200
        && Number.isFinite(value.bytes) && value.bytes >= 0 && value.bytes <= 400000
        && Number.isInteger(value.strokes) && value.strokes >= 1 && value.strokes <= 2000 && Number.isFinite(value.updatedAt);
    }
    if (['ink', 'inkCleared'].includes(parts[4])) {
      const record = await mem.get(parts.slice(0, 4).join('/'));
      const previous = record?.ink?.[parts[5]];
      const cleared = record?.inkCleared?.[parts[5]];
      const time = parts[4] === 'ink' ? value.updatedAt : value;
      if (previous && !(time > previous.updatedAt) || cleared !== undefined && !(time > cleared)) return false;
    }
    if (parts[4] === 'inkCleared') return ['memo', 'learned', 'question'].includes(parts[5]) && Number.isFinite(value);
    if (parts[4] === 'ink') {
      const field = parts[5];
      const photo = /^a[1-6]$/.test(field) ? await mem.get(`records/${cid}/${lid}/${sid}/attachments/${field}`)
        : await mem.get(`lessons/${cid}/${lid}/materials/${field}`);
      const placeAllowed = ['memo', 'learned', 'question'].includes(field) ? !('on' in value)
        : photo?.type === 'image' && typeof value.on === 'string' && value.on.length > 0 && value.on.length <= 200 && value.on === photo.fileId;
      return placeAllowed && typeof value.fileId === 'string' && value.fileId.length > 0 && value.fileId.length <= 200
        && typeof value.bytes === 'number' && value.bytes >= 0 && value.bytes <= 400000
        && Number.isInteger(value.strokes) && value.strokes >= 1 && value.strokes <= 2000
        && typeof value.updatedAt === 'number';
    }
    if (parts[4] === 'attachments') {
      const existing = await mem.get(path);
      return /^a[1-6]$/.test(parts[5]) && ['image', 'pdf'].includes(value.type)
        && (!existing || existing.fileId === value.fileId);
    }
    return typeof value.memo === 'string' && value.memo.length <= 2000
      && (!('level' in value) || Number.isInteger(value.level) && value.level >= 1 && value.level <= 4)
      && Object.keys(value).every((k) => ['memo', 'learned', 'question', 'level', 'updatedAt'].includes(k));
  }
  const studentNet = { ...mem,
    async getPublic(path) {
      events.push(['生徒', 'getPublic', path]);
      if (path.startsWith('rika/')) denied();
      return mem.getPublic(path);
    },
    async get(path) {
      const parts = path.split('/');
      if (parts[0] === 'removed' || parts[0] === 'analytics') denied();
      if (parts[0] === 'records' && !await mem.get(`accounts/${STUDENT_UID}`)) denied();
      if (parts[0] === 'rika') {
        if (parts[1] === 'classUnit') {
          const sid = await mem.get(`accounts/${STUDENT_UID}`);
          if (parts.length !== 3 || await mem.get(`memberOf/${sid}/${parts[2]}`) !== true) denied();
        } else if (parts.length < 3 || parts[2] !== STUDENT_UID || !await mem.get(`accounts/${STUDENT_UID}`)) denied();
      }
      if (parts[0] === 'aiSummaries') denied();
      if (parts[0] === 'records' && (parts.length !== 4 || parts[3] !== 's00-999')) denied();
      if (parts[0] === 'replies' && (parts.length !== 4 || parts[3] !== 's00-999')) denied();
      if (parts[0] === 'replyMarks' && parts[1] !== 's00-999') denied();
      if (parts[0] === 'recThumbs' && parts[3] !== 's00-999') denied();
      if (parts[0] === 'inkThumbs' && (parts.length !== 5 || parts[4] !== 's00-999')) denied();
      if (parts[0] === 'terms' && parts[1] !== 's00-999') denied();
      return mem.get(path);
    },
    async set(path, value) {
      events.push(['生徒', 'set', path, value]);
      if (!(allowForbidden && /^(records|marks)\//.test(path)) && !await canWrite(path, value)) denied();
      await mem.set(path, value);
      if (loseRikaResponse && path.startsWith('rika/')) throw new NetError('network');
      if (loseRecordReply && !path.startsWith('rika/') && value !== null) throw new NetError('network', 'つながりません');
    },
    async remove(path) {
      events.push(['生徒', 'remove', path]);
      if (path.startsWith('rika/') && !await canWrite(path, null)) denied();
      return mem.remove(path);
    },
    async update(path, patch) {
      events.push(['生徒', 'update', path, patch]);
      if (Object.values(patch).every((v) => v === null) && (failStudentCleanup || failCleanup(patch))) denied();
      for (const [p, v] of Object.entries(patch)) if (!await canWrite(p, v)) denied();
      await mem.update(path, patch);
      if (loseRecordReply && Object.values(patch).some((v) => v !== null)) throw new NetError('network', 'つながりません');
    },
  };
  const args = {
    teacherRepo, teacherNet, random: seqRandom(), now: () => 1000, teacherUid: TEACHER_UID,
    issuer: { async issueOne(sid, { generation }) {
      events.push(['発行']);
      await teacherRepo.linkAccount(sid, { uid: STUDENT_UID, generation, password: PASSWORD });
      return { generation, password: PASSWORD, uid: STUDENT_UID };
    } },
    makeStudent: async () => { events.push(['ログイン']); return { uid: STUDENT_UID, net: studentNet }; },
  };
  return { args, mem, events };
}

test('runRulesProbe: 返事の応答が失われても、禁止の生徒の書きこみが通っても、先生として両方を片付ける', async () => {
  for (const options of [{}, { loseReplyResponse: true }, { allowStudentReply: true }, { allowStudentReply: true, loseRecordReply: true }]) {
    const s = recordCleanupSetup(options);
    const rows = await runRulesProbe(s.args);
    assert.equal(rows.length, LABEL_COUNT);
    assert.equal(rows.some((r) => r.label === '片付け'), false);
    assert.equal(rows[91].got, options.loseReplyResponse ? 'error' : 'ok');
    assert.equal(rows[92].got, options.loseReplyResponse ? 'error' : 'ok');
    assert.equal(rows[96].got, options.loseReplyResponse ? 'error' : 'ok');
    if (options.allowStudentReply) {
      for (const i of [72, 74]) {
        assert.equal(rows[26 + i].got, options.loseRecordReply ? 'error' : 'ok');
        assert.equal(rows[26 + i].pass, false);
      }
    }
    for (const path of ['replies', 'replyMarks', 'classes', 'lessons']) assert.equal(await s.mem.get(path), null, path);
    const writes = s.events.filter(([who, method, path]) => who === '先生' && method === 'set' && path.startsWith('replies/'));
    const cid = writes[0][2].split('/')[1];
    assert.ok(s.events.some(([who, m, , patch]) => who === '先生' && m === 'update'
      && patch[`replies/${cid}`] === null && patch[`replyMarks/s00-999/${cid}`] === null));
  }
});

test('runRulesProbe: 返事の片付けに失敗したら不合格とし、次の実行で前回分を消す', async () => {
  const first = recordCleanupSetup({ failReplyCleanup: true });
  const rows = await runRulesProbe(first.args);
  assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  assert.ok(await first.mem.get('replies'));
  assert.ok(await first.mem.get('replyMarks'));
  const initial = first.mem.dump();
  initial.classes.real = { year: 2026, name: '残すクラス' };
  initial.replies.real = { lesson: { 's00-001': { text: '残す返事', updatedAt: 10 } } };
  initial.replyMarks['s00-001'] = { real: { lesson: 10 } };
  const second = recordCleanupSetup({ initial });
  const retried = await runRulesProbe(second.args);
  assert.equal(retried.length, LABEL_COUNT);
  assert.ok(retried.slice(91, 103).every((r) => r.pass));
  assert.deepEqual(await second.mem.get('replies'), { real: initial.replies.real });
  assert.deepEqual(await second.mem.get('replyMarks'), { 's00-001': initial.replyMarks['s00-001'] });
});

test('runRulesProbe: 生徒の記録と印を先に消し、そのあと先生が授業を消す。続けて 2 回でも残らない', async () => {
  const s = recordCleanupSetup();
  const first = await runRulesProbe(s.args);
  const second = await runRulesProbe(s.args);
  assert.equal(first.length, LABEL_COUNT);
  assert.deepEqual(second, first);
  assert.ok(first.slice(49, 64).every((r) => r.pass));
  assert.ok(first.slice(64, 75).every((r) => r.pass));
  assert.ok(first.slice(75, 85).every((r) => r.pass));
  assert.ok(first.slice(111, 115).every((r) => r.pass));
  for (const path of ['records', 'marks', 'replies', 'replyMarks', 'recThumbs', 'inkThumbs', 'lessons', 'classes', 'accounts']) assert.equal(await s.mem.get(path), null, path);
  const removeRecords = s.events.findIndex(([who, m, , v]) => who === '生徒' && m === 'update'
    && Object.keys(v).some((p) => p.startsWith('records/')) && Object.values(v).every((x) => x === null));
  const removeLessons = s.events.findIndex(([who, m, , v]) => who === '先生' && m === 'update'
    && Object.entries(v).some(([p, x]) => p.startsWith('lessons/') && x === null));
  assert.ok(removeRecords >= 0 && removeRecords < removeLessons);
  assert.ok(Object.keys(s.events[removeRecords][3]).some((p) => p.startsWith('marks/')));
});

test('runRulesProbe: 手書きと画像は応答が失われても片付け、前回の残りも消す', async () => {
  const index = { fileId: 'probe-ink', bytes: 42, strokes: 1, updatedAt: 1 };
  for (const loseRecordReply of [false, true]) {
    const initial = {
      classes: { old: { year: 0 } }, lessons: { old: { lesson: { createdAt: 1 } } },
      members: { old: { 's00-999': 1 } }, memberOf: { 's00-999': { old: true } },
      records: { old: { lesson: { 's00-999': { ink: { memo: index }, inkCleared: { question: 2 } } } } },
      inkThumbs: { old: { lesson: { learned: { 's00-999': 'data:image/png;base64,AQID' },
        question: { 's00-999': 'data:image/png;base64,AQID' } } } },
    };
    const s = recordCleanupSetup({ initial, loseRecordReply });
    const rows = await runRulesProbe(s.args);
    assert.equal(rows.length, LABEL_COUNT);
    assert.equal(rows[75].got, loseRecordReply ? 'error' : 'ok');
    assert.equal(rows[80].got, loseRecordReply ? 'error' : 'ok');
    assert.ok(!rows.some((r) => r.label === '片付け'));
    for (const path of ['records', 'recThumbs', 'inkThumbs', 'classes', 'lessons', 'memberOf']) assert.equal(await s.mem.get(path), null, path);
  }
});

test('runRulesProbe: 先生の記録一覧と印の読み取りは、生徒が書いたあと・消す前に 1 回ずつ行う', async () => {
  const s = recordCleanupSetup();
  const rows = await runRulesProbe(s.args);
  assert.ok(rows.slice(109, 111).every((r) => r.pass));
  const write = s.events.findIndex(([who, m, , v]) => who === '生徒' && m === 'update'
    && Object.entries(v).some(([p, x]) => p.startsWith('records/') && x?.level === 3));
  const own = Object.keys(s.events[write][3]).find((p) => p.startsWith('records/'));
  const readPaths = [own.split('/').slice(0, 3).join('/'), 'marks/s00-999'];
  const cleanup = s.events.findIndex(([who, m, , v]) => who === '生徒' && m === 'update'
    && Object.values(v).every((x) => x === null));
  for (const path of readPaths) {
    const reads = s.events.map(([who, m, p], i) => who === '先生' && m === 'get' && p === path ? i : -1).filter((i) => i >= 0);
    assert.equal(reads.length, 1);
    assert.ok(write < reads[0] && reads[0] < cleanup);
  }
});

test('runRulesProbe: inkThumbs は先生が保存後に読み、生徒が授業と所属を消す前に片付ける', async () => {
  const s = recordCleanupSetup();
  const rows = await runRulesProbe(s.args);
  assert.ok(rows[84].pass);
  const write = s.events.findIndex(([who, m, p]) => who === '生徒' && m === 'set' && /^inkThumbs\/.+\/learned\/s00-999$/.test(p));
  const path = s.events[write][2];
  const reads = s.events.map(([who, m, p], i) => who === '先生' && m === 'get'
    && p === path.split('/').slice(0, 4).join('/') ? i : -1).filter((i) => i >= 0);
  assert.equal(reads.length, 1);
  const remove = s.events.findIndex(([who, m, , v]) => who === '生徒' && m === 'update' && v[path] === null);
  const removeLessons = s.events.findIndex(([who, m, , v]) => who === '先生' && m === 'update'
    && Object.entries(v).some(([p, x]) => p.startsWith('lessons/') && x === null));
  const removeMembers = s.events.findIndex(([who, m, , v]) => who === '先生' && m === 'update' && v['memberOf/s00-999'] === null);
  assert.ok(write < reads[0] && reads[0] < remove && remove < removeLessons && remove < removeMembers);
  assert.ok(!s.events.some(([who, m, , v]) => who === '先生' && m === 'update'
    && Object.keys(v).some((p) => p.startsWith('inkThumbs/'))));
  assert.equal(await s.mem.get('inkThumbs'), null);
});

test('runRulesProbe: inkThumbs の削除が失敗したら不合格とし、次の実行で前回分も片付ける', async () => {
  let fail = true;
  const s = recordCleanupSetup({ denyGraduateDeletes: true, failCleanup: (patch) => fail && Object.keys(patch).some((p) => p.startsWith('inkThumbs/')) });
  const first = await runRulesProbe(s.args);
  assert.equal(first.length, LABEL_COUNT + 1);
  assert.deepEqual(first.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
  for (const path of ['inkThumbs', 'classes', 'lessons', 'memberOf']) assert.notEqual(await s.mem.get(path), null, path);
  assert.equal(await s.mem.get('accounts'), null);
  assert.deepEqual(await runRulesProbe(s.args), [
    { label: '準備', expect: 'ok', got: 'error', pass: false },
    { label: '片付け', expect: 'ok', got: 'error', pass: false },
  ]);
  fail = false;
  const last = await runRulesProbe(s.args);
  assert.equal(last.length, LABEL_COUNT);
  assert.ok(!last.some((r) => r.label === '片付け'));
  for (const path of ['inkThumbs', 'classes', 'lessons', 'memberOf', 'accounts']) assert.equal(await s.mem.get(path), null, path);
});

function oldRecordData(member = true) {
  return {
    classes: { oldClass: { year: 0, name: '確認用' } },
    lessons: { oldClass: { oldLesson: { title: '確認用' }, oldLesson2: { title: '確認用' } } },
    records: { oldClass: { oldLesson: { 's00-999': { memo: '前回の残り', updatedAt: 1 } } } },
    marks: { 's00-999': { oldClass: { oldLesson: 3, goneLesson: 2 } } },
    recThumbs: { oldClass: { oldLesson: { 's00-999': { a1: '確認用の画像' } } } },
    inkThumbs: { oldClass: { oldLesson: { learned: { 's00-999': '確認用の手書き画像' } },
      oldLesson2: { question: { 's00-999': '確認用の手書き画像' } } } },
    terms: { 's00-999': { oldClass: { oldLesson: { t1: '光' }, goneLesson: { t1: '鏡' } } } },
    memberOf: member ? { 's00-999': { oldClass: true } } : null,
  };
}

test('runRulesProbe: 前回の記録はログイン後に生徒として消し、授業は先生の shallow 読みで探す', async () => {
  const s = recordCleanupSetup({ initial: oldRecordData() });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  assert.equal(await s.mem.get('records'), null);
  assert.equal(await s.mem.get('marks'), null);
  assert.equal(await s.mem.get('recThumbs'), null);
  assert.equal(await s.mem.get('inkThumbs'), null);
  assert.equal(await s.mem.get('terms'), null);
  const read = s.events.findIndex(([who, m, p]) => who === '先生' && m === 'get' && p === 'lessons/oldClass');
  assert.deepEqual(s.events[read][3], { shallow: true });
  const remove = s.events.findIndex(([who, m, , v]) => who === '生徒' && m === 'update'
    && v['records/oldClass/oldLesson/s00-999'] === null);
  assert.ok(read < remove && s.events.findIndex(([who]) => who === 'ログイン') < remove);
  assert.deepEqual(s.events[remove][3], {
    'records/oldClass/oldLesson/s00-999': null,
    'records/oldClass/oldLesson2/s00-999': null,
    'recThumbs/oldClass/oldLesson/s00-999': null,
    'recThumbs/oldClass/oldLesson2/s00-999': null,
    'inkThumbs/oldClass/oldLesson/learned/s00-999': null,
    'inkThumbs/oldClass/oldLesson/question/s00-999': null,
    'inkThumbs/oldClass/oldLesson2/learned/s00-999': null,
    'inkThumbs/oldClass/oldLesson2/question/s00-999': null,
    'marks/s00-999/oldClass': null,
    'terms/s00-999/oldClass': null,
  });
  const teacherRemove = s.events.findIndex(([who, m, , v]) => who === '先生' && m === 'update' && v['lessons/oldClass/oldLesson'] === null);
  const create = s.events.findIndex(([who, m, p]) => who === '先生' && m === 'set' && p.startsWith('classes/'));
  assert.ok(remove < teacherRemove && teacherRemove < create);
});

test('runRulesProbe: 前回の授業の一覧が空やオブジェクト以外でも続ける', async (t) => {
  for (const value of [null, {}, [], '不正な一覧', 7, false]) {
    await t.test(JSON.stringify(value), async () => {
      const s = setup({ classes: [{ id: 'oldClass', year: 0 }],
        teacherData: { 'lessons/oldClass': value, 'memberOf/s00-999': { oldClass: true } } });
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT);
      assert.ok(rows.every((r) => r.pass));
      assert.ok(!s.studentNet().calls.some(([m, , v]) => m === 'update'
        && Object.keys(v).some((p) => p.startsWith('records/oldClass/'))));
    });
  }
});

test('runRulesProbe: 生徒の削除失敗・所属のない前回の記録・先生の削除失敗を結果に出す', async (t) => {
  for (const options of [
    { failStudentCleanup: true }, { failTeacherCleanup: true },
    { initial: oldRecordData(), failStudentCleanup: true }, { initial: oldRecordData(false) },
  ]) {
    await t.test(JSON.stringify(options), async () => {
      const s = recordCleanupSetup(options);
      const rows = await runRulesProbe(s.args);
      assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
      if (options.initial) {
        assert.ok(rows.some((r) => r.label === '準備' && !r.pass));
        assert.equal(Object.keys(await s.mem.get('classes')).length, 1, '失敗後に今回のクラスを作らない');
      }
      assert.equal(await s.mem.get('accounts'), null, 'アカウントの片付けも続ける');
    });
  }
});

test('runRulesProbe: 禁止の書きこみが通った場所も生徒として消し、消せない場合は失敗を出す', async () => {
  const s = recordCleanupSetup({ allowForbidden: true });
  const rows = await runRulesProbe(s.args);
  for (const r of rows.slice(56, 63)) assert.equal(r.pass, false);
  assert.equal(rows.at(-1).label, '片付け');
  const writes = s.events.filter(([who, m, p]) => who === '生徒' && m === 'set' && /^(records|marks)\//.test(p));
  for (const [, , path] of writes) {
    assert.ok(s.events.some(([who, m, , v]) => who === '生徒' && m === 'update' && v[path] === null), path);
  }
  const own = s.events.find(([who, m, , v]) => who === '生徒' && m === 'update'
    && Object.values(v).some((x) => x && x.level === 3))[3];
  const ownPath = Object.keys(own).find((p) => p.startsWith('records/'));
  assert.equal(await s.mem.get(ownPath), null, 'ほかの場所の削除に失敗しても、自分の記録は消す');
});

test('runRulesProbe: 記録を送った応答が失われても、記録と印を片付ける', async () => {
  const s = recordCleanupSetup({ loseRecordReply: true });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows[49].got, 'error');
  assert.equal(rows[51].got, 'error');
  assert.equal(rows.length, LABEL_COUNT);
  assert.equal(await s.mem.get('records'), null);
  assert.equal(await s.mem.get('marks'), null);
});

test('runRulesProbe: records または marks だけがゆるくても、書こうとした場所だけを消し、先生が授業を消せる', async (t) => {
  for (const kind of ['records', 'marks']) {
    for (const loseRecordReply of [false, true]) {
      await t.test(`${kind} だけ許可・応答の喪失 ${loseRecordReply}`, async () => {
        const s = recordCleanupSetup({ allowRecords: kind === 'records', allowMarks: kind === 'marks', loseRecordReply });
        const rows = await runRulesProbe(s.args);
        assert.equal(rows.length, LABEL_COUNT);
        assert.deepEqual(rows.find((r) => r.label === `ほかの生徒（s00-998）の ${kind} を書く`), {
          label: `ほかの生徒（s00-998）の ${kind} を書く`, expect: 'denied',
          got: loseRecordReply ? 'error' : 'ok', pass: false,
        });
        const write = s.events.find(([who, m, p]) => who === '生徒' && m === 'set'
          && p.startsWith(`${kind}/`) && p.split('/').includes('s00-998'));
        assert.ok(write);
        const path = write[2];
        const cleanups = s.events.filter(([who, m, , v]) => who === '生徒' && m === 'update' && v[path] === null);
        assert.deepEqual(cleanups.map((e) => e[3]), [{ [path]: null }]);
        assert.equal(await s.mem.get(path), null);
        for (const p of ['records', 'marks', 'lessons', 'classes', 'accounts']) assert.equal(await s.mem.get(p), null, p);
        assert.ok(!rows.some((r) => r.label === '片付け'));
      });
    }
  }
});

test('runRulesProbe: ほかの生徒の records と marks は別々に片付け、一方が拒否されても他方を消す', async (t) => {
  for (const failedKind of ['records', 'marks']) {
    await t.test(`${failedKind} の削除を拒否`, async () => {
      const s = recordCleanupSetup({ allowRecords: true, allowMarks: true,
        failCleanup: (patch) => Object.keys(patch).some((p) => p.startsWith(`${failedKind}/`) && p.split('/').includes('s00-998')),
      });
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT + 1);
      assert.deepEqual(rows.at(-1), { label: '片付け', expect: 'ok', got: 'error', pass: false });
      const writes = s.events.filter(([who, m, p]) => who === '生徒' && m === 'set' && /^(records|marks)\//.test(p));
      for (const [, , path] of writes) {
        const failed = path.startsWith(`${failedKind}/`) && path.split('/').includes('s00-998');
        if (failed) assert.notEqual(await s.mem.get(path), null, path);
        else assert.equal(await s.mem.get(path), null, path);
      }
      for (const kind of ['records', 'marks']) {
        const row = rows.find((r) => r.label === `ほかの生徒（s00-998）の ${kind} を書く`);
        assert.equal(row.got, 'ok');
        assert.equal(row.pass, false);
      }
      assert.equal(await s.mem.get('accounts'), null, '先生の片付けも続ける');
    });
  }
});

test('runRulesProbe: 記録・印・添付・手書き画像・用語の書きこみがすべて拒否されたら、生徒の片付けは通信しない', async () => {
  const s = setup({ override: (m, p) => m === 'update' || m === 'set' && /^(records|recThumbs|inkThumbs|terms)\//.test(p) ? 'denied' : undefined });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  assert.equal(rows[49].got, 'denied');
  assert.equal(rows[51].got, 'denied');
  assert.equal(rows[75].got, 'denied');
  assert.equal(rows[80].got, 'denied');
  assert.ok(!s.studentNet().calls.some(([m, , v]) => m === 'update' && Object.values(v).every((x) => x === null)));
  assert.ok(!rows.some((r) => r.label === '片付け'));
});

test('runRulesProbe: 準備（students・発行・クラス 2 つ・名簿）と、確認用の生徒のログイン', async () => {
  const s = setup();
  await runRulesProbe(s.args);
  // 台帳に無かったので、students/s00-999 を置く
  assert.ok(s.teacherNet.calls.some(([m, p, v]) =>
    (m === 'set' && p === 'students/s00-999/createdAt' && v === 1000)
    || (m === 'update' && p === '' && v && v['students/s00-999/createdAt'] === 1000)));
  // gen が無いので 1 回目、古い uid は null
  assert.deepEqual(s.issuer.calls, [{ studentId: 's00-999', generation: 1, oldUid: null }]);
  // 確認用のクラスを 2 つ（名前「（規則の確認用）」、年度 0）。ID はちがう
  assert.equal(s.teacherRepo.state.classes.length, 2);
  for (const c of s.teacherRepo.state.classes) {
    assert.equal(c.name, '（規則の確認用）');
    assert.equal(c.year, 0);
    assert.match(c.id, /^[A-Za-z0-9]{12}$/);
  }
  const [a, b] = s.teacherRepo.state.classes;
  assert.notEqual(a.id, b.id);
  // 片方だけに s00-999 を出席番号 1 で入れる
  assert.equal(s.teacherRepo.state.members.length, 1);
  assert.deepEqual(s.teacherRepo.state.members[0].set, { 's00-999': 1 });
  assert.ok([a.id, b.id].includes(s.teacherRepo.state.members[0].classId));
  // 発行のパスワードで、回数に合ったメールアドレスでログインする
  assert.deepEqual(s.signIns, [{ email: 's00-999.g1@jugyolog.invalid', password: PASSWORD }]);
});

test('runRulesProbe: 前の回数と古い uid があれば、回数を 1 つ進め、古い uid を渡す', async () => {
  const s = setup({ generation: 3, students: [{ id: 's00-999', uid: 'old-uid', createdAt: 5 }] });
  await runRulesProbe(s.args);
  assert.deepEqual(s.issuer.calls, [{ studentId: 's00-999', generation: 4, oldUid: 'old-uid' }]);
  assert.equal(s.signIns[0].email, 's00-999.g4@jugyolog.invalid');
  // 台帳にもうあるので、students/s00-999 を置き直さない
  assert.ok(!s.teacherNet.calls.some(([, p, v]) => p === 'students/s00-999/createdAt'
    || (v && typeof v === 'object' && 'students/s00-999/createdAt' in v)));
});

test('runRulesProbe: クラスごとに授業を 1 つ、写真と PDF の資料、年度 0 の単元を準備する', async () => {
  const s = setup();
  await runRulesProbe(s.args);
  const { units, lessons, materials, classes } = s.teacherRepo.state;
  assert.equal(units.length, 1);
  assert.equal(units[0].year, 0);
  assert.equal(units[0].order, 0);
  assert.ok(units[0].name.length > 0);
  assert.match(units[0].id, /^[A-Za-z0-9]{12}$/);
  assert.equal(lessons.length, 2);
  assert.equal(materials.length, 4);
  for (const c of classes) {
    const l = lessons.find((x) => x.classId === c.id);
    assert.ok(l);
    assert.match(l.id, /^[A-Za-z0-9]{12}$/);
    assert.match(l.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(l.title.length > 0);
    assert.equal(l.unitId, units[0].id);
    assert.equal(l.createdAt, 1000);
    const m = materials.find((x) => x.classId === c.id && x.lessonId === l.id);
    assert.ok(m);
    assert.match(m.materialId, /^[A-Za-z0-9]{12}$/);
    assert.equal(m.material.fileId, 'probe');
    assert.equal(m.material.type, 'image');
    assert.ok(['board', 'handout'].includes(m.material.kind));
    assert.ok(m.material.name.length > 0);
    assert.ok(m.material.bytes > 0);
    assert.equal(m.order, 0);
    assert.equal(m.now, 1000);
    assert.match(m.thumb, /^data:image\/[^;]+;base64,[A-Za-z0-9+/]+=*$/);
    assert.ok(m.thumb.length < 200);
    const pdf = materials.find((x) => x.classId === c.id && x.lessonId === l.id && x.material.type === 'pdf');
    assert.ok(pdf);
    assert.notEqual(pdf.materialId, m.materialId);
    assert.match(pdf.materialId, /^[A-Za-z0-9]{12}$/);
    assert.equal(pdf.material.fileId, 'probe-pdf');
    assert.equal(pdf.material.kind, 'handout');
    assert.equal(pdf.thumb, null);
  }
});

test('runRulesProbe: 追加した 10 行は、期待と逆の答えならその行だけ pass: false', async (t) => {
  for (let i = 0; i < 10; i++) {
    await t.test(`追加した行 ${i + 1}`, async () => {
      const s = setup({ override: (m, p, repo) => {
        const [method, path, expect] = lessonChecks(repo)[i];
        return m === method && p === path ? (expect === 'ok' ? 'denied' : 'ok') : undefined;
      } });
      const rows = await runRulesProbe(s.args);
      const expect = lessonChecks(s.teacherRepo)[i][2];
      assert.equal(rows.length, LABEL_COUNT);
      assert.equal(rows[39 + i].expect, expect);
      assert.equal(rows[39 + i].got, expect === 'ok' ? 'denied' : 'ok');
      assert.equal(rows[39 + i].pass, false);
      assert.equal(rows.filter((r) => !r.pass).length, 1);
      assertLessonCleanup(s);
    });
  }
});

test('runRulesProbe: 追加した 10 行の通信失敗を denied と数えず、残りの確認と片付けを続ける', async (t) => {
  for (let i = 0; i < 10; i++) {
    await t.test(`追加した行 ${i + 1}`, async () => {
      const s = setup({ override: (m, p, repo) => {
        const [method, path] = lessonChecks(repo)[i];
        return m === method && p === path ? new NetError('network', 'つながりません') : undefined;
      } });
      const rows = await runRulesProbe(s.args);
      assert.equal(rows.length, LABEL_COUNT);
      assert.equal(rows[39 + i].got, 'error');
      assert.equal(rows[39 + i].pass, false);
      assert.equal(rows.filter((r) => !r.pass).length, 1);
      assertLessonCleanup(s);
    });
  }
});

test('runRulesProbe: 確認用の生徒としてする読み書き（表の順・場所）', async () => {
  const s = setup();
  await runRulesProbe(s.args);
  const [inId, outId] = (() => {
    const m = s.teacherRepo.state.members[0].classId;
    const other = s.teacherRepo.state.classes.map((c) => c.id).find((id) => id !== m);
    return [m, other];
  })();
  const calls = s.studentNet().calls.filter(([m, , v]) =>
    !(m === 'update' && Object.values(v).every((x) => x === null))).map((c) => c.slice(0, 2));
  const recordCalls = recordChecks(s.teacherRepo).slice(0, 14).map((check) => {
    const call = s.studentNet().calls.find(([m, p, v]) => matchesRecordCheck(check, m, p, v));
    assert.ok(call, '記録の確認が指定の場所・値で呼ばれていない');
    return call.slice(0, 2);
  });
  assert.deepEqual(calls, [
    ['get', `aiSummaries/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}`],
    ['set', `aiSummaries/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}`],
    ...rikaChecks().filter(([who]) => who === 'student').map(([, m, p]) => [m, p]),
    ['getPublic', 'gen/s00-999'],
    ['getPublic', 'gen'],
    ['get', `accounts/${STUDENT_UID}`],
    ['get', 'accounts'],
    ['get', `teacherList/${TEACHER_UID}`],
    ['get', 'students'],
    ['get', 'initialPw/s00-999'],
    ['get', `classes/${inId}`],
    ['get', `classes/${outId}`],
    ['get', 'classes'],
    ['get', `members/${inId}/s00-999`],
    ['get', `members/${inId}`],
    ['get', 'memberOf/s00-999'],
    ...lessonChecks(s.teacherRepo).map(([m, p]) => [m, p]),
    ...recordCalls,
    ...attachmentChecks(s.teacherRepo).slice(0, 7).map(([m, p]) => [m, p]),
    ...attachmentChecks(s.teacherRepo).slice(8).map(([m, p]) => [m, p]),
    ...inkChecks(s.teacherRepo).slice(0, 9).map(([m, p]) => [m, p]),
    ...termChecks(s.teacherRepo).map((check) => {
      const call = s.studentNet().calls.find(([m, p, v]) => matchesRecordCheck(check, m, p, v));
      assert.ok(call);
      return call.slice(0, 2);
    }),
    ...replyChecks(s.teacherRepo).filter(([who]) => who === 'student').map(([, m, p]) => [m, p]),
    ['set', `classes/${inId}/name`],
    ['set', `memberOf/s00-999/${outId}`],
    ['set', `accounts/${STUDENT_UID}`],
    ['set', 'gen/s00-999'],
    ['set', 'initialPw/s00-999'],
    ['remove', 'initialPw/s00-999'],
    ['set', `records/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}/s00-999/ink/memo`],
    ['set', `records/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}/s00-999/inkCleared/memo`],
    ['set', `records/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}/s00-999/inkCleared/memo`],
    ['set', `records/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}/s00-999/inkCleared/other`],
    ...pictureChecks(s.teacherRepo).map((check) => {
      const call = s.studentNet().calls.find(([m, p, v]) => matchesRecordCheck(check, m, p, v));
      assert.ok(call);
      return call.slice(0, 2);
    }),
    ['set', `records/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}/s00-999/attachments/a2`],
    ...pageChecks(s.teacherRepo).map(([m, p]) => [m, p]),
    ...classUnitChecks(s.teacherRepo).filter(([who]) => who === 'student').map(([, m, p]) => [m, p]),
    ['get', `analytics/ai/class/${inId}/probe`],
    ['set', `analytics/ai/class/${inId}/probe`],
    ['get', 'analytics/map'],
    ['get', 'removed/s00-999'], ['set', 'removed/s00-999'],
    ['get', `records/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}/s00-999`],
    ['get', `rika/state/${STUDENT_UID}`],
    ['get', `records/${inId}/${s.teacherRepo.state.lessons.find((l) => l.classId === inId).id}/s00-999`],
  ]);
  const sets = s.studentNet().calls.filter(([m, p]) => m === 'set' && !/^(lessons|thumbs|units|records|marks|recThumbs|inkThumbs|terms|replies|replyMarks|aiSummaries|rika)\//.test(p));
  assert.equal(sets[1][2], true);                       // memberOf に true
  assert.equal(typeof sets[2][2], 'string');            // accounts を別の ID に
  assert.notEqual(sets[2][2], 's00-999');
  assert.equal(typeof sets[3][2], 'number');            // gen は数
  assert.equal(typeof sets[4][2], 'string');            // initialPw に文字
  assert.notEqual(sets[4][2], PASSWORD);
});

test('runRulesProbe: denied のはずの読みが通ると、その行だけ pass: false（got: ok）', async () => {
  const s = setup({ override: (m, p) => (m === 'get' && p === 'students' ? 'ok' : undefined) });
  const rows = await runRulesProbe(s.args);
  const bad = rows.filter((r) => !r.pass);
  assert.equal(bad.length, 1);
  assert.equal(bad[0].expect, 'denied');
  assert.equal(bad[0].got, 'ok');
  assert.equal(rows.indexOf(bad[0]), 31); // students を読む行
});

test('runRulesProbe: NetError(network) は got: error・pass: false（denied と数えない）', async () => {
  const s = setup({ override: (m, p) => (m === 'get' && p === 'classes' ? new NetError('network', 'つながりません') : undefined) });
  const rows = await runRulesProbe(s.args);
  const r = rows[35]; // classes 全体を読む（期待 denied）
  assert.equal(r.expect, 'denied');
  assert.equal(r.got, 'error');
  assert.equal(r.pass, false);
  assert.equal(rows.filter((x) => !x.pass).length, 1);
});

test('runRulesProbe: NetError ではない例外も got: error。ok のはずの行でも pass: false', async () => {
  const s = setup({ override: (m, p) => (m === 'getPublic' && p === 'gen/s00-999' ? new TypeError('こわれた') : undefined) });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows[26].expect, 'ok');
  assert.equal(rows[26].got, 'error');
  assert.equal(rows[26].pass, false);
  assert.ok(cleanupPatch(s.teacherNet));
});

test('runRulesProbe: 片付けで、クラス 2 つ・members・memberOf・accounts・initialPw を消し、gen を戻す', async () => {
  const s = setup();
  const rows = await runRulesProbe(s.args);
  const patch = cleanupPatch(s.teacherNet);
  assert.ok(patch, '片付けが呼ばれていない');
  const [a, b] = s.teacherRepo.state.classes.map((c) => c.id);
  for (const p of [`classes/${a}`, `classes/${b}`, `members/${a}`, `members/${b}`, 'memberOf/s00-999',
    `accounts/${STUDENT_UID}`, 'initialPw/s00-999']) {
    assert.equal(patch[p], null, p);
  }
  // gen/s00-999 は、書きかえの確かめの前の値（発行した回数）に戻す
  assert.equal(patch['gen/s00-999'], 1);
  // students/s00-999 は残す
  assert.ok(!Object.keys(patch).some((k) => k.startsWith('students')));
  // 片付けが済めば「片付け」の行は出さない
  assert.ok(!rows.some((r) => r.label === '片付け'));
  assertLessonCleanup(s);
});

test('runRulesProbe: 途中で例外が出ても（ログインの失敗）、片付けが呼ばれ、「準備」の行を返す', async () => {
  const s = setup({ makeStudentFails: true });
  const rows = await runRulesProbe(s.args);
  assert.deepEqual(rows, [{ label: '準備', expect: 'ok', got: 'error', pass: false }]);
  const patch = cleanupPatch(s.teacherNet);
  assert.ok(patch, '片付けが呼ばれていない');
  assert.equal(s.teacherRepo.state.classes.length, 0, 'ログインしてからクラスを作る');
  assert.equal(patch['initialPw/s00-999'], null);
  // ログインできなくても、台帳の uid から accounts の対応を消す
  assert.equal(patch[`accounts/${STUDENT_UID}`], null);
  assertLessonCleanup(s);
});

test('runRulesProbe: 単元・授業・資料の準備の応答が失われても、作ろうとしたデータを片付ける', async (t) => {
  for (const method of ['createUnit', 'createLessons', 'addMaterial']) {
    await t.test(method, async () => {
      const s = setup({ failPrepare: (m) => m === method });
      const rows = await runRulesProbe(s.args);
      assert.deepEqual(rows, [{ label: '準備', expect: 'ok', got: 'error', pass: false }]);
      assert.equal(s.signIns.length, 1);
      assertLessonCleanup(s);
      assert.equal(cleanupPatch(s.teacherNet)[`accounts/${STUDENT_UID}`], null);
    });
  }
});

test('runRulesProbe: 片付けに失敗したら、結果の最後に「片付け」の行を出す', async () => {
  const s = setup({ updateFails: true });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT + 1);
  const last = rows[rows.length - 1];
  assert.equal(last.label, '片付け');
  assert.equal(last.expect, 'ok');
  assert.equal(last.got, 'error');
  assert.equal(last.pass, false);
});

test('runRulesProbe: 結果に、パスワードとトークンが入っていない', async () => {
  const s = setup({ updateFails: true, override: (m, p) => (m === 'get' && p === 'students' ? 'ok' : undefined) });
  const rows = await runRulesProbe(s.args);
  const text = JSON.stringify(rows);
  assert.ok(!text.includes(PASSWORD));
  assert.ok(!text.includes(TOKEN));
  for (const r of rows) {
    assert.equal(typeof r.label, 'string');
    assert.ok(r.label.length > 0);
    assert.deepEqual(Object.keys(r).sort(), ['expect', 'got', 'label', 'pass']);
  }
});

test('runRulesProbe: 発行が反映されたあとに応答だけ失われても、accounts と initialPw を片付ける', async () => {
  const s = setup({ throwAfterLink: true, students: [{ id: 's00-999', uid: 'old-uid', createdAt: 5 }] });
  const rows = await runRulesProbe(s.args);
  assert.deepEqual(rows, [{ label: '準備', expect: 'ok', got: 'error', pass: false }]);
  const patch = cleanupPatch(s.teacherNet);
  assert.ok(patch, '片付けが呼ばれていない');
  assert.equal(patch[`accounts/${STUDENT_UID}`], null); // 台帳の uid（今回作られたもの）
  assert.equal(patch['initialPw/s00-999'], null);
  assert.equal(s.signIns.length, 0);
});

test('runRulesProbe: uid の読み直しに失敗しても、分かっている場所の削除と gen の戻しは送る', async () => {
  // 準備では読める（1 回目）が、片付けの読み直し（2 回目）で失敗する
  const s = setup({ makeStudentFails: true, listStudentsFails: (n) => n >= 2 });
  const rows = await runRulesProbe(s.args);
  assert.deepEqual(rows.map((r) => r.label), ['準備', '片付け']);
  const last = rows[1];
  assert.deepEqual(last, { label: '片付け', expect: 'ok', got: 'error', pass: false });
  const patch = cleanupPatch(s.teacherNet);
  assert.equal(s.teacherRepo.state.classes.length, 0);
  assert.equal(patch['initialPw/s00-999'], null);
  assert.equal(patch['gen/s00-999'], 1); // gen の戻しも送る
});

test('runRulesProbe: 分かっている場所の削除に失敗しても、accounts の削除は別に行う', async () => {
  const s = setup({ failUpdate: (patch) => Object.keys(patch).some((k) => k.startsWith('classes/')) });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT + 1);
  assert.equal(rows[rows.length - 1].label, '片付け');
  const accountWrite = s.teacherNet.calls.find(([m, p, patch]) => m === 'update' && p === ''
    && patch && Object.prototype.hasOwnProperty.call(patch, `accounts/${STUDENT_UID}`) && patch[`accounts/${STUDENT_UID}`] === null);
  assert.ok(accountWrite, 'accounts の削除が送られていない');
});

test('runRulesProbe: issueOne が uid を返せば、それで accounts を消す（台帳を読み直さない）', async () => {
  const s = setup({ makeStudentFails: true, returnUid: true });
  await runRulesProbe(s.args);
  assert.equal(s.teacherRepo.state.listStudentsCalls, 1); // 準備の 1 回だけ
  assert.equal(cleanupPatch(s.teacherNet)[`accounts/${STUDENT_UID}`], null);
});

test('runRulesProbe: 準備の最初に失敗しても（台帳が読めない）、例外を投げず「準備」の行を返す', async () => {
  const s = setup({ listStudentsFails: () => true });
  const rows = await runRulesProbe(s.args);
  assert.deepEqual(rows, [{ label: '準備', expect: 'ok', got: 'error', pass: false }]);
  assert.equal(s.issuer.calls.length, 0);
});

// 理科クエスト以外で、最初の null を含む update（前回の残りの削除）
function firstCleanup(teacherNet) {
  return teacherNet.calls.find(([m, p, patch]) => m === 'update' && p === ''
    && Object.entries(patch).some(([key, value]) => !key.startsWith('rika/') && !key.startsWith('analytics/') && value === null));
}

test('runRulesProbe: はじめに前回の残り（年度 0 のクラス。名前は見ない）を消す', async () => {
  const s = setup({
    classes: [
      { id: 'OLDPROBE0001', year: 0, name: '（規則の確認用）', createdAt: 1 },
      { id: 'REALCLASS001', year: 2026, name: '2年A組', createdAt: 1 },
      { id: 'RENAMED00001', year: 0, name: 'ほかの名前', createdAt: 1 },
    ],
    lessons: [
      { id: 'OLDLESSON001', classId: 'OLDPROBE0001', title: '書きかえ' },
      { id: 'OLDLESSON002', classId: 'OLDPROBE0001', title: '確認用' },
      { id: 'OLDLESSON003', classId: 'RENAMED00001', title: '確認用' },
      { id: 'REALLESSON01', classId: 'REALCLASS001', title: '残す授業' },
    ],
    units: [
      { id: 'OLDUNIT00001', year: 0, name: '書きかえ' },
      { id: 'REALUNIT0001', year: 2026, name: '残す単元' },
    ],
  });
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  const first = firstCleanup(s.teacherNet);
  assert.ok(first);
  const patch = first[2];
  for (const id of ['OLDPROBE0001', 'RENAMED00001']) {
    assert.equal(patch[`classes/${id}`], null, id);
    assert.equal(patch[`members/${id}`], null, id);
    assert.equal(patch[`thumbs/${id}`], null, id);
    assert.ok(!(`lessons/${id}` in patch));
  }
  assert.equal(patch['lessons/OLDPROBE0001/OLDLESSON001'], null);
  assert.equal(patch['lessons/OLDPROBE0001/OLDLESSON002'], null);
  assert.equal(patch['lessons/RENAMED00001/OLDLESSON003'], null);
  assert.equal(patch['units/OLDUNIT00001'], null);
  assert.ok(!Object.keys(patch).some((k) => k.includes('REALUNIT0001')));
  assert.equal(patch['memberOf/s00-999'], null);
  assert.ok(!Object.keys(patch).some((k) => k.includes('REALCLASS001')));
  // 発行は 1 回だけ
  assert.equal(s.issuer.calls.length, 1);
});

test('runRulesProbe: 名前の書きかえが通って片付けに失敗した残りも、次の実行のはじめに消す', async () => {
  // 前回: 名前が書きかえられ、片付けに失敗した。年度 0 のクラス 2 つと、members・memberOf が残っている。
  // memberOf には、classes にもう無いクラス（GONE00000001）も残っている
  const s = setup({
    classes: [
      { id: 'LEFTIN000001', year: 0, name: '書きかえ', createdAt: 1 },
      { id: 'LEFTOUT00001', year: 0, name: '（規則の確認用）', createdAt: 1 },
      { id: 'REALPROBENM1', year: 2026, name: '（規則の確認用）', createdAt: 1 }, // 年度 2026 は消さない
    ],
    teacherData: { 'memberOf/s00-999': { LEFTIN000001: true, GONE00000001: true } },
  });
  await runRulesProbe(s.args);
  const first = firstCleanup(s.teacherNet);
  assert.ok(first);
  const patch = first[2];
  for (const id of ['LEFTIN000001', 'LEFTOUT00001']) {
    assert.equal(patch[`classes/${id}`], null, id);
    assert.equal(patch[`members/${id}`], null, id);
  }
  assert.equal(patch['members/GONE00000001/s00-999'], null);
  assert.equal(patch['memberOf/s00-999'], null);
  assert.ok(!Object.keys(patch).some((k) => k.includes('REALPROBENM1')));
  // 先生として memberOf/s00-999 を読んでいる
  assert.ok(s.teacherNet.calls.some(([m, p]) => m === 'get' && p === 'memberOf/s00-999'));
});

test('runRulesProbe: 前回の残りが無ければ、はじめに削除を送らない', async () => {
  const s = setup();
  await runRulesProbe(s.args);
  const updates = s.teacherNet.calls.filter(([m, p, patch]) => m === 'update' && p === '' && Object.values(patch).includes(null));
  assert.ok(!updates.some(([, , patch]) => Object.keys(patch).length === 1 && 'memberOf/s00-999' in patch));
});

test('runRulesProbe: 前回の年度 0 の単元だけが残っていても、ログインしてから消す', async () => {
  const s = setup({ units: [
    { id: 'OLDUNIT00001', year: 0, name: '書きかえ' },
    { id: 'REALUNIT0001', year: 2026, name: '（規則の確認用）' },
  ] });
  s.args.issuer = { async issueOne(...args) {
    assert.equal(firstCleanup(s.teacherNet), undefined);
    return s.issuer.issueOne(...args);
  } };
  const rows = await runRulesProbe(s.args);
  assert.equal(rows.length, LABEL_COUNT);
  assert.ok(rows.every((r) => r.pass));
  const first = firstCleanup(s.teacherNet);
  assert.equal(first[2]['units/OLDUNIT00001'], null);
  assert.ok(!('units/REALUNIT0001' in first[2]));
});

test('runRulesProbe: 書きこみがすべて通っても、確認用データを消し、通常の授業と資料は残す', async () => {
  const initial = {
    classes: { realClass: { year: 2026, name: '残すクラス' }, oldClass: { year: 0, name: '書きかえ' } },
    lessons: { realClass: { realLesson: { title: '残す授業' } }, oldClass: { oldLesson: { title: '書きかえ' } } },
    thumbs: { realClass: { realLesson: { realMaterial: '残す画像' } }, oldClass: { oldLesson: { oldMaterial: '書きかえ' } } },
    units: { realUnit: { year: 2026, name: '残す単元' }, oldUnit: { year: 0, name: '書きかえ' } },
  };
  const mem = createMemoryNet({ now: () => 1000, initial,
    deny: (op, path, patch) => op === 'update' && Object.keys(patch).some((p) => /^lessons\/[^/]+$/.test(p)),
  });
  const teacherRepo = createRepo(mem);
  const changed = [];
  const rows = await runRulesProbe({
    teacherRepo, teacherNet: mem, random: seqRandom(), now: () => 1000, teacherUid: TEACHER_UID,
    issuer: { async issueOne(sid, { generation }) {
      await teacherRepo.linkAccount(sid, { uid: STUDENT_UID, generation, password: PASSWORD });
      return { generation, password: PASSWORD, uid: STUDENT_UID };
    } },
    makeStudent: async () => ({ uid: STUDENT_UID, net: { ...mem,
      async set(path, value) {
        const before = await mem.get(path);
        await mem.set(path, value);
        if (/^(lessons|thumbs|units)\//.test(path)) changed.push({ path, before, after: await mem.get(path) });
      },
    } }),
  });
  assert.equal(rows.length, LABEL_COUNT);
  assert.equal(changed.length, 5);
  for (const { path, before, after } of changed) {
    if (!path.includes('/terms/')) assert.notEqual(before, null);
    assert.notEqual(after, before);
  }
  for (const r of rows.slice(45, 49)) {
    assert.equal(r.expect, 'denied');
    assert.equal(r.got, 'ok');
    assert.equal(r.pass, false);
  }
  for (const path of ['classes', 'lessons', 'thumbs', 'units']) {
    const key = Object.keys(initial[path])[0];
    assert.deepEqual(await mem.get(path), { [key]: initial[path][key] }, path);
  }
  for (const path of ['members', 'memberOf', 'accounts', 'initialPw', 'records', 'marks', 'replies', 'replyMarks', 'recThumbs', 'terms']) assert.equal(await mem.get(path), null, path);
  assert.equal(await mem.get('gen/s00-999'), 1);
  assert.equal(await mem.get('students/s00-999/createdAt'), 1000);
});
