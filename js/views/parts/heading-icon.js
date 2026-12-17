// 見出しの飾り。内容は隣の文字で伝える。
import { el } from '../../ui.js';
import { lessonIcon } from './lesson-icon.js';

const symbols = { teacher: 'BookOpen', mine: 'NotebookPen', reflect: 'SquarePen', reply: 'MessageCircle' };

export function headingIcon(kind) {
  const color = kind === 'reply' ? 'teacher' : kind;
  return el('span', { class: `lesson-section-icon lesson-section-icon-${color}`, 'aria-hidden': 'true' },
    lessonIcon(symbols[kind], 24));
}
