const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeHandleStripeWebhookAction,
} = require('../../src/billing/stripe_webhook_management_helpers');

function createDeps(overrides = {}) {
  const calls = {
    loadRuntime: [],
    constructEvent: [],
    process: [],
    bufferFromJson: [],
  };

  const stripeClient = {
    webhooks: {
      constructEvent(rawBody, signatureHeader, webhookSecret) {
        calls.constructEvent.push({ rawBody, signatureHeader, webhookSecret });
        return {
          id: 'evt_1',
          type: 'customer.subscription.updated',
        };
      },
    },
  };

  const deps = {
    firestore: { name: 'firestore_stub' },
    request: {
      headers: {
        'stripe-signature': 'sig_1',
      },
      rawBody: Buffer.from('{"id":"evt_1"}'),
      body: { id: 'evt_1' },
    },
    loadStripeIntegrationRuntime: async (input) => {
      calls.loadRuntime.push(input);
      return {
        ok: true,
        status: 200,
        error: '',
        message: '',
        stripeClient,
        webhookSecret: 'whsec_1',
        enabledEvents: ['customer.subscription.updated'],
      };
    },
    processBillingWebhookEvent: async (input) => {
      calls.process.push(input);
      return {
        ignored: false,
        duplicate: false,
        tenantId: 'tenant_1',
      };
    },
    billingProviderStripe: 'stripe',
    bufferFromJson: (value) => {
      calls.bufferFromJson.push(value);
      return Buffer.from(JSON.stringify(value ?? {}));
    },
    ...overrides,
  };

  return { deps, calls, stripeClient };
}

test('executeHandleStripeWebhookAction returns integration-not-ready payload', async () => {
  const { deps, calls } = createDeps({
    loadStripeIntegrationRuntime: async (input) => {
      calls.loadRuntime.push(input);
      return {
        ok: false,
        status: 503,
        error: 'integration_not_ready',
        message: 'missing webhook secret',
      };
    },
  });

  const result = await executeHandleStripeWebhookAction(deps);

  assert.equal(result.status, 503);
  assert.equal(result.body.error, 'integration_not_ready');
  assert.equal(result.body.message, 'missing webhook secret');
  assert.equal(calls.loadRuntime.length, 1);
  assert.equal(calls.loadRuntime[0].requireWebhookSecret, true);
});

test('executeHandleStripeWebhookAction validates missing signature', async () => {
  const { deps } = createDeps({
    request: {
      headers: {},
      body: { id: 'evt_1' },
    },
  });

  const result = await executeHandleStripeWebhookAction(deps);

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'missing_signature');
});

test('executeHandleStripeWebhookAction validates invalid signature payload', async () => {
  const { deps, calls, stripeClient } = createDeps();
  stripeClient.webhooks.constructEvent = (...args) => {
    calls.constructEvent.push({
      rawBody: args[0],
      signatureHeader: args[1],
      webhookSecret: args[2],
    });
    throw new Error('signature_invalid');
  };

  const result = await executeHandleStripeWebhookAction(deps);

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_webhook_signature');
  assert.equal(result.body.message, 'signature_invalid');
});

test('executeHandleStripeWebhookAction uses buffer fallback when rawBody is absent', async () => {
  const { deps, calls } = createDeps({
    request: {
      headers: {
        'stripe-signature': 'sig_1',
      },
      body: { id: 'evt_fallback' },
    },
  });

  const result = await executeHandleStripeWebhookAction(deps);

  assert.equal(result.status, 200);
  assert.equal(calls.bufferFromJson.length, 1);
  assert.equal(calls.bufferFromJson[0].id, 'evt_fallback');
});

test('executeHandleStripeWebhookAction dispatches webhook processing successfully', async () => {
  const { deps, calls } = createDeps();

  const result = await executeHandleStripeWebhookAction(deps);

  assert.equal(result.status, 200);
  assert.equal(result.body.received, true);
  assert.equal(result.body.ignored, false);
  assert.equal(result.body.duplicate, false);
  assert.equal(result.body.tenantId, 'tenant_1');

  assert.equal(calls.process.length, 1);
  assert.equal(calls.process[0].providerKey, 'stripe');
  assert.equal(calls.process[0].enabledEvents.length, 1);
  assert.equal(calls.process[0].event.type, 'customer.subscription.updated');
});

test('executeHandleStripeWebhookAction maps processing failures', async () => {
  const { deps } = createDeps({
    processBillingWebhookEvent: async () => {
      throw new Error('processor_failed');
    },
  });

  const result = await executeHandleStripeWebhookAction(deps);

  assert.equal(result.status, 500);
  assert.equal(result.body.error, 'webhook_processing_failed');
  assert.equal(result.body.message, 'processor_failed');
});
