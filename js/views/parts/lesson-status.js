// 先生の一覧と編集画面で、同じ印と文字で配信状況を伝える。
import { el } from '../../ui.js';

export function lessonStatus(draft) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', draft
    ? 'M4 15.5 16.5 3a2 2 0 0 1 2.8 0L21 4.7a2 2 0 0 1 0 2.8L8.5 20 3 21z M14 5.5l4.5 4.5'
    : 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7 12l3.5 3.5L17 9');
  svg.append(path);
  return el('span', { class: `lesson-status ${draft ? 'is-draft' : 'is-published'}` },
    svg, draft ? '下書き' : '配信済み');
}
