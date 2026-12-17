// ローカルで確認用のサーバーを起動して使う。練習モード・架空のデータのみ。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function check(browser) {
  const page = await browser.newPage({ locale: 'ja-JP', viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ?
    route.continue() : route.abort());
  await page.addInitScript(() => {
    const d = new Date();
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    const monday = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(v => String(v).padStart(2, '0')).join('-');
    const prev = new Date(d);
    prev.setDate(prev.getDate() - 1);
    const before = [prev.getFullYear(), prev.getMonth() + 1, prev.getDate()].map(v => String(v).padStart(2, '0')).join('-');
    const state = record => ({ v: 1, updatedAt: Date.now(), json: JSON.stringify({ profile: { id: 'sample' }, record }) });
    const data = {
      classes: { c1: { year: 2026, name: '２年１組' }, c2: { year: 2026, name: '２年２組' } },
      members: { c1: { 's26-003': 3, 's26-001': 1, 's26-002': 2, 's26-004': 4 } },
      accounts: { u1: 's26-001', u2: 's26-002', u3: 's26-003', u4: 's26-004' },
      rika: { classUnit: { c1: 'light' }, state: {
        u1: state({
          studyIndex: {
            'reflect-1': [[before, '', 1, 0], [monday, before, 1, 1], [monday, '', 2, 1]],
            'straight-1': [[monday, '', 1, 1]], 'bas-1': [[monday, '', 2, 0]],
          },
          studyDays: { [before]: { 'a:reflect-1': 120000 }, [monday]: { 'a:reflect-1': 124000, 'b:reflect-1': 60000, 'a:straight-1': 60000 } },
          studyCounts: { monday, rows: { 'reflect-1': [3,2], 'straight-1': [1,1], 'bas-1': [2,0] } },
          studyTime: { monday, rows: { 'a:reflect-1': 124000, 'b:reflect-1': 60000, 'a:straight-1': 60000 } } }),
        u2: state({ studyCounts: { monday, rows: { 'straight-1': [1,0] } },
          studyTime: { monday, rows: { 'a:straight-1': 30000 } } }),
        u3: state({ studyCounts: { monday: '2000-01-03', rows: { 'reflect-1': [5,5] } } }),
      } },
    };
    localStorage.setItem('jugyolog:demo:auth', JSON.stringify({ uid: 'demo-teacher' }));
    localStorage.setItem('jugyolog:demo:db', JSON.stringify(data));
  });
  await page.goto('http://127.0.0.1:8767/?demo=1#/t');
  const toggle = page.getByRole('button', { name: '２年１組 の学習記録を見る' });
  await toggle.click();
  const panel = page.locator('.rika-week:visible');
  const rows = panel.locator('tbody tr');
  await rows.first().waitFor();
  const text = () => rows.first().locator('td').allTextContents();
  assert.deepEqual(await text(), ['4分','4問','75%（3/4）']);
  assert.deepEqual(await rows.nth(1).locator('td').allTextContents(), ['１分未満','1問','0%（0/1）']);
  assert.match(await rows.nth(2).innerText(), /期間データなし/);
  assert.match(await rows.nth(3).innerText(), /記録なし/);
  await panel.getByLabel('集計する領域').selectOption('reflect');
  assert.deepEqual(await text(), ['3分','3問','67%（2/3）']);
  await panel.getByRole('button', {name:'更新'}).click();
  await rows.first().waitFor();
  assert.deepEqual(await text(), ['3分','3問','67%（2/3）']);
  const from = panel.getByLabel('開始日');
  const to = panel.getByLabel('終了日');
  const preset = panel.getByLabel('集計期間');
  const monday = await from.inputValue();
  await preset.selectOption('last');
  assert.deepEqual(await text(), ['2分','1問','0%（0/1）']);
  const sunday = await to.inputValue();
  await from.fill(monday);
  assert.equal(await rows.count(), 0);
  assert.match(await panel.getByRole('alert').innerText(), /終了日/);
  await to.fill(monday);
  assert.deepEqual(await text(), ['3分','3問','67%（2/3）']);
  await from.fill(sunday);
  assert.equal(await preset.inputValue(), 'custom');
  assert.deepEqual(await text(), ['5分','3問','33%（1/3）']);
  await panel.getByRole('button', { name:'更新' }).click();
  await rows.first().waitFor();
  assert.equal(await from.inputValue(), sunday);
  assert.deepEqual(await text(), ['5分','3問','33%（1/3）']);
  for (const width of [320,390,768,1200]) {
    await page.setViewportSize({width,height:844});
    await panel.scrollIntoViewIfNeeded();
    assert.ok(await panel.evaluate(e => e.scrollWidth <= e.clientWidth), '横幅 ' + width);
    if (process.env.WEEK_SHOTS) await panel.screenshot({ path: process.env.WEEK_SHOTS + '/week-' + width + '.png' });
  }
  await preset.selectOption('week');
  await panel.getByLabel('集計する単元').selectOption('');
  assert.deepEqual(await text(), ['4分','6問','50%（3/6）']);
  assert.ok(await panel.getByLabel('集計する領域').isDisabled());
  await page.getByRole('button',{name:'２年２組 の学習記録を見る'}).click();
  await panel.getByText('このクラスに生徒はまだいません。').waitFor();
  assert.equal(await page.locator('.rika-week-table').count(),0);
  await page.getByRole('button',{name:'２年２組 の学習記録を閉じる'}).click();
  assert.equal(await panel.count(),0);
  assert.deepEqual(errors, []);
  console.log('週集計の画面確認 OK');
}
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium'});
  try { await check(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
