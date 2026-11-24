const test = require('node:test');
const assert = require('node:assert/strict');

const {
  reconcileTenantAsaasState,
} = require('../../src/billing/asaas_reconcile_helpers');

function createTenantFirestore(tenantById, providerRefsById = {}, quotes = []) {
  const tenantWrites = [];
  const providerRefWrites = [];
  const firestore = {
    collection(name) {
      if (name === 'tenants') {
        return {
          doc(id) {
            return {
              async get() {
                const data = tenantById[id];
                return {
                  exists: data !== undefined,
                  data: () => (data ? { ...data } : undefined),
                };
              },
              async set(patch, options) {
                tenantWrites.push({ id, patch, options });
              },
            };
          },
        };
      }

      if (name === 'billing_provider_refs') {
        return {
          doc(id) {
            return {
              async get() {
                const data = providerRefsById[id];
                return {
                  exists: data !== undefined,
                  data: () => (data ? { ...data } : undefined),
                };
              },
              async set(patch, options) {
                providerRefWrites.push({ id, patch, options });
              },
            };
          },
        };
      }

      if (name === 'billing_quotes') {
        return {
          where(field, op, value) {
            return {
              limit(limitValue) {
                return {
                  async get() {
                    const filtered = quotes
                      .filter((item) => {
                        if (op !== '==') {
                          return false;
                        }
                        return String(item?.[field] ?? '') === String(value ?? '');
                      })
                      .slice(0, Number(limitValue) || quotes.length)
                      .map((item) => ({
                        data: () => ({ ...item }),
                      }));
                    return {
                      docs: filtered,
                    };
                  },
                };
              },
            };
          },
        };
      }

      throw new Error(`Unexpected collection ${name}`);
    },
  };
  return { firestore, tenantWrites, providerRefWrites };
}

test('reconcileTenantAsaasState validates tenant id and runtime', async () => {
  const { firestore } = createTenantFirestore({});

  await assert.rejects(
    () =>
      reconcileTenantAsaasState({
        firestore,
        asaasRuntime: { apiKey: 'k', apiBaseUrl: 'https://sandbox.asaas.com' },
        tenantId: '',
        fetchAsaasApiJson: async () => ({}),
        buildTenantPatchFromAsaasEvent: () => ({}),
      }),
    /tenantId invalido/,
  );

  await assert.rejects(
    () =>
      reconcileTenantAsaasState({
        firestore,
        asaasRuntime: {},
        tenantId: 'tenant_1',
        fetchAsaasApiJson: async () => ({}),
        buildTenantPatchFromAsaasEvent: () => ({}),
      }),
    /Runtime Asaas indisponivel/,
  );
});

test('reconcileTenantAsaasState reconciles from subscription id when available', async () => {
  const { firestore, tenantWrites, providerRefWrites } = createTenantFirestore({
    tenant_1: {
      billingStatus: 'past_due',
      asaasSubscriptionId: 'sub_1',
      asaasCustomerId: 'cus_1',
      billingSeatsAddon: 1,
    },
  });

  const fetchCalls = [];
  const result = await reconcileTenantAsaasState({
    firestore,
    asaasRuntime: {
      apiKey: 'api_key_1',
      apiBaseUrl: 'https://sandbox.asaas.com',
      environment: 'sandbox',
    },
    tenantId: 'tenant_1',
    fetchAsaasApiJson: async (request) => {
      fetchCalls.push(request);
      return { id: 'sub_1', status: 'ACTIVE' };
    },
    buildTenantPatchFromAsaasEvent: ({ eventType, webhookEnvironment }) => {
      assert.equal(eventType, 'SUBSCRIPTION_UPDATED');
      assert.equal(webhookEnvironment, 'sandbox');
      return {
        billingPlanKey: 'representacoes_starter',
        asaasSubscriptionId: 'sub_1',
        asaasCustomerId: 'cus_1',
        billingStatus: 'active',
        billingUpdatedAt: '2026-01-01T00:00:00.000Z',
      };
    },
    loadAsaasInternalPlanMapping: async ({ billingPlanKey }) => {
      assert.equal(billingPlanKey, 'representacoes_starter');
      return {
        mappingType: 'base',
        includedSeats: 2,
      };
    },
  });

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].path, '/subscriptions/sub_1');
  assert.equal(tenantWrites.length, 1);
  assert.deepEqual(tenantWrites[0].options, { merge: true });
  assert.equal(tenantWrites[0].patch.billingSeatsIncluded, 2);
  assert.equal(tenantWrites[0].patch.billingSeatsAddon, 1);
  assert.equal(providerRefWrites.length, 1);
  assert.equal(providerRefWrites[0].id, 'tenant_1');
  assert.deepEqual(providerRefWrites[0].options, { merge: true });
  assert.equal(providerRefWrites[0].patch.billingProvider, 'asaas');
  assert.equal(providerRefWrites[0].patch.asaasSubscriptionId, 'sub_1');
  assert.equal(providerRefWrites[0].patch.asaasCustomerId, 'cus_1');
  assert.equal(providerRefWrites[0].patch.lastReconciledSource, 'asaas_reconcile');
  assert.equal(result.previousBillingStatus, 'past_due');
  assert.equal(result.currentBillingStatus, 'active');
});

