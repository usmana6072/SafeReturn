// Runs against a production build and a loopback-only synthetic API.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium, expect } = require('@playwright/test');

const web = 'http://127.0.0.1:3493';
const api = 'http://127.0.0.1:8115'; // Matches the existing synthetic Supabase fetch adapter.
const stamp = '2026-01-01T00:00:00Z';
const id = '00000000-0000-4000-8000-000000000001';
const product = {
  product_id: id, name: 'Synthetic QR Sticker', slug: 'synthetic-qr', description: null,
  featured: true, catalog_version: 1, price_per_copy: '100.00', max_order_copies: 20,
  category: { id, slug: 'stickers', name: 'Stickers' }, images: [],
  variants: [{ variant_id: id, sku: 'ORBITAL-TEST', name: 'Small', currency_code: 'PKR', unit_price_pkr: '100.00' }],
};
const gates = [];
const sessions = new Map();
function hold(matches) {
  let enter, release;
  const seen = new Promise(resolve => { enter = resolve; });
  const response = new Promise(resolve => { release = resolve; });
  gates.push({ matches, enter, response });
  return { seen, release };
}

const service = http.createServer(async (request, response) => {
  const url = new URL(request.url, api);
  const reply = (body, status = 200) => {
    if (!response.destroyed) response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  };
  const index = gates.findIndex(gate => gate.matches(url));
  if (index >= 0) {
    const [gate] = gates.splice(index, 1);
    gate.enter();
    const status = await gate.response;
    if (status) return reply({}, status);
  }
  switch (url.pathname) {
    case '/api/v1/public/catalog/featured': return reply({ items: [product] });
    case '/api/v1/public/products': return reply([product]);
    case '/api/v1/public/products/ORBITAL-TEST': return reply(product);
    case '/api/v1/public/qr/orbital_fixture_code_123456':
      return reply({ tag_type: 'ice', status: 'active', ice: { display_name: 'Synthetic ICE profile', blood_group: null,
        contacts: [], owner_information_disclaimer: 'Synthetic profile for browser verification.' } });
    case '/auth/v1/token': {
      let raw = '';
      for await (const chunk of request) raw += chunk;
      const { email } = JSON.parse(raw);
      const staff = email === 'staff@example.invalid';
      const user = { id, email, aud: 'authenticated', role: 'authenticated', created_at: stamp,
        email_confirmed_at: stamp, app_metadata: {}, user_metadata: {}, factors: [] };
      const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
      const token = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ sub: id, email, role: 'authenticated',
        aal: staff ? 'aal2' : 'aal1', exp: Math.floor(Date.now() / 1000) + 3600 }), 'synthetic'].join('.');
      sessions.set(token, { user, staff });
      return reply({ user, access_token: token, refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer' });
    }
  }
  const session = sessions.get(request.headers.authorization?.slice(7));
  if (!session) return reply({}, 404);
  if (url.pathname === '/auth/v1/user') return reply(session.user);
  if (url.pathname === '/api/v1/me/staff-security') return session.staff ? reply({
    roles: ['owner'], mfa_verified: true, capabilities: ['orders.read', 'printing.manage', 'catalog.manage'],
  }) : reply({}, 403);
  if (url.pathname === '/api/v1/me') return reply({ user_id: id, display_name: 'Synthetic Customer',
    preferred_locale: 'en', email_verified: true, version: '1' });
  if (url.pathname.startsWith('/api/v1/me/')) return reply({ items: [], next_cursor: null, activation_released: true });
  if (url.pathname === '/api/v1/admin/order-metadata' && session.staff) return reply({
    items: [{ order_id: id, order_number: 'SR-SYNTHETIC-1', order_status: 'placed', payment_status: 'awaiting_transfer',
      currency_code: 'PKR', total_amount: '100.00', created_at: stamp, placed_at: stamp }], next_cursor: null, as_of: stamp,
  });
  return reply({}, 404);
});

