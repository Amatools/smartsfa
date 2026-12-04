const test = require('node:test');
const assert = require('node:assert/strict');

const {
  executeCreateImpersonationSessionAction,
  executeConsumeImpersonationSessionAction,
} = require('../../src/billing/impersonation_session_management_helpers');

function createFirestore({
  usersByUid = {},
  membershipsById = {},
  sessionAutoId = 'session_1',
} = {}) {
  const writes = {
    session: null,
    audit: [],
  };

  const firestore = {
    collection(name) {
      if (name === 'usuarios') {
        return {
          doc(uid) {
            return {
              async get() {
                const userData = usersByUid[uid];
                return {
                  exists: userData != null,
                  data: () => (userData ? { ...userData } : undefined),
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
                const membershipData = membershipsById[id];
                return {
                  exists: membershipData != null,
                  data: () => (membershipData ? { ...membershipData } : undefined),
                };
              },
            };
          },
        };
      }

      if (name === 'platform_impersonation_sessions') {
        return {
          doc(id) {
            const resolvedId = id || sessionAutoId;
            return {
              id: resolvedId,
              async set(data) {
                writes.session = { id: resolvedId, data };
              },
            };
          },
        };
      }

      if (name === 'platform_admin_audit') {
        return {
          async add(data) {
            writes.audit.push(data);
          },
        };
      }

      throw new Error(`Unexpected collection: ${name}`);
    },
  };

  return { firestore, writes };
}

function createDefaultDependencies(overrides = {}) {
  return {
    verifyFirebaseAuthFromRequest: async () => ({
      ok: true,
      status: 200,
      uid: 'actor_1',
      email: 'actor@example.com',
      error: '',
      message: '',
    }),
    resolveUserDisplayLabel: (userData, fallbackEmail, fallbackUid) =>
      String(userData.displayName ?? '').trim() ||
      String(fallbackEmail ?? '').trim() ||
      String(fallbackUid ?? '').trim(),
    normalizeLaunchOrigin: (rawOrigin) => String(rawOrigin ?? '').trim(),
    sha256Hex: (value) => `sha:${String(value ?? '')}`,
    randomBytesHex: () => 'session_key_123',
    timestampFromDate: (date) => ({ iso: date.toISOString() }),
    createCustomToken: async () => 'restore_token_1',
    impersonationDefaultDurationMinutes: 15,
    impersonationMinDurationMinutes: 5,
    impersonationMaxDurationMinutes: 30,
    nowDate: new Date('2026-12-04T10:00:00.000Z'),
    logError: () => {},
    ...overrides,
  };
}

function createConsumeFirestore({
  sessionById = {},
  usersByUid = {},
  failAuditWrite = false,
} = {}) {
  const writes = {
    sessionUpdates: [],
    audit: [],
  };

  const store = { ...sessionById };

  const firestore = {
    collection(name) {
      if (name === 'platform_impersonation_sessions') {
        return {
          doc(id) {
            return {
              id,
              _collectionName: 'platform_impersonation_sessions',
            };
          },
        };
      }

      if (name === 'usuarios') {
        return {
          doc(uid) {
            return {
              async get() {
                const userData = usersByUid[uid];
                return {
                  exists: userData != null,
                  data: () => (userData ? { ...userData } : undefined),
                };
              },
            };
          },
        };
      }

      if (name === 'platform_admin_audit') {
        return {
          async add(data) {
            if (failAuditWrite) {
              throw new Error('audit_failed');
            }
            writes.audit.push(data);
          },
        };
      }

      throw new Error(`Unexpected collection: ${name}`);
    },

    async runTransaction(work) {
      const tx = {
        async get(ref) {
          if (ref._collectionName !== 'platform_impersonation_sessions') {
            throw new Error('unsupported_transaction_ref');
          }
          const data = store[ref.id];
          return {
            exists: data != null,
            data: () => (data ? { ...data } : undefined),
          };
        },
        update(ref, patch) {
          const previous = store[ref.id] || {};
          const next = { ...previous, ...patch };
          store[ref.id] = next;
          writes.sessionUpdates.push({ id: ref.id, patch: { ...patch } });
        },
      };

      await work(tx);
    },
  };

  return { firestore, writes, store };
}

function createConsumeDependencies(overrides = {}) {
  return {
    resolveRequestIp: () => '10.0.0.1',
    sha256Hex: (value) => `hash:${String(value ?? '')}`,
    assertImpersonationSessionConsumable: ({ data, sessionKeyHash }) => {
      if (String(data.sessionKeyHash ?? '') !== String(sessionKeyHash ?? '')) {
        throw new Error('invalid_session_key');
      }
    },
    mapImpersonationConsumeError: (code) => ({
      status: code === 'session_not_found' ? 404 : 403,
      error: code,
      message: `mapped:${code}`,
    }),
    timestampFromDate: (date) => ({ iso: date.toISOString() }),
    createCustomToken: async () => 'custom_token_1',
    nowDate: new Date('2026-12-04T10:00:00.000Z'),
    consumedAtDateFactory: () => new Date('2026-12-04T10:01:00.000Z'),
    logError: () => {},
    ...overrides,
  };
}

test('executeCreateImpersonationSessionAction validates missing target payload fields', async () => {
  const { firestore } = createFirestore();
  const result = await executeCreateImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {},
    ...createDefaultDependencies(),
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'missing_target');
});

