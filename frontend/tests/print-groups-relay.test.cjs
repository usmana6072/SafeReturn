const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const { NextRequest } = require('next/server');

const origin = 'https://staff.example.test';
const id = '00000000-0000-0000-0000-000000000601';
const reference = 'SR-PG-' + 'A'.repeat(32);

function harness() {
  const state = { roles: ['operations'], caps: ['printing.manage'], mfa: true, calls: [], bad: false };
  const modules = new Map();
  function load(file) {
    if (modules.has(file)) return modules.get(file).exports;
    const module = { exports: {} };
    modules.set(file, module);
    const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(source, {
      module, exports: module.exports, URL, URLSearchParams, Request, Response, TextDecoder, AbortSignal,
      process: { env: { SAFERETURN_API_ORIGIN: 'https://backend.example.test' } },
      require(name) {
        if (name === 'next/server') return require(name);
        if (name.endsWith('/auth/config')) return { authConfig: () => ({ origin }) };
        if (name.endsWith('/auth/server')) return { verifiedSession: async () => ({ token: 'fixture' }) };
        if (name.endsWith('/auth/staff')) return {
          StaffAccessError: Error, staffState: async () => ({ roles: state.roles, capabilities: state.caps, mfa_verified: state.mfa }),
        };
        assert(name.startsWith('.'));
        return load(path.resolve(path.dirname(file), name) + '.ts');
      },
      fetch: async (url, options) => {
        state.calls.push({ url, options });
        if (url.endsWith('/download/delivery')) return new Response('%PDF-test', {
          headers: {
            'Content-Type': 'application/pdf', 'Content-Length': '9',
            'Content-Disposition': 'attachment; filename="' + reference + '-delivery.pdf"',
          },
        });
        if (state.bad) return Response.json({ secret: 'provider-private' }, { status: 202 });
        return Response.json({ group_id: id, status: 'deletion_pending', private_key: 'redact' }, { status: 202 });
      },
    }, { filename: file });
    return module.exports;
  }
  const route = load(path.resolve(__dirname, '../app/admin/print-jobs/group-api/route.ts'));
  function post(action, payload, overrides = {}) {
    return route.POST(new NextRequest(origin + '/admin/print-jobs/group-api?action=' + action + '&id=' + id, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'Idempotency-Key': 'synthetic-key', ...overrides },
      body: payload === undefined ? null : JSON.stringify(payload),
    }));
  }
  return { state, post };
}

test('relay independently checks delete authorization, origin, version, reason and confirmation', async () => {
  const { state, post } = harness();
  const deletion = { confirmed: true, revision: 4, reason: 'Synthetic deletion' };
  assert.equal((await post('delete', deletion)).status, 403);
  state.roles.push('security_admin');
  state.caps.push('storage.holds');
  assert.equal((await post('delete', deletion, { Origin: 'https://other.example.test' })).status, 403);
  assert.equal((await post('delete', { ...deletion, reason: '' })).status, 422);
  assert.equal((await post('delete', { ...deletion, confirmed: false })).status, 422);
  assert.equal((await post('delete', { ...deletion, revision: '4' })).status, 422);
  assert.equal(state.calls.length, 0);
  const result = await post('delete', deletion);
  assert.equal(result.status, 202);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await result.json(), { group_id: id, status: 'deletion_pending' });
  assert.equal(state.calls[0].url, 'https://backend.example.test/api/v1/admin/print-groups/' + id + '/delete');
  assert.equal(state.calls[0].options.headers['Idempotency-Key'], 'synthetic-key');
  state.bad = true;
  assert.equal((await post('delete', deletion)).status, 503);
});

test('delivery requires fulfillment authorization and returns a private PDF response', async () => {
  const { state, post } = harness();
  assert.equal((await post('delivery')).status, 403);
  state.caps.push('fulfillment.manage');
  const result = await post('delivery');
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.equal(await result.text(), '%PDF-test');
});
