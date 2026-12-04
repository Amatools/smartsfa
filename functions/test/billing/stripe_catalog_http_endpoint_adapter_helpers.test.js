const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createStripeCatalogHttpEndpointAdapters,
} = require('../../src/billing/stripe_catalog_http_endpoint_adapter_helpers');

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function createDeps(overrides = {}) {
  const calls = {
    listCatalog: [],
    createPlan: [],
    listPlans: [],
  };

  const firestoreStub = { name: 'fs' };

  const deps = {
    admin: {
      firestore: () => firestoreStub,
    },
    verifyFirebaseAuthFromRequest: async () => ({ ok: true }),
    executeListStripeCatalogHttpAction: async (input) => {
      calls.listCatalog.push(input);
      return { status: 200, body: { ok: true, source: 'listCatalog' } };
    },
    executeCreateStripeCatalogPlanHttpAction: async (input) => {
      calls.createPlan.push(input);
      return { status: 201, body: { ok: true, source: 'createPlan' } };
    },
    executeListStripeCheckoutPlansHttpAction: async (input) => {
      calls.listPlans.push(input);
      return { status: 200, body: { ok: true, source: 'listPlans' } };
    },
    executeListStripeCatalogAction: async () => ({}),
    executeCreateStripeCatalogPlanAction: async () => ({}),
    executeListStripeCheckoutPlansAction: async () => ({}),
    assertPlatformAdminActor: () => undefined,
    loadStripeIntegrationRuntime: async () => ({}),
    normalizeBillingPlanKey: (value) => String(value || '').trim().toLowerCase(),
    buildStripeRecommendedLookupKey: () => 'lookup_key',
    buildStripeCatalogPlanMetadata: () => ({}),
    assertTenantBillingActorPermission: () => undefined,
    readCheckoutApiConfig: () => ({}),
    resolveStripePlanPrefixByWorkspaceType: () => 'prefix',
    buildStripePlanMappingFromDocData: () => ({}),
    formatPlanAmountLabel: () => 'R$ 10,00',
    billingProviderStripe: 'stripe',
    ...overrides,
  };

  deps.admin.firestore.Timestamp = {
    fromDate: (date) => ({ iso: date.toISOString() }),
  };

  return {
    calls,
    firestoreStub,
    handlers: createStripeCatalogHttpEndpointAdapters(deps),
    deps,
  };
}

test('listStripeCatalog blocks unsupported methods', async () => {
  const { calls, handlers } = createDeps();
  const response = createResponse();

  await handlers.handleListStripeCatalogRequest({ method: 'PUT' }, response);

  assert.equal(response.statusCode, 405);
  assert.deepEqual(response.body, { error: 'method_not_allowed' });
  assert.equal(calls.listCatalog.length, 0);
});

test('listStripeCatalog delegates with firestore and dependencies', async () => {
  const { calls, handlers, deps, firestoreStub } = createDeps();
  const request = { method: 'GET', query: { tenantId: 't1' } };
  const response = createResponse();

  await handlers.handleListStripeCatalogRequest(request, response);

  assert.equal(response.statusCode, 200);
  assert.equal(calls.listCatalog.length, 1);
  assert.equal(calls.listCatalog[0].request, request);
  assert.equal(calls.listCatalog[0].firestore, firestoreStub);
  assert.equal(
    calls.listCatalog[0].verifyFirebaseAuthFromRequest,
    deps.verifyFirebaseAuthFromRequest,
  );
  assert.equal(
    calls.listCatalog[0].executeListStripeCatalogAction,
    deps.executeListStripeCatalogAction,
  );
});

test('createStripeCatalogPlan delegates and injects timestamp adapter', async () => {
  const { calls, handlers } = createDeps();
  const request = { method: 'POST', body: { billingPlanKey: 'pro' } };
  const response = createResponse();

  await handlers.handleCreateStripeCatalogPlanRequest(request, response);

  assert.equal(response.statusCode, 201);
  assert.equal(calls.createPlan.length, 1);
  assert.equal(typeof calls.createPlan[0].timestampFromDate, 'function');

  const stamp = calls.createPlan[0].timestampFromDate(new Date('2026-01-01T00:00:00.000Z'));
  assert.deepEqual(stamp, { iso: '2026-01-01T00:00:00.000Z' });
});

test('listStripeCheckoutPlans blocks unsupported methods and delegates for GET', async () => {
  const { calls, handlers, deps } = createDeps();

  const blockedResponse = createResponse();
  await handlers.handleListStripeCheckoutPlansRequest({ method: 'PUT' }, blockedResponse);
  assert.equal(blockedResponse.statusCode, 405);
  assert.equal(calls.listPlans.length, 0);

  const request = { method: 'GET', query: { tenantId: 'tenant_1' } };
  const response = createResponse();
  await handlers.handleListStripeCheckoutPlansRequest(request, response);

  assert.equal(response.statusCode, 200);
  assert.equal(calls.listPlans.length, 1);
  assert.equal(calls.listPlans[0].request, request);
  assert.equal(calls.listPlans[0].billingProviderStripe, 'stripe');
  assert.equal(
    calls.listPlans[0].assertTenantBillingActorPermission,
    deps.assertTenantBillingActorPermission,
  );
});