test('executeCreateImpersonationSessionAction returns auth failure details', async () => {
  const { firestore } = createFirestore();
  const result = await executeCreateImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      targetUid: 'target_1',
      targetTenantId: 'tenant_1',
      targetMembershipId: 'membership_1',
      reason: 'investigar acesso',
    },
    ...createDefaultDependencies({
      verifyFirebaseAuthFromRequest: async () => ({
        ok: false,
        status: 401,
        error: 'missing_firebase_auth',
        message: 'Envie Authorization',
      }),
    }),
  });

  assert.equal(result.status, 401);
  assert.equal(result.body.error, 'missing_firebase_auth');
});

test('executeCreateImpersonationSessionAction blocks non platform_admin actor', async () => {
  const { firestore } = createFirestore({
    usersByUid: {
      actor_1: {
        platformRole: 'owner',
        ativoGlobal: true,
        maintainerConsoleEnabled: true,
      },
    },
  });

  const result = await executeCreateImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      targetUid: 'target_1',
      targetTenantId: 'tenant_1',
      targetMembershipId: 'membership_1',
      reason: 'investigar acesso',
    },
    ...createDefaultDependencies(),
  });

  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'forbidden');
});

test('executeCreateImpersonationSessionAction validates target membership consistency', async () => {
  const { firestore } = createFirestore({
    usersByUid: {
      actor_1: {
        platformRole: 'platform_admin',
        ativoGlobal: true,
        maintainerConsoleEnabled: true,
      },
      target_1: {
        ativoGlobal: true,
      },
    },
    membershipsById: {
      membership_1: {
        uid: 'target_2',
        tenantId: 'tenant_1',
        ativo: true,
        state: 'active',
      },
    },
  });

  const result = await executeCreateImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      targetUid: 'target_1',
      targetTenantId: 'tenant_1',
      targetMembershipId: 'membership_1',
      reason: 'investigar acesso',
    },
    ...createDefaultDependencies(),
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_membership_target');
});

