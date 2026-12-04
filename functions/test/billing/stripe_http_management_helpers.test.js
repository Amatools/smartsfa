const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeCreateStripeCheckoutSessionHttpAction,
  executeCreateStripePortalSessionHttpAction,
} = require('../../src/billing/stripe_http_management_helpers');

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

test('executeCreateStripeCheckoutSessionHttpAction validates payload fields', async () => {
  const result = await executeCreateStripeCheckoutSessionHttpAction({
    request: { body: {} },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingPlanKey: () => '',
    isValidHttpAbsoluteUrl: () => true,
    executeCreateStripeCheckoutSessionAction: async () => ({ status: 200, body: {} }),
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    loadStripePlanMapping: async () => null,
    resolveStripeSeatAddonMappingForBasePlan: async () => null,
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeCreateStripeCheckoutSessionHttpAction validates redirect URLs', async () => {
  const result = await executeCreateStripeCheckoutSessionHttpAction({
    request: {
      body: {
        tenantId: 'tenant_1',
        billingPlanKey: 'starter',
        successUrl: 'notaurl',
        cancelUrl: 'https://app.example/cancel',
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingPlanKey: (value) => String(value ?? '').trim(),
    isValidHttpAbsoluteUrl: (value) => value.startsWith('https://'),
    executeCreateStripeCheckoutSessionAction: async () => ({ status: 200, body: {} }),
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    loadStripePlanMapping: async () => null,
    resolveStripeSeatAddonMappingForBasePlan: async () => null,
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_redirect_url');
});

test('executeCreateStripeCheckoutSessionHttpAction returns auth failure payload', async () => {
  const result = await executeCreateStripeCheckoutSessionHttpAction({
    request: {
      body: {
        tenantId: 'tenant_1',
        billingPlanKey: 'starter',
        successUrl: 'https://app.example/success',
        cancelUrl: 'https://app.example/cancel',
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'missing_firebase_auth',
      message: 'missing auth',
    }),
    normalizeBillingPlanKey: (value) => String(value ?? '').trim(),
    isValidHttpAbsoluteUrl: () => true,
    executeCreateStripeCheckoutSessionAction: async () => ({ status: 200, body: {} }),
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    loadStripePlanMapping: async () => null,
    resolveStripeSeatAddonMappingForBasePlan: async () => null,
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_firebase_auth');
});

test('executeCreateStripeCheckoutSessionHttpAction delegates with normalized payload on success', async () => {
  const calls = [];
  const result = await executeCreateStripeCheckoutSessionHttpAction({
    request: {
      body: {
        tenantId: ' tenant_1 ',
        billingPlanKey: ' starter ',
        successUrl: 'https://app.example/success',
        cancelUrl: 'https://app.example/cancel',
        addonSeats: 2,
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingPlanKey: (value) => String(value ?? '').trim().toLowerCase(),
    isValidHttpAbsoluteUrl: () => true,
    executeCreateStripeCheckoutSessionAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    loadStripePlanMapping: async () => null,
    resolveStripeSeatAddonMappingForBasePlan: async () => null,
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_1');
  assert.equal(calls[0].billingPlanKey, 'starter');
  assert.equal(calls[0].successUrl, 'https://app.example/success');
  assert.equal(calls[0].cancelUrl, 'https://app.example/cancel');
  assert.equal(calls[0].authContext.uid, 'uid_1');
});

test('executeCreateStripePortalSessionHttpAction validates payload fields', async () => {
  const result = await executeCreateStripePortalSessionHttpAction({
    request: { body: {} },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    isValidHttpAbsoluteUrl: () => true,
    executeCreateStripePortalSessionAction: async () => ({ status: 200, body: {} }),
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeCreateStripePortalSessionHttpAction validates return URL', async () => {
  const result = await executeCreateStripePortalSessionHttpAction({
    request: {
      body: {
        tenantId: 'tenant_1',
        returnUrl: 'notaurl',
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    isValidHttpAbsoluteUrl: () => false,
    executeCreateStripePortalSessionAction: async () => ({ status: 200, body: {} }),
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_return_url');
});

test('executeCreateStripePortalSessionHttpAction returns auth failure payload', async () => {
  const result = await executeCreateStripePortalSessionHttpAction({
    request: {
      body: {
        tenantId: 'tenant_1',
        returnUrl: 'https://app.example/return',
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'missing_firebase_auth',
      message: 'missing auth',
    }),
    isValidHttpAbsoluteUrl: () => true,
    executeCreateStripePortalSessionAction: async () => ({ status: 200, body: {} }),
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_firebase_auth');
});

test('executeCreateStripePortalSessionHttpAction delegates with parsed payload on success', async () => {
  const calls = [];
  const result = await executeCreateStripePortalSessionHttpAction({
    request: {
      body: {
        tenantId: ' tenant_1 ',
        returnUrl: 'https://app.example/return',
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    isValidHttpAbsoluteUrl: () => true,
    executeCreateStripePortalSessionAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    billingProviderStripe: 'stripe',
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_1');
  assert.equal(calls[0].returnUrl, 'https://app.example/return');
  assert.equal(calls[0].authContext.uid, 'uid_1');
});
