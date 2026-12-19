// 開閉はこの画面だけの状態。入力欄・手書き欄は置き換えない。
import { el } from '../../ui.js';
import { reflectionPrompts } from '../../reflection-logic.js';
import { lessonIcon } from './lesson-icon.js';

export function reflectionHints() {
  const boxes = {};
  const label = el('span', { text: 'ヒントを見る' });
  const toggle = el('button', {
    type: 'button', class: 'hint-toggle', 'aria-expanded': 'false',
    'aria-controls': 'hint-learned hint-question',
    onclick: () => show(toggle.getAttribute('aria-expanded') !== 'true'),
    onkeydown: (event) => {
      if (event.key === 'Escape' && !event.isComposing) show(false);
    },
  }, lessonIcon('Lightbulb', 20), label, lessonIcon('ChevronDown', 17));

  function field(key, input) {
    const box = el('aside', { id: `hint-${key}`, class: 'field-hint-box', hidden: true,
      'aria-label': key === 'learned' ? '分かったことのヒント' : '疑問・身の回りの出来事のヒント' });
    boxes[key] = { box, input, description: input.getAttribute('aria-describedby') };
    return box;
  }

  function setLesson(lesson) {
    const { learned, question, explanation } = reflectionPrompts(lesson);
    const example = (name, opening) => el('p', { class: 'field-example' },
      el('span', { text: name }), el('span', { text: `「${opening}」` }));
    boxes.learned.box.replaceChildren(
      el('p', { class: 'field-prompt' }, lessonIcon('Lightbulb'), el('span', { text: learned[0] })),
      example('書き出しの例', learned[1]));
    boxes.question.box.replaceChildren(example('疑問の例', question), example('説明の例', explanation));
  }

  function show(open) {
    toggle.setAttribute('aria-expanded', String(open));
    label.textContent = open ? 'ヒントを閉じる' : 'ヒントを見る';
    for (const [key, { box, input, description }] of Object.entries(boxes)) {
      box.hidden = !open;
      input.setAttribute('aria-describedby', open ? `hint-${key} ${description}` : description);
    }
    // 下端で押した場合も、何が開いたか見える位置まで移す。
    if (open && boxes.learned.box.getBoundingClientRect().bottom > window.innerHeight - 12) {
      toggle.closest('.lesson-section-band').scrollIntoView({ block: 'start' });
    }
  }

  return { toggle, field, setLesson };
}
