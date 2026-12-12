import { expect, test, type Page } from '@playwright/test';

const bundle = require('./qa-browser-bundle.cjs');
const order = '00000000-0000-4000-8000-000000000001';
const attention = { state: 'reconciliation_pending', reason_code: 'stock_shortage', requested_count: 1, allocated_count: 0 };
const complete = { state: 'allocated', reason_code: null, requested_count: 1, allocated_count: 1 };

async function mount(page: Page) {
    await page.route('https://finance.test/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }));
    await page.goto('https://finance.test/');
    await page.evaluate(orderId => Object.assign(window, { qaProps: { orderId } }), order);
    await page.addScriptTag({ content: bundle({ componentPath: '../components/independent-finance.tsx', exportName: 'IndependentFinance' }) });
}

test('awaiting verified payment offers no allocation retry', async ({ page }) => {
    await page.route('**/payments/api?*', route => route.fulfill({ json: { ...attention, state: 'awaiting_verified_payment', reason_code: null } }));
    await mount(page);
    await expect(page.getByText('Awaiting verified payment', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry whole-order allocation' })).toHaveCount(0);
});

test('confirmed retry retains uncertain command key and reloads authoritative status', async ({ page }) => {
    const keys: string[] = [];
    let allocated = false;
    await page.route('**/payments/api?*', route => route.fulfill({ json: allocated ? complete : attention }));
    await page.route('**/payments/api', route => {
        const command = route.request().postDataJSON();
        expect(command.path).toBe('/admin/orders/' + order + '/qr-allocation/retry');
        expect(command.body).toEqual({ confirmed: true });
        keys.push(command.key);
        if (keys.length === 1) return route.fulfill({ status: 503, json: {} });
        allocated = true;
        return route.fulfill({ json: { order_id: order, payment_status: 'verified', allocation: complete } });
    });
    await mount(page);
    await expect(page.getByText('Stock shortage', { exact: true })).toBeVisible();
    const retry = page.getByRole('button', { name: 'Retry whole-order allocation', exact: true });
    await retry.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(keys).toHaveLength(0);
    await retry.click();
    await dialog.getByRole('button', { name: 'Retry whole-order allocation' }).click();
    await expect(page.getByText(/retry could not be confirmed/)).toBeVisible();
    await retry.click();
    await dialog.getByRole('button', { name: 'Retry whole-order allocation' }).click();
    expect(keys[0]).toBe(keys[1]);
    await expect(page.getByText('Allocated', { exact: true })).toBeVisible();
    await expect(retry).toHaveCount(0);
});

test('forbidden refresh clears typed state and retry action', async ({ page }) => {
    let calls = 0;
    await page.route('**/payments/api?*', route => route.fulfill(calls++ ? { status: 403, json: {} } : { json: attention }));
    await mount(page);
    await expect(page.getByText('Needs reconciliation')).toBeVisible();
    await page.getByRole('button', { name: 'Refresh allocation' }).click();
    await expect(page.getByText('Allocation status unavailable.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry whole-order allocation' })).toHaveCount(0);
});
