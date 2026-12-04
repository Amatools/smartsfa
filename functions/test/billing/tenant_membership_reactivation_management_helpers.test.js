const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeReactivateTenantMembershipAction,
} = require('../../src/billing/tenant_membership_reactivation_management_helpers');

function createFirestore({
  actorUserData = {},
  membershipExists = true,
  membershipData = {},
  tenantData = {},
  activeMembershipDocs = [],
} = {}) {
  const membershipWrites = [];

  const firestore = {
    collection(name) {
      if (name === 'usuarios') {
        return {
          doc() {
            return {
              async get() {
                return {
                  exists: true,
                  data: () => ({ ...actorUserData }),
                };
              },
            };
          },
        };
      }

      if (name === 'tenant_memberships') {
        return {
          doc(id) {
            return {
              async get() {
                if (!membershipExists) {
                  return { exists: false, data: () => undefined };
                }
                return {
                  exists: true,
                  data: () => ({ membershipId: id, ...membershipData }),
                };
              },
              async set(patch, options) {
                membershipWrites.push({ id, patch, options });
              },
            };
          },
          where(field, op, value) {
            assert.equal(field, 'tenantId');
            assert.equal(op, '==');
            assert.equal(value, String(membershipData.tenantId ?? '').trim());
            return {
              where(secondField, secondOp, secondValue) {
                assert.equal(secondField, 'ativo');
                assert.equal(secondOp, '==');
                assert.equal(secondValue, true);
                return {
                  async get() {
                    return {
                      docs: activeMembershipDocs.map((item) => ({
                        data: () => ({ ...item }),
                      })),
                    };
                  },
                };
              },
            };
          },
        };
      }

      if (name === 'tenants') {
        return {
          doc(id) {
            return {
              async get() {
                return {
                  exists: true,
                  data: () => ({ tenantId: id, ...tenantData }),
                };
              },
            };
          },
        };
      }

      throw new Error(`Unexpected collection: ${name}`);
    },
  };

  return { firestore, membershipWrites };
}

test('executeReactivateTenantMembershipAction validates missing membershipId', async () => {
  const { firestore } = createFirestore();

  const result = await executeReactivateTenantMembershipAction({
    firestore,
    request: {},
    payload: {},
    verifyFirebaseAuthFromRequest: async () => ({ ok: true, uid: 'uid_1' }),
    loadTenantMembershipByTenantAndUser: async () => null,
    writeTenantMembershipAuditEvent: async () => ({}),
    readNonNegativeInteger: () => 0,
    readTenantSeatAllowance: () => ({ includedSeats: 1 }),
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_payload');
});

test('executeReactivateTenantMembershipAction returns auth failure payload', async () => {
  const { firestore } = createFirestore();

  const result = await executeReactivateTenantMembershipAction({
    firestore,
    request: {},
    payload: { membershipId: 'm_1' },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: false,
      status: 401,
      error: 'invalid_auth',
      message: 'invalid token',
    }),
    loadTenantMembershipByTenantAndUser: async () => null,
    writeTenantMembershipAuditEvent: async () => ({}),
    readNonNegativeInteger: () => 0,
    readTenantSeatAllowance: () => ({ includedSeats: 1 }),
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'invalid_auth');
});

test('executeReactivateTenantMembershipAction returns membership_not_found when target document does not exist', async () => {
  const { firestore } = createFirestore({ membershipExists: false });

  const result = await executeReactivateTenantMembershipAction({
    firestore,
    request: {},
    payload: { membershipId: 'm_missing' },
    verifyFirebaseAuthFromRequest: async () => ({ ok: true, uid: 'uid_1' }),
    loadTenantMembershipByTenantAndUser: async () => null,
    writeTenantMembershipAuditEvent: async () => ({}),
    readNonNegativeInteger: () => 0,
    readTenantSeatAllowance: () => ({ includedSeats: 1 }),
  });

  assert.equal(result.status, 404);
  assert.equal(result.body.error, 'membership_not_found');
});

test('executeReactivateTenantMembershipAction reactivates membership for platform admin actor', async () => {
  const { firestore, membershipWrites } = createFirestore({
    actorUserData: {
      platformRole: 'platform_admin',
      ativoGlobal: true,
      maintainerConsoleEnabled: true,
    },
    membershipExists: true,
    membershipData: {
      tenantId: 'tenant_1',
      uid: 'uid_target',
      role: 'vendedor',
      ownerId: 'uid_owner',
      state: 'inactive',
      ativo: false,
    },
    tenantData: {
      billingSeatsIncluded: 2,
      billingSeatsAddon: 0,
    },
    activeMembershipDocs: [{ state: 'active', ativo: true }],
  });

  const auditWrites = [];

  const result = await executeReactivateTenantMembershipAction({
    firestore,
    request: {},
    payload: {
      membershipId: 'membership_1',
      tenantId: 'tenant_1',
    },
    verifyFirebaseAuthFromRequest: async () => ({
      ok: true,
      uid: 'uid_platform_admin',
      email: 'admin@example.com',
    }),
    loadTenantMembershipByTenantAndUser: async () => {
      throw new Error('actor membership lookup should not be called for platform admin');
    },
    writeTenantMembershipAuditEvent: async (payload) => {
      auditWrites.push(payload);
    },
    readNonNegativeInteger: (value, fallback = 0) => {
      const parsed = Number.parseInt(String(value ?? ''), 10);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
    },
    readTenantSeatAllowance: () => ({ includedSeats: 1 }),
    nowDate: new Date('2026-12-04T12:00:00.000Z'),
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.tenantId, 'tenant_1');
  assert.equal(result.body.membershipId, 'membership_1');
  assert.equal(result.body.actorUid, 'uid_platform_admin');
  assert.equal(result.body.effectiveLimit, 2);
  assert.equal(result.body.activeMembers, 2);

  assert.equal(membershipWrites.length, 1);
  assert.equal(membershipWrites[0].id, 'membership_1');
  assert.equal(membershipWrites[0].options.merge, true);
  assert.equal(membershipWrites[0].patch.ativo, true);
  assert.equal(membershipWrites[0].patch.state, 'active');

  assert.equal(auditWrites.length, 1);
  assert.equal(auditWrites[0].action, 'membership_reactivated');
  assert.equal(auditWrites[0].actorUid, 'uid_platform_admin');
});
