const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeCreateBillingCheckoutSessionHttpAction,
  executeCreateBillingQuoteHttpAction,
  executeCreateBillingPortalSessionHttpAction,
  executeListBillingCheckoutPlansHttpAction,
} = require('../../src/billing/billing_http_management_helpers');

function createAuthOk() {
  return {
    ok: true,
    uid: 'uid_1',
    email: 'u1@example.com',
    status: 200,
    error: '',
    message: '',
  };
}

test('executeCreateBillingCheckoutSessionHttpAction validates tenantId', async () => {
  const result = await executeCreateBillingCheckoutSessionHttpAction({
    request: { body: {} },
    response: {},
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeCreateBillingCheckoutSessionAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeCreateBillingCheckoutSessionHttpAction returns auth failure', async () => {
  const result = await executeCreateBillingCheckoutSessionHttpAction({
    request: { body: { tenantId: 'tenant_1' } },
    response: {},
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'missing_firebase_auth',
      message: 'missing auth',
    }),
    executeCreateBillingCheckoutSessionAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_firebase_auth');
});

test('executeCreateBillingCheckoutSessionHttpAction delegates parsed payload', async () => {
  const calls = [];
  const result = await executeCreateBillingCheckoutSessionHttpAction({
    request: { body: { tenantId: ' tenant_1 ', billingPlanKey: 'starter' } },
    response: { name: 'res' },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeCreateBillingCheckoutSessionAction: async (input) => {
      calls.push(input);
      return { handledByProxy: false, status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveCheckoutApiProviderSelection: () => ({}),
    proxyBillingRequestToFunction: async () => undefined,
    stripeCheckoutFunctionUrl: 'https://x/checkout',
    createAsaasCheckoutSession: async () => ({}),
    billingProviderStripe: 'stripe',
    billingProviderAsaas: 'asaas',
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_1');
  assert.equal(calls[0].authContext.uid, 'uid_1');
});

test('executeCreateBillingQuoteHttpAction validates tenantId', async () => {
  const result = await executeCreateBillingQuoteHttpAction({
    request: { body: null },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeCreateBillingQuoteAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeCreateBillingQuoteHttpAction delegates parsed payload', async () => {
  const calls = [];
  const result = await executeCreateBillingQuoteHttpAction({
    request: { body: { tenantId: ' t-2 ', addonSeats: 2 } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeCreateBillingQuoteAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveCheckoutApiProviderSelection: () => ({}),
    createAsaasBillingQuote: async () => ({}),
    billingProviderStripe: 'stripe',
    billingProviderAsaas: 'asaas',
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 't-2');
  assert.equal(calls[0].authContext.email, 'u1@example.com');
});

test('executeCreateBillingPortalSessionHttpAction returns auth failure', async () => {
  const result = await executeCreateBillingPortalSessionHttpAction({
    request: { body: { tenantId: 'tenant_1' } },
    response: {},
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 403,
      error: 'forbidden',
      message: 'forbidden',
    }),
    executeCreateBillingPortalSessionAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'forbidden');
});

test('executeCreateBillingPortalSessionHttpAction delegates parsed payload', async () => {
  const calls = [];
  const result = await executeCreateBillingPortalSessionHttpAction({
    request: { body: { tenantId: ' tenant_3 ' } },
    response: { name: 'res' },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeCreateBillingPortalSessionAction: async (input) => {
      calls.push(input);
      return { handledByProxy: false, status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveCheckoutApiProviderSelection: () => ({}),
    proxyBillingRequestToFunction: async () => undefined,
    stripePortalFunctionUrl: 'https://x/portal',
    readAsaasIntegrationConfig: async () => ({}),
    resolveAsaasPortalFallbackUrl: () => '',
    billingProviderStripe: 'stripe',
    billingProviderAsaas: 'asaas',
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_3');
});

test('executeListBillingCheckoutPlansHttpAction validates tenantId', async () => {
  const result = await executeListBillingCheckoutPlansHttpAction({
    request: { method: 'POST', body: {} },
    response: {},
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeListBillingCheckoutPlansAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeListBillingCheckoutPlansHttpAction delegates GET query payload', async () => {
  const calls = [];
  const result = await executeListBillingCheckoutPlansHttpAction({
    request: { method: 'GET', query: { tenantId: ' tenant_4 ' }, body: {} },
    response: { name: 'res' },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeListBillingCheckoutPlansAction: async (input) => {
      calls.push(input);
      return { handledByProxy: false, status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveCheckoutApiProviderSelection: () => ({}),
    proxyBillingRequestToFunction: async () => undefined,
    stripeListPlansFunctionUrl: 'https://x/list',
    listAsaasCheckoutPlansForTenant: async () => ({ plans: [] }),
    billingProviderStripe: 'stripe',
    billingProviderAsaas: 'asaas',
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_4');
  assert.equal(calls[0].authContext.uid, 'uid_1');
});
