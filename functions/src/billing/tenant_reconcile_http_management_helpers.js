async function executeReconcileStripeTenantHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeReconcileStripeTenantAction,
  assertPlatformAdminActor,
  loadStripeIntegrationRuntime,
  reconcileTenantBillingState,
  timestampFromDate,
  billingProviderStripe,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};
  const tenantId = String(payload.tenantId ?? '').trim();
  const reason = String(payload.reason ?? '').trim();
  if (!tenantId) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'tenantId e obrigatorio.',
      },
    };
  }

  const authContext = await verifyFirebaseAuthFromRequest(request);
  if (!authContext.ok) {
    return {
      status: authContext.status,
      body: {
        error: authContext.error,
        message: authContext.message,
      },
    };
  }

  return executeReconcileStripeTenantAction({
    firestore,
    tenantId,
    reason,
    authContext,
    assertPlatformAdminActor,
    loadStripeIntegrationRuntime,
    reconcileTenantBillingState,
    timestampFromDate,
    billingProviderStripe,
  });
}

async function executeReconcileAsaasTenantHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeReconcileAsaasTenantAction,
  assertPlatformAdminActor,
  loadBillingProviderRuntime,
  reconcileTenantBillingState,
  timestampFromDate,
  billingProviderAsaas,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};
  const tenantId = String(payload.tenantId ?? '').trim();
  const reason = String(payload.reason ?? '').trim();
  if (!tenantId) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'tenantId e obrigatorio.',
      },
    };
  }

  const authContext = await verifyFirebaseAuthFromRequest(request);
  if (!authContext.ok) {
    return {
      status: authContext.status,
      body: {
        error: authContext.error,
        message: authContext.message,
      },
    };
  }

  return executeReconcileAsaasTenantAction({
    firestore,
    tenantId,
    reason,
    authContext,
    assertPlatformAdminActor,
    loadBillingProviderRuntime,
    reconcileTenantBillingState,
    timestampFromDate,
    billingProviderAsaas,
  });
}

async function executeReconcileAllStripeTenantsHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeReconcileAllStripeTenantsAction,
  stripeSyncBatchLimit,
  assertPlatformAdminActor,
  loadStripeIntegrationRuntime,
  reconcileTenantBillingState,
  billingProviderStripe,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};

  const dryRun = payload.dryRun === true;
  const limitInput = Number(payload.limit ?? stripeSyncBatchLimit);
  const limit = Number.isFinite(limitInput)
    ? Math.max(1, Math.min(500, Math.floor(limitInput)))
    : stripeSyncBatchLimit;

  const authContext = await verifyFirebaseAuthFromRequest(request);
  if (!authContext.ok) {
    return {
      status: authContext.status,
      body: {
        error: authContext.error,
        message: authContext.message,
      },
    };
  }

  return executeReconcileAllStripeTenantsAction({
    firestore,
    dryRun,
    limit,
    authContext,
    assertPlatformAdminActor,
    loadStripeIntegrationRuntime,
    reconcileTenantBillingState,
    billingProviderStripe,
  });
}

module.exports = {
  executeReconcileStripeTenantHttpAction,
  executeReconcileAsaasTenantHttpAction,
  executeReconcileAllStripeTenantsHttpAction,
};
