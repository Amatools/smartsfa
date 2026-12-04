function createRuntimeAuthAndAsaasAdapters({
  admin,
  crypto,
  verifyFirebaseAuthFromRequestHelper,
  sha256HexHelper,
  createAsaasCheckoutSessionHelper,
  createAsaasBillingQuoteHelper,
  billingProviderAsaas,
  normalizeBillingPlanKey,
  resolveAsaasCallbackUrls,
  loadAsaasIntegrationRuntime,
  resolveAsaasPlanMapping,
  buildAsaasCheckoutPayload,
  fetchAsaasApiJson,
  readNonNegativeInteger,
  loadAsaasInternalPlanMapping,
  resolveAsaasSeatAddonMappingForBasePlan,
}) {
  async function verifyFirebaseAuthFromRequest(request) {
    return verifyFirebaseAuthFromRequestHelper({
      request,
      verifyIdToken: (idToken) => admin.auth().verifyIdToken(idToken),
    });
  }

  function sha256Hex(value) {
    return sha256HexHelper(value, { crypto });
  }

  async function createAsaasBillingQuote({
    firestore,
    tenantId,
    tenantData,
    payload,
    providerSelection,
  }) {
    return createAsaasBillingQuoteHelper({
      firestore,
      tenantId,
      tenantData,
      payload,
      providerSelection,
      billingProviderAsaas,
      normalizeBillingPlanKey,
      readNonNegativeInteger,
      loadAsaasInternalPlanMapping,
      resolveAsaasSeatAddonMappingForBasePlan,
    });
  }

  async function createAsaasCheckoutSession({
    firestore,
    tenantId,
    tenantData,
    payload,
    providerSelection,
  }) {
    return createAsaasCheckoutSessionHelper({
      firestore,
      tenantId,
      tenantData,
      payload,
      providerSelection,
      billingProviderAsaas,
      normalizeBillingPlanKey,
      resolveAsaasCallbackUrls,
      loadAsaasIntegrationRuntime,
      resolveAsaasPlanMapping,
      buildAsaasCheckoutPayload,
      fetchAsaasApiJson,
      createAsaasBillingQuote,
    });
  }

  return {
    verifyFirebaseAuthFromRequest,
    sha256Hex,
    createAsaasCheckoutSession,
    createAsaasBillingQuote,
  };
}

module.exports = {
  createRuntimeAuthAndAsaasAdapters,
};