test('reconcileTenantAsaasState falls back to customer last payment and throws without references', async () => {
  const {
    firestore: customerFirestore,
    tenantWrites,
    providerRefWrites,
  } = createTenantFirestore({
    tenant_customer: {
      billingStatus: 'trial',
      asaasCustomerId: 'cus_2',
    },
  });

  const fetchCalls = [];
  const result = await reconcileTenantAsaasState({
    firestore: customerFirestore,
    asaasRuntime: {
      apiKey: 'api_key_2',
      apiBaseUrl: 'https://sandbox.asaas.com',
      environment: 'sandbox',
    },
    tenantId: 'tenant_customer',
    fetchAsaasApiJson: async (request) => {
      fetchCalls.push(request);
      return {
        data: [{ id: 'pay_1', customer: 'cus_2' }],
      };
    },
    buildTenantPatchFromAsaasEvent: () => ({
      asaasCustomerId: 'cus_2',
      billingStatus: 'past_due',
      billingUpdatedAt: '2026-01-02T00:00:00.000Z',
    }),
  });

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].path, '/payments');
  assert.equal(fetchCalls[0].query.customer, 'cus_2');
  assert.equal(result.currentBillingStatus, 'past_due');
  assert.equal(tenantWrites.length, 1);
  assert.equal(providerRefWrites.length, 1);
  assert.equal(providerRefWrites[0].id, 'tenant_customer');
  assert.equal(providerRefWrites[0].patch.billingProvider, 'asaas');
  assert.equal(providerRefWrites[0].patch.asaasCustomerId, 'cus_2');
  assert.equal(providerRefWrites[0].patch.lastReconciledSource, 'asaas_reconcile');

  const { firestore: missingRefFirestore } = createTenantFirestore({
    tenant_missing: {
      billingStatus: 'no_plan',
    },
  });

  await assert.rejects(
    () =>
      reconcileTenantAsaasState({
        firestore: missingRefFirestore,
        asaasRuntime: {
          apiKey: 'api_key_3',
          apiBaseUrl: 'https://sandbox.asaas.com',
        },
        tenantId: 'tenant_missing',
        fetchAsaasApiJson: async () => ({}),
        buildTenantPatchFromAsaasEvent: () => ({}),
      }),
    /Tenant sem referencia suficiente no Asaas/,
  );
});

test('reconcileTenantAsaasState can recover from checkout id when no customer/subscription is stored', async () => {
  const { firestore, tenantWrites, providerRefWrites } = createTenantFirestore({
    tenant_checkout: {
      billingStatus: 'no_plan',
      asaasCheckoutId: 'chk_only_1',
    },
  });

  const fetchCalls = [];
  const result = await reconcileTenantAsaasState({
    firestore,
    asaasRuntime: {
      apiKey: 'api_key_4',
      apiBaseUrl: 'https://sandbox.asaas.com',
      environment: 'sandbox',
    },
    tenantId: 'tenant_checkout',
    fetchAsaasApiJson: async (request) => {
      fetchCalls.push(request);
      if (request.path === '/payments') {
        assert.equal(request.query.checkoutSession, 'chk_only_1');
        return {
          data: [
            {
              id: 'pay_checkout_1',
              customer: 'cus_checkout_1',
              subscription: 'sub_checkout_1',
            },
          ],
        };
      }
      if (request.path === '/subscriptions/sub_checkout_1') {
        return {
          id: 'sub_checkout_1',
          customer: 'cus_checkout_1',
          status: 'ACTIVE',
        };
      }
      throw new Error(`Unexpected path ${request.path}`);
    },
    buildTenantPatchFromAsaasEvent: ({ eventType, eventPayload }) => {
      assert.equal(eventType, 'SUBSCRIPTION_UPDATED');
      assert.equal(eventPayload.subscription.id, 'sub_checkout_1');
      return {
        asaasCustomerId: 'cus_checkout_1',
        asaasSubscriptionId: 'sub_checkout_1',
        billingStatus: 'active',
        billingUpdatedAt: '2026-01-03T00:00:00.000Z',
      };
    },
  });

  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[0].path, '/payments');
  assert.equal(fetchCalls[0].query.checkoutSession, 'chk_only_1');
  assert.equal(fetchCalls[1].path, '/subscriptions/sub_checkout_1');
  assert.equal(tenantWrites.length, 1);
  assert.equal(providerRefWrites.length, 1);
  assert.equal(providerRefWrites[0].patch.asaasCustomerId, 'cus_checkout_1');
  assert.equal(providerRefWrites[0].patch.asaasSubscriptionId, 'sub_checkout_1');
  assert.equal(result.currentBillingStatus, 'active');
});

