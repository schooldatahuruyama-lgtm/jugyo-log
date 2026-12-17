// 先生のクラス・単元・授業・記録で使う上部の帯。
import { el, confirmDialog, toast } from '../../ui.js';
import { brand } from './lesson-display.js';
import { lessonIcon } from './lesson-icon.js';

export function teacherNav(ctx, current) {
  let signingOut = false;
  const menu = [['classes', 'クラス', 'Users'], ['units', '単元', 'Layers'], ['lessons', '授業', 'NotebookText'],
    ['review', '記録', 'ChartNoAxesColumn'], ['graduates', '卒業', 'GraduationCap']];
  const bar = el('header', { class: 'topbar topbar-teacher' },
    el('div', { class: 'topbar-title' },
      brand(),
      el('span', { class: 'topbar-sub', text: '先生' })),
    el('nav', { class: 'topbar-menu teacher-menu', 'aria-label': 'メニュー' },
      menu.map(([key, label, icon]) => el('button', {
        type: 'button', class: 'btn',
        'aria-current': current === key ? 'page' : null,
        onclick: () => ctx.navigate(`t-${key}`),
      }, lessonIcon(icon), label))),
    el('button', { type: 'button', class: 'btn teacher-logout', onclick: logout }, lessonIcon('LogOut', 17), 'ログアウト'));

  async function logout() {
    if (signingOut) return;
    signingOut = true;
    try {
      // ログアウトは guard を通らずに移るので、画面の確かめを先に行う。
      if (ctx.okToLeave && !(await ctx.okToLeave())) return;
      if (!bar.isConnected) return;
      const ok = await confirmDialog({
        title: 'ログアウトしますか？',
        body: 'もう一度使うときは、メールアドレスとパスワードを入れます。',
        okLabel: 'ログアウト',
      });
      if (!ok || !bar.isConnected) return;
      for (const button of bar.querySelectorAll('button')) button.disabled = true;
      await ctx.signOutAll();
      if (bar.isConnected) await ctx.navigate('login', {}, { confirmed: true });
    } catch {
      if (bar.isConnected) toast('ログアウトできませんでした。もう一度ためしてください。');
    } finally {
      signingOut = false;
      if (bar.isConnected) {
        for (const button of bar.querySelectorAll('button')) button.disabled = false;
      }
    }
  }

  return bar;
}
