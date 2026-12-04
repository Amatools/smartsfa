function createStripeCatalogHttpEndpointAdapters({
  admin,
  verifyFirebaseAuthFromRequest,
  executeListStripeCatalogHttpAction,
  executeCreateStripeCatalogPlanHttpAction,
  executeListStripeCheckoutPlansHttpAction,
  executeListStripeCatalogAction,
  executeCreateStripeCatalogPlanAction,
  executeListStripeCheckoutPlansAction,
  assertPlatformAdminActor,
  loadStripeIntegrationRuntime,
  normalizeBillingPlanKey,
  buildStripeRecommendedLookupKey,
  buildStripeCatalogPlanMetadata,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  resolveStripePlanPrefixByWorkspaceType,
  buildStripePlanMappingFromDocData,
  formatPlanAmountLabel,
  billingProviderStripe,
}) {
  async function handleListStripeCatalogRequest(request, response) {
    if (request.method !== 'POST' && request.method !== 'GET') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeListStripeCatalogHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeListStripeCatalogAction,
      assertPlatformAdminActor,
      loadStripeIntegrationRuntime,
    });

    response.status(result.status).json(result.body);
  }

  async function handleCreateStripeCatalogPlanRequest(request, response) {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeCreateStripeCatalogPlanHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeCreateStripeCatalogPlanAction,
      assertPlatformAdminActor,
      loadStripeIntegrationRuntime,
      normalizeBillingPlanKey,
      buildStripeRecommendedLookupKey,
      buildStripeCatalogPlanMetadata,
      timestampFromDate: (date) => admin.firestore.Timestamp.fromDate(date),
    });

    response.status(result.status).json(result.body);
  }

  async function handleListStripeCheckoutPlansRequest(request, response) {
    if (request.method !== 'POST' && request.method !== 'GET') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeListStripeCheckoutPlansHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeListStripeCheckoutPlansAction,
      assertTenantBillingActorPermission,
      readCheckoutApiConfig,
      resolveStripePlanPrefixByWorkspaceType,
      buildStripePlanMappingFromDocData,
      formatPlanAmountLabel,
      normalizeBillingPlanKey,
      billingProviderStripe,
    });

    response.status(result.status).json(result.body);
  }

  return {
    handleListStripeCatalogRequest,
    handleCreateStripeCatalogPlanRequest,
    handleListStripeCheckoutPlansRequest,
  };
}

module.exports = {
  createStripeCatalogHttpEndpointAdapters,
};
