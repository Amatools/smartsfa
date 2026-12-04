const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeCreateImpersonationSessionHttpAction,
  executeConsumeImpersonationSessionHttpAction,
  executeReactivateTenantMembershipHttpAction,
} = require('../../src/billing/impersonation_http_management_helpers');

test('executeCreateImpersonationSessionHttpAction delegates parsed object payload', async () => {
  const calls = [];
  const result = await executeCreateImpersonationSessionHttpAction({
    request: { body: { targetUid: 'u_1' } },
    firestore: { name: 'fs' },
    executeCreateImpersonationSessionAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    verifyFirebaseAuthFromRequest: async () => ({ ok: true }),
    resolveUserDisplayLabel: () => '',
    normalizeLaunchOrigin: () => '',
    sha256Hex: () => '',
    randomBytesHex: () => '',
    timestampFromDate: () => ({}),
    createCustomToken: async () => '',
    impersonationDefaultDurationMinutes: 15,
    impersonationMinDurationMinutes: 5,
    impersonationMaxDurationMinutes: 30,
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.targetUid, 'u_1');
});

test('executeCreateImpersonationSessionHttpAction normalizes non-object payload to {}', async () => {
  const calls = [];
  await executeCreateImpersonationSessionHttpAction({
    request: { body: 'invalid' },
    firestore: { name: 'fs' },
    executeCreateImpersonationSessionAction: async (input) => {
      calls.push(input);
      return { status: 200, body: {} };
    },
    verifyFirebaseAuthFromRequest: async () => ({ ok: true }),
    resolveUserDisplayLabel: () => '',
    normalizeLaunchOrigin: () => '',
    sha256Hex: () => '',
    randomBytesHex: () => '',
    timestampFromDate: () => ({}),
    createCustomToken: async () => '',
    impersonationDefaultDurationMinutes: 15,
    impersonationMinDurationMinutes: 5,
    impersonationMaxDurationMinutes: 30,
  });

  assert.deepEqual(calls[0].payload, {});
});

test('executeConsumeImpersonationSessionHttpAction delegates parsed object payload', async () => {
  const calls = [];
  const result = await executeConsumeImpersonationSessionHttpAction({
    request: { body: { sessionId: 's_1' }, headers: {} },
    firestore: { name: 'fs' },
    executeConsumeImpersonationSessionAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    resolveRequestIp: () => '127.0.0.1',
    sha256Hex: () => '',
    assertImpersonationSessionConsumable: () => undefined,
    mapImpersonationConsumeError: () => ({}),
    timestampFromDate: () => ({}),
    createCustomToken: async () => '',
    logError: () => undefined,
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.sessionId, 's_1');
});

test('executeConsumeImpersonationSessionHttpAction normalizes non-object payload to {}', async () => {
  const calls = [];
  await executeConsumeImpersonationSessionHttpAction({
    request: { body: null, headers: {} },
    firestore: { name: 'fs' },
    executeConsumeImpersonationSessionAction: async (input) => {
      calls.push(input);
      return { status: 200, body: {} };
    },
    resolveRequestIp: () => '127.0.0.1',
    sha256Hex: () => '',
    assertImpersonationSessionConsumable: () => undefined,
    mapImpersonationConsumeError: () => ({}),
    timestampFromDate: () => ({}),
    createCustomToken: async () => '',
    logError: () => undefined,
  });

  assert.deepEqual(calls[0].payload, {});
});

test('executeReactivateTenantMembershipHttpAction delegates parsed object payload', async () => {
  const calls = [];
  const result = await executeReactivateTenantMembershipHttpAction({
    request: { body: { membershipId: 'm_1' } },
    firestore: { name: 'fs' },
    executeReactivateTenantMembershipAction: async (input) => {
      calls.push(input);
      return { status: 200, body: { ok: true } };
    },
    verifyFirebaseAuthFromRequest: async () => ({ ok: true }),
    loadTenantMembershipByTenantAndUser: async () => null,
    writeTenantMembershipAuditEvent: async () => undefined,
    readNonNegativeInteger: () => 0,
    readTenantSeatAllowance: () => ({ includedSeats: 1 }),
  });

  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.membershipId, 'm_1');
});

test('executeReactivateTenantMembershipHttpAction normalizes non-object payload to {}', async () => {
  const calls = [];
  await executeReactivateTenantMembershipHttpAction({
    request: { body: 7 },
    firestore: { name: 'fs' },
    executeReactivateTenantMembershipAction: async (input) => {
      calls.push(input);
      return { status: 200, body: {} };
    },
    verifyFirebaseAuthFromRequest: async () => ({ ok: true }),
    loadTenantMembershipByTenantAndUser: async () => null,
    writeTenantMembershipAuditEvent: async () => undefined,
    readNonNegativeInteger: () => 0,
    readTenantSeatAllowance: () => ({ includedSeats: 1 }),
  });

  assert.deepEqual(calls[0].payload, {});
});
