// Browser check of the New Year sale (built dist/) against a MOCKED backend. No real accounts, checkouts or writes.
// Build with plain `npx vite build`, and the library bundle with tests/bintrove/build-bundle.mjs.
// Usage: node tests/promo/sale.e2e.cjs <dist dir> <screenshot dir> <supabase-js bundle>
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const [,, DIST, SHOTS, BUNDLE] = process.argv;
const ME = '11111111-1111-4111-8111-111111111111';
const DURING = '2027-01-10T18:00:00Z', LAST = '2027-02-01T07:59:00Z', AFTER = '2027-02-01T08:00:30Z';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.css': 'text/css' };
const HOSTS = { theatre4u: 'theatre4u.org', artstracker: 'artstracker.org', bintrove: 'bintrove.com' };
let fails = 0; const check = (c, m, x) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };

async function open(browser, { brand = 'theatre4u', org, at = DURING, phone = false, url = '/', member = null }) {
  const host = HOSTS[brand], home = brand === 'bintrove', REF = home ? 'mdwuholylehviwezmadf' : 'ldmmphwivnnboyhlxipl';
  const now = Math.floor(Date.parse(at) / 1000);
  const jwt = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: ME, role: 'authenticated', exp: now + 86400 * 40, aud: 'authenticated' }) + '.sig';
  const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'test@example.com', user_metadata: {}, app_metadata: { provider: 'email' }, identities: [{ id: '1', provider: 'email' }], created_at: '2026-10-01T00:00:00Z' };
  const row = org && { id: ME, name: 'Test Program', email: 'test@example.com', owner_id: ME, plan: 'free', created_at: '2026-10-01T00:00:00Z', onboarding_step: 9,
    ...(home ? { kind: 'home', home_plan: 'free', vertical: 'home', verticals_enabled: ['home'], org_type: 'home' } : { vertical: 'theatre', verticals_enabled: ['theatre'], org_type: 'school' }), ...org };
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  if (row) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${REF}-auth-token`, JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 86400 * 40, expires_at: now + 86400 * 40, user })]);
  await ctx.route('**/*', async route => {
    const req = route.request(), u = new URL(req.url());
    if (u.hostname === host) {
      const f = path.extname(u.pathname) ? u.pathname : brand === 'artstracker' ? '/home-artstracker.html' : !home ? '/index.html' : /^\/holiday\/?$/.test(u.pathname) ? '/home-bintrove-holiday.html' : '/home-bintrove.html';
      const fp = path.join(DIST, decodeURIComponent(f));
      return fs.existsSync(fp) ? route.fulfill({ contentType: TYPES[path.extname(fp)] || 'application/octet-stream', body: fs.readFileSync(fp) }) : route.fulfill({ status: 404, body: '' });
    }
    if (u.hostname === 'esm.sh') return route.fulfill({ contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(BUNDLE) });
    if (u.hostname === `${REF}.supabase.co`) {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (b, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
      const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
      if (u.pathname.startsWith('/auth/')) return json(user);
      if (member && u.pathname === '/rest/v1/org_members') return json([{ org_id: ME, role: member, vertical: null, orgs: row }]);
      if (member && u.pathname === '/rest/v1/orgs' && /owner_id=eq/.test(u.search)) return json([]);
      if (u.pathname === '/rest/v1/orgs' && req.method() === 'GET' && row) return json(single ? row : [row]);
      return single ? json({ code: 'PGRST116', message: 'none' }, 406) : json([]);
    }
    return route.fulfill({ status: 204, body: '' });
  });
  ctx.setDefaultTimeout(15000);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.clock.install({ time: new Date(at) });
  await page.goto(`https://${host}${url}`);
  return { ctx, page, errors };
}
const shot = (p, n, full) => p.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: !!full });
const body = p => p.locator('body').innerText();
const links = p => p.locator('a[href*="buy.stripe.com"]').evaluateAll(a => a.map(x => x.href));
const codeOf = l => new URL(l).searchParams.get('prefilled_promo_code');
const PRO_M = 'fZu4gyeF39lpdu31AngA808', PRO_Y = 'fZu3cu40p2X11Ll5QDgA809';
// Open the Plans card in Settings; returns its text
async function plans(p) {
  await p.getByRole('button', { name: /^(⚙️\s*)?Settings$/ }).first().click();
  await p.getByRole('heading', { name: 'Plans', exact: true }).waitFor();
  await p.waitForTimeout(500);
}