const holdPath = pathname => hold(url => url.pathname === pathname);
const loaders = (page, variant) => page.locator(variant ? `[data-loader="${variant}"]` : '[data-loader]');
const evidence = '../output/orbital-loader';
async function capture(page, name) {
  const graphic = loaders(page).locator('svg').locator('..');
  if (await graphic.count() === 1) await expect(graphic).toHaveCSS('opacity', '1');
  return page.screenshot({ path: `${evidence}/${name}.png` });
}
const go = (page, route) => page.goto(web + route, { waitUntil: 'commit' });

async function login(page, email) {
  await go(page, '/login');
  await page.getByLabel('Email address').fill(email);
  await page.locator('input[name="password"]').fill('fixture-password');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}

async function checkHome(page, browserErrors) {
  for (const language of ['en', 'ur']) {
    await page.context().addCookies([{ name: 'safereturn-language', value: language, url: web }]);
    for (const width of [320, 360, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 820 });
      const gate = holdPath('/api/v1/public/catalog/featured');
      await go(page, '/');
      const loader = loaders(page, 'fullscreen');
      await expect(loader).toHaveAttribute('dir', language === 'ur' ? 'rtl' : 'ltr');
      await expect(loader).toHaveCSS('background-color', 'rgb(42, 29, 24)');
      await expect(loader.getByRole('status')).toHaveText(language === 'ur' ? 'براہِ کرم انتظار کریں' : 'Please wait');
      assert.deepEqual(await loader.boundingBox(), { x: 0, y: 0, width, height: 820 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight), true);
      await expect(loader.locator('svg')).toHaveCSS('width', '98px');
      await expect(loader.locator('svg g')).toHaveCSS('animation-duration', '1.9s');
      if (language === 'en' && width === 1440) await capture(page, '01-home-fullscreen');
      if (language === 'ur' && width === 390) await capture(page, '02-home-urdu-mobile');
      gate.release();
      await expect(page.locator('.home-page h1')).toBeVisible();
      await expect(loaders(page)).toHaveCount(0);
      if (language === 'en' && width === 1440) await capture(page, '03-home-ready');
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 820 });
  const gate = holdPath('/api/v1/public/catalog/featured');
  await go(page, '/');
  const loader = loaders(page, 'fullscreen');
  await expect(loader.locator('svg g')).toHaveCSS('animation-name', 'none');
  await expect(loader.locator('svg > path')).toHaveCSS('animation-name', 'none');
  await capture(page, '04-reduced-motion');
  gate.release();
  await expect(loaders(page)).toHaveCount(0);
  assert.deepEqual(browserErrors, []);
  console.log('PASS homepage at seven widths in English and Urdu, reduced motion and transition to content');
}

async function checkPublic(page) {
  await go(page, '/');
  await page.waitForLoadState('load');
  const shopLink = page.locator('.home-closing a[href="/shop"]');
  await expect(shopLink).toBeVisible();
  const gate = holdPath('/api/v1/public/products');
  await shopLink.click();
  await expect(page.getByRole('heading', { name: 'Available products' })).toBeVisible();
  await expect(loaders(page, 'section')).toHaveCount(1);
  await capture(page, '05-storefront-section');
  gate.release();
  await expect(page.getByRole('heading', { name: product.name })).toBeVisible();
  const detail = holdPath('/api/v1/public/products/ORBITAL-TEST');
  await page.getByRole('link', { name: 'View details' }).click();
  await expect(loaders(page, 'inline')).toBeVisible();
  await expect(loaders(page, 'fullscreen')).toHaveCount(0);
  detail.release();
  await expect(page).toHaveURL(/\/shop\/ORBITAL-TEST$/);
  await expect(loaders(page)).toHaveCount(0);
  assert.equal((await page.request.get(web + '/shop/MISSING-SKU')).status(), 404);
  assert.equal((await page.request.get(web + '/dashboard', { maxRedirects: 0 })).status(), 307);
  assert.equal((await page.request.get(web + '/checkout', { maxRedirects: 0 })).status(), 307);
  await go(page, '/cart');
  await expect(page.getByText('Your cart is empty.')).toBeVisible();
  await expect(loaders(page)).toHaveCount(0);
  await go(page, '/q/orbital_fixture_code_123456');
  await expect(page.getByRole('heading', { name: 'Emergency information' })).toBeVisible();
  await expect(loaders(page)).toHaveCount(0);
  console.log('PASS public navigation, cart, immediate QR content and HTTP redirects and 404');
}

