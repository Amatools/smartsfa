async function reconcileTenantAsaasState({
  firestore,
  asaasRuntime,
  tenantId,
  fetchAsaasApiJson,
  buildTenantPatchFromAsaasEvent,
  loadAsaasInternalPlanMapping,
}) {
  const normalizedTenantId = String(tenantId ?? '').trim();
  if (!normalizedTenantId) {
    throw new Error('tenantId invalido para reconciliacao Asaas.');
  }

  const apiKey = String(asaasRuntime?.apiKey ?? '').trim();
  const apiBaseUrl = String(asaasRuntime?.apiBaseUrl ?? '').trim();
  if (!apiKey || !apiBaseUrl) {
    throw new Error('Runtime Asaas indisponivel para reconciliacao.');
  }

  const tenantRef = firestore.collection('tenants').doc(normalizedTenantId);
  const tenantDoc = await tenantRef.get();
  if (!tenantDoc.exists) {
    throw new Error('Tenant nao encontrado para reconciliacao.');
  }

  const tenantData = tenantDoc.data() || {};
  const previousBillingStatus = String(tenantData.billingStatus ?? '').trim();
  let asaasSubscriptionId = String(tenantData.asaasSubscriptionId ?? '').trim();
  let asaasPaymentId = String(tenantData.asaasPaymentId ?? '').trim();
  let asaasCustomerId = String(tenantData.asaasCustomerId ?? '').trim();
  let asaasCheckoutId = String(tenantData.asaasCheckoutId ?? '').trim();
  const asaasCheckoutExternalReference = String(
    tenantData.asaasCheckoutExternalReference ?? '',
  ).trim();

  if (!asaasSubscriptionId && !asaasPaymentId && !asaasCustomerId && !asaasCheckoutId) {
    try {
      const providerRef = firestore
        .collection('billing_provider_refs')
        .doc(normalizedTenantId);
      if (providerRef && typeof providerRef.get === 'function') {
        const providerRefDoc = await providerRef.get();
        const providerRefData = providerRefDoc?.exists
          ? providerRefDoc.data() || {}
          : {};
        asaasSubscriptionId = String(providerRefData.asaasSubscriptionId ?? '').trim();
        asaasPaymentId = String(providerRefData.asaasPaymentId ?? '').trim();
        asaasCustomerId = String(providerRefData.asaasCustomerId ?? '').trim();
        asaasCheckoutId = String(providerRefData.asaasCheckoutId ?? '').trim();
      }
    } catch (_) {
      // Ignore provider refs lookup failures and continue with existing references.
    }
  }

  if (!asaasSubscriptionId && !asaasPaymentId && !asaasCustomerId && !asaasCheckoutId) {
    try {
      const quotesSnapshot = await firestore
        .collection('billing_quotes')
        .where('tenantId', '==', normalizedTenantId)
        .limit(30)
        .get();

      const quoteCandidates = Array.isArray(quotesSnapshot?.docs)
        ? quotesSnapshot.docs
            .map((doc) => (doc?.data ? doc.data() || {} : {}))
            .filter((quote) =>
              String(quote.billingProvider ?? '').trim().toLowerCase() === 'asaas',
            )
            .filter((quote) => String(quote.usedByCheckoutId ?? '').trim())
        : [];

      if (quoteCandidates.length > 0) {
        quoteCandidates.sort((a, b) => {
          const aTime = String(a.usedAt || a.updatedAt || a.createdAt || '').trim();
          const bTime = String(b.usedAt || b.updatedAt || b.createdAt || '').trim();
          return aTime < bTime ? 1 : aTime > bTime ? -1 : 0;
        });
        asaasCheckoutId = String(quoteCandidates[0].usedByCheckoutId ?? '').trim();
      }
    } catch (_) {
      // Ignore quote lookup failures and continue with remaining fallbacks.
    }
  }

  let eventPayload = null;
  if (asaasSubscriptionId) {
    const subscription = await fetchAsaasApiJson({
      apiBaseUrl,
      apiKey,
      path: `/subscriptions/${encodeURIComponent(asaasSubscriptionId)}`,
    });
    eventPayload = {
      id: `reconcile_sub_${Date.now()}`,
      event: 'SUBSCRIPTION_UPDATED',
      dateCreated: new Date().toISOString(),
      subscription,
    };
  } else if (asaasPaymentId) {
    const payment = await fetchAsaasApiJson({
      apiBaseUrl,
      apiKey,
      path: `/payments/${encodeURIComponent(asaasPaymentId)}`,
    });
    eventPayload = {
      id: `reconcile_pay_${Date.now()}`,
      event: 'PAYMENT_UPDATED',
      dateCreated: new Date().toISOString(),
      payment,
    };
  } else if (asaasCustomerId) {
    const paymentsList = await fetchAsaasApiJson({
      apiBaseUrl,
      apiKey,
      path: '/payments',
      query: {
        customer: asaasCustomerId,
        limit: '1',
        offset: '0',
      },
    });

    const payment = Array.isArray(paymentsList?.data) ? paymentsList.data[0] : null;
    if (payment && typeof payment === 'object') {
      eventPayload = {
        id: `reconcile_pay_${Date.now()}`,
        event: 'PAYMENT_UPDATED',
        dateCreated: new Date().toISOString(),
        payment,
      };
    }
  } else if (asaasCheckoutId) {
    const paymentsList = await fetchAsaasApiJson({
      apiBaseUrl,
      apiKey,
      path: '/payments',
      query: {
        checkoutSession: asaasCheckoutId,
        limit: '1',
        offset: '0',
      },
    });

    const payment = Array.isArray(paymentsList?.data) ? paymentsList.data[0] : null;
    if (payment && typeof payment === 'object') {
      const paymentSubscriptionId = String(payment?.subscription ?? '').trim();
      if (paymentSubscriptionId) {
        const subscription = await fetchAsaasApiJson({
          apiBaseUrl,
          apiKey,
          path: `/subscriptions/${encodeURIComponent(paymentSubscriptionId)}`,
        });
        eventPayload = {
          id: `reconcile_sub_${Date.now()}`,
          event: 'SUBSCRIPTION_UPDATED',
          dateCreated: new Date().toISOString(),
          subscription,
        };
      } else {
        eventPayload = {
          id: `reconcile_pay_${Date.now()}`,
          event: 'PAYMENT_UPDATED',
          dateCreated: new Date().toISOString(),
          payment,
        };
      }
    }
  }

  if (!eventPayload && asaasCheckoutExternalReference) {
    const paymentsList = await fetchAsaasApiJson({
      apiBaseUrl,
      apiKey,
      path: '/payments',
      query: {
        externalReference: asaasCheckoutExternalReference,
        limit: '1',
        offset: '0',
      },
    });

    const payment = Array.isArray(paymentsList?.data) ? paymentsList.data[0] : null;
    if (payment && typeof payment === 'object') {
      const paymentSubscriptionId = String(payment?.subscription ?? '').trim();
      if (paymentSubscriptionId) {
        const subscription = await fetchAsaasApiJson({
          apiBaseUrl,
          apiKey,
          path: `/subscriptions/${encodeURIComponent(paymentSubscriptionId)}`,
        });
        eventPayload = {
          id: `reconcile_sub_${Date.now()}`,
          event: 'SUBSCRIPTION_UPDATED',
          dateCreated: new Date().toISOString(),
          subscription,
        };
      } else {
        eventPayload = {
          id: `reconcile_pay_${Date.now()}`,
          event: 'PAYMENT_UPDATED',
          dateCreated: new Date().toISOString(),
          payment,
        };
      }
    }
  }

  if (!eventPayload) {
    throw new Error(
      'Tenant sem referencia suficiente no Asaas (asaasSubscriptionId, asaasPaymentId ou asaasCustomerId).',
    );
  }

  const patch = buildTenantPatchFromAsaasEvent({
    eventPayload,
    eventType: String(eventPayload.event ?? '').trim(),
    currentTenantData: tenantData,
    webhookEnvironment: String(asaasRuntime?.environment ?? '').trim(),
  });

  const normalizedBillingPlanKey = String(patch.billingPlanKey ?? '')
    .trim()
    .toLowerCase();
  if (normalizedBillingPlanKey && typeof loadAsaasInternalPlanMapping === 'function') {
    try {
      const mapping = await loadAsaasInternalPlanMapping({
        firestore,
        billingPlanKey: normalizedBillingPlanKey,
      });
      const includedSeats = Number(mapping?.includedSeats ?? NaN);
      if (mapping && mapping.mappingType === 'base' && Number.isFinite(includedSeats)) {
        patch.billingSeatsIncluded = Math.max(0, Math.floor(includedSeats));
      }
    } catch (error) {
      console.error('asaas reconcile seat mapping resolution failed', {
        tenantId: normalizedTenantId,
        billingPlanKey: normalizedBillingPlanKey,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const currentAddonSeats = Number(
    tenantData?.billingSeatsAddon ?? tenantData?.billingSeatAddons ?? 0,
  );
  if (Number.isFinite(currentAddonSeats) && currentAddonSeats >= 0) {
    patch.billingSeatsAddon = Math.floor(currentAddonSeats);
  }

  await tenantRef.set(patch, { merge: true });

  try {
    const nowIso = new Date().toISOString();
    await firestore.collection('billing_provider_refs').doc(normalizedTenantId).set(
      {
        tenantId: normalizedTenantId,
        billingProvider: 'asaas',
        asaasCustomerId: String(
          patch.asaasCustomerId ?? asaasCustomerId ?? '',
        ).trim(),
        asaasSubscriptionId: String(
          patch.asaasSubscriptionId ?? asaasSubscriptionId ?? '',
        ).trim(),
        asaasPaymentId: String(patch.asaasPaymentId ?? asaasPaymentId ?? '').trim(),
        lastReconciledAt: nowIso,
        lastReconciledSource: 'asaas_reconcile',
        updatedAt: nowIso,
      },
      { merge: true },
    );
  } catch (error) {
    console.error('asaas reconcile provider refs persistence failed', {
      tenantId: normalizedTenantId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return {
    asaasSubscriptionId: String(patch.asaasSubscriptionId ?? asaasSubscriptionId).trim(),
    asaasCustomerId: String(patch.asaasCustomerId ?? asaasCustomerId).trim(),
    previousBillingStatus,
    currentBillingStatus: String(patch.billingStatus ?? '').trim(),
    updatedAt: String(patch.billingUpdatedAt ?? '').trim(),
  };
}

module.exports = {
  reconcileTenantAsaasState,
};
