// Browser check of join-code end dates (Settings + invite page) against a MOCKED backend. No real accounts, codes or writes.
// Build with `npm run build`, and the library bundle with tests/bintrove/build-bundle.mjs.
// Usage: node tests/join-code/join-code.e2e.cjs <dist dir> <screenshot dir> <supabase-js bundle>
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const [,, DIST, SHOTS, BUNDLE] = process.argv;
const UMD = path.join(__dirname, '../../node_modules/@supabase/supabase-js/dist/umd/supabase.js');
const ME = '11111111-1111-4111-8111-111111111111', REF = 'ldmmphwivnnboyhlxipl', NOW = '2027-01-10T18:00:00Z';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.css': 'text/css' };
let fails = 0; const check = (c, m, x) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const code = (id, join_code, expires_at, created_at) => ({ id, org_id: ME, role: 'crew', invite_type: 'code', is_permanent: true, join_code, expires_at, created_at, accepted_at: null, token: 't' + id });

async function open(browser, { host = 'theatre4u.org', url = '/', signedIn = true, codes = [], lookup = null, lookupFails = false, joinResult = { success: true, org_name: 'Test Program', role: 'crew' }, phone = false, noOrg = false }) {
  const db = { codes: codes.map(c => ({ ...c })), writes: [], signups: 0, joins: 0, dialogs: [] };
  const now = Math.floor(Date.parse(NOW) / 1000);
  const jwt = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: ME, role: 'authenticated', exp: now + 86400 * 40, aud: 'authenticated' }) + '.sig';
  const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'test@example.com', user_metadata: {}, app_metadata: { provider: 'email' }, identities: [{ id: '1', provider: 'email' }], created_at: '2026-10-01T00:00:00Z' };
  const session = { access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 86400 * 40, expires_at: now + 86400 * 40, user };
  const row = { id: ME, name: 'Test Program', email: 'test@example.com', owner_id: ME, plan: 'pro', created_at: '2026-10-01T00:00:00Z', onboarding_step: 9, vertical: 'theatre', verticals_enabled: ['theatre'], org_type: 'school' };
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 860 }, timezoneId: 'America/Los_Angeles' });
  if (signedIn) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${REF}-auth-token`, JSON.stringify(session)]);
  await ctx.route('**/*', async route => {
    const req = route.request(), u = new URL(req.url());
    if (u.hostname === host) {
      const f = path.extname(u.pathname) ? u.pathname : host.includes('artstracker') ? '/home-artstracker.html' : '/home-theatre4u.html';
      const fp = path.join(DIST, decodeURIComponent(f));
      return fs.existsSync(fp) ? route.fulfill({ contentType: TYPES[path.extname(fp)] || 'application/octet-stream', body: fs.readFileSync(fp) }) : route.fulfill({ status: 404, body: '' });
    }
    if (u.hostname === 'esm.sh') return route.fulfill({ contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(BUNDLE) });
    if (u.hostname === 'cdn.jsdelivr.net' && u.pathname.includes('supabase-js')) return route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(UMD) });
    if (u.hostname === `${REF}.supabase.co`) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (b, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
      const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
      if (u.pathname === '/auth/v1/signup') { db.signups++; return json({ ...session }); }
      if (u.pathname.startsWith('/auth/')) return json(u.pathname.endsWith('/token') ? session : user);
      if (u.pathname.endsWith('/rpc/get_team_invite')) return lookupFails ? json({ message: 'down' }, 500) : json(lookup ? [lookup] : []);
      if (u.pathname.endsWith('/rpc/accept_team_invite_by_code')) { db.joins++; return json(joinResult); }
      if (u.pathname === '/rest/v1/org_invites') {
        if (req.method() === 'GET') return json(db.codes);
        const body = req.postDataJSON(); db.writes.push({ method: req.method(), search: u.search, body });
        if (req.method() === 'POST') { const r = { ...code('new', 'NEW-222', body.expires_at, NOW), ...body }; db.codes.unshift(r); return json(single ? r : [r], 201); }
        if (req.method() === 'PATCH') { db.codes.forEach(c => { if (c.id !== 'new') Object.assign(c, body); }); return route.fulfill({ status: 204, headers: cors }); }
      }
      if (u.pathname === '/rest/v1/orgs' && req.method() === 'GET' && !noOrg) return json(single ? row : [row]);
      return single ? json({ code: 'PGRST116', message: 'none' }, 406) : json([]);
    }
    return route.fulfill({ status: 204, body: '' });
  });
  ctx.setDefaultTimeout(6000);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { db.dialogs.push(d.message()); d.accept(); });
  await page.clock.install({ time: new Date(NOW) });
  await page.goto(`https://${host}${url}`);
  return { ctx, page, errors, db };
}
const settings = async (p, phone) => {
  if (phone) await p.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /Settings/.test(b.textContent)));
  if (phone) await p.evaluate(() => [...document.querySelectorAll('button')].find(b => /Settings$/.test(b.innerText.trim()) || /Settings/.test(b.textContent))?.click());
  else await p.getByRole('button', { name: /^(⚙️\s*)?Settings$/ }).first().click();
  await p.getByRole('heading', { name: /Your Backstage Team/ }).waitFor(); await p.waitForTimeout(600);
};
const shot = async (p, n) => { const c = p.getByText('Join Code — For Groups').locator('..'); await c.scrollIntoViewIfNeeded(); await c.screenshot({ path: path.join(SHOTS, n + '.png') }); };
const text = p => p.locator('body').innerText();

