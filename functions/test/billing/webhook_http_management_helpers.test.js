const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeHandleStripeWebhookHttpAction,
  executeHandleAsaasWebhookHttpAction,
} = require('../../src/billing/webhook_http_management_helpers');

test('executeHandleStripeWebhookHttpAction delegates all dependencies', async () => {
  const calls = [];
  const request = { headers: { 'stripe-signature': 'sig' }, body: { id: 'evt_1' } };
  const firestore = { name: 'fs' };

  const result = await executeHandleStripeWebhookHttpAction({
    request,
    firestore,
    executeHandleStripeWebhookAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    loadStripeIntegrationRuntime: async () => ({ ok: true }),
    processBillingWebhookEvent: async () => ({}),
    billingProviderStripe: 'stripe',
    bufferFromJson: (value) => Buffer.from(JSON.stringify(value ?? {})),
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].request, request);
  assert.equal(calls[0].firestore, firestore);
  assert.equal(calls[0].billingProviderStripe, 'stripe');
});

test('executeHandleAsaasWebhookHttpAction delegates all dependencies', async () => {
  const calls = [];
  const request = {
    headers: { 'asaas-access-token': 'token_sandbox' },
    body: { id: 'evt_1', event: 'PAYMENT_RECEIVED' },
  };
  const firestore = { name: 'fs' };

  const result = await executeHandleAsaasWebhookHttpAction({
    request,
    firestore,
    executeHandleAsaasWebhookAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    readAsaasIntegrationConfig: async () => ({ webhookEvents: [] }),
    processBillingWebhookEvent: async () => ({}),
    createAsaasWebhookFallbackEventId: () => 'fallback_1',
    billingProviderAsaas: 'asaas',
    sandboxWebhookToken: 'token_sandbox',
    productionWebhookToken: 'token_production',
    logError: () => undefined,
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].request, request);
  assert.equal(calls[0].firestore, firestore);
  assert.equal(calls[0].billingProviderAsaas, 'asaas');
});
