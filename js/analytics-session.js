// ボタンで開いたタブからの応答だけを受け付ける。更新用トークンは授業ログに残す。
const destination = 'https://rika-analytics.vercel.app';
const linked = new Set();

export function disconnectAnalytics() {
  for (const close of [...linked]) close();
}

export function openAnalytics(event, ctx, url) {
  const { session, auth } = ctx;
  const uid = session?.uid;
  if (ctx.demo || session?.role !== 'teacher' || session.offline || !uid ||
      auth?.user?.uid !== uid || url !== destination + '/' ||
      window.location.origin !== 'https://schooldatahuruyama-lgtm.github.io') return;

  const tab = window.open(url + '#jugyo', '_blank');
  if (!tab) return;
  event.preventDefault();
  let port, timer, busy = false;
  const deadline = setTimeout(close, 30000);
  linked.add(close);
  window.addEventListener('message', ready);
  window.addEventListener('storage', changed);
  window.addEventListener('pagehide', close);

  function changed(e) {
    if (e.key === null || (e.key === 'jugyolog:auth' && !sameUser(e.newValue))) close();
  }
  function sameUser(value) {
    try { return JSON.parse(value)?.uid === uid; } catch { return false; }
  }
  function close() {
    if (!linked.delete(close)) return;
    clearTimeout(deadline);
    clearInterval(timer);
    window.removeEventListener('message', ready);
    window.removeEventListener('storage', changed);
    window.removeEventListener('pagehide', close);
    port?.postMessage({ type: 'end' });
    port?.close();
  }
  function ready(e) {
    if (e.origin !== destination || e.source !== tab || e.data !== 'rika-ready-v1' || !e.ports[0]) return;
    window.removeEventListener('message', ready);
    clearTimeout(deadline);
    port = e.ports[0];
    port.onmessage = ({data}) => {
      if (data === 'end') close();
      if (data === 'renew') send();
    };
    timer = setInterval(() => {
      if (tab.closed || auth.user?.uid !== uid) close();
    }, 5000);
    send();
  }
  async function send() {
    if (busy || !linked.has(close)) return;
    busy = true;
    try {
      if (auth.user?.uid !== uid || tab.closed) return close();
      const token = await auth.getToken();
      if (!linked.has(close) || auth.user?.uid !== uid || tab.closed || !token) return close();
      port.postMessage({ type: 'teacher', uid, token });
    } catch { close(); }
    finally { busy = false; }
  }
}