test('executeCreateImpersonationSessionAction issues impersonation session and writes audit', async () => {
  const { firestore, writes } = createFirestore({
    usersByUid: {
      actor_1: {
        platformRole: 'platform_admin',
        ativoGlobal: true,
        maintainerConsoleEnabled: true,
        displayName: 'Admin User',
      },
      target_1: {
        ativoGlobal: true,
        displayName: 'Target User',
      },
    },
    membershipsById: {
      membership_1: {
        uid: 'target_1',
        tenantId: 'tenant_1',
        ativo: true,
        state: 'active',
      },
    },
    sessionAutoId: 'session_test_1',
  });

  const deps = createDefaultDependencies({
    nowDate: new Date('2026-12-04T10:00:00.000Z'),
  });

  const result = await executeCreateImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      targetUid: 'target_1',
      targetTenantId: 'tenant_1',
      targetMembershipId: 'membership_1',
      reason: 'investigar acesso com detalhes',
      launchOrigin: 'https://portal.example.com',
      durationMinutes: 20,
    },
    ...deps,
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.success, true);
  assert.equal(result.body.sessionId, 'session_test_1');
  assert.equal(result.body.sessionKey, 'session_key_123');
  assert.equal(result.body.adminRestoreCustomToken, 'restore_token_1');
  assert.equal(
    result.body.launchUrl,
    'https://portal.example.com/?impersonationSession=session_test_1&impersonationKey=session_key_123&impersonationTenantId=tenant_1&impersonationMembershipId=membership_1&mode=web',
  );
  assert.equal(result.body.expiresAt, '2026-12-04T10:20:00.000Z');

  assert.ok(writes.session);
  assert.equal(writes.session.id, 'session_test_1');
  assert.equal(writes.session.data.actorUid, 'actor_1');
  assert.equal(writes.session.data.targetUid, 'target_1');
  assert.equal(writes.session.data.sessionKeyHash, 'sha:session_key_123');
  assert.equal(writes.session.data.createdAt.iso, '2026-12-04T10:00:00.000Z');

  assert.equal(writes.audit.length, 1);
  assert.equal(writes.audit[0].action, 'impersonation_session_started');
  assert.equal(writes.audit[0].details.sessionId, 'session_test_1');
});

test('executeCreateImpersonationSessionAction tolerates admin restore token failure', async () => {
  const { firestore } = createFirestore({
    usersByUid: {
      actor_1: {
        platformRole: 'platform_admin',
        ativoGlobal: true,
        maintainerConsoleEnabled: true,
      },
      target_1: {
        ativoGlobal: true,
      },
    },
    membershipsById: {
      membership_1: {
        uid: 'target_1',
        tenantId: 'tenant_1',
        ativo: true,
        state: 'active',
      },
    },
  });

  let loggedError = null;
  const result = await executeCreateImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      targetUid: 'target_1',
      targetTenantId: 'tenant_1',
      targetMembershipId: 'membership_1',
      reason: 'investigar acesso com detalhes',
    },
    ...createDefaultDependencies({
      createCustomToken: async () => {
        throw new Error('token_failed');
      },
      logError: (message) => {
        loggedError = message;
      },
    }),
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.success, true);
  assert.equal(result.body.adminRestoreCustomToken, '');
  assert.equal(loggedError, 'createImpersonationSession admin restore token failed');
});

test('executeConsumeImpersonationSessionAction validates missing session payload', async () => {
  const { firestore } = createConsumeFirestore();
  const result = await executeConsumeImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {},
    ...createConsumeDependencies(),
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'missing_session_data');
});

test('executeConsumeImpersonationSessionAction maps session transaction failures', async () => {
  const { firestore } = createConsumeFirestore();
  const result = await executeConsumeImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      sessionId: 'session_missing',
      sessionKey: 'key_1',
    },
    ...createConsumeDependencies(),
  });

  assert.equal(result.status, 404);
  assert.equal(result.body.error, 'session_not_found');
});

test('executeConsumeImpersonationSessionAction validates missing target uid from stored session', async () => {
  const { firestore } = createConsumeFirestore({
    sessionById: {
      session_1: {
        sessionKeyHash: 'hash:key_1',
      },
    },
  });

  const result = await executeConsumeImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      sessionId: 'session_1',
      sessionKey: 'key_1',
    },
    ...createConsumeDependencies(),
  });

  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'invalid_target_uid');
});

test('executeConsumeImpersonationSessionAction validates missing target user document', async () => {
  const { firestore } = createConsumeFirestore({
    sessionById: {
      session_1: {
        sessionKeyHash: 'hash:key_1',
        targetUid: 'target_1',
      },
    },
  });

  const result = await executeConsumeImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      sessionId: 'session_1',
      sessionKey: 'key_1',
    },
    ...createConsumeDependencies(),
  });

  assert.equal(result.status, 404);
  assert.equal(result.body.error, 'target_not_found');
});

