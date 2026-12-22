import test from 'node:test';
import assert from 'node:assert/strict';
import { disconnectAnalytics, openAnalytics } from '../js/analytics-session.js';

const origin = 'https://rika-analytics.vercel.app';
function setup(t) {
  const tab = { closed: false };
  const listeners = new Map();
  const messages = [];
  let opens = 0, prevented = false;
  const auth = { user: { uid: 'owner' }, getToken: async () => 'short-lived' };
  const ctx = { auth, session: { role: 'teacher', uid: 'owner' } };
  const old = globalThis.window;
  globalThis.window = {
    location: { origin: 'https://schooldatahuruyama-lgtm.github.io' },
    open(url) { opens++; assert.equal(url, origin + '/#jugyo'); return tab; },
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name) { listeners.delete(name); }
  };
  t.after(() => {
    disconnectAnalytics();
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  const port = { postMessage: m => messages.push(m), close() {} };
  return {
    ctx, auth, messages, port, listeners,
    open(url = origin + '/') { openAnalytics({ preventDefault() { prevented = true; } }, ctx, url); },
    ready(change = {}) { listeners.get('message')?.({ data: 'rika-ready-v1', origin, source: tab, ports: [port], ...change }); },
    opened: () => opens > 0 || prevented
  };
}
test('先生用の本番リンクでのみ連携する', t => {
  const x = setup(t);
  x.open('https://example.com/');
  x.ctx.demo = true;
  x.open();
  x.ctx.demo = false;
  x.ctx.session.role = 'student';
  x.open();
  assert.equal(x.opened(), false);
});
test('送信元と開いたタブを確認し、更新とログアウトを伝える', async t => {
  const x = setup(t);
  x.open();
  x.ready({ origin: 'https://example.com' });
  x.ready({ source: {} });
  await Promise.resolve();
  assert.deepEqual(x.messages, []);
  x.ready();
  await Promise.resolve();
  assert.deepEqual(x.messages, [{ type: 'teacher', uid: 'owner', token: 'short-lived' }]);
  x.auth.getToken = async () => 'renewed';
  x.port.onmessage({ data: 'renew' });
  await Promise.resolve();
  assert.equal(x.messages[1].token, 'renewed');
  x.listeners.get('storage')({key:'jugyolog:auth',newValue:null});
  assert.equal(x.messages[2].type, 'end');
  assert.equal(x.listeners.size, 0);
});
test('取得中にアカウントが切り替わったら送らない', async t => {
  const x = setup(t);
  x.open();
  x.ready();
  x.auth.user = { uid: 'other' };
  await Promise.resolve();
  assert.deepEqual(x.messages, [{type:'end'}]);
});
