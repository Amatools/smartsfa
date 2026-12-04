async function executeManageTenantBillingStateHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  executeManageTenantBillingStateAction,
  assertPlatformAdminActor,
  readCheckoutApiConfig,
  resolveTenantBillingProviderKey,
  loadBillingProviderRuntime,
  applyTenantBillingActionToProvider,
  enforceTenantSeatAllowanceForTenant,
  timestampFromDate,
  billingProviderStripe,
  billingProviderAsaas,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};
  const tenantId = String(payload.tenantId ?? '').trim();
  const action = String(payload.action ?? '').trim().toLowerCase();
  const reason = String(payload.reason ?? '').trim().slice(0, 240);
  const manualSeatAdjustment = {
    manualIncludedSeats: payload.manualIncludedSeats,
    manualAddonSeats: payload.manualAddonSeats,
    manualOverrideDays: payload.manualOverrideDays,
  };

  if (!tenantId) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'tenantId e obrigatorio.',
      },
    };
  }

  const supportedActions = new Set([
    'grant_7_days',
    'grant_30_days',
    'normalize_billing',
    'suspend_billing',
    'clear_plan_link',
    'adjust_seats_manual',
  ]);
  if (!supportedActions.has(action)) {
    return {
      status: 400,
      body: {
        error: 'invalid_action',
        message:
          'Acao invalida. Use grant_7_days, grant_30_days, normalize_billing, suspend_billing, clear_plan_link ou adjust_seats_manual.',
      },
    };
  }

  if (action === 'adjust_seats_manual' && !reason) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'reason e obrigatorio para ajuste manual de seats.',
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

  return executeManageTenantBillingStateAction({
    firestore,
    tenantId,
    action,
    reason,
    manualSeatAdjustment,
    providerHint: String(payload.provider ?? '').trim(),
    authContext,
    assertPlatformAdminActor,
    readCheckoutApiConfig,
    resolveTenantBillingProviderKey,
    loadBillingProviderRuntime,
    applyTenantBillingActionToProvider,
    enforceTenantSeatAllowanceForTenant,
    timestampFromDate,
    billingProviderStripe,
    billingProviderAsaas,
  });
}

async function executeUpdateBillingSeatAddonsHttpAction({
  request,
  firestore,
  verifyFirebaseAuthFromRequest,
  normalizeBillingPlanKey,
  readNonNegativeInteger,
  executeUpdateBillingSeatAddonsAction,
  assertTenantBillingActorPermission,
  readCheckoutApiConfig,
  resolveCheckoutApiProviderSelection,
  loadBillingProviderRuntime,
  applyStripeSeatAddonDeltaToActiveSubscription,
  applyAsaasSeatAddonDeltaToActiveSubscription,
  enforceTenantSeatAllowanceForTenant,
  billingProviderStripe,
  billingProviderAsaas,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};
  const tenantId = String(payload.tenantId ?? '').trim();
  const billingPlanKey = normalizeBillingPlanKey(payload.billingPlanKey);
  const addonSeatsDelta = readNonNegativeInteger(payload.addonSeatsDelta, 0);

  if (!tenantId) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'tenantId e obrigatorio.',
      },
    };
  }

  if (addonSeatsDelta <= 0 || addonSeatsDelta > 10) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'addonSeatsDelta deve ser inteiro entre 1 e 10.',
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

  return executeUpdateBillingSeatAddonsAction({
    firestore,
    payload,
    tenantId,
    billingPlanKey,
    addonSeatsDelta,
    authContext,
    assertTenantBillingActorPermission,
    readCheckoutApiConfig,
    resolveCheckoutApiProviderSelection,
    loadBillingProviderRuntime,
    applyStripeSeatAddonDeltaToActiveSubscription,
    applyAsaasSeatAddonDeltaToActiveSubscription,
    enforceTenantSeatAllowanceForTenant,
    billingProviderStripe,
    billingProviderAsaas,
  });
}

module.exports = {
  executeManageTenantBillingStateHttpAction,
  executeUpdateBillingSeatAddonsHttpAction,
};
