// 授業の設定と生徒の記録は別に扱う。手書きの目録は既存の ink 以下に置く。
import { CONFIG } from './config.js';

const limits = CONFIG.experiment;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';

export const CER = ['claim', 'evidence', 'reasoning'];
export const EXPERIMENT_FIELDS = ['prediction', 'result', ...CER, 'discussion'];
export const FIELD_LABELS = {
  prediction: '予想', result: '結果', claim: '主張', evidence: '証拠', reasoning: '理由付け', discussion: '考察（自由記述）',
};

export function experimentSetting(value) {
  if (!isObj(value) || typeof value.question !== 'string') return null;
  return { question: value.question.trim().slice(0, limits.questionMax) };
}

export function fieldMax(field) {
  return field === 'discussion' ? limits.discussionMax : CONFIG.recordTextMax;
}

export function emptyTable() {
  const row = () => ({ left: '', right: '' });
  return { headings: { left: '条件', right: '結果' }, r1: row(), r2: row(), r3: row() };
}

function normalizeTable(value) {
  if (!isObj(value) || !isObj(value.headings)) return null;
  const row = (v) => ({ left: text(v?.left, limits.cellMax), right: text(v?.right, limits.cellMax) });
  const table = { headings: row(value.headings) };
  let last = 1;
  for (let i = 1; i <= limits.rows; i++) {
    if (isObj(value['r' + i])) last = i;
  }
  for (let i = 1; i <= last; i++) table['r' + i] = row(value['r' + i]);
  return table;
}

export function tableRows(table) {
  if (!table) return [];
  return Object.keys(table).filter((k) => k !== 'headings').map((k) => table[k]);
}

export function rowFilled(row) {
  return Boolean(row.left.trim() || row.right.trim());
}

export function combinedText(experiment) {
  return CER.map((key) => experiment[key].trim()).filter(Boolean).join('\n');
}

export function normalizeExperiment(value) {
  if (!isObj(value)) return null;
  const result = { mode: value.mode === 'free' ? 'free' : 'cer', freeEdited: value.freeEdited === true };
  for (const key of EXPERIMENT_FIELDS) result[key] = text(value[key], fieldMax(key));
  const table = normalizeTable(value.table);
  if (table) result.table = table;
  return result;
}

// 自分で自由記述を直すまでは最新の3欄を引き継ぐ。編集した文章は自動で分解・上書きしない。
export function changeForm(value, mode) {
  const next = { ...value, mode };
  if (mode === 'free' && !next.freeEdited) next.discussion = combinedText(next);
  return next;
}

export function hasExperiment(record) {
  return Boolean(record?.experiment || EXPERIMENT_FIELDS.some((key) => record?.ink?.[key]));
}

export function discussionFields(experiment) {
  return experiment?.mode === 'free' ? ['discussion'] : CER;
}

// 記録が手書きだけの場合も対象にする。見返しと先生の閲覧には選択中の考察を使う。
export function experimentEntries(experiment, ink) {
  const fields = ['prediction', 'result', ...discussionFields(experiment)];
  return fields.map((key) => {
    const value = experiment?.[key] || '';
    const table = key === 'result' && tableRows(experiment?.table).some(rowFilled) ? experiment.table : null;
    return { key, label: FIELD_LABELS[key], value, table, ink: ink?.[key] };
  }).filter((entry) => entry.value.trim() || entry.table || entry.ink);
}
