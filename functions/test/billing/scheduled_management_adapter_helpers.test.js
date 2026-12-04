const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createScheduledManagementAdapters,
} = require('../../src/billing/scheduled_management_adapter_helpers');

function createDeps(overrides = {}) {
  const calls = {
    expireGrace: [],
    enforceSeats: [],
    expireQuotes: [],
    expireLegacyQuotes: [],
    syncNightly: [],
    audit: [],
    logs: [],
  };

  const firestoreStub = { collection: () => ({}) };

  const deps = {
    admin: {
      firestore: () => firestoreStub,
    },
    executeExpireTenantGraceDailyAction: async (input) => {
      calls.expireGrace.push(input);
      return { ok: true, source: 'expireGrace' };
    },
    executeEnforceTenantSeatAllowanceHourlyAction: async (input) => {
      calls.enforceSeats.push(input);
      return { ok: true, source: 'enforceSeats' };
    },
    executeExpireBillingQuotesHourlyAction: async (input) => {
      calls.expireQuotes.push(input);
      return { ok: true, source: 'expireQuotes' };
    },
    executeExpireLegacyOpenBillingQuotesDailyAction: async (input) => {
      calls.expireLegacyQuotes.push(input);
      return { ok: true, source: 'expireLegacyQuotes' };
    },
    executeSyncSankhyaPriceTablesNightlyAction: async (input) => {
      calls.syncNightly.push(input);
      return { ok: true, source: 'syncNightly' };
    },
    executeAuditTenantOwnershipIntegrityDailyAction: async (input) => {
      calls.audit.push(input);
      return { processed: 4, violations: 1 };
    },
    enforceTenantSeatAllowanceForTenant: async () => ({ state: 'ok' }),
    authenticateInSankhya: async () => ({ token: 'abc' }),
    readBearerToken: () => 'token',
    syncSankhyaPriceTablesModule: async () => undefined,
    loggerInfo: () => undefined,
    loggerError: () => undefined,
    loggerLog: (message) => {
      calls.logs.push(message);
    },
    ...overrides,
  };

  return {
    calls,
    firestoreStub,
    actions: createScheduledManagementAdapters(deps),
    deps,
  };
}

test('expireTenantGraceDaily delegates with firestore and nowDate', async () => {
  const { calls, actions, firestoreStub } = createDeps();

  const result = await actions.expireTenantGraceDaily();

  assert.equal(result.source, 'expireGrace');
  assert.equal(calls.expireGrace.length, 1);
  assert.equal(calls.expireGrace[0].firestore, firestoreStub);
  assert.equal(calls.expireGrace[0].nowDate instanceof Date, true);
});

test('enforceTenantSeatAllowanceHourly delegates with runtime callbacks', async () => {
  const { calls, actions, deps, firestoreStub } = createDeps();

  const result = await actions.enforceTenantSeatAllowanceHourly();

  assert.equal(result.source, 'enforceSeats');
  assert.equal(calls.enforceSeats.length, 1);
  assert.equal(calls.enforceSeats[0].firestore, firestoreStub);
  assert.equal(calls.enforceSeats[0].nowDate instanceof Date, true);
  assert.equal(
    calls.enforceSeats[0].enforceTenantSeatAllowanceForTenant,
    deps.enforceTenantSeatAllowanceForTenant,
  );
  assert.equal(calls.enforceSeats[0].loggerInfo, deps.loggerInfo);
});

test('expireBillingQuotesHourly delegates with firestore and nowDate', async () => {
  const { calls, actions, firestoreStub } = createDeps();

  const result = await actions.expireBillingQuotesHourly();

  assert.equal(result.source, 'expireQuotes');
  assert.equal(calls.expireQuotes.length, 1);
  assert.equal(calls.expireQuotes[0].firestore, firestoreStub);
  assert.equal(calls.expireQuotes[0].nowDate instanceof Date, true);
});

test('expireLegacyOpenBillingQuotesDaily delegates with firestore and nowDate', async () => {
  const { calls, actions, firestoreStub } = createDeps();

  const result = await actions.expireLegacyOpenBillingQuotesDaily();

  assert.equal(result.source, 'expireLegacyQuotes');
  assert.equal(calls.expireLegacyQuotes.length, 1);
  assert.equal(calls.expireLegacyQuotes[0].firestore, firestoreStub);
  assert.equal(calls.expireLegacyQuotes[0].nowDate instanceof Date, true);
});

test('syncSankhyaPriceTablesNightly delegates with Sankhya runtime callbacks', async () => {
  const { calls, actions, deps, firestoreStub } = createDeps();

  const result = await actions.syncSankhyaPriceTablesNightly();

  assert.equal(result.source, 'syncNightly');
  assert.equal(calls.syncNightly.length, 1);
  assert.equal(calls.syncNightly[0].firestore, firestoreStub);
  assert.equal(calls.syncNightly[0].authenticateInSankhya, deps.authenticateInSankhya);
  assert.equal(calls.syncNightly[0].readBearerToken, deps.readBearerToken);
  assert.equal(
    calls.syncNightly[0].syncSankhyaPriceTablesModule,
    deps.syncSankhyaPriceTablesModule,
  );
  assert.equal(calls.syncNightly[0].loggerError, deps.loggerError);
  assert.equal(calls.syncNightly[0].loggerLog, deps.loggerLog);
});

test('auditTenantOwnershipIntegrityDaily delegates and logs result payload', async () => {
  const { calls, actions, firestoreStub } = createDeps();

  await actions.auditTenantOwnershipIntegrityDaily();

  assert.equal(calls.audit.length, 1);
  assert.equal(calls.audit[0].firestore, firestoreStub);
  assert.equal(calls.logs.length, 1);

  const payload = JSON.parse(calls.logs[0]);
  assert.deepEqual(payload, {
    action: 'auditTenantOwnershipIntegrityDaily',
    processed: 4,
    violations: 1,
  });
});
