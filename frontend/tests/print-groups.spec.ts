import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const bundle = require('./qa-browser-bundle.cjs');
const id = '00000000-0000-0000-0000-000000000601';
const order = '00000000-0000-0000-0000-000000000602';
const job = '00000000-0000-0000-0000-000000000603';
const ref = 'SR-PG-' + 'A'.repeat(32);
const stamp = '2026-12-13T03:00:00Z';
const raw = fs.readFileSync(path.resolve('components/admin-print-jobs.module.css'), 'utf8').replace(/\.screen/g, '.qa-screen');
const target = '../tmp/print-group-evidence';

async function setup(page: Page, props: { groupId?: string; ur?: boolean; canDelete?: boolean; status?: string } = {}) {
  page.on('pageerror', error => console.error('Browser fixture:', error.message));
  const state = { status: props.status ?? 'empty', commandCount: 0, downloaded: [] as string[], delivered: 1 };
  const stateRecord = () => ({
    id, reference: ref, created_at: stamp, revision: 3, status: state.status, order_count: 2, copy_count: 9,
    logical_count: 3, attempts: 1, held: false, delivered_count: state.delivered,
    failure_code: state.status === 'failed' ? 'group_storage_upload_failed' : state.status === 'cleanup_failed' ? 'group_storage_delete_failed' : null,
    ready_at: stamp, deletion_source: ['deleted', 'cleanup_failed', 'deletion_pending'].includes(state.status) ? 'manual' : null,
    deletion_requested_at: null, deleted_at: state.status === 'deleted' ? stamp : null,
  });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== 'https://print-groups.test') return route.abort();
    if (request.isNavigationRequest()) return route.fulfill({
      contentType: 'text/html', body: '<!doctype html><style>' + raw + '</style><div id="root"></div>',
    });
    if (url.pathname !== '/admin/print-jobs/group-api') return route.abort();
    const action = url.searchParams.get('action');
    if (action === 'pending') return route.fulfill({ json: {
      enabled: true, eligible_count: state.status === 'empty' ? 1 : 0, blocked_count: 1,
      copy_count: state.status === 'empty' ? 4 : 0, offset: 0, limit: 30,
      items: [
        ...state.status === 'empty' ? [{ order_id: order, order_number: 'SR-SYNTH-2', verified_at: stamp, allocation_state: 'allocated', logical_count: 1, copy_count: 4, blocker: null }] : [],
        { order_id: job, order_number: 'SR-SYNTH-3', verified_at: stamp, allocation_state: 'reconciliation_pending', logical_count: 1, copy_count: 3, blocker: 'stock_shortage' },
      ],
    } });
    if (action === 'list') return route.fulfill({ json: {
      items: state.status === 'empty' || ((state.status === 'deleted') !== (url.searchParams.get('history') === 'true')) ? [] : [stateRecord()],
      counts: { active: Number(state.status === 'rendering'), ready: Number(state.status === 'ready'), failed: Number(state.status.includes('failed')), completed: Number(state.status === 'deleted') },
      can_delete: props.canDelete ?? true, has_more: false,
    } });
    if (action === 'detail') return route.fulfill({ json: {
      ...stateRecord(), can_delete: props.canDelete ?? true, recoverable_count: 0,
      deletion_reason: state.status === 'deleted' ? 'Synthetic retention exercise' : null, deletion_requested_by: null,
      artifacts: ['stickers', 'delivery'].map(kind => ({
        kind, filename: ref + '-' + kind + '.pdf', size_bytes: 12000, sha256_hex: 'b'.repeat(64), uploaded_at: stamp,
        deleted_at: state.status === 'deleted' || state.status === 'cleanup_failed' && kind === 'stickers' ? stamp : null,
      })),
      orders: [
        { order_id: order, order_number: 'SR-SYNTH-1', job_id: job, sequence: 1, copy_count: 5, qa_approved: true, shipment_status: 'delivered', fulfillment_status: 'delivered' },
        { order_id: job, order_number: 'SR-SYNTH-2', job_id: order, sequence: 2, copy_count: 4, qa_approved: null, shipment_status: null, fulfillment_status: 'allocated' },
      ],
    } });
    if (action === 'stickers' || action === 'delivery') {
      state.downloaded.push(action);
      return route.fulfill({ contentType: 'application/pdf', body: '%PDF-synthetic' });
    }
    expect(request.method()).toBe('POST');
    expect(request.headers()['idempotency-key']).toMatch(/^[a-z0-9-]{36}$/);
    expect(request.postDataJSON().confirmed).toBe(true);
    state.commandCount++;
    if (action === 'delete') {
      expect(request.postDataJSON()).toEqual({ confirmed: true, revision: 3, reason: 'Synthetic cleanup evidence' });
      state.status = 'deletion_pending';
    } else {
      state.status = 'rendering';
    }
    return route.fulfill({ status: 202, json: { status: action === 'delete' ? 'deletion_pending' : 'queued', group_id: id } });
  });
  await page.goto('https://print-groups.test/admin/print-jobs' + (props.groupId ? '?groupId=' + props.groupId : ''));
  await page.evaluate(input => Object.assign(window, {
    qaSecurity: { roles: ['operations', 'security_admin'], mfa_verified: true, capabilities: ['printing.manage', 'fulfillment.manage', 'storage.holds'] },
    qaProps: { groupId: input.groupId, ur: !!input.ur }, qaUr: !!input.ur,
  }), props);
  await page.addScriptTag({ content: bundle({
    componentPath: '../components/admin-print-groups.tsx', exportName: 'AdminPrintGroups', wrapperPath: '../components/admin-shell.tsx',
  }) });
  return state;
}

