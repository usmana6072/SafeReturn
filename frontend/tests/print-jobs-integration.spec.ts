import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';

const bundle = require('./qa-browser-bundle.cjs');
const { createHarness, jid, oid, job } = require('./print-jobs-fixture.cjs');
const screen = bundle({ componentPath: '../components/admin-print-jobs.tsx',
    exportName: 'AdminPrintJobs', wrapperPath: '../components/admin-shell.tsx' });
const css = require('./compiled-admin-css.cjs')() + fs.readFileSync('components/admin-management.module.css', 'utf8');
test.describe.configure({ timeout: 60000 });

async function setup(page: Page, harness = createHarness(), props: { jobId?: string; initialOrderId?: string } = {}, search = '') {
    const forbidden: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === 'https://prints.test' && url.pathname === '/admin/print-jobs/metadata-api') {
            const result = await harness.dispatch(request.url());
            return route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
        }
        if (url.origin === 'https://prints.test' && request.isNavigationRequest()) return route.fulfill({
            contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width"><style>' + css + '</style><div id="root"></div>',
        });
        forbidden.push(request.url());
        return route.abort();
    });
    await page.goto('https://prints.test/admin/print-jobs' + (props.jobId ? '/' + props.jobId : '') + search);
    await page.evaluate(props => Object.assign(window, { qaProps: props,
        qaSecurity: { roles: ['operations'], capabilities: ['printing.manage'], mfa_verified: true } }), props);
    await page.addScriptTag({ content: screen });
    return () => {
        expect(forbidden).toEqual([]);
        expect(errors).toEqual([]);
        for (const call of harness.state.calls) {
            const url = new URL(call.url);
            expect(call.options.method).toBe('GET');
            expect(url.pathname).not.toMatch(/qr-allocation|qr-inventory|qr-batches|print-artifacts|download|\/qa|export/);
            if (url.pathname.endsWith('print-jobs') || url.pathname.endsWith('/counts'))
                expect(url.searchParams.get('commerce_model')).toBe('single_qr');
        }
    };
}

const records = (page: Page) => page.getByRole('region', { name: 'Print jobs table' });
const href = (id: string) => '/admin/print-jobs/' + id;

test('single QR table loads newest first with independent counts', async ({ page }) => {
    const h = createHarness();
    const check = await setup(page, h);
    await expect(records(page).getByRole('link').first()).toHaveAttribute('href', href(job(3).job_id));
    await expect.poll(() => h.state.calls.length).toBe(2);
    expect(h.state.calls.some((call: { url: string }) => new URL(call.url).pathname.endsWith('/counts'))).toBeTruthy();
    await expect(page.getByRole('button', { name: 'Download PDF' })).toHaveCount(0);
    check();
});

test('cursor next and previous retain applied status', async ({ page }) => {
    const h = createHarness();
    const check = await setup(page, h, {}, '?job_status=ready');
    await expect(records(page)).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(records(page).getByRole('link')).toHaveAttribute('href', href(jid));
    expect(new URL(h.state.calls.at(-1).url).searchParams.get('job_status')).toBe('ready');
    await page.getByRole('button', { name: 'Previous', exact: true }).click();
    await expect(records(page).getByRole('link').first()).toHaveAttribute('href', href(job(3).job_id));
    check();
});

test('exact order filter has an honest empty state', async ({ page }) => {
    const check = await setup(page, createHarness(), {}, '?order_number=MISSING');
    await expect(page.getByText('No matching print jobs', { exact: true })).toBeVisible();
    check();
});

test('capped counts and an unavailable count service never remove the list', async ({ page }) => {
    const h = createHarness();
    h.state.capped = true;
    const check = await setup(page, h);
    await expect(page.getByText('1,000+', { exact: true })).toBeVisible();
    h.state.countStatus = 503;
    await page.getByRole('button', { name: 'Refresh print jobs', exact: true }).click();
    await expect(page.getByText('Print statistics are unavailable.')).toBeVisible();
    await expect(records(page)).toBeVisible();
    await expect(page.getByText('1,000+', { exact: true })).toHaveCount(0);
    check();
});

test('order handoff keeps the single QR list scoped to its ID', async ({ page }) => {
    const h = createHarness();
    const check = await setup(page, h, { initialOrderId: oid }, '?orderId=' + oid);
    await expect(page.getByRole('heading', { name: 'Order revisions' })).toBeVisible();
    await expect(records(page)).toBeVisible();
    expect(h.state.calls.every((call: { url: string }) => new URL(call.url).searchParams.get('order_id') === oid)).toBeTruthy();
    check();
});

test('detail and revision history never auto-download or reveal raw sensitive metadata', async ({ page }) => {
    const h = createHarness();
    const check = await setup(page, h, { jobId: jid });
    await expect(page.getByRole('heading', { name: 'PDF artifacts' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('region', { name: 'Print revision history' })).toBeVisible();
    await expect(page.getByText('Print failure recorded', { exact: true })).toBeVisible();
    await expect(page.getByText(/PRIVATE_PROVIDER_CANARY|PRIVATE_PURCHASE_CANARY/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Download PDF' })).toBeVisible();
    expect(h.state.calls).toHaveLength(2);
    await page.getByRole('button', { name: 'Refresh Print Job' }).click();
    await expect.poll(() => h.state.calls.length).toBe(3);
    check();
});

test('invalid detail UUID fails before upstream', async ({ page }) => {
    const h = createHarness();
    const check = await setup(page, h, { jobId: 'invalid-job' });
    await expect(page.getByRole('alert')).toBeVisible();
    expect(h.state.calls).toHaveLength(0);
    check();
});

test('deleted artifact is visibly unavailable for download', async ({ page }) => {
    const h = createHarness();
    h.state.deleted = true;
    const check = await setup(page, h, { jobId: jid });
    await expect(page.getByText(/^Deleted ·/)).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Download PDF' })).toHaveCount(0);
    check();
});

for (const status of [401,403,503]) test('list status ' + status + ' fails closed', async ({ page }) => {
    const h = createHarness();
    h.state.status = status;
    const check = await setup(page, h);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(records(page)).toHaveCount(0);
    check();
});

test('invalid detail shape is rejected', async ({ page }) => {
    const h = createHarness();
    h.state.extra = true;
    const check = await setup(page, h, { jobId: jid });
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText('NEVER_RENDER')).toHaveCount(0);
    check();
});

for (const width of [360,768,1440,1920]) test('print layout at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const check = await setup(page);
    await expect(records(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    if (width === 360) {
        await page.getByRole('button', { name: 'More filters' }).click();
        await expect(page.getByLabel('Job status', { exact: true })).toBeVisible();
    }
    check();
});
