// データベースの出し入れ
// データベースの場所（'classes/…' など。docs/superpowers/specs/2026-11-13-jugyo-log-1a-data.md の 3 章）を
// 知っているのはこのモジュールだけ。通信は引数の net（js/net.js の createNet、または js/dev/memory-net.js）で行う。
// 読んだデータは形を確かめてから返す（欠けや型の違いがあっても落ちない）。
import { formatStudentId, isStudentId } from './ids.js';
import { checkLesson, checkUnitName, distributionKey, sortLessons, sortUnits } from './lesson-logic.js';
import { normalizeRecord, tileMark, attachmentList, readResolution } from './record-logic.js';
import { experimentSetting } from './experiment-logic.js';
import { cleanReply, checkReply, toReply } from './reply-logic.js';
import { CONFIG } from './config.js';
import { inkPlaceKind, inkPagePlace, splitInkPlace } from './ink-logic.js';
import { cleanAiSummary } from './ai-summary-logic.js';
import { readStudyWeek } from './rika-week.js';
import { cleanClassUnit } from './rika-units.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function toAiSummary(value) {
  if (!isObj(value) || value.v !== 1 || !isNum(value.createdAt)
    || typeof value.model !== 'string' || !value.model.trim() || !isObj(value.basedOn)
    || !Number.isInteger(value.basedOn.count) || value.basedOn.count < 1 || value.basedOn.count > 60
    || !isNum(value.basedOn.latest)) return null;
  const summary = cleanAiSummary(value);
  return summary ? { v: 1, createdAt: value.createdAt, model: value.model.trim(),
    basedOn: { count: value.basedOn.count, latest: value.basedOn.latest }, ...summary } : null;
}

