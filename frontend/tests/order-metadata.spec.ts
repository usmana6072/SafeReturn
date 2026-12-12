import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const bundle = require('./qa-browser-bundle.cjs');
const { createHarness } = require('./order-metadata-fixture.cjs');

async function setup(page: Page, harness = createHarness(), detail = false, query = '') {
    const unexpected: string[] = [];
    const errors: string[] = [];
    const workflowCalls: URL[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const css = require('./compiled-admin-css.cjs')() + fs.readFileSync(path.resolve('components/admin-management.module.css'), 'utf8');
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === 'https://metadata.test') {
            if (url.pathname === '/admin/orders/metadata-api') {
                const result = await harness.dispatch(request.url());
                return route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
            }
            if (url.pathname === '/admin/orders/workflow-api') {
                workflowCalls.push(url);
                const row = harness.state.rows[0];
                return route.fulfill({ json: { ...row, id: row.order_id, total_pkr: row.total_amount, fulfillment_status: 'allocated',
                    order_items: [{ product_name_snapshot: 'Reference stickers', quantity: 3 }] } });
            }
            if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html',
                body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css + '</style></head><body><div id="root"></div></body></html>' });
        }
        unexpected.push(request.url());
        return route.abort();
    });
    const id = '00000000-0000-0000-0000-000000000001';
    await page.goto('https://metadata.test/admin/orders' + (detail ? '/' + id : '') + query);
    await page.evaluate(({ detail, id }) => Object.assign(window, {
        qaSecurity: { roles: ['operations'], mfa_verified: true, capabilities: ['orders.read'] },
        qaProps: { ...(detail ? { orderId: id } : {}), capabilities: ['orders.read', 'printing.manage', 'fulfillment.manage'] },
    }), { detail, id });
    await page.addScriptTag({ content: bundle({ componentPath: '../components/admin-orders.tsx', exportName: 'AdminOrders', wrapperPath: '../components/admin-shell.tsx' }) });
    return { harness, workflowCalls, check: () => {
        expect(unexpected).toEqual([]);
        expect(errors).toEqual([]);
        for (const call of harness.state.calls) {
            expect(new URL(call.url).pathname).toBe('/api/v1/admin/order-metadata/single-qr');
            expect(call.options.method).toBe('GET');
        }
    } };
}

const number = (page: Page, value: string) => page.getByRole('link', { name: value, exact: true });

test('stored amounts and state-aware Operations actions', async ({ page }) => {
    const harness = createHarness();
    harness.state.rows[1].payment_status = 'verified';
    const fixture = await setup(page, harness);
    await expect(page.getByText('USD 99.99', { exact: true })).toBeVisible();
    await expect(page.getByText('PKR 12.50', { exact: true })).toBeVisible();
    const actions = page.locator('summary').filter({ hasText: 'SR-2' });
    await actions.click();
    const id = harness.state.rows[1].order_id;
    await expect(page.getByRole('link', { name: 'Order details', exact: true })).toHaveAttribute('href', '/admin/orders/' + id);
    await expect(page.getByRole('link', { name: 'Shipment workflow' })).toHaveAttribute('href', '/admin/orders/' + id + '/shipment');
    await expect(page.getByRole('link', { name: 'Payment records' })).toHaveCount(0);
    await actions.click();
    await expect(page.getByRole('link', { name: 'Shipment workflow' })).toBeHidden();
    expect(harness.state.calls).toHaveLength(1);
    fixture.check();
});

test('cursor next, previous and refresh preserve scope', async ({ page }) => {
    const { harness, check } = await setup(page);
    await expect(number(page, 'SR-1')).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(number(page, 'SR-3')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    await expect(number(page, 'SR-1')).toHaveCount(0);
    await page.getByRole('button', { name: 'Previous', exact: true }).click();
    await expect(number(page, 'SR-1')).toBeVisible();
    harness.state.rows[0].total_amount = '17.25';
    await page.getByRole('button', { name: 'Refresh orders' }).click();
    await expect(page.getByText('PKR 17.25', { exact: true })).toBeVisible();
    expect(new URL(harness.state.calls[1].url).searchParams.get('cursor')).toBe('opaque_next');
    await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeDisabled();
    check();
});

test('exact search, URL filters and empty state', async ({ page }) => {
    const { harness, check } = await setup(page);
    await page.getByLabel('Exact order number').fill('SR-2');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(number(page, 'SR-2')).toBeVisible();
    await expect(number(page, 'SR-1')).toHaveCount(0);
    expect(new URL(harness.state.calls.at(-1).url).searchParams.get('order_number')).toBe('SR-2');
    await page.getByLabel('Order status', { exact: true }).selectOption('cancelled');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByText('No matching orders', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Reset filters/ }).click();
    await expect(number(page, 'SR-1')).toBeVisible();
    check();
});

test('invalid date URL fails before upstream request', async ({ page }) => {
    const { harness, check } = await setup(page, createHarness(), false, '?from=invalid');
    await expect(page.getByRole('alert')).toContainText('Check the filters');
    expect(harness.state.calls).toHaveLength(0);
    check();
});

for (const status of [401, 403, 422, 503]) test('status ' + status + ' fails closed', async ({ page }) => {
    const harness = createHarness();
    harness.state.status = status;
    const fixture = await setup(page, harness);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(number(page, 'SR-1')).toHaveCount(0);
    fixture.check();
});

test('malformed projection is rejected', async ({ page }) => {
    const harness = createHarness();
    harness.state.malformed = true;
    const fixture = await setup(page, harness);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText('NEVER_RENDER')).toHaveCount(0);
    fixture.check();
});

test('direct detail URL only loads its authorized summary', async ({ page }) => {
    const { harness, workflowCalls, check } = await setup(page, createHarness(), true);
    await expect(page.getByRole('heading', { name: 'SR-1' })).toBeVisible();
    await expect(page.getByText(/Reference stickers/)).toBeVisible();
    expect(harness.state.calls).toHaveLength(0);
    expect(workflowCalls).toHaveLength(1);
    expect(workflowCalls[0].searchParams.get('id')).toBe('00000000-0000-0000-0000-000000000001');
    check();
});

for (const width of [1920, 1440, 768, 360]) test('responsive directory at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const harness = createHarness();
    const long = 'SR-' + 'X'.repeat(37);
    harness.state.rows[0].order_number = long;
    const fixture = await setup(page, harness);
    await expect(number(page, long)).toBeVisible();
    await page.locator('summary').filter({ hasText: long }).click();
    await expect(page.getByRole('link', { name: 'Order details', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    fixture.check();
});
