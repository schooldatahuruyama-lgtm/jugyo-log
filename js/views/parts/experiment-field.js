import { el } from '../../ui.js';
import { CONFIG } from '../../config.js';
import { CER, fieldMax, FIELD_LABELS } from '../../experiment-logic.js';
import { lessonIcon as icon } from './lesson-icon.js';

const prompts = {
  prediction: {
    ask: 'どうなると思う？', placeholder: '予想と、そう考えた理由を書こう。',
    cue: '変えるものと、変わりそうなものは何かな？ 前に学んだことや、生活の中で見たことも手がかりになるよ。',
    frame: '〜を変えると、〜になると思う。なぜなら、〜。', start: '私の予想は、',
  },
  result: {
    ask: 'どんな結果になった？', placeholder: '測った値や、見えた変化を書こう。',
    cue: '何を変えたとき、何が起きたかな？ 数字には単位もつけよう。理由は考察に書けるよ。',
    frame: '〜のときは、〜だった。〜に変えると、〜になった。', start: '実験の結果、',
  },
  claim: {
    ask: '何が分かった？', placeholder: '実験の問いに、自分の言葉で答えよう。',
    cue: '実験で確かめたかったことは何かな？ 予想と違っていても、結果から分かったことを書こう。',
    frame: 'この実験から、〜と分かった。', start: 'この実験から、',
  },
  evidence: {
    ask: 'どの結果からそう言える？', placeholder: '主張を支える数値や、観察した変化を書こう。',
    cue: '上の「結果」を見返して、主張を支える部分を選ぼう。条件ごとの違いは、色や測った値でどう表せるかな？',
    frame: '〜のときは〜だった。一方、〜のときは〜だった。', start: '実験では、',
  },
  reasoning: {
    ask: 'なぜその結果からそう言える？', placeholder: '学んだことを使って、証拠と主張をつなごう。',
    cue: '知っている性質やきまりを使うと、観察した変化は何を意味するかな？ 変えた条件と、そろえた条件にも注目しよう。',
    frame: '〜には、〜という性質がある。だから、〜と考えられる。', start: 'これまでに学んだように、',
  },
  discussion: {
    ask: '自分の言葉でまとめよう', placeholder: '実験の結果をもとに、考えたことを書こう。',
    cue: '何が分かった？ どの結果からそう言える？ なぜその結果からそう言える？ 読む人にもつながりが伝わるか、確かめてみよう。',
    frame: '〜と分かった。実験では〜だった。〜なので、〜と考えた。', start: '実験の結果から、',
  },
};

export function fieldBadge(key) {
  const name = FIELD_LABELS[key];
  if (!CER.includes(key)) return el('span', { text: name });
  const letter = key[0].toUpperCase();
  return el('span', { class: 'cer-badge cer-' + letter, title: { C: 'Claim', E: 'Evidence', R: 'Reasoning' }[letter] },
    el('b', { text: letter }), name);
}

export function experimentField({ key, ink, onEdit, writeText, tools = null, table = null }) {
  const prompt = prompts[key];
  const label = FIELD_LABELS[key];
  const id = 'student-record-' + key;
  const max = fieldMax(key);
  const count = el('p', { id: id + '-count', class: 'small student-record-count' });
  const input = el('textarea', { id, maxlength: max, placeholder: prompt.placeholder,
    rows: key === 'discussion' ? 6 : CER.includes(key) ? 2 : 4, oninput: edited });
  const text = el('div', {}, input, count);
  const use = el('button', { type: 'button', class: 'lab-button stem-button',
    'aria-label': label + 'の書き出しを入れる', onclick: () => {
      writeText();
      input.focus();
      const pos = input.selectionStart;
      if (input.value.slice(0, pos).endsWith(prompt.start) || input.value.length + prompt.start.length > max) return;
      input.setRangeText(prompt.start, pos, pos, 'end');
      edited();
    } }, '書き出しを入れる', icon('Plus', 15));
  const hintBox = el('aside', { id: id + '-hint', class: 'field-hint-box lab-hint', hidden: true },
    el('p', { class: 'field-prompt' }, icon('Lightbulb', 17), el('span', { text: prompt.cue })),
    el('p', { class: 'field-example' }, el('span', { text: '文の形' }), el('span', { text: prompt.frame })),
    el('div', { class: 'lab-stem' }, el('span', { text: prompt.start }), use));
  const hintLabel = el('span');
  const toggle = el('button', { type: 'button', class: 'hint-toggle', 'aria-controls': id + '-hint',
    onclick: () => {
      showHint(hintBox.hidden);
      if (!hintBox.hidden && hintBox.getBoundingClientRect().bottom > window.innerHeight - 12) {
        node.scrollIntoView?.({ block: 'start' });
      }
    } }, icon('Lightbulb', 17), hintLabel, icon('ChevronDown', 15));
  const node = el('div', { class: 'lab-field lab-' + key,
    onkeydown: (ev) => {
      if (ev.key === 'Escape' && !ev.isComposing && !hintBox.hidden) { showHint(false); toggle.focus(); }
    } },
  el('div', { class: 'lab-prompt' },
    el('label', { for: id }, CER.includes(key) ? fieldBadge(key) : null, el('span', { text: prompt.ask })), toggle),
  hintBox, tools, table, text, ink.node);

  function showHint(show) {
    hintBox.hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    toggle.setAttribute('aria-label', label + 'のヒントを' + (show ? '閉じる' : '見る'));
    hintLabel.textContent = show ? '閉じる' : 'ヒント';
    input.setAttribute('aria-describedby', id + '-count' + (show ? ' ' + id + '-hint' : ''));
  }
  function updateCount() {
    const remaining = max - input.value.length;
    count.textContent = remaining > CONFIG.recordTextMax - CONFIG.recordCountFrom ? ''
      : remaining === 0 ? 'これ以上は書けません' : `あと ${remaining} 文字`;
    use.disabled = remaining < prompt.start.length;
  }
  function edited() { updateCount(); onEdit(input.value); }
  showHint(false);
  return {
    node,
    set(value) { if (input.value !== value) input.value = value; updateCount(); },
    showInk(show, visible) {
      text.hidden = show;
      ink.node.hidden = !show;
      if (show && visible) void ink.show();
    },
  };
}