// パスの一部に使うキーを確かめる（空や、Firebase のキーに使えない文字があれば例外）
function key(s) {
  if (typeof s !== 'string' || s === '' || /[.#$\[\]/]/.test(s)) {
    throw new TypeError(`データベースのキーに使えない値です: ${String(s)}`);
  }
  return s;
}

function attachmentSlot(slot) {
  if (!CONFIG.attachmentSlots.includes(slot)) throw new TypeError('添付の置き場所が正しくありません。');
  return slot;
}

function inkField(field) {
  if (inkPlaceKind(field) === null) throw new TypeError('手書きの場所が正しくありません。');
  return field;
}

function inkPaths(name) {
  const page = splitInkPlace(name);
  return page ? [`inkPages/${page.place}/p${page.page}`, `inkPagesCleared/${page.place}/p${page.page}`]
    : [`ink/${name}`, `inkCleared/${name}`];
}

function flatInkPages(value) {
  const out = {};
  for (const [place, pages] of isObj(value) ? Object.entries(value) : []) {
    for (const [page, index] of isObj(pages) ? Object.entries(pages) : []) {
      const name = `${place}#${page}`;
      if (splitInkPlace(name)) out[name] = index;
    }
  }
  return out;
}

function toInk(value) {
  const out = {};
  for (const [field, index] of isObj(value) ? Object.entries(value) : []) {
    const kind = inkPlaceKind(field);
    if (kind === null || !isObj(index)) continue;
    const { fileId, bytes, strokes, updatedAt, on } = index;
    if (typeof fileId !== 'string' || fileId.length < 1 || fileId.length > 200
      || !isNum(bytes) || bytes < 0 || bytes > 400000
      || !Number.isInteger(strokes) || strokes < 1 || strokes > 2000 || !isNum(updatedAt)) continue;
    if (kind !== 'field' && (typeof on !== 'string' || on.length < 1 || on.length > 200)) continue;
    out[field] = { fileId, bytes, strokes, updatedAt, ...(kind !== 'field' ? { on } : {}) };
  }
  return out;
}

function toInkCleared(value) {
  return Object.fromEntries((isObj(value) ? Object.entries(value) : [])
    .filter(([field, time]) => inkPlaceKind(field) !== null && isNum(time)));
}

function toRecord(value) {
  const resolution = readResolution(value.resolution);
  return {
    ...normalizeRecord(value, { max: CONFIG.recordTextMax }),
    ...(resolution ? { resolution } : {}),
    updatedAt: isNum(value.updatedAt) ? value.updatedAt : 0,
    attachments: attachmentList(value.attachments),
    ink: { ...toInk(value.ink), ...toInk(flatInkPages(value.inkPages)) },
    inkCleared: { ...toInkCleared(value.inkCleared), ...toInkCleared(flatInkPages(value.inkPagesCleared)) },
  };
}

function termSlot(slot) {
  if (!CONFIG.myTermSlots.includes(slot)) throw new TypeError('用語の置き場所が正しくありません。');
  return slot;
}

function toMyTerms(value) {
  return Object.fromEntries((isObj(value) ? Object.entries(value) : [])
    .filter(([slot, text]) => CONFIG.myTermSlots.includes(slot) && typeof text === 'string'));
}

// 読んだ値を { キー: 値 } の形にそろえる（null や数などは空のオブジェクトにする）。
// 実物は、キーが数字だけだと配列で返すことがあるので、配列もオブジェクトに戻す
function entriesOf(v) {
  if (Array.isArray(v)) return v.map((x, i) => [String(i), x]).filter(([, x]) => x !== null && x !== undefined);
  return isObj(v) ? Object.entries(v) : [];
}

// 組の値をそろえる（name が文字でなければ ''、year・createdAt が数でなければ 0）
function toClass(id, v) {
  const c = isObj(v) ? v : {};
  return {
    id,
    year: isNum(c.year) ? c.year : 0,
    name: typeof c.name === 'string' ? c.name : '',
    createdAt: isNum(c.createdAt) ? c.createdAt : 0,
  };
}

function toUnit(id, v) {
  const u = isObj(v) ? v : {};
  return {
    id,
    year: isNum(u.year) ? u.year : 0,
    name: typeof u.name === 'string' ? u.name : '',
    order: isNum(u.order) ? u.order : 0,
  };
}

// 資料の目録と用語は生のオブジェクトで返す（表示のための選別はそれぞれの logic で行う）
function toLesson(classId, id, v) {
  const l = isObj(v) ? v : {};
  const experiment = experimentSetting(l.experiment);
  return {
    ...(experiment ? { experiment } : {}),
    id,
    classId,
    date: typeof l.date === 'string' ? l.date : '',
    title: typeof l.title === 'string' ? l.title : '',
    unitId: typeof l.unitId === 'string' ? l.unitId : '',
    materials: isObj(l.materials) ? l.materials : {},
    links: isObj(l.links) ? l.links : {},
    terms: isObj(l.terms) ? l.terms : {},
    ...(typeof l.batchId === 'string' && l.batchId ? { batchId: l.batchId } : {}),
    createdAt: isNum(l.createdAt) ? l.createdAt : 0,
    updatedAt: isNum(l.updatedAt) ? l.updatedAt : 0,
  };
}

// 年度の新しい順、同じ年度は名前順
const byYearThenName = (a, b) => (b.year - a.year) || a.name.localeCompare(b.name, 'ja');

// reserveIds が、ほかの画面と連番が重なったときにやり直す回数
const RESERVE_TRIES = 3;

// 生徒が読めるのは memberOf に登録された組だけ。通常の組（12 文字）と
// 重ならない専用の ID に下書きと画像を置き、クラス・名簿には登録しない。
const DRAFT_PREFIX = 'TeacherDrafts';
function regularClassId(id) {
  if (key(id).startsWith(DRAFT_PREFIX)) throw new TypeError('下書き用の場所はクラスに使えません');
  return id;
}

export function draftClassId(id) {
  return DRAFT_PREFIX + regularClassId(id);
}

// 確認画面を開いている間に、別の画面で資料や授業日が変わっていないかも調べる。
function sameData(a, b) {
  if (a === b) return true;
  return isObj(a) && isObj(b) && Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every((k) => Object.hasOwn(b, k) && sameData(a[k], b[k]));
}

function changedDistribution() {
  const error = new Error('配信先か授業の内容が変わりました。');
  error.code = 'distribution-changed';
  return error;
}

function addPublication(patch, path, lesson, images, now, fromDraft = false) {
  patch[`lessons/${path}`] = { ...lesson, updatedAt: now };
  patch[`thumbs/${path}`] = images;
  if (fromDraft) {
    patch[`lessons/${DRAFT_PREFIX}${path}`] = null;
    patch[`thumbs/${DRAFT_PREFIX}${path}`] = null;
  }
}

// 別の組に渡す項目を限定する。外した資料の縮小画像や、授業固有の追加情報は引き継がない。
function copyForClass({ raw, images }) {
  const fields = ['date', 'title', 'unitId', 'materials', 'terms', 'links', 'createdAt', 'batchId', 'experiment'];
  return {
    raw: Object.fromEntries(fields.filter((k) => raw[k] != null).map((k) => [k, raw[k]])),
    images: Object.fromEntries(entriesOf(images).filter(([id]) => isObj(raw.materials?.[id]))),
  };
}

export function createRepo(net, { draft = false } = {}) {
  const lessonClassId = draft ? draftClassId : regularClassId;
  return {
    forDrafts() { return createRepo(net, { draft: true }); },

    // teacherList/<uid> が true なら先生
    async isTeacher(uid) {
      return (await net.get(`teacherList/${key(uid)}`)) === true;
    },

    // その生徒 ID の「今は何回目か」。ログイン前に読むので getPublic を使う。数でなければ null
    async getGeneration(studentId) {
      const v = await net.getPublic(`gen/${key(studentId)}`);
      return isNum(v) ? v : null;
    },

    // ログインしたアカウントの生徒 ID。対応が無ければ null
    async getMyStudentId(uid) {
      const v = await net.get(`accounts/${key(uid)}`);
      return typeof v === 'string' ? v : null;
    },

    // 組の一覧（年度の新しい順、同じ年度は名前順）
    async listClasses() {
      return entriesOf(await net.get('classes'))
        .map(([id, v]) => toClass(id, v))
        .sort(byYearThenName);
    },

    async createClass(id, { year, name }, now) {
      await net.set(`classes/${regularClassId(id)}`, { year, name, createdAt: now });
    },

    async renameClass(id, name) {
      await net.set(`classes/${regularClassId(id)}/name`, name);
    },

    // 理科クエストと同じく、今のログイン先が一つに決まる生徒だけ照合する。
    async rikaAccounts() {
      const byStudent = new Map();
      for (const [uid, sid] of entriesOf(await net.get('accounts'))) {
        if (typeof sid !== 'string' || !uid) continue;
        byStudent.set(sid, byStudent.has(sid) ? null : uid);
      }
      return byStudent;
    },

    async getRikaWeek(uid, monday) {
      return readStudyWeek(await net.get(`rika/state/${key(uid)}`), monday);
    },

    async getClassUnit(classId) {
      return cleanClassUnit(await net.get(`rika/classUnit/${key(classId)}`));
    },

    async listClassUnits() {
      return Object.fromEntries(entriesOf(await net.get('rika/classUnit'))
        .map(([id, value]) => [id, cleanClassUnit(value)])
        .filter(([, value]) => value !== null));
    },

    async setClassUnit(classId, unitId) {
      const path = `rika/classUnit/${key(classId)}`;
      if (unitId === null) {
        await net.remove(path);
        return;
      }
      const unit = cleanClassUnit(unitId);
      if (unit === null) throw new TypeError('理科クエストの単元の ID が正しくありません。');
      await net.set(path, unit);
    },

    // その年度の単元（順番が同じなら名前順）
    async listUnits(year) {
      return sortUnits(entriesOf(await net.get('units'))
        .map(([id, v]) => toUnit(id, v))
        .filter((u) => u.year === year));
    },

    async createUnit(id, { year, name, order }) {
      await net.set(`units/${key(id)}`, { year, name, order });
    },

    async createUnits(items) {
      if (!Array.isArray(items)) throw new TypeError('単元の配列が正しくありません。');
      const patch = {};
      const ids = new Set();
      for (const item of items) {
        if (!isObj(item)) throw new TypeError('単元の形が正しくありません。');
        const { id, year, name, order } = item;
        const path = `units/${key(id)}`;
        if (ids.has(id) || !Number.isInteger(year)
          || checkUnitName(name, { max: CONFIG.unitNameMax }) !== null
          || !isNum(order) || order < 0) throw new TypeError('単元の値が正しくありません。');
        ids.add(id);
        patch[path] = { year, name, order };
      }
      if (Object.keys(patch).length === 0) return;
      await net.update('', patch);
    },

    async renameUnit(id, name) {
      await net.set(`units/${key(id)}/name`, name);
    },

    async setUnitOrders(orders) {
      const patch = {};
      for (const [id, order] of Object.entries(orders)) patch[`units/${key(id)}/order`] = order;
      if (Object.keys(patch).length === 0) return;
      await net.update('', patch);
    },

    // 授業の一覧（日付の新しい順、同じ日付は作成日時の新しい順）
    async listLessons(classId) {
      return sortLessons(entriesOf(await net.get(`lessons/${lessonClassId(classId)}`))
        .map(([id, v]) => toLesson(classId, id, v)));
    },

    async getLesson(classId, lessonId) {
      const lid = key(lessonId);
      const v = await net.get(`lessons/${lessonClassId(classId)}/${lid}`);
      return isObj(v) ? toLesson(classId, lid, v) : null;
    },

    // 共有ファイルの参照を調べるための全授業。先生だけが読める規則を使う
    async listAllLessons({ includeDrafts = false } = {}) {
      return Object.fromEntries(entriesOf(await net.get('lessons'))
        .filter(([id]) => includeDrafts || !id.startsWith(DRAFT_PREFIX)));
    },

    // 画面の縮小画像は読みこみ失敗時に空になるため、配信する一式を読み直す。
    async publishDraft(classId, lessonId, now) {
      const path = `${regularClassId(classId)}/${key(lessonId)}`;
      const source = `${draftClassId(classId)}/${lessonId}`;
      const [lesson, images, existing] = await Promise.all([
        net.get(`lessons/${source}`), net.get(`thumbs/${source}`), net.get(`lessons/${path}`),
      ]);
      if (existing || !isObj(lesson) || checkLesson(lesson, { titleMax: CONFIG.lessonTitleMax })) {
        throw new Error('配信できる下書きがありません');
      }
      const patch = {};
      addPublication(patch, path, lesson, images, now, true);
      await net.update('', patch);
    },

    // 各組の下書きはそのまま配信し、授業のない組だけにコピーする。
    // 読み込みや照合が一つでも失敗したら、どの組にも書き込まない。
    async publishDistribution(source, targets, now) {
      const batch = distributionKey(source.lesson);
      const single = targets.length === 1 && targets[0].cls.id === source.cls.id;
      if (!targets.length || (!single && !batch)
          || new Set(targets.map((row) => row.cls.id)).size !== targets.length) throw changedDistribution();
      const classes = await net.get('classes');
      const checks = new Map([[source.cls.id, source]]);
      for (const row of targets) {
        if (row.lesson && !row.lesson.draft) throw changedDistribution();
        if (row.cls.id === source.cls.id) {
          if (!source.lesson.draft || !sameData(row.lesson, source.lesson)) throw changedDistribution();
        } else checks.set(row.cls.id, row);
      }
      const verified = new Map();
      await Promise.all([...checks.values()].map(async ({ cls, lesson }) => {
        const cid = regularClassId(cls.id);
        if (cls.year !== source.cls.year || classes?.[cid]?.year !== cls.year
            || classes[cid].name !== cls.name) throw changedDistribution();
        const [sent, unsent] = await Promise.all([
          net.get(`lessons/${cid}`), net.get(`lessons/${draftClassId(cid)}`),
        ]);
        // コピー先の ID は同じ一括作成なら毎回同じ。再試行で別の授業を増やさない。
        const id = lesson ? key(lesson.id) : batch;
        if (!single && [...entriesOf(sent), ...entriesOf(unsent)]
          .filter(([, value]) => isObj(value) && distributionKey(value) === batch).length !== (lesson ? 1 : 0)) {
          throw changedDistribution();
        }
        if (!lesson) {
          if (sent?.[id] != null || unsent?.[id] != null) throw changedDistribution();
          return;
        }
        const raw = (lesson.draft ? unsent : sent)?.[id];
        const current = toLesson(cid, id, raw);
        if (!isObj(raw) || (lesson.draft ? sent : unsent)?.[id] != null
            || distributionKey(current) !== batch || checkLesson(current, { titleMax: CONFIG.lessonTitleMax })
            || !sameData({ ...current, draft: Boolean(lesson.draft) }, { ...lesson, draft: Boolean(lesson.draft) })) {
          throw changedDistribution();
        }
        const images = await net.get(`thumbs/${lesson.draft ? draftClassId(cid) : cid}/${id}`);
        verified.set(cid, { raw, images });
      }));
      const copy = copyForClass(verified.get(source.cls.id));
      const patch = {};
      for (const { cls, lesson } of targets) {
        const { raw, images } = lesson ? verified.get(cls.id) : copy;
        addPublication(patch, `${cls.id}/${lesson ? lesson.id : batch}`, raw, images, now, Boolean(lesson));
      }
      await net.update('', patch);
    },

    // 複数クラスの授業を、1 回のルート update で一緒に作る
    async createLessons(items, now, batchId = null) {
      // 古いデータや手動登録に万一同じ ID があれば、生徒が読める場所には保存しない。
      if (draft && items.length) {
        const memberships = entriesOf(await net.get('memberOf'));
        const ids = new Set(items.map((item) => draftClassId(item.classId)));
        if (memberships.some(([, classes]) => entriesOf(classes).some(([id, member]) => member === true && ids.has(id)))) {
          throw new Error('下書きの保存先に生徒が登録されています');
        }
      }
      const patch = {};
      for (const { classId, lessonId, date, title, unitId, experiment } of items) {
        const lesson = { date, title, createdAt: now, updatedAt: now };
        const setting = experimentSetting(experiment);
        if (setting) lesson.experiment = setting;
        if (batchId) lesson.batchId = batchId;
        if (unitId) lesson.unitId = unitId;
        patch[`lessons/${lessonClassId(classId)}/${key(lessonId)}`] = lesson;
      }
      if (Object.keys(patch).length === 0) return;
      await net.update('', patch);
    },

    // 資料・リンク・用語・作成日時は残し、編集した項目だけを書く。空の単元は外す
    async updateLesson(classId, lessonId, { date, title, unitId, experiment }, now) {
      const path = `lessons/${lessonClassId(classId)}/${key(lessonId)}`;
      await net.update('', {
        [`${path}/date`]: date,
        [`${path}/title`]: title,
        [`${path}/unitId`]: unitId || null,
        ...(experiment === undefined ? {} : { [`${path}/experiment`]: experimentSetting(experiment) }),
        [`${path}/updatedAt`]: now,
      });
    },

    async addLessonTerm(classId, lessonId, termId, text, now) {
      const path = `lessons/${lessonClassId(classId)}/${key(lessonId)}`;
      await net.update('', { [`${path}/terms/${key(termId)}`]: text, [`${path}/updatedAt`]: now });
    },

    async removeLessonTerm(classId, lessonId, termId, now) {
      const path = `lessons/${lessonClassId(classId)}/${key(lessonId)}`;
      await net.update('', { [`${path}/terms/${key(termId)}`]: null, [`${path}/updatedAt`]: now });
    },

    async addLessonLink(classId, lessonId, linkId, { url, title, order }, now) {
      const path = `lessons/${lessonClassId(classId)}/${key(lessonId)}`;
      await net.update('', { [`${path}/links/${key(linkId)}`]: { url, title, order }, [`${path}/updatedAt`]: now });
    },

    async removeLessonLink(classId, lessonId, linkId, now) {
      const path = `lessons/${lessonClassId(classId)}/${key(lessonId)}`;
      await net.update('', { [`${path}/links/${key(linkId)}`]: null, [`${path}/updatedAt`]: now });
    },

    async setLinkOrders(classId, lessonId, orders, now) {
      const path = `lessons/${lessonClassId(classId)}/${key(lessonId)}`;
      const patch = {};
      for (const [id, order] of Object.entries(orders)) patch[`${path}/links/${key(id)}/order`] = order;
      if (Object.keys(patch).length === 0) return;
      patch[`${path}/updatedAt`] = now;
      await net.update('', patch);
    },

    // そのクラスの全授業の自分の用語を、1 回で読む
    async getMyTerms(studentId, classId) {
      const value = await net.get(`terms/${key(studentId)}/${key(classId)}`);
      return Object.fromEntries((isObj(value) ? Object.entries(value) : [])
        .filter(([, terms]) => isObj(terms))
        .map(([id, terms]) => [id, toMyTerms(terms)]));
    },

    async getMyLessonTerms(studentId, classId, lessonId) {
      return toMyTerms(await net.get(`terms/${key(studentId)}/${key(classId)}/${key(lessonId)}`));
    },

    async setMyTerm(studentId, classId, lessonId, slot, text) {
      await net.set(`terms/${key(studentId)}/${key(classId)}/${key(lessonId)}/${termSlot(slot)}`, text);
    },

    async removeMyTerm(studentId, classId, lessonId, slot) {
      await net.remove(`terms/${key(studentId)}/${key(classId)}/${key(lessonId)}/${termSlot(slot)}`);
    },

    async getRecord(classId, lessonId, studentId) {
      const value = await net.get(`records/${key(classId)}/${key(lessonId)}/${key(studentId)}`);
      if (value === null || value === undefined) return null;
      return toRecord(value);
    },

    async listRecordIds(classId, lessonId) {
      return entriesOf(await net.get(`records/${key(classId)}/${key(lessonId)}`, { shallow: true })).map(([id]) => id);
    },

    async saveResolution(classId, lessonId, studentId, value) {
      const resolution = readResolution(value);
      if (!resolution) throw new TypeError('解決のメモを確認してください。');
      await net.set(`records/${key(classId)}/${key(lessonId)}/${key(studentId)}/resolution`, resolution);
    },

    async getQuestionThumb(classId, lessonId, studentId) {
      const thumb = await net.get(`inkThumbs/${key(classId)}/${key(lessonId)}/question/${key(studentId)}`);
      return typeof thumb === 'string' && thumb.startsWith('data:image/') ? thumb : null;
    },

    // 先生が読む、授業 1 回分の全員の記録。書きかけも含め、1 回で読む
    async listRecords(classId, lessonId) {
      const value = await net.get(`records/${key(classId)}/${key(lessonId)}`);
      return Object.fromEntries((isObj(value) ? Object.entries(value) : [])
        .filter(([, v]) => isObj(v))
        .map(([id, v]) => [id, toRecord(v)]));
    },

    // 添付は残し、文字・理解度・一覧の印を 1 回のルート update で一緒に変える
    async saveRecord(classId, lessonId, studentId, record, now) {
      const cid = key(classId);
      const lid = key(lessonId);
      const sid = key(studentId);
      const { memo, level, learned, question, experiment } = normalizeRecord(record, { max: CONFIG.recordTextMax });
      const path = `records/${cid}/${lid}/${sid}`;
      await net.update('', {
        [`${path}/memo`]: memo,
        [`${path}/learned`]: learned,
        [`${path}/question`]: question,
        ...(experiment ? { [`${path}/experiment`]: experiment } : {}),
        [`${path}/updatedAt`]: now,
        [`${path}/level`]: level,
        [`marks/${sid}/${cid}/${lid}`]: level,
      });
    },

    // 添付の目録と小さい画像だけを書く。文字の記録と更新日時は変えない。
    async addAttachment(classId, lessonId, studentId, slot, { type, fileId, bytes }, thumb, now) {
      const path = `${key(classId)}/${key(lessonId)}/${key(studentId)}`;
      const aid = attachmentSlot(slot);
      const patch = { [`records/${path}/attachments/${aid}`]: { type, fileId, bytes, addedAt: now } };
      if (typeof thumb === 'string') patch[`recThumbs/${path}/${aid}`] = thumb;
      await net.update('', patch);
    },

    async removeAttachment(classId, lessonId, studentId, slot, clearedAt, pages) {
      if (clearedAt !== undefined && !isNum(clearedAt)) throw new TypeError('手書きを消した時刻が正しくありません。');
      const path = `${key(classId)}/${key(lessonId)}/${key(studentId)}`;
      const aid = attachmentSlot(slot);
      if (pages !== undefined) {
        if (!Array.isArray(pages) || !isNum(clearedAt)) throw new TypeError('PDF のページまたは消した時刻が正しくありません。');
        for (const page of pages) inkPagePlace(aid, page);
      }
      const patch = { [`records/${path}/attachments/${aid}`]: null, [`recThumbs/${path}/${aid}`]: null };
      if (clearedAt !== undefined) {
        patch[`records/${path}/ink/${aid}`] = null;
        patch[`records/${path}/inkCleared/${aid}`] = clearedAt;
      }
      if (pages !== undefined) {
        patch[`records/${path}/inkPages/${aid}`] = null;
        for (const page of pages) patch[`records/${path}/inkPagesCleared/${aid}/p${page}`] = clearedAt;
      }
      await net.update('', patch);
    },

    // undefined は画像を維持し、null は消す。メモの画像と文字の記録・更新日時・印には触らない。
    async setInk(classId, lessonId, studentId, field, { fileId, bytes, strokes, on }, thumb, now) {
      const path = `${key(classId)}/${key(lessonId)}/${key(studentId)}`;
      const name = inkField(field);
      const picture = inkPlaceKind(name) !== 'field';
      if (picture && typeof on !== 'string') throw new TypeError('書きこみ先の写真が正しくありません。');
      if (splitInkPlace(name) && (on.length < 1 || on.length > 200)) throw new TypeError('書きこみ先の PDF が正しくありません。');
      const [indexPath, clearedPath] = inkPaths(name);
      const patch = { [`records/${path}/${indexPath}`]: { fileId, bytes, strokes, updatedAt: now, ...(picture ? { on } : {}) },
        [`records/${path}/${clearedPath}`]: null };
      if (CONFIG.inkThumbFields.includes(name) && thumb !== undefined) {
        patch[`inkThumbs/${classId}/${lessonId}/${name}/${studentId}`] = typeof thumb === 'string' ? thumb : null;
      }
      await net.update('', patch);
    },

    async removeInk(classId, lessonId, studentId, field, now) {
      if (!isNum(now)) throw new TypeError('手書きを消した時刻が正しくありません。');
      const path = `${key(classId)}/${key(lessonId)}/${key(studentId)}`;
      const name = inkField(field);
      const [indexPath, clearedPath] = inkPaths(name);
      const patch = { [`records/${path}/${indexPath}`]: null, [`records/${path}/${clearedPath}`]: now };
      if (CONFIG.inkThumbFields.includes(name)) patch[`inkThumbs/${classId}/${lessonId}/${name}/${studentId}`] = null;
      await net.update('', patch);
    },

    async listInkThumbs(classId, lessonId, field) {
      if (!CONFIG.inkThumbFields.includes(field)) throw new TypeError('手書きの画像の欄が正しくありません。');
      return Object.fromEntries(entriesOf(await net.get(`inkThumbs/${key(classId)}/${key(lessonId)}/${field}`))
        .filter(([, v]) => typeof v === 'string'));
    },

    async getRecThumbs(classId, lessonId, studentId) {
      return Object.fromEntries(entriesOf(await net.get(`recThumbs/${key(classId)}/${key(lessonId)}/${key(studentId)}`))
        .filter(([, v]) => typeof v === 'string'));
    },

    async getMarks(studentId, classId) {
      return Object.fromEntries(entriesOf(await net.get(`marks/${key(studentId)}/${key(classId)}`))
        .filter(([, level]) => tileMark(level) === 'done'));
    },

    async getAiSummary(classId, lessonId) {
      return toAiSummary(await net.get(`aiSummaries/${key(classId)}/${key(lessonId)}`));
    },

    async setAiSummary(classId, lessonId, { summary, model, basedOn, labels }, now) {
      const cleaned = cleanAiSummary(summary);
      const value = cleaned && toAiSummary({ ...cleaned, v: 1, createdAt: now, model, basedOn, labels });
      if (!value) throw new TypeError('AI のまとめの形が正しくありません。');
      await net.set(`aiSummaries/${key(classId)}/${key(lessonId)}`, value);
    },

    async getReply(classId, lessonId, studentId) {
      return toReply(await net.get(`replies/${key(classId)}/${key(lessonId)}/${key(studentId)}`));
    },

    async listReplies(classId, lessonId) {
      return Object.fromEntries(entriesOf(await net.get(`replies/${key(classId)}/${key(lessonId)}`))
        .map(([id, value]) => [id, toReply(value)])
        .filter(([, reply]) => reply !== null));
    },

    async getReplyMarks(studentId, classId) {
      return Object.fromEntries(entriesOf(await net.get(`replyMarks/${key(studentId)}/${key(classId)}`))
        .filter(([, time]) => isNum(time)));
    },

    // 返事と一覧の目印を、1 回のルート update で一緒に書く。
    async setReply(classId, lessonId, studentId, value, now) {
      const cid = key(classId);
      const lid = key(lessonId);
      const sid = key(studentId);
      const reply = cleanReply(value);
      if (!reply || !checkReply(reply).ok) throw new TypeError('先生の返事が空か、文字数の上限を超えています。');
      if (!isNum(now)) throw new TypeError('返事の更新時刻が正しくありません。');
      const data = { updatedAt: now };
      if (reply.text !== '') data.text = reply.text;
      if (reply.seen) data.seen = true;
      await net.update('', { [`replies/${cid}/${lid}/${sid}`]: data, [`replyMarks/${sid}/${cid}/${lid}`]: now });
    },

    async stampReplies(classId, lessonId, studentIds, now) {
      const cid = key(classId);
      const lid = key(lessonId);
      if (!Array.isArray(studentIds) || studentIds.length === 0 || studentIds.length > 60
        || !Array.from(studentIds).every(isStudentId)) throw new TypeError('スタンプの対象は、正しい生徒 ID の 1〜60 人です。');
      if (!isNum(now)) throw new TypeError('返事の更新時刻が正しくありません。');
      const patch = {};
      for (const sid of studentIds) {
        patch[`replies/${cid}/${lid}/${sid}/seen`] = true;
        patch[`replies/${cid}/${lid}/${sid}/updatedAt`] = now;
        patch[`replyMarks/${sid}/${cid}/${lid}`] = now;
      }
      await net.update('', patch);
    },

    // 先生 1 人の利用を前提に、読み取りから書きこみまでの短い間に別端末が更新する競合は許容する。
    async unstampReply(classId, lessonId, studentId, now) {
      const cid = key(classId);
      const lid = key(lessonId);
      const sid = key(studentId);
      if (!isNum(now)) throw new TypeError('返事の更新時刻が正しくありません。');
      const path = `replies/${cid}/${lid}/${sid}`;
      const reply = toReply(await net.get(path));
      const mark = `replyMarks/${sid}/${cid}/${lid}`;
      if (!reply) {
        await net.update('', { [mark]: null });
        return { reply: null };
      }
      if (reply.text) {
        await net.update('', { [`${path}/seen`]: null, [`${path}/updatedAt`]: now, [mark]: now });
        return { reply: { ...reply, seen: false, updatedAt: now } };
      }
      await net.update('', { [path]: null, [mark]: null });
      return { reply: null };
    },

    async removeReply(classId, lessonId, studentId) {
      const cid = key(classId);
      const lid = key(lessonId);
      const sid = key(studentId);
      await net.update('', { [`replies/${cid}/${lid}/${sid}`]: null, [`replyMarks/${sid}/${cid}/${lid}`]: null });
    },

    // 記録の本文を受け取らず、生徒 ID の数だけを数える
    async countRecords(classId, lessonId) {
      const records = await net.get(`records/${key(classId)}/${key(lessonId)}`, { shallow: true });
      return entriesOf(records).length;
    },

    // 呼ぶ側で、記録が無いことと資料の共有参照を先に確かめる
    async deleteLesson(classId, lessonId) {
      const cid = lessonClassId(classId);
      const lid = key(lessonId);
      if (draft) {
        await net.update('', { [`lessons/${cid}/${lid}`]: null, [`thumbs/${cid}/${lid}`]: null });
        return;
      }
      const replies = await net.get(`replies/${cid}/${lid}`, { shallow: true });
      const patch = { [`lessons/${cid}/${lid}`]: null, [`thumbs/${cid}/${lid}`]: null, [`replies/${cid}/${lid}`]: null,
        [`aiSummaries/${cid}/${lid}`]: null };
      for (const [sid] of entriesOf(replies)) patch[`replyMarks/${key(sid)}/${cid}/${lid}`] = null;
      await net.update('', patch);
    },

    // 同じ資料を複数の授業に付ける。授業ごとの順番・画像・更新日時も一緒に書く
    async addMaterial(targets, materialId, material, thumb, now) {
      const mid = key(materialId);
      const patch = {};
      for (const { classId, lessonId, order } of targets) {
        const cid = lessonClassId(classId);
        const lid = key(lessonId);
        patch[`lessons/${cid}/${lid}/materials/${mid}`] = { ...material, order };
        if (typeof thumb === 'string') patch[`thumbs/${cid}/${lid}/${mid}`] = thumb;
        patch[`lessons/${cid}/${lid}/updatedAt`] = now;
      }
      if (Object.keys(patch).length === 0) return;
      await net.update('', patch);
    },

    // この授業からだけ外す。ファイル本体を消せるかは、呼ぶ側で全授業の参照を調べる
    async removeMaterial(classId, lessonId, materialId, now) {
      const cid = lessonClassId(classId);
      const lid = key(lessonId);
      const mid = key(materialId);
      await net.update('', {
        [`lessons/${cid}/${lid}/materials/${mid}`]: null,
        [`thumbs/${cid}/${lid}/${mid}`]: null,
        [`lessons/${cid}/${lid}/updatedAt`]: now,
      });
    },

    async setMaterialOrders(classId, lessonId, orders, now) {
      const path = `lessons/${lessonClassId(classId)}/${key(lessonId)}`;
      const patch = {};
      for (const [id, order] of Object.entries(orders)) patch[`${path}/materials/${key(id)}/order`] = order;
      if (Object.keys(patch).length === 0) return;
      patch[`${path}/updatedAt`] = now;
      await net.update('', patch);
    },

    async getThumbs(classId, lessonId) {
      return Object.fromEntries(entriesOf(await net.get(`thumbs/${lessonClassId(classId)}/${key(lessonId)}`))
        .filter(([, v]) => typeof v === 'string'));
    },

    // 発行した生徒 ID の台帳（ID 順）。uid が無ければ null
    async listStudents() {
      return entriesOf(await net.get('students'))
        .map(([id, v]) => {
          const s = isObj(v) ? v : {};
          return {
            id,
            uid: typeof s.uid === 'string' ? s.uid : null,
            createdAt: isNum(s.createdAt) ? s.createdAt : 0,
          };
        })
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },

    async listRemoved() {
      return Object.fromEntries(entriesOf(await net.get('removed'))
        .filter(([sid, v]) => isStudentId(sid) && sid.length === 7 && isObj(v) && isNum(v.removedAt)
          && (v.uid === undefined || typeof v.uid === 'string')
          && Object.keys(v).every((k) => k === 'removedAt' || k === 'uid' || k === 'purging'))
        .map(([sid, v]) => [sid, { removedAt: v.removedAt, uid: v.uid ?? null, purging: v.purging === true }]));
    },

    async removeStudents(list, now) {
      const patch = {};
      for (const { id, uid } of list) {
        patch[`removed/${key(id)}`] = uid ? { uid, removedAt: now } : { removedAt: now };
        if (uid) patch[`accounts/${key(uid)}`] = null;
      }
      if (list.length) await net.update('', patch);
    },

    async restoreStudents(list) {
      const patch = {};
      for (const { id, uid } of list) {
        patch[`removed/${key(id)}`] = null;
        if (uid) patch[`accounts/${key(uid)}`] = id;
      }
      if (list.length) await net.update('', patch);
    },

    async listMemberOf() {
      return Object.fromEntries(entriesOf(await net.get('memberOf')).map(([sid, value]) =>
        [sid, entriesOf(value).filter(([, v]) => v === true).map(([id]) => id)]));
    },

    async listStudentIndex(studentId) {
      const sid = key(studentId);
      const indexes = await Promise.all(['marks', 'terms', 'replyMarks'].map((name) => net.get(`${name}/${sid}`)));
      return [...new Set(indexes.flatMap((value) => entriesOf(value).filter(([, v]) => isObj(v)).map(([id]) => id)))];
    },

    async markPurging(ids) {
      const patch = {};
      for (const id of ids) patch[`removed/${key(id)}/purging`] = true;
      if (ids.length) await net.update('', patch);
    },

    async purgeLessonRecords(classId, lessonId, studentIds) {
      const path = `${key(classId)}/${key(lessonId)}`;
      const patch = { [`aiSummaries/${path}`]: null };
      for (const id of studentIds) {
        const sid = key(id);
        for (const name of ['records', 'recThumbs', 'replies']) patch[`${name}/${path}/${sid}`] = null;
        for (const field of ['learned', 'question']) patch[`inkThumbs/${path}/${field}/${sid}`] = null;
        patch[`replyMarks/${sid}/${path}`] = null;
      }
      await net.update('', patch);
    },

    async purgeClassAnalytics(classId) {
      const cid = key(classId);
      await net.update('', { [`analytics/ai/class/${cid}`]: null, [`analytics/ai/chat/${cid}`]: null });
    },

    async purgeStudent({ id, uid, classIds }, signal) {
      const sid = key(id);
      const patch = { [`analytics/ai/student/${sid}`]: null };
      for (const name of ['terms', 'marks', 'replyMarks', 'memberOf', 'initialPw', 'gen', 'students']) patch[`${name}/${sid}`] = null;
      for (const cid of classIds) patch[`members/${key(cid)}/${sid}`] = null;
      if (uid) {
        patch[`rika/state/${key(uid)}`] = null;
        patch[`rika/log/${key(uid)}`] = null;
      }
      signal?.throwIfAborted();
      await net.update('', patch);
      // 削除を許す規則が removed を見るため、必ず別の通信で最後に消す。
      signal?.throwIfAborted();
      await net.update('', { [`removed/${sid}`]: null });
    },

    // 入学年度の下 2 けた yy で、count 人分の生徒 ID を取る。
    // counters/<yy> を進め、students/<id> を作る（1 回のルート update）。
    // count が 1 以上の整数でないときや、連番が 999 をこえるときは、書く前に例外
    //
    // 2 つの画面で同時に発行しても、同じ ID を 2 回取らない:
    // 規則が「students/<id>/createdAt は、すでにあれば書けない」としているので、同じ連番を取ろうとした
    // あとの書きこみは、まるごと断られる（複数パスの update は、全部通るか全部断られるか）。
    // 断られたら、連番を読み直してやり直す
    async reserveIds(yy, count, now) {
      if (!Number.isInteger(count) || count < 1) throw new RangeError('人数は 1 以上の整数です');
      const counterPath = `counters/${String(yy).padStart(2, '0')}`;
      formatStudentId(yy, 1); // 年度の形をここで確かめる
      for (let attempt = 1; ; attempt++) {
        const last = await net.get(counterPath);
        const start = isNum(last) ? last : 0;
        const ids = [];
        for (let i = 1; i <= count; i++) ids.push(formatStudentId(yy, start + i)); // 999 をこえれば RangeError
        const patch = { [counterPath]: start + count };
        // 生徒の場所をまるごと置きかえない（すでにある uid を消さないように、createdAt だけを書く）
        for (const id of ids) patch[`students/${id}/createdAt`] = now;
        try {
          await net.update('', patch);
          return ids;
        } catch (e) {
          if (!(e && e.code === 'denied') || attempt >= RESERVE_TRIES) throw e;
        }
      }
    },

    // 作ったアカウントを生徒 ID に結びつける（1 回のルート update）。
    // oldUid があれば、古いアカウントの対応を消す（古いアカウントでは何も読めなくなる）
    async linkAccount(studentId, { uid, generation, password }, oldUid = null) {
      const sid = key(studentId);
      const patch = {
        [`accounts/${key(uid)}`]: sid,
        [`gen/${sid}`]: generation,
        [`initialPw/${sid}`]: password,
        [`students/${sid}/uid`]: uid,
        [`removed/${sid}`]: null,
      };
      if (oldUid !== null && oldUid !== undefined && oldUid !== uid) {
        patch[`accounts/${key(oldUid)}`] = null;
        patch[`rika/state/${key(oldUid)}`] = null;
        patch[`rika/log/${key(oldUid)}`] = null;
      }
      await net.update('', patch);
    },

    // 最初のパスワード（印刷用）。文字のものだけ返す
    async getInitialPasswords() {
      const out = {};
      for (const [sid, pw] of entriesOf(await net.get('initialPw'))) {
        if (typeof pw === 'string') out[sid] = pw;
      }
      return out;
    },

    async clearInitialPassword(studentId) {
      await net.remove(`initialPw/${key(studentId)}`);
    },

    // 組の名簿（出席番号順。同じ番号なら生徒 ID 順）
    async getMembers(classId) {
      return entriesOf(await net.get(`members/${key(classId)}`))
        .filter(([, n]) => isNum(n))
        .map(([studentId, number]) => ({ studentId, number }))
        .sort((a, b) => (a.number - b.number) || (a.studentId < b.studentId ? -1 : 1));
    },

    // その年度の組に入っている生徒（{ 生徒 ID: { classId, number } }）
    async getMembersOfYear(year) {
      const [classes, members] = await Promise.all([net.get('classes'), net.get('members')]);
      const ofYear = new Set(entriesOf(classes)
        .filter(([id, v]) => toClass(id, v).year === year)
        .map(([id]) => id));
      const out = {};
      for (const [classId, list] of entriesOf(members)) {
        if (!ofYear.has(classId)) continue;
        for (const [sid, number] of entriesOf(list)) {
          if (isNum(number)) out[sid] = { classId, number };
        }
      }
      return out;
    },

    // 名簿を変える。members と memberOf を 1 回のルート update で一緒に変える。
    // set: { 生徒 ID: 出席番号 } を置き、remove: [生徒 ID] を外す。変えるものが無ければ書かない
    async saveMembers(classId, { set = {}, remove = [] }) {
      const cid = regularClassId(classId);
      const patch = {};
      for (const [sid, number] of Object.entries(set)) {
        patch[`members/${cid}/${key(sid)}`] = number;
        patch[`memberOf/${key(sid)}/${cid}`] = true;
      }
      for (const sid of remove) {
        patch[`members/${cid}/${key(sid)}`] = null;
        patch[`memberOf/${key(sid)}/${cid}`] = null;
      }
      if (Object.keys(patch).length === 0) return;
      await net.update('', patch);
    },

    // 生徒が入っている組（年度の新しい順）。生徒が読める場所（memberOf/<自分>、classes/<組>、
    // members/<組>/<自分>）だけを読む。classes に無い組（消えた組）は入れない
    async myClasses(studentId) {
      const sid = key(studentId);
      const ids = entriesOf(await net.get(`memberOf/${sid}`))
        .filter(([, v]) => v === true)
        .map(([id]) => id);
      const list = await Promise.all(ids.map(async (id) => {
        const [c, number] = await Promise.all([
          net.get(`classes/${key(id)}`),
          net.get(`members/${key(id)}/${sid}`),
        ]);
        if (!isObj(c)) return null;
        const { year, name } = toClass(id, c);
        return { id, year, name, number: isNum(number) ? number : null };
      }));
      return list.filter((x) => x !== null).sort(byYearThenName);
    },
  };
}
