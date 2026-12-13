import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const bundle = require('./qa-browser-bundle.cjs');
const { createHarness, oid, aid, pdfId, pdf } = require('./payments-read-fixture.cjs');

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
        if (endpoint === '/admin/orders/workflow-api') return route.fulfill({ json: { id: oid, order_number: 'SR-PAYMENT', payment_status: 'under_review', currency_code: 'USD', total_pkr: '19.25' } });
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
    await expect(page.getByRole('link', { name: 'Review payment for SR-PAYMENT' })).toHaveAttribute('href', /\/admin\/payments\/review\?/);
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
    await expect(page.getByRole('heading', { name: 'Payment Evidence' })).toBeVisible();
    await expect(page.locator('time[datetime="2026-12-13T09:15:00Z"]')).toBeVisible();
    await expect(attempts(page).getByText('Bank transfer')).toBeVisible();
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
    await expect(page.getByText('PDF download only')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download evidence', exact: true })).toBeVisible();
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
    harness.state.data = Buffer.from('bad');
    harness.state.status = 0;
    await page.getByRole('button', { name: 'Retry evidence' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('integrity validation failed');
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
    expect(new URL(fixture.harness.state.calls[0].url).searchParams.get('attempt_id')).toBe('00000000-0000-4000-8000-000000000999');
    expect(new URL(fixture.harness.state.calls[0].url).searchParams.get('view')).toBe('evidence');
    await expect(viewEvidence(page)).toHaveCount(0);
    fixture.check();
});

test('two attachments retain their formats, support zoom and download exact bytes', async ({ page }) => {
    const harness = createHarness();
    harness.state.multiple = true;
    harness.state.data = Buffer.from(await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 1050;
        canvas.height = 1500;
        const context = canvas.getContext('2d')!;
        context.fillStyle = 'white';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#173c3a';
        context.font = '40px sans-serif';
        context.fillText('Synthetic receipt', 80, 100);
        return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    harness.state.metadataSize = harness.state.data.length;
    const fixture = await setup(page, harness);
    await expect(page.getByText('Customer attachment 2')).toBeVisible();
    await viewEvidence(page).click();
    const dialog = page.getByRole('dialog');
    const image = dialog.getByRole('img');
    await expect(image).toHaveJSProperty('naturalHeight', 1500);
    await dialog.getByRole('button', { name: 'View full size' }).click();
    await expect(image).toHaveCSS('width', '1050px');
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    await expect(image).toHaveCSS('width', '1312.5px');
    await dialog.getByRole('button', { name: 'Zoom out' }).click();
    await expect(image).toHaveCSS('width', '1050px');
    await dialog.getByRole('button', { name: 'Reset zoom' }).click();
    expect(await image.evaluate(node => node.getBoundingClientRect().width)).toBeLessThan(1050);
    const imageDownload = page.waitForEvent('download');
    await dialog.getByRole('link', { name: 'Download evidence' }).click();
    const receivedImage = await imageDownload;
    expect(receivedImage.suggestedFilename()).toBe('payment-evidence.png');
    expect(fs.readFileSync((await receivedImage.path())!)).toEqual(harness.state.data);
    await dialog.getByRole('button', { name: 'Close evidence' }).click();
    const pdfDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download evidence', exact: true }).nth(1).click();
    const receivedPdf = await pdfDownload;
    expect(receivedPdf.suggestedFilename()).toBe('payment-evidence.pdf');
    expect(fs.readFileSync((await receivedPdf.path())!)).toEqual(pdf);
    await expect(dialog.locator('img, iframe, object, embed')).toHaveCount(0);
    expect(new URL(harness.state.calls.at(-1).url).pathname.endsWith(pdfId)).toBe(true);
    fixture.check();
});

test('a refused evidence read clears the payment records', async ({ page }) => {
    const { harness, check } = await setup(page);
    await expect(viewEvidence(page)).toBeVisible();
    harness.state.revoke = true;
    await viewEvidence(page).click();
    await expect(page.getByText('Current Finance role and MFA are required.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(viewEvidence(page)).toHaveCount(0);
    check();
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
    await expect(page.getByText('No evidence submitted for this payment attempt.', { exact: true })).toHaveCount(2);
    fixture.check();
});

test('retention-deleted evidence displays as unavailable', async ({ page }) => {
    const harness = createHarness();
    harness.state.items = [{ attempt_id: aid, state: 'verified', amount: '19.25', currency_code: 'USD',
        sender_account: null, sender_holder: {}, evidence: [], evidence_unavailable: true }];
    const fixture = await setup(page, harness);
    await expect(page.getByText('Evidence was submitted but is no longer available.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download evidence', exact: true })).toHaveCount(0);
    fixture.check();
});
