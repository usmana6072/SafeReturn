import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';

const bundle = require('./qa-browser-bundle.cjs');
const { createHarness, sid, iid, jid } = require('./shipment-items-fixture.cjs');
const order = '00000000-0000-4000-8000-000000000904';
const stamp = '2026-10-23T00:00:00Z';

async function setup(page: Page, h = createHarness(), shipmentId: string | null = sid, directoryStatus = 200, search = '') {
    const excluded: string[] = [];
    const errors: string[] = [];
    const directoryCalls: URL[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const css = require('./compiled-admin-css.cjs')() + fs.readFileSync('components/admin-management.module.css','utf8');
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === 'https://shipments.test') {
            if (url.pathname === '/admin/shipments/items-api') {
                const response = await h.dispatch(request.url());
                return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
            }
            if (url.pathname === '/admin/shipments/directory-api' && request.method() === 'GET') {
                directoryCalls.push(url);
                if (directoryStatus !== 200) return route.fulfill({ status: directoryStatus, json: {} });
                const record = { order_id: order, order_number: 'SR-SHIP', created_at: stamp };
                if (url.searchParams.get('view') === 'ready') return route.fulfill({ json: { view: 'ready', counts: null, next_cursor: null, items: [record] } });
                return route.fulfill({ json: { view: 'shipments', counts: null, next_cursor: null,
                    items: [{ ...record, shipment_id: sid, status: 'dispatched', carrier: 'Test courier', tracking_reference: 'FIXTURE-1',
                        packed_at: stamp, dispatched_at: stamp, delivered_at: null }] } });
            }
            if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html',
                body: '<!doctype html><meta name="viewport" content="width=device-width"><style>' + css + '</style><div id="root"></div>' });
        }
        excluded.push(request.url());
        return route.abort();
    });
    await page.goto('https://shipments.test/admin/shipments' + (shipmentId ? '/' + shipmentId : '') + search);
    await page.evaluate(shipmentId => Object.assign(window, { qaProps: { shipmentId },
        qaSecurity: { roles: ['operations'], capabilities: ['fulfillment.manage'], mfa_verified: true } }), shipmentId);
    await page.addScriptTag({ content: bundle({ componentPath: '../components/admin-shipments.tsx',
        exportName: 'AdminShipments', wrapperPath: '../components/admin-shell.tsx' }) });
    return { directoryCalls, check: () => {
        expect(excluded).toEqual([]);
        expect(errors).toEqual([]);
        for (const call of h.state.calls) {
            expect(call.options.method).toBe('GET');
            expect(new URL(call.url).pathname).toMatch(/\/shipments\/.+\/items$/);
        }
    } };
}

test('directory opens with one bounded list request and no per-row item requests', async ({ page }) => {
    const harness = createHarness();
    const result = await setup(page, harness, null);
    await expect(page.getByRole('link', { name: 'View shipment' })).toHaveAttribute('href', '/admin/shipments/' + sid);
    expect(result.directoryCalls).toHaveLength(1);
    expect(harness.state.calls).toHaveLength(0);
    result.check();
});

test('ready view routes an eligible order to its existing shipment workflow', async ({ page }) => {
    const result = await setup(page, createHarness(), null, 200, '?view=ready');
    await expect(page.getByRole('link', { name: 'Open dispatch' })).toHaveAttribute('href', '/admin/orders/' + order + '/shipment');
    result.check();
});

test('known item lookup works when the new directory is unavailable', async ({ page }) => {
    const h = createHarness();
    const result = await setup(page, h, sid, 404);
    const items = page.getByRole('region', { name: 'Shipment items' });
    await expect(items.getByRole('cell', { name: iid })).toBeVisible();
    await expect(items.getByRole('cell', { name: jid })).toBeVisible();
    await expect(items.getByText('Unconfirmed', { exact: true })).toBeVisible();
    h.state.data.items[0].packed_qa_confirmed = true;
    h.state.data.items[0].packed_at = stamp;
    await page.getByRole('button', { name: 'Refresh packed items' }).click();
    await expect(items.getByText('Confirmed', { exact: true })).toBeVisible();
    expect(h.state.calls).toHaveLength(2);
    result.check();
});

test('empty typed items do not imply readiness', async ({ page }) => {
    const harness = createHarness();
    harness.state.data.items = [];
    const result = await setup(page, harness);
    await expect(page.getByText('No packed logical items were returned.')).toBeVisible();
    await expect(page.getByText('Eligible for dispatch')).toHaveCount(0);
    result.check();
});

test('legacy membership is described without implying an empty parcel', async ({ page }) => {
    const h = createHarness();
    h.state.data = { commerce_model: 'legacy_pair', items: [] };
    const result = await setup(page, h, sid, 404);
    await expect(page.getByText(/This shipment uses legacy membership/)).toBeVisible();
    await expect(page.getByText('No packed logical items were returned.')).toHaveCount(0);
    result.check();
});

test('invalid lookup never requests protected item records', async ({ page }) => {
    const h = createHarness();
    const result = await setup(page, h, null);
    await page.getByLabel('Known shipment UUID').fill('invalid');
    await page.getByRole('button', { name: 'Open shipment', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Enter a valid shipment UUID.');
    expect(h.state.calls).toHaveLength(0);
    result.check();
});

for (const status of [401,403,404,503]) test('items status ' + status + ' fails closed', async ({ page }) => {
    const h = createHarness();
    h.state.status = status;
    const result = await setup(page, h);
    await expect(page.getByText('Packed item metadata is unavailable.')).toBeVisible();
    await expect(page.getByRole('cell', { name: iid })).toHaveCount(0);
    result.check();
});

for (const flag of ['malformed','extra']) test(flag + ' response cannot render private fields', async ({ page }) => {
    const h = createHarness();
    h.state[flag] = true;
    const result = await setup(page, h);
    await expect(page.getByText('Packed item metadata is unavailable.')).toBeVisible();
    await expect(page.getByText(/PRIVATE_ADDRESS|NEVER_RENDER/)).toHaveCount(0);
    result.check();
});

for (const width of [360,768,1440,1920]) test('shipment detail at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const result = await setup(page);
    await expect(page.getByRole('cell', { name: iid })).toBeVisible();
    await expect(page.getByText('FIXTURE-1', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    result.check();
});