async function checkCustomer(page) {
  const auth = holdPath('/auth/v1/token');
  await login(page, 'customer@example.invalid');
  await expect(loaders(page, 'inline')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Please wait', exact: true })).toBeDisabled();
  await capture(page, '06-auth-inline');
  auth.release();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();

  const orders = hold(url => url.pathname === '/api/v1/me/orders' && url.searchParams.get('limit') === '20');
  const account = holdPath('/api/v1/me');
  await go(page, '/dashboard');
  await expect(loaders(page, 'section')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Customer navigation' })).toBeVisible();
  await expect(loaders(page)).toHaveCount(1);
  await capture(page, '07-customer-dashboard');
  await Promise.all([orders.seen, account.seen]);
  orders.release();
  await expect(loaders(page, 'section')).toBeVisible();
  account.release();
  await expect(loaders(page)).toHaveCount(0);

  const pending = holdPath('/api/v1/me/orders');
  const nav = page.getByRole('navigation', { name: 'Customer navigation' });
  await nav.locator('a[href="/orders"]').click();
  await expect(loaders(page, 'page')).toBeVisible();
  await expect(nav).toBeVisible();
  await capture(page, '08-customer-page-content');
  await nav.locator('a[href="/my-qr"]').click();
  await expect(page).toHaveURL(/\/my-qr$/);
  await expect(loaders(page)).toHaveCount(0);
  pending.release();
  await expect(page.locator('.portal-header')).toBeVisible();
  console.log('PASS real auth action, customer shell, simultaneous reads and superseded route');
}

async function checkAdmin(page) {
  await login(page, 'staff@example.invalid');
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('#staff-content h1')).toHaveText('Your staff workspace');
  const nav = page.locator('#admin-desktop-navigation');
  await nav.evaluate(element => { element.dataset.checkMounted = 'yes'; });
  const routeRead = holdPath('/api/v1/me/staff-security');
  await nav.locator('a[href="/admin/orders"]').click();
  await expect(loaders(page, 'page')).toBeVisible();
  await expect(nav).toHaveAttribute('data-check-mounted', 'yes');
  await capture(page, '09-admin-page-content');
  routeRead.release();
  await expect(page.getByText('SR-SYNTHETIC-1')).toBeVisible();

  const initial = holdPath('/api/v1/admin/order-metadata');
  await go(page, '/admin/orders');
  await expect(loaders(page, 'section')).toBeVisible();
  await expect(nav).toBeVisible();
  await capture(page, '10-admin-table-section');
  initial.release();
  const row = page.getByRole('row').filter({ hasText: 'SR-SYNTHETIC-1' });
  await expect(row).toBeVisible();

  const refresh = holdPath('/api/v1/admin/order-metadata');
  await page.getByRole('button', { name: 'Refresh Orders' }).click();
  await expect(loaders(page, 'inline')).toBeVisible();
  await expect(row).toBeVisible();
  await capture(page, '11-admin-inline-refresh');
  refresh.release(503);
  await expect(page.locator('#staff-content').getByRole('alert')).toContainText('Order metadata service unavailable');
  await expect(loaders(page)).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Refresh Orders' }).click();
  await expect(row).toBeVisible();
  await expect(loaders(page)).toHaveCount(0);
  console.log('PASS admin route loading, shell persistence, table refresh, error and retry');
}

async function checkPrintJob(page) {
  const reference = 'SR-PG-' + 'A'.repeat(32);
  let status = 'empty', finishGeneration;
  const generation = new Promise(resolve => { finishGeneration = resolve; });
  await page.route('**/admin/print-jobs/group-api?**', async route => {
    const action = new URL(route.request().url()).searchParams.get('action');
    if (action === 'generate') {
      await generation;
      status = 'queued';
      return route.fulfill({ status: 202, json: { status, group_id: id, reference } });
    }
    if (action === 'pending') return route.fulfill({ json: {
      enabled: true, eligible_count: Number(status === 'empty'), blocked_count: 0, copy_count: 4, offset: 0, limit: 30,
      items: status === 'empty' ? [{ order_id: id, order_number: 'SR-SYNTHETIC-1', verified_at: stamp,
        allocation_state: 'allocated', logical_count: 1, copy_count: 4, blocker: null }] : [],
    } });
    assert.equal(action, 'list');
    return route.fulfill({ json: {
      items: status === 'empty' ? [] : [{ id, reference, created_at: stamp, revision: 1, status,
        order_count: 1, copy_count: 4, logical_count: 1, attempts: 1, held: false, delivered_count: 0,
        ready_at: status === 'ready' ? stamp : null, failure_code: null, deletion_requested_at: null, deleted_at: null }],
      counts: { active: Number(['queued', 'rendering', 'uploading'].includes(status)), ready: Number(status === 'ready'), failed: 0, completed: 0 },
      can_delete: false, has_more: false,
    } });
  });
  await go(page, '/admin/print-jobs');
  await page.getByRole('button', { name: 'Generate PDFs', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Generate PDFs' });
  await dialog.getByRole('button', { name: 'Generate PDFs', exact: true }).click();
  await expect(dialog.locator('[data-loader="inline"]')).toHaveCount(1);
  await capture(page, '12-pdf-generation-submitting');
  finishGeneration();
  const row = page.getByRole('row').filter({ hasText: reference });
  await expect(row).toContainText('Queued');
  await expect(loaders(page)).toHaveCount(0);
  for (const next of ['Rendering', 'Uploading', 'Ready']) {
    status = next.toLowerCase();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(row).toContainText(next);
    await expect(loaders(page, 'fullscreen')).toHaveCount(0);
  }
  await capture(page, '13-pdf-generation-ready');
  console.log('PASS async PDF submission, queued, rendering, uploading and ready states');
}

async function run() {
  let browser, next;
  try {
    await new Promise((resolve, reject) => service.once('error', reject).listen(8115, '127.0.0.1', resolve));
    next = spawn(process.execPath, ['--require', './tests/qr-fixture-fetch.cjs', 'node_modules/next/dist/bin/next',
      'start', '--hostname', '127.0.0.1', '--port', '3493'], {
      windowsHide: true, stdio: 'inherit', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1',
        SAFERETURN_API_ORIGIN: api, SAFERETURN_WEB_ORIGIN: web,
        SAFERETURN_SUPABASE_URL: 'https://fixture.test', SAFERETURN_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture' },
    });
    for (let attempt = 0; ; attempt++) {
      try { if ((await fetch(web + '/login')).ok) break; } catch { /* Startup is in progress. */ }
      if (attempt === 80 || next.exitCode !== null) throw Error('Production server did not start');
      await delay(250);
    }
    browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
    const errors = [];
    async function testPage(options = {}) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
      await context.route('**/*', route => route.request().url().startsWith(web + '/') ? route.continue() : route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() !== 'error') return;
        const url = message.location().url;
        if (url && !url.startsWith(web + '/')) return;
        if (url.startsWith(web + '/admin/orders/metadata-api') && message.text().includes('503')) return;
        errors.push(message.text());
      });
      return page;
    }
    await checkHome(await testPage(), errors);
    await checkPublic(await testPage());
    const noScript = await testPage({ javaScriptEnabled: false, viewport: { width: 390, height: 820 } });
    await go(noScript, '/');
    await expect(noScript.locator('.home-page h1')).toBeVisible();
    await expect(loaders(noScript)).toBeHidden();
    await noScript.locator('.mobile-menu summary').click();
    await expect(noScript.locator('.mobile-menu nav')).toBeVisible();
    await go(noScript, '/shop');
    await expect(noScript.getByRole('heading', { name: product.name })).toBeVisible();
    console.log('PASS homepage and storefront with scripting disabled');
    await checkCustomer(await testPage());
    const admin = await testPage();
    await checkAdmin(admin);
    await checkPrintJob(admin);
    assert.deepEqual(errors, []);
    console.log('PASS no unexpected browser console or runtime errors');
  } finally {
    await browser?.close();
    next?.kill();
    service.closeAllConnections();
    service.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