test('reconcileTenantAsaasState loads references from billing_provider_refs when tenant doc lacks them', async () => {
  const { firestore, tenantWrites, providerRefWrites } = createTenantFirestore(
    {
      tenant_provider_ref: {
        billingStatus: 'no_plan',
      },
    },
    {
      tenant_provider_ref: {
        asaasCheckoutId: 'chk_provider_ref_1',
      },
    },
  );

  const fetchCalls = [];
  const result = await reconcileTenantAsaasState({
    firestore,
    asaasRuntime: {
      apiKey: 'api_key_5',
      apiBaseUrl: 'https://sandbox.asaas.com',
      environment: 'sandbox',
    },
    tenantId: 'tenant_provider_ref',
    fetchAsaasApiJson: async (request) => {
      fetchCalls.push(request);
      if (request.path === '/payments') {
        assert.equal(request.query.checkoutSession, 'chk_provider_ref_1');
        return {
          data: [
            {
              id: 'pay_provider_ref_1',
              customer: 'cus_provider_ref_1',
            },
          ],
        };
      }
      throw new Error(`Unexpected path ${request.path}`);
    },
    buildTenantPatchFromAsaasEvent: ({ eventType }) => {
      assert.equal(eventType, 'PAYMENT_UPDATED');
      return {
        asaasCustomerId: 'cus_provider_ref_1',
        billingStatus: 'past_due',
        billingUpdatedAt: '2026-01-04T00:00:00.000Z',
      };
    },
  });

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].path, '/payments');
  assert.equal(fetchCalls[0].query.checkoutSession, 'chk_provider_ref_1');
  assert.equal(tenantWrites.length, 1);
  assert.equal(providerRefWrites.length, 1);
  assert.equal(providerRefWrites[0].id, 'tenant_provider_ref');
  assert.equal(result.currentBillingStatus, 'past_due');
});

test('reconcileTenantAsaasState can recover checkout id from billing_quotes when tenant/provider refs are empty', async () => {
  const { firestore, tenantWrites, providerRefWrites } = createTenantFirestore(
    {
      tenant_quote_ref: {
        billingStatus: 'no_plan',
      },
    },
    {},
    [
      {
        tenantId: 'tenant_quote_ref',
        billingProvider: 'asaas',
        status: 'used',
        usedByCheckoutId: 'chk_quote_fallback_1',
        usedAt: '2026-11-24T00:00:00.000Z',
      },
    ],
  );

  const fetchCalls = [];
  const result = await reconcileTenantAsaasState({
    firestore,
    asaasRuntime: {
      apiKey: 'api_key_6',
      apiBaseUrl: 'https://sandbox.asaas.com',
      environment: 'sandbox',
    },
    tenantId: 'tenant_quote_ref',
    fetchAsaasApiJson: async (request) => {
      fetchCalls.push(request);
      if (request.path === '/payments') {
        assert.equal(request.query.checkoutSession, 'chk_quote_fallback_1');
        return {
          data: [
            {
              id: 'pay_quote_fallback_1',
              customer: 'cus_quote_fallback_1',
              status: 'PENDING',
            },
          ],
        };
      }
      throw new Error(`Unexpected path ${request.path}`);
    },
    buildTenantPatchFromAsaasEvent: ({ eventType, eventPayload }) => {
      assert.equal(eventType, 'PAYMENT_UPDATED');
      assert.equal(eventPayload.payment.id, 'pay_quote_fallback_1');
      return {
        asaasCustomerId: 'cus_quote_fallback_1',
        asaasPaymentId: 'pay_quote_fallback_1',
        billingStatus: 'past_due',
        billingUpdatedAt: '2026-01-05T00:00:00.000Z',
      };
    },
  });

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].path, '/payments');
  assert.equal(tenantWrites.length, 1);
  assert.equal(providerRefWrites.length, 1);
  assert.equal(result.currentBillingStatus, 'past_due');
});
