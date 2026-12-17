// Lucide の線画。ライブラリや外部通信なしで、オフラインでも表示する。
/*
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
const icons = {
  BookOpen: [['path', {d: 'M12 7v14'}], ['path', {d: 'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z'}]],
  NotebookPen: [['path', {d: 'M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4'}], ['path', {d: 'M2 6h4'}], ['path', {d: 'M2 10h4'}], ['path', {d: 'M2 14h4'}], ['path', {d: 'M2 18h4'}], ['path', {d: 'M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z'}]],
  SquarePen: [['path', {d: 'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7'}], ['path', {d: 'M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z'}]],
  MessageCircle: [['path', {d: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719'}]],
  Keyboard: [['path', {d: 'M10 8h.01'}], ['path', {d: 'M12 12h.01'}], ['path', {d: 'M14 8h.01'}], ['path', {d: 'M16 12h.01'}], ['path', {d: 'M18 8h.01'}], ['path', {d: 'M6 8h.01'}], ['path', {d: 'M7 16h10'}], ['path', {d: 'M8 12h.01'}], ['rect', {width: '20',height: '16',x: '2',y: '4',rx: '2'}]],
  PenLine: [['path', {d: 'M13 21h8'}], ['path', {d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z'}]],
  Gauge: [['path', {d: 'm12 14 4-4'}], ['path', {d: 'M3.34 19a10 10 0 1 1 17.32 0'}]],
  Bookmark: [['path', {d: 'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z'}]],
  Paperclip: [['path', {d: 'm16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551'}]],
  Lightbulb: [['path', {d: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5'}], ['path', {d: 'M9 18h6'}], ['path', {d: 'M10 22h4'}]],
  ChevronDown: [['path', {d: 'm6 9 6 6 6-6'}]],
  ArrowLeft: [['path', {d: 'm12 19-7-7 7-7'}], ['path', {d: 'M19 12H5'}]],
  CalendarDays: [['path', {d: 'M8 2v4'}], ['path', {d: 'M16 2v4'}], ['rect', {width: '18',height: '18',x: '3',y: '4',rx: '2'}], ['path', {d: 'M3 10h18'}], ['path', {d: 'M8 14h.01'}], ['path', {d: 'M12 14h.01'}], ['path', {d: 'M16 14h.01'}], ['path', {d: 'M8 18h.01'}], ['path', {d: 'M12 18h.01'}], ['path', {d: 'M16 18h.01'}]],
  CloudCheck: [['path', {d: 'm17 15-5.5 5.5L9 18'}], ['path', {d: 'M5.516 16.07A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 3.501 7.327'}]],
  CircleAlert: [['circle', {cx: '12',cy: '12',r: '10'}], ['line', {x1: '12',x2: '12',y1: '8',y2: '12'}], ['line', {x1: '12',x2: '12.01',y1: '16',y2: '16'}]],
  CircleX: [['circle', {cx: '12',cy: '12',r: '10'}], ['path', {d: 'm15 9-6 6'}], ['path', {d: 'm9 9 6 6'}]],
  Clock3: [['circle', {cx: '12',cy: '12',r: '10'}], ['path', {d: 'M12 6v6h4'}]],
  CircleDot: [['circle', {cx: '12',cy: '12',r: '10'}], ['circle', {cx: '12',cy: '12',r: '1'}]],
  CircleCheck: [['circle', {cx: '12',cy: '12',r: '10'}], ['path', {d: 'm9 12 2 2 4-4'}]],
  LayoutGrid: [['rect', {width: '7',height: '7',x: '3',y: '3',rx: '1'}], ['rect', {width: '7',height: '7',x: '14',y: '3',rx: '1'}], ['rect', {width: '7',height: '7',x: '14',y: '14',rx: '1'}], ['rect', {width: '7',height: '7',x: '3',y: '14',rx: '1'}]],
  List: [['path', {d: 'M3 5h.01'}], ['path', {d: 'M3 12h.01'}], ['path', {d: 'M3 19h.01'}], ['path', {d: 'M8 5h13'}], ['path', {d: 'M8 12h13'}], ['path', {d: 'M8 19h13'}]],
  Search: [['path', {d: 'm21 21-4.34-4.34'}], ['circle', {cx: '11',cy: '11',r: '8'}]],
  ArrowDownUp: [['path', {d: 'm3 16 4 4 4-4'}], ['path', {d: 'M7 20V4'}], ['path', {d: 'm21 8-4-4-4 4'}], ['path', {d: 'M17 4v16'}]],
  Plus: [['path', {d: 'M5 12h14'}], ['path', {d: 'M12 5v14'}]],
  Send: [['path', {d: 'M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z'}], ['path', {d: 'm21.854 2.147-10.94 10.939'}]],
  Copy: [['rect', {width: '14',height: '14',x: '8',y: '8',rx: '2',ry: '2'}], ['path', {d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'}]],
  Trash2: [['path', {d: 'M10 11v6'}], ['path', {d: 'M14 11v6'}], ['path', {d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6'}], ['path', {d: 'M3 6h18'}], ['path', {d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'}]],
  ChevronRight: [['path', {d: 'm9 18 6-6-6-6'}]],
  MessageCircleQuestion: [['path', {d: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719'}], ['path', {d: 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3'}], ['path', {d: 'M12 17h.01'}]],
  NotebookText: [['path', {d: 'M2 6h4'}], ['path', {d: 'M2 10h4'}], ['path', {d: 'M2 14h4'}], ['path', {d: 'M2 18h4'}], ['rect', {width: '16',height: '20',x: '4',y: '2',rx: '2'}], ['path', {d: 'M9.5 8h5'}], ['path', {d: 'M9.5 12H16'}], ['path', {d: 'M9.5 16H14'}]],
  ChartNoAxesColumn: [['path', {d: 'M5 21v-6'}], ['path', {d: 'M12 21V3'}], ['path', {d: 'M19 21V9'}]],
  Layers: [['path', {d: 'M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z'}], ['path', {d: 'M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12'}], ['path', {d: 'M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17'}]],
  Users: [['path', {d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'}], ['path', {d: 'M16 3.128a4 4 0 0 1 0 7.744'}], ['path', {d: 'M22 21v-2a4 4 0 0 0-3-3.87'}], ['circle', {cx: '9',cy: '7',r: '4'}]],
  GraduationCap: [['path', {d: 'M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z'}], ['path', {d: 'M22 10v6'}], ['path', {d: 'M6 12.5V16a6 3 0 0 0 12 0v-3.5'}]],
  School: [['path', {d: 'M14 21v-3a2 2 0 0 0-4 0v3'}], ['path', {d: 'M18 4.933V21'}], ['path', {d: 'm4 6 7.106-3.79a2 2 0 0 1 1.788 0L20 6'}], ['path', {d: 'm6 11-3.52 2.147a1 1 0 0 0-.48.854V19a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a1 1 0 0 0-.48-.853L18 11'}], ['path', {d: 'M6 4.933V21'}], ['circle', {cx: '12',cy: '9',r: '2'}]],
  Pencil: [['path', {d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z'}], ['path', {d: 'm15 5 4 4'}]],
  FilePenLine: [['path', {d: 'M14.364 13.634a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506l4.013-4.009a1 1 0 0 0-3.004-3.004z'}], ['path', {d: 'M14.487 7.858A1 1 0 0 1 14 7V2'}], ['path', {d: 'M20 19.645V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l2.516 2.516'}], ['path', {d: 'M8 18h1'}]],
  UserRound: [['circle', {cx: '12',cy: '8',r: '5'}], ['path', {d: 'M20 21a8 8 0 0 0-16 0'}]],
  Check: [['path', {d: 'M20 6 9 17l-5-5'}]],
  RotateCcw: [['path', {d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8'}], ['path', {d: 'M3 3v5h5'}]],
  LogOut: [['path', {d: 'm16 17 5-5-5-5'}], ['path', {d: 'M21 12H9'}], ['path', {d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'}]],
  KeyRound: [['path', {d: 'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z'}], ['circle', {cx: '16.5',cy: '7.5',r: '.5',fill: 'currentColor'}]],
  Sparkles: [['path', {d: 'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z'}], ['path', {d: 'M20 2v4'}], ['path', {d: 'M22 4h-4'}], ['circle', {cx: '4',cy: '20',r: '2'}]],
  LibraryBig: [['rect', {width: '8',height: '18',x: '3',y: '3',rx: '1'}], ['path', {d: 'M7 3v18'}], ['path', {d: 'M20.4 18.9c.2.5-.1 1.1-.6 1.3l-1.9.7c-.5.2-1.1-.1-1.3-.6L11.1 5.1c-.2-.5.1-1.1.6-1.3l1.9-.7c.5-.2 1.1.1 1.3.6Z'}]],
  ArrowRight: [['path', {d: 'M5 12h14'}], ['path', {d: 'm12 5 7 7-7 7'}]],
  BookOpenText: [['path', {d: 'M12 7v14'}], ['path', {d: 'M16 12h2'}], ['path', {d: 'M16 8h2'}], ['path', {d: 'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z'}], ['path', {d: 'M6 12h2'}], ['path', {d: 'M6 8h2'}]],
  WifiOff: [['path', {d: 'M12 20h.01'}], ['path', {d: 'M8.5 16.429a5 5 0 0 1 7 0'}], ['path', {d: 'M5 12.859a10 10 0 0 1 5.17-2.69'}], ['path', {d: 'M19 12.859a10 10 0 0 0-2.007-1.523'}], ['path', {d: 'M2 8.82a15 15 0 0 1 4.177-2.643'}], ['path', {d: 'M22 8.82a15 15 0 0 0-11.288-3.764'}], ['path', {d: 'm2 2 20 20'}]],
  Undo2: [['path', {d: 'M9 14 4 9l5-5'}], ['path', {d: 'M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11'}]],
  CircleHelp: [['circle', {cx: '12',cy: '12',r: '10'}], ['path', {d: 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3'}], ['path', {d: 'M12 17h.01'}]],
  Ellipsis: [['circle', {cx: '12',cy: '12',r: '1'}], ['circle', {cx: '19',cy: '12',r: '1'}], ['circle', {cx: '5',cy: '12',r: '1'}]],
};

// 図形の属性は固定の値だけを使う。
function svgNode(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

export function lessonIcon(name, size = 19) {
  const svg = svgNode('svg', { class: 'lesson-icon', width: size, height: size, viewBox: '0 0 24 24',
    'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.95, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  for (const [tag, attrs] of icons[name]) svg.append(svgNode(tag, attrs));
  return svg;
}

// 理解度の数値は 4 が「よく分かった」。読み上げは隣のボタンの文字に任せる。
const faces = {
  4: ['#20a47e', '#d9f7e9', 'M10 19q6 10 12 0'],
  3: ['#4496bd', '#e2f4ff', 'M11 20q5 6 10 0'],
  2: ['#c69829', '#fff4ce', 'M12 21h8'],
  1: ['#df865c', '#ffebdf', 'M11 23Q16 17 21 23'],
};

export function levelFace(level) {
  const [stroke, fill, mouth] = faces[level];
  const eyes = level === 4 ? 'M8 14q2.5-5 5 0m6 0q2.5-5 5 0' : 'M11 12v2m10-2v2';
  const svg = svgNode('svg', { class: 'level-face', width: 30, height: 30, viewBox: '0 0 32 32',
    'aria-hidden': 'true', focusable: 'false' });
  svg.append(svgNode('circle', { cx: 16, cy: 16, r: 13.5, fill, stroke, 'stroke-width': 1.6 }),
    svgNode('path', { d: eyes + mouth, fill: 'none', stroke: '#364764', 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
  return svg;
}
