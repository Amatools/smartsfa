async function executeCreateStripeCheckoutSessionHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  normalizeBillingPlanKey,
  isValidHttpAbsoluteUrl,
  executeCreateStripeCheckoutSessionAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  loadStripeIntegrationRuntime,
  loadStripePlanMapping,
  resolveStripeSeatAddonMappingForBasePlan,
  billingProviderStripe,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};

  const tenantId = String(payload.tenantId ?? '').trim();
  const billingPlanKey = normalizeBillingPlanKey(payload.billingPlanKey);
  const successUrl = String(payload.successUrl ?? '').trim();
  const cancelUrl = String(payload.cancelUrl ?? '').trim();

  if (!tenantId || !billingPlanKey || !successUrl || !cancelUrl) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message:
          'tenantId, billingPlanKey, successUrl e cancelUrl sao obrigatorios.',
      },
    };
  }

  if (!isValidHttpAbsoluteUrl(successUrl) || !isValidHttpAbsoluteUrl(cancelUrl)) {
    return {
      status: 400,
      body: {
        error: 'invalid_redirect_url',
        message: 'successUrl e cancelUrl devem ser URLs HTTP(S) absolutas.',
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

  return executeCreateStripeCheckoutSessionAction({
    firestore,
    payload,
    tenantId,
    billingPlanKey,
    successUrl,
    cancelUrl,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    loadStripeIntegrationRuntime,
    loadStripePlanMapping,
    resolveStripeSeatAddonMappingForBasePlan,
    billingProviderStripe,
  });
}

async function executeCreateStripePortalSessionHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  isValidHttpAbsoluteUrl,
  executeCreateStripePortalSessionAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  loadStripeIntegrationRuntime,
  billingProviderStripe,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};

  const tenantId = String(payload.tenantId ?? '').trim();
  const returnUrl = String(payload.returnUrl ?? '').trim();

  if (!tenantId || !returnUrl) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'tenantId e returnUrl sao obrigatorios.',
      },
    };
  }

  if (!isValidHttpAbsoluteUrl(returnUrl)) {
    return {
      status: 400,
      body: {
        error: 'invalid_return_url',
        message: 'returnUrl deve ser URL HTTP(S) absoluta.',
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

  return executeCreateStripePortalSessionAction({
    firestore,
    tenantId,
    returnUrl,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    loadStripeIntegrationRuntime,
    billingProviderStripe,
  });
}

module.exports = {
  executeCreateStripeCheckoutSessionHttpAction,
  executeCreateStripePortalSessionHttpAction,
};
