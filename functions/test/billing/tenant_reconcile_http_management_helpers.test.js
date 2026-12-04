const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeReconcileStripeTenantHttpAction,
  executeReconcileAsaasTenantHttpAction,
  executeReconcileAllStripeTenantsHttpAction,
} = require('../../src/billing/tenant_reconcile_http_management_helpers');

test('executeReconcileStripeTenantHttpAction validates tenantId', async () => {
  const result = await executeReconcileStripeTenantHttpAction({
    request: { body: {} },
    firestore: {},
    verifyFirebaseAuthFromRequest: async () => ({ ok: true }),
    executeReconcileStripeTenantAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeReconcileStripeTenantHttpAction returns auth failure', async () => {
  const result = await executeReconcileStripeTenantHttpAction({
    request: { body: { tenantId: 'tenant-1' } },
    firestore: {},
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'invalid_token',
      message: 'Token invalido.',
    }),
    executeReconcileStripeTenantAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'invalid_token');
});

test('executeReconcileStripeTenantHttpAction delegates with parsed payload', async () => {
  const deps = {
    assertPlatformAdminActor: () => ({}),
    loadStripeIntegrationRuntime: () => ({}),
    reconcileTenantBillingState: () => ({}),
    timestampFromDate: () => ({}),
    billingProviderStripe: 'stripe',
  };

  const result = await executeReconcileStripeTenantHttpAction({
    request: { body: { tenantId: ' tenant-1 ', reason: ' manual-check ' } },
    firestore: { name: 'db' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: true,
      uid: 'uid-1',
      email: 'admin@example.com',
    }),
    executeReconcileStripeTenantAction: async (payload) => ({
      status: 200,
      body: payload,
    }),
    ...deps,
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.tenantId, 'tenant-1');
  assert.equal(result.body.reason, 'manual-check');
  assert.equal(result.body.billingProviderStripe, 'stripe');
});

test('executeReconcileAsaasTenantHttpAction validates tenantId', async () => {
  const result = await executeReconcileAsaasTenantHttpAction({
    request: { body: null },
    firestore: {},
    verifyFirebaseAuthFromRequest: async () => ({ ok: true }),
    executeReconcileAsaasTenantAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeReconcileAsaasTenantHttpAction delegates with parsed payload', async () => {
  const deps = {
    assertPlatformAdminActor: () => ({}),
    loadBillingProviderRuntime: () => ({}),
    reconcileTenantBillingState: () => ({}),
    timestampFromDate: () => ({}),
    billingProviderAsaas: 'asaas',
  };

  const result = await executeReconcileAsaasTenantHttpAction({
    request: { body: { tenantId: ' t-2 ', reason: ' nightly ' } },
    firestore: { name: 'db' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: true,
      uid: 'uid-2',
      email: 'ops@example.com',
    }),
    executeReconcileAsaasTenantAction: async (payload) => ({
      status: 200,
      body: payload,
    }),
    ...deps,
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.tenantId, 't-2');
  assert.equal(result.body.reason, 'nightly');
  assert.equal(result.body.billingProviderAsaas, 'asaas');
});

test('executeReconcileAllStripeTenantsHttpAction returns auth failure', async () => {
  const result = await executeReconcileAllStripeTenantsHttpAction({
    request: { body: { dryRun: true, limit: 50 } },
    firestore: {},
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 403,
      error: 'forbidden',
      message: 'Sem permissao.',
    }),
    executeReconcileAllStripeTenantsAction: async () => {
      throw new Error('should_not_call');
    },
    stripeSyncBatchLimit: 100,
  });

  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'forbidden');
});

test('executeReconcileAllStripeTenantsHttpAction normalizes dryRun and limit', async () => {
  const result = await executeReconcileAllStripeTenantsHttpAction({
    request: { body: { dryRun: true, limit: 999.4 } },
    firestore: { name: 'db' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: true,
      uid: 'uid-3',
      email: 'admin@example.com',
    }),
    executeReconcileAllStripeTenantsAction: async (payload) => ({
      status: 200,
      body: payload,
    }),
    stripeSyncBatchLimit: 100,
    assertPlatformAdminActor: () => ({}),
    loadStripeIntegrationRuntime: () => ({}),
    reconcileTenantBillingState: () => ({}),
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.dryRun, true);
  assert.equal(result.body.limit, 500);
  assert.equal(result.body.billingProviderStripe, 'stripe');
});

test('executeReconcileAllStripeTenantsHttpAction uses fallback limit when invalid', async () => {
  const result = await executeReconcileAllStripeTenantsHttpAction({
    request: { body: { limit: 'not-a-number' } },
    firestore: { name: 'db' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: true,
      uid: 'uid-4',
      email: 'admin@example.com',
    }),
    executeReconcileAllStripeTenantsAction: async (payload) => ({
      status: 200,
      body: payload,
    }),
    stripeSyncBatchLimit: 123,
    assertPlatformAdminActor: () => ({}),
    loadStripeIntegrationRuntime: () => ({}),
    reconcileTenantBillingState: () => ({}),
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.limit, 123);
  assert.equal(result.body.dryRun, false);
});
