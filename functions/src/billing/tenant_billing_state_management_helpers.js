async function executeManageTenantBillingStateAction({
  firestore,
  tenantId,
  action,
  reason,
  manualSeatAdjustment,
  providerHint,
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
  logError = console.error,
}) {
  const platformAccess = await assertPlatformAdminActor({
    firestore,
    uid: authContext.uid,
  });
  if (!platformAccess.allowed) {
    return {
      status: platformAccess.status,
      body: {
        error: platformAccess.error,
        message: platformAccess.message,
      },
    };
  }

  const tenantRef = firestore.collection('tenants').doc(tenantId);
  const tenantDoc = await tenantRef.get();
  if (!tenantDoc.exists) {
    return {
      status: 404,
      body: {
        error: 'tenant_not_found',
        message: 'Tenant nao encontrado.',
      },
    };
  }

  const tenantData = tenantDoc.data() || {};
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const previousBillingStatus = String(tenantData.billingStatus ?? '').trim();
  const previousBillingAccountState = String(
    tenantData.billingAccountState ?? '',
  ).trim();
  const previousSeatSnapshot = resolveTenantSeatSnapshot(tenantData);
  const checkoutApiConfig = await readCheckoutApiConfig(firestore);
  const billingProvider = resolveTenantBillingProviderKey({
    tenantData,
    providerHint,
  });

  const effectiveBillingProvider =
    billingProvider === billingProviderStripe ||
    billingProvider === billingProviderAsaas
      ? billingProvider
      : checkoutApiConfig.preferredProvider;

  if (!checkoutApiConfig.activeProviders.includes(effectiveBillingProvider)) {
    return {
      status: 409,
      body: {
        error: 'provider_disabled',
        message: `Provider ${effectiveBillingProvider} nao esta ativo na API Checkout.`,
      },
    };
  }

  const patch = {
    billingUpdatedAt: nowIso,
    billingAccountState: previousBillingAccountState,
    billingStatus: previousBillingStatus,
    billingGraceUntilAt: String(tenantData.billingGraceUntilAt ?? '').trim(),
    billingSuspendedAt: String(tenantData.billingSuspendedAt ?? '').trim(),
    billingPastDueSinceAt: String(tenantData.billingPastDueSinceAt ?? '').trim(),
    billingLastManualAction: action,
    billingLastManualReason: reason,
    billingLastManualActorUid: authContext.uid,
    billingLastManualActorEmail: authContext.email,
    billingLastManualAt: nowIso,
  };

  let auditAction = 'billing_state_updated';
  if (action === 'grant_7_days' || action === 'grant_30_days') {
    const graceDays = action === 'grant_30_days' ? 30 : 7;
    const graceUntil = new Date(
      nowDate.getTime() + graceDays * 24 * 60 * 60 * 1000,
    ).toISOString();
    patch.billingStatus = 'grace';
    patch.billingAccountState = 'grace';
    patch.billingGraceUntilAt = graceUntil;
    patch.billingSuspendedAt = '';
    patch.billingPastDueSinceAt = '';
    auditAction = 'billing_grace_set';
  } else if (action === 'normalize_billing') {
    patch.billingStatus = 'active';
    patch.billingAccountState = 'active';
    patch.billingGraceUntilAt = '';
    patch.billingSuspendedAt = '';
    patch.billingPastDueSinceAt = '';
    auditAction = 'billing_normalized';
  } else if (action === 'suspend_billing') {
    patch.billingStatus = 'suspended';
    patch.billingAccountState = 'suspended';
    patch.billingGraceUntilAt = '';
    patch.billingSuspendedAt = nowIso;
    patch.billingPastDueSinceAt = '';
    auditAction = 'billing_suspended';
  } else if (action === 'clear_plan_link') {
    patch.billingStatus = 'no_plan';
    patch.billingAccountState = 'inactive';
    patch.billingProvider = '';
    patch.billingContractProvider = '';
    patch.billingContractLinkedAt = '';
    patch.billingPlanKey = '';
    patch.billingCycle = '';
    patch.stripePriceId = '';
    patch.stripeCustomerId = '';
    patch.stripeSubscriptionId = '';
    patch.stripeCheckoutSessionId = '';
    patch.stripeInvoiceId = '';
    patch.stripePaymentIntentId = '';
    patch.asaasCustomerId = '';
    patch.asaasSubscriptionId = '';
    patch.asaasCheckoutId = '';
    patch.asaasPaymentId = '';
    patch.asaasInvoiceUrl = '';
    patch.asaasBankSlipUrl = '';
    patch.asaasInvoiceNumber = '';
    patch.asaasInvoiceStatus = '';
    patch.asaasBillingType = '';
    patch.asaasLastEventId = '';
    patch.asaasLastEventType = '';
    patch.asaasWebhookEnvironment = '';
    patch.billingCurrentPeriodStartAt = '';
    patch.billingCurrentPeriodEndAt = '';
    patch.billingSuspendedAt = nowIso;
    patch.billingSeatsIncluded = '';
    patch.billingSeatsAddon = '';
    patch.billingSeatAddons = '';
    patch.billingSeatAddonPlanKey = '';
    patch.billingSeatAddonUnitPriceCents = '';
    patch.seatEnforcementIncludedSeats = '';
    patch.seatEnforcementAddonSeats = '';
    patch.seatEnforcementLimitConfigured = '';
    patch.seatEnforcementManualOverrideActive = '';
    patch.seatEnforcementManualOverrideSetAt = '';
    patch.seatEnforcementManualOverrideExpiresAt = '';
    patch.billingDelinquencyStage = 'none';
    auditAction = 'billing_plan_unlinked_and_blocked';
  } else if (action === 'adjust_seats_manual') {
    if (!String(reason ?? '').trim()) {
      return {
        status: 400,
        body: {
          error: 'invalid_payload',
          message: 'reason e obrigatorio para ajuste manual de seats.',
        },
      };
    }

    const includedSeats = parseNonNegativeInt(
      manualSeatAdjustment?.manualIncludedSeats,
    );
    const addonSeats = parseNonNegativeInt(
      manualSeatAdjustment?.manualAddonSeats,
    );
    const overrideDaysRaw = parseNonNegativeInt(
      manualSeatAdjustment?.manualOverrideDays,
    );

    if (includedSeats === null || addonSeats === null) {
      return {
        status: 400,
        body: {
          error: 'invalid_payload',
          message:
            'manualIncludedSeats e manualAddonSeats devem ser inteiros maiores ou iguais a zero.',
        },
      };
    }

    const overrideDays = overrideDaysRaw === null ? 0 : overrideDaysRaw;
    if (overrideDays > 365) {
      return {
        status: 400,
        body: {
          error: 'invalid_payload',
          message: 'manualOverrideDays deve estar entre 0 e 365.',
        },
      };
    }

    const totalSeats = includedSeats + addonSeats;
    const overrideExpiresAt =
      overrideDays > 0
        ? new Date(
            nowDate.getTime() + overrideDays * 24 * 60 * 60 * 1000,
          ).toISOString()
        : '';

    patch.billingSeatsIncluded = includedSeats;
    patch.billingSeatsAddon = addonSeats;
    patch.billingSeatAddons = addonSeats;
    patch.seatEnforcementIncludedSeats = includedSeats;
    patch.seatEnforcementAddonSeats = addonSeats;
    patch.seatEnforcementLimitConfigured = totalSeats;
    patch.seatEnforcementManualOverrideActive = true;
    patch.seatEnforcementManualOverrideSetAt = nowIso;
    patch.seatEnforcementManualOverrideExpiresAt = overrideExpiresAt;
    patch.seatEnforcementManualOverrideDays = overrideDays;
    auditAction = 'billing_manual_seat_adjusted';
  }

  let stripeApplied = false;
  let stripeAction = 'not_attempted';
  let stripeMessage = '';
  let providerApplied = false;
  let providerAction = 'not_attempted';
  let providerMessage = '';

  if (action === 'adjust_seats_manual') {
    providerAction = 'not_applicable';
    providerMessage = 'Ajuste manual de seats aplicado localmente no tenant.';
    stripeAction = 'not_applicable';
    stripeMessage = providerMessage;
  } else {
    const integrationReady = await loadBillingProviderRuntime({
      firestore,
      providerKey: effectiveBillingProvider,
      requireWebhookSecret: false,
    });
    if (integrationReady.ok) {
      try {
        const reflection = await applyTenantBillingActionToProvider({
          providerKey: effectiveBillingProvider,
          stripeClient: integrationReady.stripeClient,
          asaasRuntime: {
            environment: integrationReady.environment,
            apiKey: integrationReady.asaasApiKey,
            apiBaseUrl: integrationReady.asaasApiBaseUrl,
          },
          tenantId,
          tenantData,
          action,
          reason,
          actorUid: authContext.uid,
        });
        providerApplied = reflection.applied;
        providerAction = reflection.action;
        providerMessage = reflection.message;
        stripeApplied = reflection.applied;
        stripeAction = reflection.action;
        stripeMessage = reflection.message;
      } catch (error) {
        return {
          status: 502,
          body: {
            error: 'provider_action_failed',
            message: error instanceof Error ? error.message : String(error),
          },
        };
      }
    } else {
      providerAction = 'integration_not_ready';
      providerMessage = integrationReady.message;
      stripeAction = 'integration_not_ready';
      stripeMessage = integrationReady.message;
    }
  }

  await tenantRef.set(patch, { merge: true });

  const currentSeatSnapshot = resolveTenantSeatSnapshot({
    ...tenantData,
    ...patch,
  });

  let seatEnforcementSummary = null;
  let seatEnforcementError = '';
  try {
    seatEnforcementSummary = await enforceTenantSeatAllowanceForTenant({
      firestore,
      tenantId,
      nowDate,
    });
  } catch (error) {
    seatEnforcementError =
      error instanceof Error ? error.message : String(error);
    logError('manageTenantBillingState seat enforcement failed', {
      tenantId,
      action,
      error: seatEnforcementError,
    });
  }

  await firestore.collection('platform_admin_audit').add({
    action: auditAction,
    actorUid: authContext.uid,
    actorEmail: authContext.email,
    actorLabel: authContext.email || authContext.uid,
    targetUid: authContext.uid,
    targetEmail: authContext.email,
    targetDisplayName: authContext.email || authContext.uid,
    details: {
      tenantId,
      requestedAction: action,
      reason,
      previousBillingStatus,
      previousBillingAccountState,
      currentBillingStatus: patch.billingStatus,
      currentBillingAccountState: patch.billingAccountState,
      billingGraceUntilAt: patch.billingGraceUntilAt,
      billingSuspendedAt: patch.billingSuspendedAt,
      previousBillingSeatsIncluded: previousSeatSnapshot.includedSeats,
      previousBillingSeatsAddon: previousSeatSnapshot.addonSeats,
      previousSeatLimitConfigured: previousSeatSnapshot.totalSeats,
      currentBillingSeatsIncluded: currentSeatSnapshot.includedSeats,
      currentBillingSeatsAddon: currentSeatSnapshot.addonSeats,
      currentSeatLimitConfigured: currentSeatSnapshot.totalSeats,
      manualSeatOverrideDays: parseNonNegativeInt(
        manualSeatAdjustment?.manualOverrideDays,
      ) || 0,
      manualSeatOverrideExpiresAt: String(
        patch.seatEnforcementManualOverrideExpiresAt ?? '',
      ).trim(),
      billingProvider: effectiveBillingProvider,
      providerApplied,
      providerAction,
      providerMessage,
      stripeApplied,
      stripeAction,
      stripeMessage,
      seatEnforcementSummary,
      seatEnforcementError,
    },
    createdAt: timestampFromDate(nowDate),
  });

  return {
    status: 200,
    body: {
      tenantId,
      previousBillingStatus,
      currentBillingStatus: patch.billingStatus,
      currentBillingAccountState: patch.billingAccountState,
      billingStatus: patch.billingStatus,
      billingGraceUntilAt: patch.billingGraceUntilAt,
      billingSuspendedAt: patch.billingSuspendedAt,
      currentBillingSeatsIncluded: currentSeatSnapshot.includedSeats,
      currentBillingSeatsAddon: currentSeatSnapshot.addonSeats,
      currentSeatLimitConfigured: currentSeatSnapshot.totalSeats,
      previousBillingSeatsIncluded: previousSeatSnapshot.includedSeats,
      previousBillingSeatsAddon: previousSeatSnapshot.addonSeats,
      previousSeatLimitConfigured: previousSeatSnapshot.totalSeats,
      manualSeatOverrideExpiresAt: String(
        patch.seatEnforcementManualOverrideExpiresAt ?? '',
      ).trim(),
      updatedAt: patch.billingUpdatedAt,
      billingProvider: effectiveBillingProvider,
      providerApplied,
      providerAction,
      providerMessage,
      stripeApplied,
      stripeAction,
      stripeMessage,
      seatEnforcementSummary,
      seatEnforcementError,
    },
  };
}

