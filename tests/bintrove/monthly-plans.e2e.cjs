// The BinTrove Account page with monthly and yearly plans, in the built site, on a computer and a phone.
// Sign-in, the database and the home-plan function are all faked; no real account, checkout or charge.
// Usage: node tests/bintrove/monthly-plans.e2e.cjs <plain vite dist dir> <screenshot dir> <supabase-js bundle>
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const [,, DIST, SHOTS, BUNDLE] = process.argv; fs.mkdirSync(SHOTS, { recursive: true });
const ME = '11111111-1111-4111-8111-111111111111', REF = 'mdwuholylehviwezmadf', NOW = Date.parse('2027-02-10T18:00:00Z') / 1000, END = NOW + 20 * 86400;
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.css': 'text/css' };
let fails = 0; const ok = (c, m, x) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const mv = (plan, interval, amount_cents) => ({ plan, interval, amount_cents });
const STARTER = { ok: true, plan: 'starter', interval: 'monthly', amount_cents: 300, past_due: false, renews_at: END, ends_at: null, moves: [mv('home', 'monthly', 700), mv('home_plus', 'monthly', 1000), mv('starter', 'annual', 2400), mv('home', 'annual', 5900), mv('home_plus', 'annual', 8900)] };

async function open(browser, { org, fn = () => ({ ok: true, plan: null }), phone, at = '/', left }) {
  const jwt = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: ME, role: 'authenticated', exp: NOW + 86400, aud: 'authenticated' }) + '.sig';
  const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'test@example.com', user_metadata: {}, app_metadata: { provider: 'email' }, identities: [{ id: '1', provider: 'email' }], created_at: '2026-10-01T00:00:00Z' };
  const row = { id: ME, name: 'Test Home', email: 'test@example.com', owner_id: ME, plan: 'free', kind: 'home', home_plan: 'free', vertical: 'home', verticals_enabled: ['home'], org_type: 'home', account_status: 'active', onboarding_step: 9, created_at: '2026-10-01T00:00:00Z', ...org };
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(id => sessionStorage.setItem('bt_quiet_first_' + id, '1'), ME); // past the one-button first screen
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${REF}-auth-token`, JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: NOW + 86400, user })]);
  if (left) await ctx.addInitScript(k => { if (!sessionStorage.getItem('seen')) { sessionStorage.setItem('seen', '1'); sessionStorage.setItem('bt_checkout', k); } }, left);
  const calls = [], errors = []; let went = null;
  await ctx.route('**/*', async route => {
    const req = route.request(), u = new URL(req.url());
    if (u.hostname === 'bintrove.com') {
      const fp = path.join(DIST, path.extname(u.pathname) ? decodeURIComponent(u.pathname) : '/home-bintrove.html');
      return fs.existsSync(fp) ? route.fulfill({ contentType: TYPES[path.extname(fp)] || 'application/octet-stream', body: fs.readFileSync(fp) }) : route.fulfill({ status: 404, body: '' });
    }
    if (u.hostname === 'esm.sh') return route.fulfill({ contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(BUNDLE) });
    if (u.hostname === 'billing.stripe.com') { went = req.url(); return route.fulfill({ contentType: 'text/html', body: 'Stripe' }); }
    if (u.hostname === `${REF}.supabase.co`) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (b, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
      const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
      if (u.pathname.startsWith('/auth/')) return json(user);
      if (u.pathname === '/functions/v1/home-plan') { const b = JSON.parse(req.postData()); calls.push(b); const r = await fn(b, calls); return r === 'down' ? route.abort() : json(r, r.ok ? 200 : 409); }
      if (u.pathname === '/functions/v1/list-invoices') return json({ invoices: [] });
      if (u.pathname === '/rest/v1/orgs' && req.method() === 'GET') return json(single ? row : [row]);
      return single ? json({ code: 'PGRST116', message: 'none' }, 406) : json([]);
    }
    return route.fulfill({ status: 204, body: '' });
  });
  ctx.setDefaultTimeout(15000);
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.clock.install({ time: new Date(NOW * 1000) }); await page.goto('https://bintrove.com' + at);
  const account = async () => { await page.waitForFunction(() => { const b = [...document.querySelectorAll('.sidebar *')].find(e => /^\W*Account$/.test(e.textContent.trim())); if (b) b.click(); return !!b; });
  await page.getByText('YOUR PLAN', { exact: true }).waitFor(); await page.waitForTimeout(400); }; await account();
  return { ctx, page, row, account, calls, errors, went: () => went, text: () => page.locator('body').innerText(), checkouts: () => page.locator('a[href*="buy.stripe.com"]').evaluateAll(a => a.map(x => x.href)),
    shot: async (n, sel) => { if (sel) await page.locator(sel).first().scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, `${n}-${phone ? 'phone' : 'computer'}.png`) }); } };
}
const sideways = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth);

async function run(browser, phone) {
  const w = phone ? 'phone' : 'computer'; let t, c;
  t = await open(browser, { phone }); c = await t.checkouts();
  ok(c.length === 7 && new Set(c.map(x => x.split('?')[0])).size === 7, `${w}, free home: three yearly, three monthly and Move`, c);
  const cards = await t.page.locator('[data-testid^=bt-plan-]').allInnerTexts();
  ok([['$24 a year', '$3 a month', 'Saves $12'], ['$59 a year', '$7 a month', 'Saves $25'], ['$89 a year', '$10 a month', 'Saves $31']].every((want, i) => want.every(x => cards[i].includes(x)) && cards[i].indexOf('BEST VALUE') < cards[i].indexOf('a year')), `${w}, free home: prices, yearly first as best value`, cards);
  ok(!t.calls.length && !await t.page.getByRole('button', { name: /Manage or cancel/ }).count(), `${w}, free home: nothing about billing`); ok(!await sideways(t.page), `${w}, free home: no sideways scroll`);
  await t.shot('free', '[data-testid=bt-plan-starter]'); ok(!t.errors.length, `${w}, free home: no page errors`, t.errors); await t.ctx.close();

  let now = STARTER;
  t = await open(browser, { phone, org: { home_plan: 'starter', stripe_subscription_id: 'sub_1' }, fn: b => b.action === 'status' ? now : b.action === 'preview' ? { ok: true, due_cents: 5700, at: NOW } : (now = { ...STARTER, plan: 'home', interval: 'annual', amount_cents: 5900, renews_at: NOW + 365 * 86400, moves: [mv('home_plus', 'annual', 8900)] }, { ok: true, plan: 'home', interval: 'annual' }) });
  ok(/\$3 a month\. Renews on March 2, 2027/.test(await t.text()) && !(await t.checkouts()).length, `${w}, paying monthly: price and renewal day, no second checkout`, await t.checkouts());
  ok(/Starter Plan/i.test(await t.page.locator('.sidebar').evaluate(e => e.textContent)) && !/Free Plan/i.test(await t.page.locator('.sidebar').evaluate(e => e.textContent)), `${w}, paying: the menu names the plan, not "Free Plan"`);
  await t.shot('paying', '[data-testid=bt-paid-plan]');
  await t.page.getByRole('button', { name: 'Choose Home', exact: true }).nth(1).click(); await t.page.getByText('You pay $57 today.').waitFor();
  ok(!t.calls.some(x => x.action === 'change'), `${w}: looking at a price charges nothing`); await t.shot('confirm', 'text=You pay $57 today.'); ok(!await sideways(t.page), `${w}, paying: no sideways scroll`);
  await t.page.getByRole('button', { name: 'Keep my plan' }).click(); ok(!t.calls.some(x => x.action === 'change'), `${w}: "Keep my plan" charges nothing`);
  await t.page.getByRole('button', { name: 'Choose Home', exact: true }).nth(1).click(); await t.page.getByRole('button', { name: 'Pay $57 and switch' }).dblclick(); await t.page.getByText("You're now on Home, $59 a year.").waitFor(); await t.page.waitForTimeout(300);
  { const menu = await t.page.locator('.sidebar').evaluate(e => e.textContent); ok(/Home Plan/.test(menu) && !/Starter Plan/.test(menu), `${w}, switched: the menu shows the new plan without a reload`, menu.slice(0, 80)); }
  const ch = t.calls.filter(x => x.action === 'change'); ok(ch.length === 1 && ch[0].plan === 'home' && ch[0].interval === 'annual' && ch[0].due_cents === 5700 && ch[0].at === NOW, `${w}: a double tap switches once, at the price shown`, ch);
  ok(/YOUR PLAN\s+Home\s+\$59 a year/.test(await t.text()), `${w}: the page shows the new plan`); ok(!t.errors.length, `${w}, paying: no page errors`, t.errors); await t.ctx.close();

  t = await open(browser, { phone, org: { home_plan: 'starter', stripe_subscription_id: 'sub_1' }, fn: b => b.action === 'status' ? STARTER : b.action === 'preview' ? { ok: true, due_cents: 400, at: NOW } : b.action === 'portal' ? { ok: true, url: 'https://billing.stripe.com/session/x' } : { ok: false, error: 'card', message: "Your card wasn't charged and your plan hasn't changed." } });
  await t.page.getByRole('button', { name: 'Choose Home', exact: true }).first().click(); await t.page.getByRole('button', { name: 'Pay $4 and switch' }).click(); await t.page.getByRole('alert').waitFor();
  ok(/plan hasn't changed/.test(await t.page.getByRole('alert').innerText()) && /YOUR PLAN\s+Starter/.test(await t.text()), `${w}: a refused card says nothing changed`);
  await t.page.getByRole('button', { name: 'Manage or cancel' }).click(); await t.page.waitForURL(/billing\.stripe\.com/); ok(t.went() === 'https://billing.stripe.com/session/x', `${w}: "Manage or cancel" opens Stripe's page`); await t.ctx.close();

  let looks = 0;
  t = await open(browser, { phone, org: { home_plan: 'starter', stripe_subscription_id: 'sub_1' }, fn: b => b.action === 'status' ? STARTER : b.action === 'preview' ? { ok: true, due_cents: 400, at: NOW + looks++ } : { ok: false, error: 'card', message: "Your card wasn't charged." } });
  for (let i = 0; i < 2; i++) { await t.page.getByRole('button', { name: 'Choose Home', exact: true }).first().click(); await t.page.getByRole('button', { name: 'Pay $4 and switch' }).click(); await t.page.getByRole('alert').waitFor(); }
  const tries = t.calls.filter(x => x.action === 'change').map(x => x.at); ok(tries.length === 2 && tries[0] !== tries[1], `${w}: trying again after a refused card is a new request to Stripe`, tries); await t.ctx.close();

  const arriving = () => t.page.getByTestId('bt-plan-arriving'), subscribe = () => Object.assign(t.row, { home_plan: 'starter', stripe_subscription_id: 'sub_1' });
  t = await open(browser, { phone, at: '/?paid=1', left: 'plan', fn: () => STARTER });
  ok(/Turning on your plan/.test(await arriving().innerText()) && !(await t.checkouts()).length, `${w}, just paid, plan not here yet: no checkout links`, await t.checkouts());
  await t.shot('arriving', '[data-testid=bt-plan-arriving]'); await t.page.reload(); await t.account();
  ok(await arriving().count() === 1 && !(await t.checkouts()).length && !/paid=1/.test(t.page.url()), `${w}, just paid: still no checkout links after a reload`, t.page.url());
  await t.page.clock.fastForward(150000); await t.page.getByText('taking longer than usual').waitFor(); ok(/don't pay again/.test(await arriving().innerText()) && !(await t.checkouts()).length, `${w}, plan is late: says not to pay again`);
  subscribe(); await t.page.clock.fastForward(31000); await t.page.getByText('Change your plan').waitFor(); ok(!await arriving().count() && !(await t.checkouts()).length && /\$3 a month\. Renews/.test(await t.text()), `${w}: the plan shows up without a reload`); ok(!t.errors.length, `${w}, just paid: no page errors`, t.errors); await t.ctx.close();
  t = await open(browser, { phone, at: '/?paid=1', left: 'plan', org: { home_plan: 'move', plan_expires_at: new Date((NOW + 9 * 86400) * 1000).toISOString() } });
  ok(await arriving().count() === 1 && !(await t.checkouts()).length, `${w}, on a Move pass and just bought a plan: waits for the plan`); await t.ctx.close();
  t = await open(browser, { phone, at: '/?paid=1', left: 'move', org: { home_plan: 'move', plan_expires_at: new Date((NOW + 30 * 86400) * 1000).toISOString() } });
  ok(!await arriving().count() && /MOVE PASS ACTIVE/.test(await t.text()) && (await t.checkouts()).length === 6, `${w}, just bought a Move pass: it's on, nothing to wait for`, await t.checkouts()); await t.ctx.close();
  t = await open(browser, { phone, fn: () => STARTER }); subscribe(); await t.page.evaluate(() => window.dispatchEvent(new Event('focus'))); await t.page.getByText('Change your plan').waitFor();
  ok(!(await t.checkouts()).length, `${w}: a tab left open from before the purchase drops its checkout links when it's used again`); await t.ctx.close();

  for (const [name, extra] of [['a plan that renews', {}], ['yearly Home Plus that is ending', { plan: 'home_plus', interval: 'annual', amount_cents: 8900, ends_at: END, moves: [] }]]) {
    t = await open(browser, { phone, org: { home_plan: extra.plan || 'starter', stripe_subscription_id: 'sub_1' }, fn: () => ({ ...STARTER, ...extra }) });
    ok(await t.page.getByTestId('bt-paid-plan').locator('b').count() === 1 && !await t.page.getByTestId('bt-change-after-cancel').count(), `${w}, ${name}: no line about changing after canceling`); await t.ctx.close();
  }
  t = await open(browser, { phone, org: { home_plan: 'starter', stripe_subscription_id: 'sub_1' }, fn: () => ({ ...STARTER, ends_at: END, moves: [] }) });
  ok(await t.page.getByTestId('bt-change-after-cancel').count() === 1 && !await sideways(t.page), `${w}, canceled: says how to change plans`);
  ok(/canceled and ends on March 2, 2027/.test(await t.text()) && !(await t.checkouts()).length && !/Change your plan/.test(await t.text()), `${w}, canceled: shows the last day`); await t.shot('canceled', '[data-testid=bt-paid-plan]'); await t.ctx.close();
  for (const [plan, interval, words] of [
    ['starter', 'monthly', 'Want a bigger plan, or to pay yearly before then? Press the button below and turn your plan back on. Those choices will then show on this page.'],
    ['home', 'monthly', 'Want a bigger plan, or to pay yearly before then? Press the button below and turn your plan back on. Those choices will then show on this page. For a smaller plan, wait until this one ends, then pick it.'],
    ['home_plus', 'monthly', 'Want to pay yearly before then? Press the button below and turn your plan back on. That choice will then show on this page. For a smaller plan, wait until this one ends, then pick it.'],
    ['starter', 'annual', 'Want a bigger plan before then? Press the button below and turn your plan back on. Those choices will then show on this page. To pay monthly, wait until this one ends, then pick it.'],
    ['home', 'annual', 'Want a bigger plan before then? Press the button below and turn your plan back on. That choice will then show on this page. For a smaller plan, or to pay monthly, wait until this one ends, then pick it.'],
  ]) {
    t = await open(browser, { phone, org: { home_plan: plan, stripe_subscription_id: 'sub_1' }, fn: () => ({ ...STARTER, plan, interval, ends_at: END, moves: [] }) });
    const said = await t.page.getByTestId('bt-change-after-cancel').innerText(); ok(said === words, `${w}, canceled ${plan} ${interval}: the right advice`, said);
    if (plan === 'home' && interval === 'monthly') await t.shot('canceled-home', '[data-testid=bt-paid-plan]'); await t.ctx.close();
  }
  t = await open(browser, { phone, org: { home_plan: 'home', stripe_subscription_id: 'sub_1' }, fn: () => 'down' });
  ok(/couldn't load your billing details/.test(await t.text()) && !(await t.checkouts()).length && /YOUR PLAN\s+Home/.test(await t.text()), `${w}, billing can't be reached: says so and offers no second checkout`); await t.ctx.close();
  t = await open(browser, { phone, org: { home_plan: 'home_plus' } }); ok(!(await t.checkouts()).length && !t.calls.length, `${w}, gifted Home Plus: nothing to buy, as before`); await t.ctx.close();
}
(async () => {
  const browser = await chromium.launch(); await Promise.all([run(browser, false), run(browser, true)]);
  await browser.close(); console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