test('executeConsumeImpersonationSessionAction returns custom token generation failure', async () => {
  const { firestore } = createConsumeFirestore({
    sessionById: {
      session_1: {
        sessionKeyHash: 'hash:key_1',
        targetUid: 'target_1',
      },
    },
    usersByUid: {
      target_1: {
        ativoGlobal: true,
      },
    },
  });

  let errorLogMessage = '';
  const result = await executeConsumeImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      sessionId: 'session_1',
      sessionKey: 'key_1',
    },
    ...createConsumeDependencies({
      createCustomToken: async () => {
        throw new Error('custom_token_failed');
      },
      logError: (message) => {
        errorLogMessage = message;
      },
    }),
  });

  assert.equal(result.status, 500);
  assert.equal(result.body.error, 'custom_token_generation_failed');
  assert.equal(errorLogMessage, 'consumeImpersonationSession createCustomToken failed');
});

test('executeConsumeImpersonationSessionAction consumes session, writes audit and returns token', async () => {
  const { firestore, writes, store } = createConsumeFirestore({
    sessionById: {
      session_1: {
        sessionKeyHash: 'hash:key_1',
        actorUid: 'actor_1',
        actorEmail: 'actor@example.com',
        actorLabel: 'Actor One',
        targetUid: 'target_1',
        targetTenantId: 'tenant_1',
        targetMembershipId: 'membership_1',
        targetEmail: 'target@example.com',
        targetDisplayName: 'Target One',
        reason: 'teste assistido',
        expiresAt: {
          toDate() {
            return new Date('2026-12-04T10:30:00.000Z');
          },
        },
      },
    },
    usersByUid: {
      target_1: {
        ativoGlobal: true,
      },
    },
  });

  const result = await executeConsumeImpersonationSessionAction({
    firestore,
    request: { headers: { 'user-agent': 'Mozilla/Test' } },
    payload: {
      sessionId: 'session_1',
      sessionKey: 'key_1',
    },
    ...createConsumeDependencies(),
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.success, true);
  assert.equal(result.body.customToken, 'custom_token_1');
  assert.equal(result.body.targetUid, 'target_1');
  assert.equal(result.body.targetTenantId, 'tenant_1');
  assert.equal(result.body.targetMembershipId, 'membership_1');
  assert.equal(result.body.expiresAt, '2026-12-04T10:30:00.000Z');

  assert.equal(writes.sessionUpdates.length, 1);
  assert.equal(writes.sessionUpdates[0].id, 'session_1');
  assert.equal(writes.sessionUpdates[0].patch.status, 'consumed');
  assert.equal(writes.sessionUpdates[0].patch.consumedByIp, '10.0.0.1');
  assert.equal(writes.sessionUpdates[0].patch.consumedUserAgent, 'Mozilla/Test');
  assert.equal(writes.sessionUpdates[0].patch.consumedAt.iso, '2026-12-04T10:01:00.000Z');

  assert.equal(store.session_1.status, 'consumed');
  assert.equal(writes.audit.length, 1);
  assert.equal(writes.audit[0].action, 'impersonation_session_consumed');
  assert.equal(writes.audit[0].details.sessionId, 'session_1');
});

test('executeConsumeImpersonationSessionAction tolerates audit write failure', async () => {
  const { firestore } = createConsumeFirestore({
    sessionById: {
      session_1: {
        sessionKeyHash: 'hash:key_1',
        targetUid: 'target_1',
      },
    },
    usersByUid: {
      target_1: {
        ativoGlobal: true,
      },
    },
    failAuditWrite: true,
  });

  let loggedMessage = '';
  const result = await executeConsumeImpersonationSessionAction({
    firestore,
    request: { headers: {} },
    payload: {
      sessionId: 'session_1',
      sessionKey: 'key_1',
    },
    ...createConsumeDependencies({
      logError: (message) => {
        loggedMessage = message;
      },
    }),
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.success, true);
  assert.equal(loggedMessage, 'consumeImpersonationSession audit write failed');
});
