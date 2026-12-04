const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeManageTenantBillingStateHttpAction,
  executeUpdateBillingSeatAddonsHttpAction,
} = require('../../src/billing/tenant_billing_admin_http_management_helpers');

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

test('executeManageTenantBillingStateHttpAction validates tenantId', async () => {
  const result = await executeManageTenantBillingStateHttpAction({
    request: { body: { action: 'grant_7_days' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeManageTenantBillingStateAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeManageTenantBillingStateHttpAction validates action set', async () => {
  const result = await executeManageTenantBillingStateHttpAction({
    request: { body: { tenantId: 'tenant_1', action: 'invalid' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeManageTenantBillingStateAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_action');
});

test('executeManageTenantBillingStateHttpAction requires reason for manual seats', async () => {
  const result = await executeManageTenantBillingStateHttpAction({
    request: { body: { tenantId: 'tenant_1', action: 'adjust_seats_manual' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeManageTenantBillingStateAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeManageTenantBillingStateHttpAction returns auth failure', async () => {
  const result = await executeManageTenantBillingStateHttpAction({
    request: {
      body: { tenantId: 'tenant_1', action: 'grant_7_days', reason: 'ops' },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'missing_firebase_auth',
      message: 'missing auth',
    }),
    executeManageTenantBillingStateAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_firebase_auth');
});

test('executeManageTenantBillingStateHttpAction delegates parsed payload', async () => {
  const calls = [];
  const result = await executeManageTenantBillingStateHttpAction({
    request: {
      body: {
        tenantId: ' tenant_1 ',
        action: 'GRANT_30_DAYS',
        reason: '  rotate  ',
        provider: ' stripe ',
        manualIncludedSeats: 10,
        manualAddonSeats: 2,
        manualOverrideDays: 15,
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    executeManageTenantBillingStateAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertPlatformAdminActor: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveTenantBillingProviderKey: () => 'stripe',
    loadBillingProviderRuntime: async () => ({ ok: true }),
    applyTenantBillingActionToProvider: async () => ({}),
    enforceTenantSeatAllowanceForTenant: async () => ({}),
    timestampFromDate: () => ({}),
    billingProviderStripe: 'stripe',
    billingProviderAsaas: 'asaas',
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_1');
  assert.equal(calls[0].action, 'grant_30_days');
  assert.equal(calls[0].reason, 'rotate');
  assert.equal(calls[0].providerHint, 'stripe');
  assert.equal(calls[0].authContext.uid, 'uid_1');
});

test('executeUpdateBillingSeatAddonsHttpAction validates tenantId', async () => {
  const result = await executeUpdateBillingSeatAddonsHttpAction({
    request: { body: { addonSeatsDelta: 1 } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingPlanKey: () => 'starter',
    readNonNegativeInteger: () => 1,
    executeUpdateBillingSeatAddonsAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeUpdateBillingSeatAddonsHttpAction validates addonSeatsDelta range', async () => {
  const result = await executeUpdateBillingSeatAddonsHttpAction({
    request: { body: { tenantId: 'tenant_1', addonSeatsDelta: 22 } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingPlanKey: () => 'starter',
    readNonNegativeInteger: () => 22,
    executeUpdateBillingSeatAddonsAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeUpdateBillingSeatAddonsHttpAction returns auth failure', async () => {
  const result = await executeUpdateBillingSeatAddonsHttpAction({
    request: { body: { tenantId: 'tenant_1', addonSeatsDelta: 1 } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 403,
      error: 'forbidden',
      message: 'forbidden',
    }),
    normalizeBillingPlanKey: () => 'starter',
    readNonNegativeInteger: () => 1,
    executeUpdateBillingSeatAddonsAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'forbidden');
});

test('executeUpdateBillingSeatAddonsHttpAction delegates parsed payload', async () => {
  const calls = [];
  const result = await executeUpdateBillingSeatAddonsHttpAction({
    request: {
      body: {
        tenantId: ' tenant_9 ',
        billingPlanKey: ' growth ',
        addonSeatsDelta: 3,
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingPlanKey: (value) => String(value ?? '').trim().toLowerCase(),
    readNonNegativeInteger: (value) => Number(value ?? 0),
    executeUpdateBillingSeatAddonsAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveCheckoutApiProviderSelection: () => ({}),
    loadBillingProviderRuntime: async () => ({ ok: true }),
    applyStripeSeatAddonDeltaToActiveSubscription: async () => ({}),
    applyAsaasSeatAddonDeltaToActiveSubscription: async () => ({}),
    enforceTenantSeatAllowanceForTenant: async () => ({}),
    billingProviderStripe: 'stripe',
    billingProviderAsaas: 'asaas',
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_9');
  assert.equal(calls[0].billingPlanKey, 'growth');
  assert.equal(calls[0].addonSeatsDelta, 3);
  assert.equal(calls[0].authContext.email, 'u1@example.com');
});
