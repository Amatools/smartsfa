async function executeCreateBillingCheckoutSessionHttpAction({
  request,
  response,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeCreateBillingCheckoutSessionAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  resolveCheckoutApiProviderSelection,
  proxyBillingRequestToFunction,
  stripeCheckoutFunctionUrl,
  createAsaasCheckoutSession,
  billingProviderStripe,
  billingProviderAsaas,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};
  const tenantId = String(payload?.tenantId ?? '').trim();
  if (!tenantId) {
    return {
      handledByProxy: false,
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
      handledByProxy: false,
      status: authContext.status,
      body: {
        error: authContext.error,
        message: authContext.message,
      },
    };
  }

  return executeCreateBillingCheckoutSessionAction({
    firestore,
    request,
    response,
    payload,
    tenantId,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    resolveCheckoutApiProviderSelection,
    proxyBillingRequestToFunction,
    stripeCheckoutFunctionUrl,
    createAsaasCheckoutSession,
    billingProviderStripe,
    billingProviderAsaas,
  });
}

async function executeCreateBillingQuoteHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeCreateBillingQuoteAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  resolveCheckoutApiProviderSelection,
  createAsaasBillingQuote,
  billingProviderStripe,
  billingProviderAsaas,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};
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

  return executeCreateBillingQuoteAction({
    firestore,
    payload,
    tenantId,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    resolveCheckoutApiProviderSelection,
    createAsaasBillingQuote,
    billingProviderStripe,
    billingProviderAsaas,
  });
}

async function executeCreateBillingPortalSessionHttpAction({
  request,
  response,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeCreateBillingPortalSessionAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  resolveCheckoutApiProviderSelection,
  proxyBillingRequestToFunction,
  stripePortalFunctionUrl,
  readAsaasIntegrationConfig,
  resolveAsaasPortalFallbackUrl,
  billingProviderStripe,
  billingProviderAsaas,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};
  const tenantId = String(payload?.tenantId ?? '').trim();
  if (!tenantId) {
    return {
      handledByProxy: false,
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
      handledByProxy: false,
      status: authContext.status,
      body: {
        error: authContext.error,
        message: authContext.message,
      },
    };
  }

  return executeCreateBillingPortalSessionAction({
    firestore,
    request,
    response,
    payload,
    tenantId,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    resolveCheckoutApiProviderSelection,
    proxyBillingRequestToFunction,
    stripePortalFunctionUrl,
    readAsaasIntegrationConfig,
    resolveAsaasPortalFallbackUrl,
    billingProviderStripe,
    billingProviderAsaas,
  });
}

async function executeListBillingCheckoutPlansHttpAction({
  request,
  response,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeListBillingCheckoutPlansAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  resolveCheckoutApiProviderSelection,
  proxyBillingRequestToFunction,
  stripeListPlansFunctionUrl,
  listAsaasCheckoutPlansForTenant,
  billingProviderStripe,
  billingProviderAsaas,
}) {
  const payload =
    request.method === 'GET'
      ? request.query
      : request.body && typeof request.body === 'object'
        ? request.body
        : {};

  const tenantId = String(payload?.tenantId ?? '').trim();
  if (!tenantId) {
    return {
      handledByProxy: false,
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
      handledByProxy: false,
      status: authContext.status,
      body: {
        error: authContext.error,
        message: authContext.message,
      },
    };
  }

  return executeListBillingCheckoutPlansAction({
    firestore,
    request,
    response,
    payload,
    tenantId,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    resolveCheckoutApiProviderSelection,
    proxyBillingRequestToFunction,
    stripeListPlansFunctionUrl,
    listAsaasCheckoutPlansForTenant,
    billingProviderStripe,
    billingProviderAsaas,
  });
}

module.exports = {
  executeCreateBillingCheckoutSessionHttpAction,
  executeCreateBillingQuoteHttpAction,
  executeCreateBillingPortalSessionHttpAction,
  executeListBillingCheckoutPlansHttpAction,
};
