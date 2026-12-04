async function executeListStripeCatalogHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeListStripeCatalogAction,
  assertPlatformAdminActor,
  loadStripeIntegrationRuntime,
}) {
  const payload = request.method === 'GET' ? request.query : request.body;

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

  return executeListStripeCatalogAction({
    firestore,
    payload,
    authContext,
    assertPlatformAdminActor,
    loadStripeIntegrationRuntime,
  });
}

async function executeCreateStripeCatalogPlanHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeCreateStripeCatalogPlanAction,
  assertPlatformAdminActor,
  loadStripeIntegrationRuntime,
  normalizeBillingPlanKey,
  buildStripeRecommendedLookupKey,
  buildStripeCatalogPlanMetadata,
  timestampFromDate,
}) {
  const payload = request.body || {};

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

  return executeCreateStripeCatalogPlanAction({
    firestore,
    payload,
    authContext,
    assertPlatformAdminActor,
    loadStripeIntegrationRuntime,
    normalizeBillingPlanKey,
    buildStripeRecommendedLookupKey,
    buildStripeCatalogPlanMetadata,
    timestampFromDate,
  });
}

async function executeListStripeCheckoutPlansHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeListStripeCheckoutPlansAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  resolveStripePlanPrefixByWorkspaceType,
  buildStripePlanMappingFromDocData,
  formatPlanAmountLabel,
  normalizeBillingPlanKey,
  billingProviderStripe,
}) {
  const payload = request.method === 'GET' ? request.query : request.body;
  const tenantId = String(payload?.tenantId ?? '').trim();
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

  return executeListStripeCheckoutPlansAction({
    firestore,
    tenantId,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    resolveStripePlanPrefixByWorkspaceType,
    buildStripePlanMappingFromDocData,
    formatPlanAmountLabel,
    normalizeBillingPlanKey,
    billingProviderStripe,
  });
}

module.exports = {
  executeListStripeCatalogHttpAction,
  executeCreateStripeCatalogPlanHttpAction,
  executeListStripeCheckoutPlansHttpAction,
};
