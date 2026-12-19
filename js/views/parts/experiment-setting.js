// 通常の授業では今までのメモ欄を使う。実験の問いは空でも保存できる。
import { CONFIG } from '../../config.js';
import { el } from '../../ui.js';
import { experimentSetting } from '../../experiment-logic.js';

export function experimentSettingField() {
  const enabled = el('input', { type: 'checkbox', id: 'lesson-experiment', onchange: sync });
  const prompt = el('input', { type: 'text', id: 'experiment-question', maxlength: CONFIG.experiment.questionMax,
    placeholder: '例　葉でデンプンがつくられるためには光が必要だろうか？' });
  const details = el('div', { class: 'experiment-question', hidden: true },
    el('label', { class: 'label', for: 'experiment-question', text: '実験の問い（任意）' }), prompt);
  const node = el('div', { class: 'field experiment-setting' },
    el('label', { class: 'check-row' }, enabled, el('strong', { text: '実験の記録を使う' })),
    el('p', { class: 'small muted', text: '生徒が予想・結果・考察を書けます。考察は主張・証拠・理由付けの3欄と自由記述を切り替えられます。' }),
    details);
  function sync() { details.hidden = !enabled.checked; }
  return {
    node,
    set(value) {
      enabled.checked = !!value;
      prompt.value = value?.question || '';
      sync();
    },
    get: () => enabled.checked ? experimentSetting({ question: prompt.value }) : null,
  };
}