(async () => {
  const browser = await chromium.launch();
  for (const phone of [false, true]) {
    const { ctx, page, errors } = await open(browser, { phone }); const w = phone ? 'phone' : 'computer';
    await page.getByRole('button', { name: /NEWYEAR20/ }).waitFor();
    await page.waitForTimeout(600); // the menu glides into place
    const bar = await page.getByRole('button', { name: /NEWYEAR20/ }).evaluate(b => b.closest('div[style*="sticky"]').getBoundingClientRect().toJSON());
    const nav = await page.locator('nav').first().boundingBox();
    check(nav.y >= bar.bottom - 1, `Theatre4u ${w}: menu sits below the sale bar`, { nav, bar });
    await page.locator('nav').getByRole('button', { name: /Sign In/i }).click({ trial: true });
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Theatre4u ${w}: no sideways scroll`, await page.evaluate(() => [document.documentElement.scrollWidth, ...[...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map(e => e.tagName + ':' + e.innerText?.slice(0, 40))]));
    check(/\$12\/month for 12 months, or \$120 for the first year/.test(await body(page)), `Theatre4u ${w}: Pro card shows the offer`);
    await shot(page, `t4u-landing-${w}`);
    await page.evaluate(() => window.scrollTo(0, 1500)); await page.waitForTimeout(600);
    const gap = await page.evaluate(() => { const b = document.querySelector('.promo-bar').getBoundingClientRect(), n = document.querySelector('nav').getBoundingClientRect(); return Math.abs(n.top - Math.max(0, b.bottom)); });
    check(gap < 1, `Theatre4u ${w}: no gap or overlap above the menu after scrolling`, gap);
    if (!phone) { await page.getByText(/^New Year: \$12/).scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await shot(page, 't4u-pricing'); }
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Dismiss' }).click(); await page.waitForTimeout(600);
    check((await page.locator('nav').first().boundingBox()).y === 0, `Theatre4u ${w}: menu returns to the top after dismissing`);
    check(!errors.length, `Theatre4u ${w}: no page errors`, errors); await ctx.close();
  }
  for (const [at, on] of [[LAST, true], [AFTER, false]]) {
    const { ctx, page } = await open(browser, { at }); await page.getByRole('heading', { level: 1 }).first().waitFor(); await page.waitForTimeout(500);
    const t = await body(page); check(/NEWYEAR20/.test(t) === on, `Theatre4u at ${at}: sale ${on ? 'showing' : 'gone'}`); await ctx.close();
  }
  { const { ctx, page } = await open(browser, { brand: 'artstracker' }); await page.getByRole('heading', { level: 1 }).first().waitFor(); await page.waitForTimeout(500);
    check(!/NEWYEAR20|New Year/.test(await body(page)), 'ArtsTracker: no sale shown'); await ctx.close(); }

  { // free program: dashboard strip, then plan cards
    const { ctx, page, errors } = await open(browser, { org: {} });
    await page.getByText('New Year offer: 20% off Pro for a year.').waitFor(); await shot(page, 't4u-dashboard-free');
    check(/\$12\/month for 12 months, then \$15\/month\. Or \$120 for the first year, then \$150\/year\. Offer ends January 31\./.test(await body(page)), 'Free: dashboard gives the renewal prices and the end date separately');
    await page.getByRole('button', { name: 'See plans' }).click();
    await page.getByRole('heading', { name: 'Plans', exact: true }).waitFor(); await page.getByText('New Year 20% off.').waitFor();
    let l = await links(page), pro = l.filter(x => x.includes(PRO_M));
    check(pro.length && pro.every(x => codeOf(x) === 'NEWYEAR20' && x.includes('client_reference_id=' + ME)), 'Free: monthly checkout carries the code and the account', l);
    check(l.filter(x => !x.includes(PRO_M)).every(x => !codeOf(x)), 'Free: District checkouts carry no code', l);
    check(/\$12\s*\/month/.test(await body(page)) && /then \$15\/month/.test(await body(page)), 'Free: monthly price and renewal shown');
    await page.getByText('New Year 20% off.').scrollIntoViewIfNeeded(); await shot(page, 't4u-plans-monthly');
    await page.getByRole('button', { name: /^Annual/ }).click(); l = await links(page); pro = l.filter(x => x.includes(PRO_Y));
    check(pro.length && pro.every(x => codeOf(x) === 'NEWYEAR20'), 'Free: annual checkout carries the code', l);
    check(/Billed \$120 for the first year, then \$150\/year/.test(await body(page)), 'Free: annual price and renewal shown'); await shot(page, 't4u-plans-annual');
    check(!errors.length, 'Free: no page errors', errors); await ctx.close();
  }
  for (const [name, org, want, member] of [
    ['Full-price Pro', { plan: 'pro', stripe_subscription_id: 'sub_1' }, true],
    ['Founding member, paying', { plan: 'pro', stripe_subscription_id: 'sub_1', founding_member: true }, false],
    ['Founding member, not paying', { founding_member: true }, false],
    ['Assigned discount', { assigned_discount_percent: 15, assigned_discount_label: '15% off' }, false],
    ['Comped', { plan: 'pro', admin_notes: '[COMPED] test' }, false],
    ['District, no Stripe subscription', { plan: 'district' }, false],
    ['ArtsTracker Pro, no Stripe subscription', { plan: 'at_pro' }, false],
    ['Crew member of a full-price Pro program', { plan: 'pro', stripe_subscription_id: 'sub_1', owner_id: '22222222-2222-4222-8222-222222222222' }, false, 'crew'],
  ]) {
    const { ctx, page, errors } = await open(browser, { org, member }); await page.getByText('Test Program').first().waitFor(); await page.waitForTimeout(600);
    const dash = await body(page); await plans(page); const t = await body(page), l = await links(page);
    check(!/New Year offer/.test(dash), `${name}: no dashboard offer`);
    check(/The New Year 20% is for you too/.test(t) === want, `${name}: ${want ? 'told to email us' : 'not told to email us'}`);
    check(l.every(x => !codeOf(x)) && !/New Year 20% off\./.test(t), `${name}: no checkout link carries the code`, l);
    if (/not paying/.test(name)) check(/\$9\.99 founding/.test(t), `${name}: founding button still there`);
    if (want) { await page.getByText('The New Year 20% is for you too').scrollIntoViewIfNeeded(); await shot(page, 't4u-plans-subscriber'); }
    check(!errors.length, `${name}: no page errors`, errors); await ctx.close();
  }
  { // complimentary period over: banner and button agree on the price
    const { ctx, page } = await open(browser, { org: { temp_pro: true, beta_end_date: '2026-08-31' } }); await page.getByText('Your complimentary period has ended').waitFor();
    const t = await body(page), l = await links(page);
    check(/Pro is \$12\/month for 12 months with the New Year offer, then \$15\/month/.test(t) && !/Pro is \$15/.test(t), 'Expired beta: banner matches the sale price');
    check(l.length && l.every(x => codeOf(x) === 'NEWYEAR20'), 'Expired beta: subscribe buttons carry the code', l); await ctx.close();
  }
  { // Plans left open across the cutoff, with no clicks
    const { ctx, page } = await open(browser, { org: {}, at: '2027-02-01T07:55:00Z' }); await page.getByText('Test Program').first().waitFor(); await plans(page); await page.getByText('New Year 20% off.').waitFor();
    await page.clock.fastForward('10:00'); await page.waitForTimeout(500);
    check(!/New Year 20% off/.test(await body(page)) && !(await links(page)).some(codeOf), 'Page left open past the end: sale price and code disappear'); await ctx.close();
  }
  for (const url of ['/', '/holiday']) for (const phone of [false, true]) {
    const { ctx, page, errors } = await open(browser, { brand: 'bintrove', phone, url }); await page.getByRole('button', { name: /BINNEW20/ }).waitFor(); await page.waitForTimeout(400);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errors.length, `BinTrove ${url} ${phone ? 'phone' : 'computer'}: bar shows, no sideways scroll or errors`, errors);
    await shot(page, `bt${url === '/' ? '-home' : '-holiday'}-${phone ? 'phone' : 'computer'}`); await ctx.close();
  }
  const MOVE = '8x2bJ0eF39lp61B92PgA80m', MONTHLY = ['4gM6oG8gF0OT1Ll92PgA80n', '8x28wO2WlfJNblV6UHgA80o', '00w3cubsRbtxcpZ2ErgA80p'];
  for (const [name, org, at, on] of [['Free home', {}, DURING, true], ['Free home after the sale', {}, AFTER, false]]) {
    const { ctx, page, errors } = await open(browser, { brand: 'bintrove', org, at });
    await page.getByRole('button', { name: /^(👤\s*)?Account$/ }).first().click(); await page.getByText('Need more room?').waitFor();
    const l = await links(page), t = await body(page), monthly = l.filter(x => MONTHLY.some(m => x.includes(m))), move = l.filter(x => x.includes(MOVE)), yearly = l.filter(x => !move.includes(x) && !monthly.includes(x));
    check(yearly.length === 3 && yearly.every(x => (codeOf(x) === 'BINNEW20') === on), `BinTrove ${name}: yearly links ${on ? 'carry' : 'do not carry'} the code`, l);
    check(monthly.length === 3 && monthly.every(x => !codeOf(x) && x.includes('client_reference_id=' + ME)), `BinTrove ${name}: monthly links carry the account and never the code`, l);
    check(['$3 a month', '$7 a month', '$10 a month'].every(x => t.includes(x)), `BinTrove ${name}: monthly prices shown`);
    check(move.length === 1 && /Moving soon/.test(t) && !codeOf(move[0]), `BinTrove ${name}: Move pass offered, no code`, move);
    check(['$19.20', '$47.20', '$71.20'].every(x => t.includes(x)) === on, `BinTrove ${name}: sale prices ${on ? 'shown' : 'hidden'}`);
    if (on) { await page.getByText('New Year: 20% off your first year on yearly plans.').scrollIntoViewIfNeeded(); await shot(page, 'bt-plans'); }
    check(!errors.length, `BinTrove ${name}: no page errors`, errors); await ctx.close();
  }
  { // a home that already pays must never be sent to a second checkout, even when its billing details don't load
    const { ctx, page, errors } = await open(browser, { brand: 'bintrove', org: { home_plan: 'starter', stripe_subscription_id: 'sub_1' } });
    await page.getByRole('button', { name: /^(👤\s*)?Account$/ }).first().click(); await page.getByRole('button', { name: 'Manage or cancel' }).waitFor(); await page.waitForTimeout(500);
    check(!(await links(page)).length && !/Moving soon/.test(await body(page)), 'BinTrove paying home: no checkout links at all', await links(page));
    check(!errors.length, 'BinTrove paying home: no page errors', errors); await ctx.close();
  }
  await browser.close(); console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