test('one record and its two downloads through the keyboard menu', async ({ page }) => {
  const state = await setup(page);
  await expect(page.getByText('QR stock shortage')).toBeVisible();
  await page.screenshot({ path: target + '/01-awaiting-generation.png', fullPage: true });
  await page.getByRole('button', { name: 'Generate PDFs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Generate PDFs' });
  await expect(dialog.getByText(/exactly two private PDFs/)).toBeVisible();
  await page.screenshot({ path: target + '/02-confirm-generation.png' });
  await dialog.getByRole('button', { name: 'Generate PDFs' }).click();
  expect(state.commandCount).toBe(1);
  await expect(page.getByText('Rendering', { exact: true })).toBeVisible();
  await page.screenshot({ path: target + '/03-rendering.png', fullPage: true });
  state.status = 'ready';
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: ref });
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Both available')).toBeVisible();
  const menu = row.getByRole('button', { name: 'Actions for ' + ref });
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Download Sticker PDF' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Delivery PDF' })).toBeVisible();
  await page.screenshot({ path: target + '/04-ready-group-actions.png', fullPage: true });
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
});

test('manual confirmation, partial failure and archived evidence', async ({ page }) => {
  const state = await setup(page, { groupId: id, status: 'ready' });
  await expect(page.getByText('Orders in document sequence')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Sticker PDF' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Delivery PDF' })).toBeVisible();
  await page.screenshot({ path: target + '/05-details-and-delivery-progress.png', fullPage: true });
  await page.getByRole('button', { name: 'Actions for ' + ref }).click();
  await page.getByRole('button', { name: 'Delete Print Group' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Print Group' });
  await expect(dialog.getByText(/Some orders are undelivered/)).toBeVisible();
  await expect(dialog.getByText(ref + '-stickers.pdf')).toBeVisible();
  await expect(dialog.getByText(ref + '-delivery.pdf')).toBeVisible();
  await page.screenshot({ path: target + '/06-manual-deletion-warning.png' });
  await dialog.getByRole('button', { name: 'Delete Both PDFs' }).click();
  expect(state.commandCount).toBe(0);
  await dialog.getByLabel('Deletion reason').fill('Synthetic cleanup evidence');
  await dialog.getByRole('button', { name: 'Delete Both PDFs' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Deletion pending', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: target + '/07-deletion-pending.png', fullPage: true });
  state.status = 'cleanup_failed';
  await expect(page.getByText('Cleanup failed · retry scheduled', { exact: true })).toBeVisible({ timeout: 10000 });
  await page.screenshot({ path: target + '/08-partial-deletion.png', fullPage: true });
  state.status = 'deleted';
  await expect(page.getByText('Synthetic retention exercise')).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('button', { name: 'Download Delivery PDF' })).toHaveCount(0);
  await page.screenshot({ path: target + '/09-deleted-history.png', fullPage: true });
});

test('failed generation retry and restricted deletion on a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, { groupId: id, status: 'failed', canDelete: false });
  await page.getByRole('button', { name: 'Actions for ' + ref }).click();
  await expect(page.getByRole('button', { name: 'Retry Generation' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete Print Group' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: target + '/10-failed-recovery-mobile.png', fullPage: true });
});
