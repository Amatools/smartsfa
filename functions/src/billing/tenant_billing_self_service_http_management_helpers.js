async function executeTenantBillingSelfServiceHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  normalizeBillingSelfServiceAction,
  executeTenantBillingSelfServiceAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  resolveCheckoutApiProviderSelection,
  loadBillingProviderRuntime,
  applyTenantBillingSelfServiceActionToProvider,
  mapBillingStatusToAccountState,
  enforceTenantSeatAllowanceForTenant,
  timestampFromDate,
  billingProviderAsaas,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};

  const tenantId = String(payload.tenantId ?? '').trim();
  const action = normalizeBillingSelfServiceAction(payload.action);
  const reason = String(payload.reason ?? '').trim().slice(0, 240);

  if (!tenantId) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'tenantId e obrigatorio.',
      },
    };
  }

  if (!action) {
    return {
      status: 400,
      body: {
        error: 'invalid_action',
        message: 'Acao invalida. Use stop_renewal ou cancel_now.',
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

  return executeTenantBillingSelfServiceAction({
    firestore,
    payload,
    tenantId,
    action,
    reason,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    resolveCheckoutApiProviderSelection,
    loadBillingProviderRuntime,
    applyTenantBillingSelfServiceActionToProvider,
    mapBillingStatusToAccountState,
    enforceTenantSeatAllowanceForTenant,
    timestampFromDate,
    billingProviderAsaas,
  });
}

module.exports = {
  executeTenantBillingSelfServiceHttpAction,
};
