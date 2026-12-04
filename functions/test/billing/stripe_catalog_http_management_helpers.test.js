const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeListStripeCatalogHttpAction,
  executeCreateStripeCatalogPlanHttpAction,
  executeListStripeCheckoutPlansHttpAction,
} = require('../../src/billing/stripe_catalog_http_management_helpers');

function createAuthOk() {
  return {
    ok: true,
    status: 200,
    error: '',
    message: '',
    uid: 'uid_1',
    email: 'u1@example.com',
  };
}

test('executeListStripeCatalogHttpAction returns auth failure payload', async () => {
  const result = await executeListStripeCatalogHttpAction({
    request: { method: 'GET', query: { limitProducts: '5' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'missing_firebase_auth',
      message: 'missing auth',
    }),
    executeListStripeCatalogAction: async () => ({ status: 200, body: {} }),
    assertPlatformAdminActor: async () => ({ allowed: true }),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_firebase_auth');
});

test('executeListStripeCatalogHttpAction delegates GET query payload', async () => {
  const calls = [];
  const result = await executeListStripeCatalogHttpAction({
    request: {
      method: 'GET',
      query: { limitProducts: '7', activeOnly: 'false' },
      body: { ignored: true },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeListStripeCatalogAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertPlatformAdminActor: async () => ({ allowed: true }),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.limitProducts, '7');
  assert.equal(calls[0].authContext.uid, 'uid_1');
});

test('executeCreateStripeCatalogPlanHttpAction returns auth failure payload', async () => {
  const result = await executeCreateStripeCatalogPlanHttpAction({
    request: { body: { productName: 'Starter' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 403,
      error: 'forbidden',
      message: 'not allowed',
    }),
    executeCreateStripeCatalogPlanAction: async () => ({ status: 200, body: {} }),
    assertPlatformAdminActor: async () => ({ allowed: true }),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    normalizeBillingPlanKey: () => 'starter',
    buildStripeRecommendedLookupKey: () => 'key',
    buildStripeCatalogPlanMetadata: () => ({}),
    timestampFromDate: () => ({}),
  });

  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'forbidden');
});

test('executeCreateStripeCatalogPlanHttpAction delegates with body payload', async () => {
  const calls = [];
  const result = await executeCreateStripeCatalogPlanHttpAction({
    request: { body: { productName: 'Starter' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeCreateStripeCatalogPlanAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertPlatformAdminActor: async () => ({ allowed: true }),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    normalizeBillingPlanKey: () => 'starter',
    buildStripeRecommendedLookupKey: () => 'key',
    buildStripeCatalogPlanMetadata: () => ({}),
    timestampFromDate: () => ({}),
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.productName, 'Starter');
  assert.equal(calls[0].authContext.email, 'u1@example.com');
});

test('executeListStripeCheckoutPlansHttpAction validates tenantId', async () => {
  const result = await executeListStripeCheckoutPlansHttpAction({
    request: { method: 'POST', body: {} },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeListStripeCheckoutPlansAction: async () => ({ status: 200, body: {} }),
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveStripePlanPrefixByWorkspaceType: () => '',
    buildStripePlanMappingFromDocData: () => null,
    formatPlanAmountLabel: () => '',
    normalizeBillingPlanKey: () => '',
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeListStripeCheckoutPlansHttpAction returns auth failure payload', async () => {
  const result = await executeListStripeCheckoutPlansHttpAction({
    request: { method: 'GET', query: { tenantId: 'tenant_1' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'missing_firebase_auth',
      message: 'missing auth',
    }),
    executeListStripeCheckoutPlansAction: async () => ({ status: 200, body: {} }),
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveStripePlanPrefixByWorkspaceType: () => '',
    buildStripePlanMappingFromDocData: () => null,
    formatPlanAmountLabel: () => '',
    normalizeBillingPlanKey: () => '',
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_firebase_auth');
});

test('executeListStripeCheckoutPlansHttpAction delegates GET query payload', async () => {
  const calls = [];
  const result = await executeListStripeCheckoutPlansHttpAction({
    request: { method: 'GET', query: { tenantId: ' tenant_1 ' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeListStripeCheckoutPlansAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveStripePlanPrefixByWorkspaceType: () => '',
    buildStripePlanMappingFromDocData: () => null,
    formatPlanAmountLabel: () => '',
    normalizeBillingPlanKey: () => '',
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_1');
  assert.equal(calls[0].authContext.uid, 'uid_1');
  assert.equal(calls[0].billingProviderStripe, 'stripe');
});

test('executeListStripeCheckoutPlansHttpAction delegates POST body payload', async () => {
  const calls = [];
  const result = await executeListStripeCheckoutPlansHttpAction({
    request: { method: 'POST', body: { tenantId: ' tenant_2 ' }, query: {} },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeListStripeCheckoutPlansAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveStripePlanPrefixByWorkspaceType: () => '',
    buildStripePlanMappingFromDocData: () => null,
    formatPlanAmountLabel: () => '',
    normalizeBillingPlanKey: () => '',
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_2');
});
