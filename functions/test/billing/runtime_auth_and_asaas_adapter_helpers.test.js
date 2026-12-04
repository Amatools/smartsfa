const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createRuntimeAuthAndAsaasAdapters,
} = require('../../src/billing/runtime_auth_and_asaas_adapter_helpers');

function createDeps(overrides = {}) {
  const calls = {
    verifyHelper: [],
    shaHelper: [],
    checkoutHelper: [],
    quoteHelper: [],
  };

  const deps = {
    admin: {
      auth: () => ({
        verifyIdToken: async (idToken) => `verified:${String(idToken)}`,
      }),
    },
    crypto: { name: 'crypto_stub' },
    verifyFirebaseAuthFromRequestHelper: async (input) => {
      calls.verifyHelper.push(input);
      return {
        ok: true,
        decoded: await input.verifyIdToken('token_1'),
      };
    },
    sha256HexHelper: (value, input) => {
      calls.shaHelper.push({ value, input });
      return `sha:${String(value ?? '')}`;
    },
    createAsaasCheckoutSessionHelper: async (input) => {
      calls.checkoutHelper.push(input);
      return { ok: true, source: 'checkout' };
    },
    createAsaasBillingQuoteHelper: async (input) => {
      calls.quoteHelper.push(input);
      return { ok: true, source: 'quote' };
    },
    billingProviderAsaas: 'asaas',
    normalizeBillingPlanKey: (value) => String(value ?? '').trim().toLowerCase(),
    resolveAsaasCallbackUrls: () => ({ successUrl: 'https://ok' }),
    loadAsaasIntegrationRuntime: async () => ({ ok: true }),
    resolveAsaasPlanMapping: async () => ({ mappingId: 'm1' }),
    buildAsaasCheckoutPayload: () => ({ id: 'payload' }),
    fetchAsaasApiJson: async () => ({ ok: true }),
    readNonNegativeInteger: () => 1,
    loadAsaasInternalPlanMapping: async () => ({ mappingId: 'internal' }),
    resolveAsaasSeatAddonMappingForBasePlan: async () => ({ addon: true }),
    ...overrides,
  };

  return {
    calls,
    actions: createRuntimeAuthAndAsaasAdapters(deps),
    deps,
  };
}

test('verifyFirebaseAuthFromRequest delegates with admin verifyIdToken', async () => {
  const { calls, actions } = createDeps();

  const result = await actions.verifyFirebaseAuthFromRequest({
    headers: { authorization: 'Bearer x' },
  });

  assert.equal(result.ok, true);
  assert.equal(result.decoded, 'verified:token_1');
  assert.equal(calls.verifyHelper.length, 1);
  assert.equal(typeof calls.verifyHelper[0].verifyIdToken, 'function');
});

test('sha256Hex delegates helper with crypto dependency', () => {
  const { calls, actions, deps } = createDeps();

  const hash = actions.sha256Hex('abc');

  assert.equal(hash, 'sha:abc');
  assert.equal(calls.shaHelper.length, 1);
  assert.equal(calls.shaHelper[0].input.crypto, deps.crypto);
});

test('createAsaasBillingQuote delegates helper with provider/runtime deps', async () => {
  const { calls, actions } = createDeps();

  const result = await actions.createAsaasBillingQuote({
    firestore: { name: 'fs' },
    tenantId: 'tenant_1',
    tenantData: { workspaceType: 'default' },
    payload: { billingPlanKey: 'starter' },
    providerSelection: { provider: 'asaas' },
  });

  assert.equal(result.source, 'quote');
  assert.equal(calls.quoteHelper.length, 1);
  assert.equal(calls.quoteHelper[0].billingProviderAsaas, 'asaas');
  assert.equal(typeof calls.quoteHelper[0].normalizeBillingPlanKey, 'function');
});

test('createAsaasCheckoutSession delegates helper and injects createAsaasBillingQuote callback', async () => {
  const { calls, actions } = createDeps({
    createAsaasCheckoutSessionHelper: async (input) => {
      calls.checkoutHelper.push(input);
      const quote = await input.createAsaasBillingQuote({
        firestore: input.firestore,
        tenantId: input.tenantId,
        tenantData: input.tenantData,
        payload: input.payload,
        providerSelection: input.providerSelection,
      });
      return { ok: true, source: 'checkout', quoteSource: quote.source };
    },
  });

  const result = await actions.createAsaasCheckoutSession({
    firestore: { name: 'fs' },
    tenantId: 'tenant_2',
    tenantData: { workspaceType: 'default' },
    payload: { billingPlanKey: 'pro' },
    providerSelection: { provider: 'asaas' },
  });

  assert.equal(result.source, 'checkout');
  assert.equal(result.quoteSource, 'quote');
  assert.equal(calls.checkoutHelper.length, 1);
  assert.equal(calls.quoteHelper.length, 1);
});
