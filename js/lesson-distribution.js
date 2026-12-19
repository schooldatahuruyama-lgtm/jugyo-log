// 先生の一覧、配信状況、配信前の確認で同じまとまりと判定を使う。
import { distributionKey, distributionRows, materialList } from './lesson-logic.js';
import { lessonTerms } from './term-logic.js';
import { linkList } from './link-logic.js';

export function lessonDifferences(source, other) {
  const different = [];
  if (source.title !== other.title) different.push('授業名');
  if (source.date !== other.date) different.push('授業日');
  if (source.unitId !== other.unitId) different.push('単元');
  if (source.experiment?.question !== other.experiment?.question) different.push('実験の記録');
  const files = (l) => materialList(l.materials).map((m) => [m.kind, m.type, m.fileId, m.name]);
  const terms = (l) => lessonTerms(l).map((t) => t.text).sort();
  const links = (l) => linkList(l.links).map((v) => [v.url, v.title]);
  for (const [label, values] of [['資料', files], ['用語', terms], ['リンク', links]]) {
    if (JSON.stringify(values(source)) !== JSON.stringify(values(other))) different.push(label);
  }
  return different;
}

// すでに一覧に出したクラスは再利用できる。ほかのクラスは同時に2組まで読む。
export async function readDistributions(repo, classes, active, loaded = null) {
  const drafts = repo.forDrafts();
  const failed = new Set();
  const pending = classes.filter((c) => c.id !== loaded?.classId);
  const lessons = [...(loaded?.lessons || [])];
  async function readNext() {
    while (pending.length && active()) {
      const cls = pending.shift();
      try {
        const [sent, unsent] = await Promise.all([repo.listLessons(cls.id), drafts.listLessons(cls.id)]);
        lessons.push(...sent, ...unsent.map((lesson) => ({ ...lesson, draft: true })));
      } catch { failed.add(cls.id); }
    }
  }
  await Promise.all([readNext(), readNext()]);
  if (!active()) return null;
  // 取得の順番によってコピー元が変わらないようにする。
  const order = new Map(classes.map((c, i) => [c.id, i]));
  lessons.sort((a, b) => order.get(a.classId) - order.get(b.classId));
  const rows = distributionRows(lessons);
  const seen = new Set();
  const ambiguous = new Set([null]);
  const groups = new Map();
  for (const group of rows) {
    const key = distributionKey(group.values().next().value);
    if (seen.has(key)) ambiguous.add(key);
    seen.add(key);
    for (const lesson of group.values()) groups.set(lesson, group);
  }
  function destinations(group) {
    const uncertain = ambiguous.has(distributionKey(group.values().next().value));
    return classes.map((cls) => {
      const lesson = group.get(cls.id);
      const state = lesson ? (lesson.draft ? 'draft' : 'sent') : failed.has(cls.id) || uncertain ? 'unknown' : 'new';
      return { cls, lesson, state };
    });
  }
  return { rows, groups, failed, destinations };
}

// 作成済みのクラスはその授業のまま。未作成のクラスを選んだ場合のみコピー元を決める。
export function distributionSource(rows) {
  return rows.find((r) => r.state === 'draft') || rows.find((r) => r.state === 'sent');
}
