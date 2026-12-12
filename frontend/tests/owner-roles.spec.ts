import { test, expect, type Page } from '@playwright/test';
import { parseStaffSecurity, capabilities } from '../lib/auth/staff-contract';

const bundle = require('./qa-browser-bundle.cjs');

async function open(page: Page, roles: string[], allowed: string[]) {
  const security = parseStaffSecurity({ roles, mfa_verified: true, capabilities: allowed });
  const source = bundle({ componentPath: '../components/admin-staff-permissions.tsx', exportName: 'AdminStaffPermissions', wrapperPath: '../components/admin-shell.tsx' });
  await page.route('http://owner-role.test/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<!doctype html><html><body><div id="root"></div><script>window.qaSecurity=' + JSON.stringify(security) + ';window.qaProps={};' + source + '</script></body></html>' }));
  await page.goto('http://owner-role.test/admin');
}

test('owner sees admitted workspaces from database authorization and no role switch', async ({ page }) => {
  await open(page, ['owner'], [...capabilities]);
  const navigation = page.getByRole('navigation', { name: 'Staff navigation' });
  await expect(navigation).toBeVisible();
  for (const path of ['/admin', '/admin/orders', '/admin/payments', '/admin/products', '/admin/print-jobs',
    '/admin/templates', '/admin/template-qa', '/admin/shipments', '/admin/users', '/admin/payment-instructions',
    '/admin/finance/sheet-sync', '/admin/storage', '/admin/system']) {
    await expect(navigation.locator(`a[href="${path}"]`)).toBeVisible();
  }
  for (const path of ['/admin/inventory', '/admin/ready-to-ship', '/admin/finance/reconciliation', '/admin/notifications']) {
    await expect(navigation.locator(`a[href="${path}"]`)).toHaveCount(0);
  }
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Reset Demo|Change Role/i })).toHaveCount(0);
  await expect(page.getByText('Owner', { exact: true })).toBeVisible();
});

test('finance navigation follows its supplied capabilities and ignores local demo role data', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('safereturn_admin_role', 'owner');
    localStorage.setItem('safereturn_demo_db', JSON.stringify({ users: [{ role: 'owner' }] }));
  });
  await open(page, ['finance'], ['orders.read', 'payments.review', 'finance.mirror', 'storage.metadata']);
  const navigation = page.getByRole('navigation', { name: 'Staff navigation' });
  await expect(navigation.locator('a[href="/admin/payments"]')).toBeVisible();
  for (const path of ['/admin/support', '/admin/users', '/admin/shipments', '/admin/staff-permissions'])
    await expect(navigation.locator(`a[href="${path}"]`)).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
});

test('Urdu confirmation restores focus and feedback announces the result', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const source = bundle({ componentPath: './fixtures/admin-feedback.tsx', exportName: 'AdminFeedbackFixture',
    wrapperPath: '../components/admin-shell.tsx' });
  await page.route('http://owner-role.test/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<!doctype html><html><body><div id="root"></div><script>window.qaUr=true;window.qaSecurity=' +
    JSON.stringify(parseStaffSecurity({ roles: ['finance'], capabilities: [], mfa_verified: true })) +
    ';' + source + '</script></body></html>' }));
  await page.goto('http://owner-role.test/admin');
  const trigger = page.getByRole('button', { name: 'Open confirmation' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Confirm fixture action' });
  await expect(dialog.getByRole('button', { name: 'منسوخ کریں' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'تصدیق کریں' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole('button', { name: 'تصدیق کریں' }).click();
  await expect(dialog.getByRole('button', { name: 'کارروائی جاری ہے…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(page.getByLabel('Submissions')).toHaveText('1');
  const feedback = page.getByRole('region', { name: 'اطلاعات', exact: true });
  const polite = feedback.locator('[aria-live="polite"]');
  await expect(polite).toHaveText('Fixture action saved');
  await feedback.getByRole('button', { name: 'اطلاع بند کریں', exact: true }).click();
  await expect(polite).toBeEmpty();
  await page.getByRole('button', { name: 'Show warning' }).click();
  await expect(polite).toHaveText('Fixture warning');
  await page.getByRole('button', { name: 'Show error' }).click();
  await expect(feedback.locator('[aria-live="assertive"]')).toHaveText('Fixture error');
});