(async () => {
  const b = await chromium.launch();
  { // no code yet
    const { ctx, page, errors, db } = await open(b, {}); await settings(page);
    check(/A join code lasts 6 months/.test(await text(page)), 'no code: says how long a code lasts');
    await shot(page, 'settings-none');
    await page.getByRole('button', { name: /Create Join Code/ }).click(); await page.getByText('NEW-222', { exact: true }).waitFor();
    check(/works through July 10, 2027/.test(await text(page)), 'new code: end date shown', (await text(page)).match(/works through[^.]*/));
    check(!/Expires in 30 days/.test(await text(page)), 'the wrong "30 days" line is gone');
    check(db.dialogs.length === 0, 'first code: no replace warning'); await page.waitForTimeout(3700); await shot(page, 'settings-live');
    check(!errors.length, 'no page errors', errors); await ctx.close();
  }
  { // live code, replaced
    const { ctx, page, db } = await open(b, { codes: [code('1', 'LIV-111', '2027-06-01T06:59:59Z', '2026-12-01T00:00:00Z')] }); await settings(page);
    check(!/LIV-111/.test(await text(page)), 'live code stays hidden until asked for');
    await page.getByRole('button', { name: /Show Join Code/ }).click();
    check(/works through May 31, 2027/.test(await text(page)), 'live code: end date shown');
    await page.evaluate(() => { window.open = () => ({ document: { write: h => { window.__sheet = h; }, close() {} }, print() {} }); });
    await page.getByRole('button', { name: /Print/ }).click();
    check(/works through May 31, 2027/.test(await page.evaluate(() => window.__sheet)), 'printed sheet carries the end date');
    await page.getByRole('button', { name: 'Create New Code' }).click(); await page.getByText('NEW-222', { exact: true }).waitFor(); await page.waitForTimeout(300);
    check(/printed QR sheets will stop working/.test(db.dialogs[0] || ''), 'replacing warns about printed sheets', db.dialogs);
    const w = db.writes; check(w.length === 2 && w[0].method === 'POST' && w[1].method === 'PATCH', 'makes the new code before ending the old one', w);
    check(w[1] && /id=neq.new/.test(w[1].search) && /invite_type=eq.code/.test(w[1].search) && w[1].search.includes('org_id=eq.' + ME) && w[1].body.is_permanent === false, 'ends only this program\'s other codes, never email invites', w[1]);
    await ctx.close();
  }
  { // ending soon
    const { ctx, page } = await open(b, { codes: [code('1', 'SOO-111', '2027-01-16T07:59:59Z', '2026-05-01T00:00:00Z')] }); await settings(page);
    check(/stops working after January 15, 2027/.test(await text(page)), 'two weeks out: warning with the date'); await shot(page, 'settings-soon'); await ctx.close();
  }
  for (const phone of [false, true]) { // expired
    const { ctx, page, db } = await open(b, { phone, codes: [code('1', 'OLD-111', '2027-01-05T08:00:00Z', '2026-05-01T00:00:00Z')] }); await settings(page, phone);
    const t = await text(page), tag = phone ? ' (phone)' : '';
    check(/stopped working on January 5, 2027/.test(t) && !/OLD-111/.test(t), 'expired: says so and hides the dead code' + tag);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'fits the screen' + tag);
    await shot(page, 'settings-expired' + (phone ? '-phone' : ''));
    await page.getByRole('button', { name: /Create New Join Code/ }).click(); await page.getByText('NEW-222', { exact: true }).waitFor();
    check(db.dialogs.length === 0, 'expired: no needless warning' + tag); await ctx.close();
  }
  const found = { role: 'crew', email: null, org_id: ME, org_name: 'Test Program', verticals: ['theatre'], accepted_at: null };
  const vis = p => p.evaluate(() => ['loading', 'main', 'success', 'invite-error'].filter(i => document.getElementById(i).style.display !== 'none').join());
  const inv = async o => { const r = await open(b, { signedIn: false, url: '/invite.html?code=OLD-111', ...o }); await r.page.waitForTimeout(900); return r; };
  for (const host of ['theatre4u.org', 'artstracker.org']) {
    const { ctx, page, errors } = await inv({ host });
    const t = await text(page);
    check(await vis(page) === 'invite-error' && /This join code no longer works/.test(t) && /Ask your director for a new code/.test(t), `${host}: expired code stops before signup`, t);
    check(t.includes(host.includes('arts') ? 'sign in at ArtsTracker' : 'sign in at Theatre4u'), `${host}: right brand`); check(!errors.length, `${host}: no page errors`, errors);
    await page.screenshot({ path: path.join(SHOTS, 'invite-expired-' + host + '.png') }); await ctx.close();
  }
  { const { ctx, page, db } = await inv({ signedIn: true }); check(await vis(page) === 'invite-error' && db.joins === 0, 'expired code while signed in: same message'); await ctx.close(); }
  { const { ctx, page } = await inv({ lookupFails: true }); const t = await text(page); check(/try the link again/.test(t) && !/no longer works/.test(t), 'connection trouble is not called expired', t); await ctx.close(); }
  const signup = async p => { await p.fill('#su-name', 'Sam'); await p.fill('#su-email', 'sam@example.com'); await p.fill('#su-pass', 'secret12'); await p.click('#su-btn'); await p.waitForTimeout(700); };
  { const { ctx, page, db } = await inv({ lookup: found }); check(await vis(page) === 'main', 'live code: signup form'); await signup(page); check(await vis(page) === 'success' && db.joins === 1, 'live code: joins'); await ctx.close(); }
  { const { ctx, page } = await inv({ lookup: found, joinResult: { error: 'Code not found or expired. Check the code and try again.' } }); await signup(page);
    check(await vis(page) === 'invite-error' && !/You're in!/.test(await text(page)), 'code ends mid-signup: no false "You\'re in"', await vis(page)); await ctx.close(); }
  { // brand-new Google user with an expired code on the main site
    const { ctx, page } = await open(b, { noOrg: true, url: '/?code=OLD-111', joinResult: { error: 'Code not found or expired.' } }); await page.waitForTimeout(2500);
    check(/join code isn't working/.test(await text(page)), 'main site: expired code is explained before the new-program form', (await text(page)).slice(0, 200)); await ctx.close(); }
  await b.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