function parseNonNegativeInt(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null;
    }
    const normalized = Math.floor(value);
    return normalized >= 0 ? normalized : null;
  }
  const text = String(value).trim();
  if (!text) {
    return null;
  }
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const parsed = Number.parseInt(text, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

function resolveTenantSeatSnapshot(tenantData) {
  const billingIncluded = parseNonNegativeInt(tenantData?.billingSeatsIncluded);
  const enforcementIncluded = parseNonNegativeInt(
    tenantData?.seatEnforcementIncludedSeats,
  );
  const billingAddon = parseNonNegativeInt(tenantData?.billingSeatsAddon);
  const billingAddonLegacy = parseNonNegativeInt(tenantData?.billingSeatAddons);
  const enforcementAddon = parseNonNegativeInt(tenantData?.seatEnforcementAddonSeats);

  const addonSeats =
    billingAddon ?? billingAddonLegacy ?? enforcementAddon ?? 0;

  let includedSeats = billingIncluded ?? enforcementIncluded;
  if (includedSeats === null) {
    const configuredLimit = parseNonNegativeInt(
      tenantData?.seatEnforcementLimitConfigured,
    );
    if (configuredLimit !== null) {
      const inferredIncluded = configuredLimit - addonSeats;
      includedSeats = inferredIncluded > 0 ? inferredIncluded : 0;
    }
  }

  if (includedSeats === null) {
    includedSeats = 0;
  }

  return {
    includedSeats,
    addonSeats,
    totalSeats: includedSeats + addonSeats,
  };
}

module.exports = {
  executeManageTenantBillingStateAction,
};
