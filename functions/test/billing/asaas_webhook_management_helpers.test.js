const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeHandleAsaasWebhookAction,
} = require('../../src/billing/asaas_webhook_management_helpers');

function createFirestore({
  existingEvents = {},
  failDedupTransaction = false,
  failSuccessPersist = false,
  failErrorPersist = false,
} = {}) {
  const writes = {
    txSets: [],
    docSets: [],
  };

  const store = { ...existingEvents };

  const firestore = {
    collection(name) {
      if (name === 'billing_webhook_events') {
        return {
          doc(id) {
            return {
              id,
              _collectionName: 'billing_webhook_events',
              async set(patch, options) {
                if (patch.processingStatus === 'success' && failSuccessPersist) {
                  throw new Error('success_persist_failed');
                }
                if (patch.processingStatus === 'error' && failErrorPersist) {
                  throw new Error('error_persist_failed');
                }
                const next = options?.merge
                  ? { ...(store[id] || {}), ...patch }
                  : { ...patch };
                store[id] = next;
                writes.docSets.push({ id, patch: { ...patch }, options: options || null });
              },
            };
          },
        };
      }

      throw new Error(`Unexpected collection: ${name}`);
    },

    async runTransaction(work) {
      if (failDedupTransaction) {
        throw new Error('dedup_tx_failed');
      }

      const tx = {
        async get(ref) {
          if (ref._collectionName !== 'billing_webhook_events') {
            throw new Error('unsupported_ref');
          }
          const data = store[ref.id];
          return {
            exists: data != null,
            data: () => (data ? { ...data } : undefined),
          };
        },
        set(ref, patch, options) {
          const next = options?.merge
            ? { ...(store[ref.id] || {}), ...patch }
            : { ...patch };
          store[ref.id] = next;
          writes.txSets.push({ id: ref.id, patch: { ...patch }, options: options || null });
        },
      };

      await work(tx);
    },
  };

  return { firestore, writes, store };
}

function createDeps(overrides = {}) {
  const calls = {
    readConfig: [],
    process: [],
    fallback: [],
    logs: [],
  };

  const deps = {
    firestore: null,
    request: {
      headers: {
        'asaas-access-token': 'token_sandbox',
      },
      body: {
        id: 'evt_1',
        event: 'PAYMENT_RECEIVED',
      },
    },
    readAsaasIntegrationConfig: async (firestore) => {
      calls.readConfig.push(firestore);
      return {
        webhookEvents: ['PAYMENT_RECEIVED'],
      };
    },
    processBillingWebhookEvent: async (input) => {
      calls.process.push(input);
      return {
        ignored: false,
        tenantId: 'tenant_1',
        billingStatus: 'active',
      };
    },
    createAsaasWebhookFallbackEventId: (payload) => {
      calls.fallback.push(payload);
      return 'asaas_fallback_1';
    },
    billingProviderAsaas: 'asaas',
    sandboxWebhookToken: 'token_sandbox',
    productionWebhookToken: 'token_prod',
    nowIsoFactory: () => '2026-12-04T10:00:00.000Z',
    logError: (...args) => {
      calls.logs.push(args);
    },
    ...overrides,
  };

  return { deps, calls };
}

test('executeHandleAsaasWebhookAction returns integration_not_ready when tokens are missing', async () => {
  const { firestore } = createFirestore();
  const { deps } = createDeps({
    firestore,
    sandboxWebhookToken: '',
    productionWebhookToken: '',
  });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 503);
  assert.equal(result.body.error, 'integration_not_ready');
});

test('executeHandleAsaasWebhookAction validates missing auth token', async () => {
  const { firestore } = createFirestore();
  const { deps } = createDeps({
    firestore,
    request: {
      headers: {},
      body: {
        id: 'evt_1',
        event: 'PAYMENT_RECEIVED',
      },
    },
  });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_auth_token');
});

test('executeHandleAsaasWebhookAction validates invalid auth token', async () => {
  const { firestore } = createFirestore();
  const { deps } = createDeps({
    firestore,
    request: {
      headers: {
        'asaas-access-token': 'wrong_token',
      },
      body: {
        id: 'evt_1',
        event: 'PAYMENT_RECEIVED',
      },
    },
  });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'invalid_auth_token');
});

test('executeHandleAsaasWebhookAction returns ignored when event is not enabled', async () => {
  const { firestore } = createFirestore();
  const { deps } = createDeps({
    firestore,
    request: {
      headers: {
        'asaas-access-token': 'token_sandbox',
      },
      body: {
        id: 'evt_1',
        event: 'PAYMENT_REFUNDED',
      },
    },
  });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 200);
  assert.equal(result.body.received, true);
  assert.equal(result.body.ignored, true);
  assert.equal(result.body.reason, 'event_not_enabled');
});

test('executeHandleAsaasWebhookAction returns duplicate when event was already successful', async () => {
  const { firestore } = createFirestore({
    existingEvents: {
      asaas_evt_1: {
        processingStatus: 'success',
      },
    },
  });
  const { deps, calls } = createDeps({ firestore });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 200);
  assert.equal(result.body.duplicate, true);
  assert.equal(result.body.eventId, 'asaas_evt_1');
  assert.equal(calls.process.length, 0);
});

test('executeHandleAsaasWebhookAction processes webhook and persists success state', async () => {
  const { firestore, writes, store } = createFirestore();
  const { deps, calls } = createDeps({ firestore });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 200);
  assert.equal(result.body.received, true);
  assert.equal(result.body.ignored, false);
  assert.equal(result.body.duplicate, false);
  assert.equal(result.body.eventId, 'asaas_evt_1');
  assert.equal(result.body.tenantId, 'tenant_1');
  assert.equal(result.body.billingStatus, 'active');
  assert.equal(result.body.provider, 'asaas');

  assert.equal(calls.process.length, 1);
  assert.equal(calls.process[0].providerKey, 'asaas');
  assert.equal(calls.process[0].asaasRuntime.environment, 'sandbox');
  assert.equal(writes.txSets.length, 1);
  assert.equal(store.asaas_evt_1.processingStatus, 'success');
});

test('executeHandleAsaasWebhookAction maps processing failure and persists error state', async () => {
  const { firestore, store } = createFirestore();
  const { deps } = createDeps({
    firestore,
    processBillingWebhookEvent: async () => {
      throw new Error('processing_failed');
    },
  });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 500);
  assert.equal(result.body.error, 'webhook_processing_failed');
  assert.equal(result.body.message, 'processing_failed');
  assert.equal(store.asaas_evt_1.processingStatus, 'error');
});

test('executeHandleAsaasWebhookAction keeps processing flow when dedup persistence fails', async () => {
  const { firestore } = createFirestore({
    failDedupTransaction: true,
  });
  const { deps, calls } = createDeps({ firestore });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 200);
  assert.equal(result.body.received, true);
  assert.equal(calls.process.length, 1);
  assert.equal(calls.logs[0][0], 'asaas webhook dedup persistence failed');
});

test('executeHandleAsaasWebhookAction accepts bearer token from authorization header', async () => {
  const { firestore } = createFirestore();
  const { deps } = createDeps({
    firestore,
    request: {
      headers: {
        authorization: 'Bearer token_prod',
      },
      body: {
        id: 'evt_2',
        event: 'PAYMENT_RECEIVED',
      },
    },
  });

  const result = await executeHandleAsaasWebhookAction(deps);

  assert.equal(result.status, 200);
  assert.equal(result.body.webhookEnvironment, 'production');
});
