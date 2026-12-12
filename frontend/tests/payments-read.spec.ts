import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const bundle = require('./qa-browser-bundle.cjs');
const { createHarness, oid, aid } = require('./payments-read-fixture.cjs');

async function setup(page: Page, harness = createHarness(), props: Record<string,string> = { orderId: oid }) {
    const errors: string[] = [];
    const unexpected: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const css = require('./compiled-admin-css.cjs')() + fs.readFileSync(path.resolve('components/admin-management.module.css'), 'utf8');
    const calls: string[] = [];
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.protocol === 'blob:') return route.continue();
        if (url.origin !== 'https://payments.test') {
            unexpected.push(request.url());
            return route.abort();
        }
        const endpoint = url.pathname;
        if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html',
            body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css + '</style></head><body><div id="root"></div></body></html>' });
        calls.push(endpoint);
        if (['/admin/payments/read-api', '/admin/orders/metadata-api'].includes(endpoint)) {
            const result = await harness.dispatch(request.url());
            return route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: Buffer.from(await result.arrayBuffer()) });
        }
        if (endpoint === '/admin/dashboard/single-qr') return route.fulfill({ status: 503, json: {} });
        if (endpoint === '/admin/orders/workflow-api') return route.fulfill({ json: { order_number: 'SR-PAYMENT', payment_status: 'under_review' } });
        if (endpoint === '/payments/api' && request.method() === 'GET' &&
            url.searchParams.get('path') === '/admin/orders/' + oid + '/qr-allocation')
            return route.fulfill({ json: { state: 'awaiting_verified_payment', reason_code: null, requested_count: 1, allocated_count: 0 } });
        unexpected.push(request.url());
        return route.abort();
    });
    await page.goto('https://payments.test/admin/payments');
    await page.evaluate(props => {
        Object.assign(window, { qaSecurity: { roles: ['finance'], mfa_verified: true, capabilities: ['orders.read', 'payments.review'] }, qaProps: props });
        const revoked: string[] = [];
        const original = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = value => { revoked.push(value); original(value); };
        Object.assign(window, { evidenceRevoked: revoked });
    }, props);
    await page.addScriptTag({ content: bundle({ componentPath: '../components/admin-payments.tsx', exportName: 'AdminPayments', wrapperPath: '../components/admin-shell.tsx' }) });
    return { calls, harness, check: () => {
        expect(unexpected).toEqual([]);
        expect(errors).toEqual([]);
        for (const call of harness.state.calls) {
            expect(call.options.method).toBe('GET');
            expect(new URL(call.url).pathname).not.toMatch(/reconciliation|qr-allocation|qr-inventory|qr-batches|verify|refund/);
        }
    } };
}

const viewEvidence = (page: Page) => page.getByRole('button', { name: 'View evidence', exact: true });
const refresh = (page: Page) => page.getByRole('button', { name: 'Refresh records', exact: true });
const attempts = (page: Page) => page.getByRole('region', { name: 'Payment attempts', exact: true });

test('queue only requests scoped metadata and reporting before record selection', async ({ page }) => {
    const fixture = await setup(page, createHarness(), {});
    await expect(page.getByRole('link', { name: 'View payment attempts for SR-PAYMENT' })).toBeVisible();
    expect(fixture.calls.sort()).toEqual(['/admin/dashboard/single-qr', '/admin/orders/metadata-api']);
    const url = new URL(fixture.harness.state.calls[0].url);
    expect(url.pathname).toBe('/api/v1/admin/order-metadata/single-qr');
    expect(url.searchParams.get('review')).toBe('required');
    fixture.check();
});

test('exact lookup displays a genuine empty result', async ({ page }) => {
    const harness = createHarness();
    harness.state.missingOrder = true;
    const fixture = await setup(page, harness, {});
    await page.getByLabel('Exact order number').fill('UNKNOWN');
    await page.getByRole('button', { name: 'Find payment by order', exact: true }).click();
    await expect(page.getByText('No matching payments', { exact: true })).toBeVisible();
    await expect.poll(() => harness.state.calls.some((call: { url: string }) => new URL(call.url).searchParams.get('order_number') === 'UNKNOWN')).toBeTruthy();
    fixture.check();
});

