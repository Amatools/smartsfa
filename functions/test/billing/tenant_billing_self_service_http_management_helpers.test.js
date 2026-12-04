const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeTenantBillingSelfServiceHttpAction,
} = require('../../src/billing/tenant_billing_self_service_http_management_helpers');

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

test('executeTenantBillingSelfServiceHttpAction validates tenantId', async () => {
  const result = await executeTenantBillingSelfServiceHttpAction({
    request: { body: { action: 'stop_renewal' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingSelfServiceAction: (value) => String(value ?? '').trim(),
    executeTenantBillingSelfServiceAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeTenantBillingSelfServiceHttpAction validates action', async () => {
  const result = await executeTenantBillingSelfServiceHttpAction({
    request: { body: { tenantId: 'tenant_1', action: 'invalid' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingSelfServiceAction: () => '',
    executeTenantBillingSelfServiceAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_action');
});

test('executeTenantBillingSelfServiceHttpAction returns auth failure', async () => {
  const result = await executeTenantBillingSelfServiceHttpAction({
    request: { body: { tenantId: 'tenant_1', action: 'stop_renewal' } },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'missing_firebase_auth',
      message: 'missing auth',
    }),
    normalizeBillingSelfServiceAction: (value) => String(value ?? '').trim(),
    executeTenantBillingSelfServiceAction: async () => {
      throw new Error('should_not_call');
    },
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_firebase_auth');
});

test('executeTenantBillingSelfServiceHttpAction delegates parsed payload', async () => {
  const calls = [];
  const result = await executeTenantBillingSelfServiceHttpAction({
    request: {
      body: {
        tenantId: ' tenant_1 ',
        action: 'CANCEL_NOW',
        reason: '  upgrade requested  ',
      },
    },
    firestore: { name: 'fs' },
    verifyFirebaseAuthFromRequest: async () => createAuthOk(),
    normalizeBillingSelfServiceAction: (value) =>
      String(value ?? '').trim().toLowerCase(),
    executeTenantBillingSelfServiceAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    assertTenantBillingActorPermission: async () => ({ allowed: true }),
    readCheckoutApiConfig: async () => ({}),
    resolveCheckoutApiProviderSelection: () => ({}),
    loadBillingProviderRuntime: async () => ({ ok: true }),
    applyTenantBillingSelfServiceActionToProvider: async () => ({}),
    mapBillingStatusToAccountState: () => 'active',
    enforceTenantSeatAllowanceForTenant: async () => ({}),
    timestampFromDate: () => ({}),
    billingProviderAsaas: 'asaas',
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_1');
  assert.equal(calls[0].action, 'cancel_now');
  assert.equal(calls[0].reason, 'upgrade requested');
  assert.equal(calls[0].authContext.uid, 'uid_1');
});
