const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeTestSankhyaAuthenticationHttpAction,
  executeSyncSankhyaCatalogModuleHttpAction,
  executeFetchSankhyaOperationTypesHttpAction,
} = require('../../src/billing/sankhya_http_management_helpers');

test('executeTestSankhyaAuthenticationHttpAction delegates requestBody and dependencies', async () => {
  const calls = [];
  const result = await executeTestSankhyaAuthenticationHttpAction({
    request: { body: { environment: 'sandbox' } },
    executeTestSankhyaAuthenticationAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    sankhyaProductionUrl: 'https://prod',
    sankhyaSandboxUrl: 'https://sandbox',
    fetchImpl: async () => ({}),
    createAbortSignalTimeout: () => ({}),
    urlSearchParamsClass: URLSearchParams,
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].requestBody.environment, 'sandbox');
  assert.equal(calls[0].sankhyaProductionUrl, 'https://prod');
});

test('executeSyncSankhyaCatalogModuleHttpAction delegates request and requestBody', async () => {
  const calls = [];
  const request = { body: { tenantId: 'tenant_1' }, headers: { authorization: 'Bearer x' } };

  const result = await executeSyncSankhyaCatalogModuleHttpAction({
    request,
    firestore: { name: 'fs' },
    executeSyncSankhyaCatalogModuleAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    validateEnterpriseOwnerAccess: async () => ({ allowed: true }),
    authenticateInSankhya: async () => ({}),
    readBearerToken: () => 'token',
    syncSankhyaProductsModule: async () => ({}),
    syncSankhyaTaxRulesModule: async () => ({}),
    syncSankhyaClientesModule: async () => ({}),
    syncSankhyaProductImagesModule: async () => ({}),
    syncSankhyaPriceTablesModule: async () => ({}),
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].request, request);
  assert.equal(calls[0].requestBody.tenantId, 'tenant_1');
});

test('executeFetchSankhyaOperationTypesHttpAction delegates requestBody and dependencies', async () => {
  const calls = [];
  const result = await executeFetchSankhyaOperationTypesHttpAction({
    request: { body: { includeInactive: true } },
    executeFetchSankhyaOperationTypesAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    authenticateInSankhya: async () => ({}),
    readBearerToken: () => 'token',
    buildSankhyaOperationTypesSql: () => 'select 1',
    executeSankhyaDbExplorerQuery: async () => [],
    mapSankhyaOperationTypeRow: () => ({}),
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].requestBody.includeInactive, true);
});