test('selected attempts redact private sender fields and retain currency', async ({ page }) => {
    const fixture = await setup(page);
    await expect(attempts(page).getByText('USD 19.25', { exact: true })).toBeVisible();
    await expect(page.getByText(/PRIVATE_ACCOUNT|PRIVATE_NAME|PRIVATE_REFERENCE/)).toHaveCount(0);
    expect(fixture.harness.state.calls.map((call: { url: string }) => new URL(call.url).pathname))
        .toEqual(['/api/v1/admin/orders/' + oid + '/payment-attempts']);
    expect(fixture.calls).toContain('/payments/api');
    fixture.check();
});

test('image is requested on demand and object URL is revoked on dismissal', async ({ page }) => {
    const fixture = await setup(page);
    await expect(viewEvidence(page)).toBeVisible();
    expect(fixture.harness.state.calls).toHaveLength(1);
    await viewEvidence(page).click();
    const image = page.getByRole('dialog').getByRole('img');
    await expect(image).toHaveAttribute('src', /^blob:/);
    await expect(image).toHaveJSProperty('naturalWidth', 1);
    await page.getByRole('button', { name: 'Close evidence', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { evidenceRevoked: string[] }).evidenceRevoked.length)).toBe(1);
    await viewEvidence(page).click();
    await expect(image).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { evidenceRevoked: string[] }).evidenceRevoked.length)).toBe(2);
    fixture.check();
});

test('PDF displays unavailable preview without loading private file', async ({ page }) => {
    const harness = createHarness();
    harness.state.type = 'application/pdf';
    const fixture = await setup(page, harness);
    await expect(attempts(page).getByText('Preview unavailable')).toBeVisible();
    await expect(viewEvidence(page)).toHaveCount(0);
    await expect(page.locator('iframe,object,embed')).toHaveCount(0);
    expect(harness.state.calls).toHaveLength(1);
    fixture.check();
});

test('missing and mismatched evidence never renders', async ({ page }) => {
    const { harness, check } = await setup(page);
    await expect(viewEvidence(page)).toBeVisible();
    harness.state.status = 404;
    await viewEvidence(page).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('unavailable');
    await page.getByRole('button', { name: 'Close evidence' }).click();
    harness.state.status = 0;
    harness.state.data = Buffer.from('bad');
    await viewEvidence(page).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('img')).toHaveCount(0);
    check();
});

test('refresh updates attempts and handles empty result', async ({ page }) => {
    const { harness, check } = await setup(page);
    await expect(attempts(page)).toBeVisible();
    harness.state.empty = true;
    await refresh(page).click();
    await expect(page.getByText('No payment attempts returned', { exact: true })).toBeVisible();
    check();
});

for (const status of [401, 403, 503]) test('attempt status ' + status + ' clears private records', async ({ page }) => {
    const { harness, check } = await setup(page);
    await expect(attempts(page)).toBeVisible();
    harness.state.status = status;
    await refresh(page).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(attempts(page)).toHaveCount(0);
    check();
});

test('malformed attempt response fails closed', async ({ page }) => {
    const { harness, check } = await setup(page);
    await expect(attempts(page)).toBeVisible();
    harness.state.malformed = true;
    await refresh(page).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText('NEVER_RENDER')).toHaveCount(0);
    check();
});

test('attempt deep link checks the bounded order response', async ({ page }) => {
    const fixture = await setup(page, createHarness(), { orderId: oid, attemptId: '00000000-0000-4000-8000-000000000999' });
    await expect(page.getByText('No payment attempts returned')).toBeVisible();
    expect(fixture.harness.state.calls).toHaveLength(1);
    await expect(viewEvidence(page)).toHaveCount(0);
    fixture.check();
});

for (const width of [1920, 1440, 768, 360]) test('private evidence at width ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await setup(page);
    await viewEvidence(page).click();
    await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.keyboard.press('Escape');
    await expect(viewEvidence(page)).toBeFocused();
    fixture.check();
});

test('multiple recorded attempts remain separate', async ({ page }) => {
    const harness = createHarness();
    harness.state.items = [
        { attempt_id: aid, state: 'under_review', amount: '19.25', currency_code: 'USD', sender_account: null, sender_holder: {}, evidence: [] },
        { attempt_id: '00000000-0000-4000-8000-000000000704', state: 'verified', amount: '10.00', currency_code: 'PKR', sender_account: null, sender_holder: {}, evidence: [] },
    ];
    const fixture = await setup(page, harness);
    await expect(attempts(page).getByText('USD 19.25')).toBeVisible();
    await expect(attempts(page).getByText('PKR 10.00')).toBeVisible();
    await expect(attempts(page).getByText('Payment verified', { exact: true })).toBeVisible();
    await expect(viewEvidence(page)).toHaveCount(0);
    fixture.check();
});
