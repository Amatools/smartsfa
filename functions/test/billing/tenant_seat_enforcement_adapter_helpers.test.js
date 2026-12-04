const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createTenantSeatEnforcementAdapter,
} = require('../../src/billing/tenant_seat_enforcement_adapter_helpers');

test('enforceTenantSeatAllowanceForTenant delegates with injected dependencies and constants', async () => {
  const calls = [];
  const deps = {
    enforceTenantSeatAllowanceForTenantHelper: async (input) => {
      calls.push(input);
      return { tenantId: input.tenantId, state: 'ok' };
    },
    shouldEnforceTenantSeatAllowance: () => true,
    readTenantSeatAllowance: () => ({ configuredLimit: 10 }),
    readMembershipOrderingMs: () => 0,
    parseDateToUnixMs: () => 0,
    writeTenantMembershipAuditEvent: async () => undefined,
    seatGraceDays: 3,
    seatEnforcementActorUid: 'system_actor',
  };

  const { enforceTenantSeatAllowanceForTenant } =
    createTenantSeatEnforcementAdapter(deps);

  const result = await enforceTenantSeatAllowanceForTenant({
    firestore: { name: 'fs' },
    tenantId: 'tenant_1',
  });

  assert.deepEqual(result, { tenantId: 'tenant_1', state: 'ok' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, 'tenant_1');
  assert.equal(calls[0].seatGraceDays, 3);
  assert.equal(calls[0].seatEnforcementActorUid, 'system_actor');
  assert.equal(calls[0].shouldEnforceTenantSeatAllowance, deps.shouldEnforceTenantSeatAllowance);
  assert.equal(calls[0].readTenantSeatAllowance, deps.readTenantSeatAllowance);
  assert.equal(calls[0].readMembershipOrderingMs, deps.readMembershipOrderingMs);
  assert.equal(calls[0].parseDateToUnixMs, deps.parseDateToUnixMs);
  assert.equal(calls[0].writeTenantMembershipAuditEvent, deps.writeTenantMembershipAuditEvent);
  assert.equal(calls[0].tenantDoc, null);
  assert.equal(calls[0].nowDate instanceof Date, true);
});

test('enforceTenantSeatAllowanceForTenant forwards explicit tenantDoc and nowDate', async () => {
  const calls = [];
  const deps = {
    enforceTenantSeatAllowanceForTenantHelper: async (input) => {
      calls.push(input);
      return { ok: true };
    },
    shouldEnforceTenantSeatAllowance: () => false,
    readTenantSeatAllowance: () => ({ configuredLimit: 0 }),
    readMembershipOrderingMs: () => 0,
    parseDateToUnixMs: () => 0,
    writeTenantMembershipAuditEvent: async () => undefined,
    seatGraceDays: 5,
    seatEnforcementActorUid: 'system_actor_2',
  };

  const { enforceTenantSeatAllowanceForTenant } =
    createTenantSeatEnforcementAdapter(deps);

  const tenantDoc = { exists: true };
  const nowDate = new Date('2026-01-01T00:00:00.000Z');

  await enforceTenantSeatAllowanceForTenant({
    firestore: { name: 'fs' },
    tenantId: 'tenant_2',
    tenantDoc,
    nowDate,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantDoc, tenantDoc);
  assert.equal(calls[0].nowDate, nowDate);
});
