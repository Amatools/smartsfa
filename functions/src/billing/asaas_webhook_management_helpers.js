async function executeHandleAsaasWebhookAction({
  firestore,
  request,
  readAsaasIntegrationConfig,
  processBillingWebhookEvent,
  createAsaasWebhookFallbackEventId,
  billingProviderAsaas,
  sandboxWebhookToken,
  productionWebhookToken,
  nowIsoFactory = () => new Date().toISOString(),
  logError = console.error,
}) {
  const integrationConfig = await readAsaasIntegrationConfig(firestore);

  const sandboxToken = String(sandboxWebhookToken ?? '').trim();
  const productionToken = String(productionWebhookToken ?? '').trim();
  if (!sandboxToken && !productionToken) {
    return {
      status: 503,
      body: {
        error: 'integration_not_ready',
        message:
          'Webhook token Asaas ausente. Configure ASAAS_WEBHOOK_TOKEN_SANDBOX ou ASAAS_WEBHOOK_TOKEN_PRODUCTION.',
      },
    };
  }

  const authorizationHeader = String(request.headers?.authorization ?? '').trim();
  const tokenFromAuthorization = authorizationHeader
    .toLowerCase()
    .startsWith('bearer ')
    ? authorizationHeader.slice(7).trim()
    : '';

  const tokenHeader = String(
    request.headers?.['asaas-access-token'] ??
      request.headers?.access_token ??
      request.headers?.['access-token'] ??
      tokenFromAuthorization ??
      '',
  ).trim();

  if (!tokenHeader) {
    return {
      status: 401,
      body: {
        error: 'missing_auth_token',
        message: 'Header asaas-access-token ausente.',
      },
    };
  }

  let matchedEnvironment = '';
  if (sandboxToken && tokenHeader === sandboxToken) {
    matchedEnvironment = 'sandbox';
  }
  if (productionToken && tokenHeader === productionToken) {
    matchedEnvironment = 'production';
  }

  if (!matchedEnvironment) {
    return {
      status: 401,
      body: {
        error: 'invalid_auth_token',
        message: 'Token de autenticacao do webhook Asaas invalido.',
      },
    };
  }

  const eventPayload =
    request.body && typeof request.body === 'object' ? request.body : {};
  const eventType = String(eventPayload?.event ?? '').trim();
  const eventId = String(eventPayload?.id ?? '').trim();

  if (!eventType) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'Evento Asaas sem campo event.',
      },
    };
  }

  const enabledSet = new Set(
    (integrationConfig.webhookEvents || [])
      .map((item) => String(item ?? '').trim())
      .filter((item) => item),
  );

  if (enabledSet.size > 0 && !enabledSet.has(eventType)) {
    return {
      status: 200,
      body: {
        received: true,
        ignored: true,
        duplicate: false,
        reason: 'event_not_enabled',
        eventType,
        webhookEnvironment: matchedEnvironment,
      },
    };
  }

  const eventDocId = eventId
    ? `asaas_${eventId}`
    : createAsaasWebhookFallbackEventId(eventPayload);
  const eventRef = firestore.collection('billing_webhook_events').doc(eventDocId);
  let duplicate = false;

  const payloadPreview = (() => {
    try {
      const serialized = JSON.stringify(eventPayload ?? {});
      return serialized.length > 12000
        ? `${serialized.slice(0, 12000)}...[truncated]`
        : serialized;
    } catch (_) {
      return '';
    }
  })();

  try {
    await firestore.runTransaction(async (transaction) => {
      const existingDoc = await transaction.get(eventRef);
      if (existingDoc.exists) {
        const existingData = existingDoc.data() || {};
        const status = String(existingData.processingStatus ?? '')
          .trim()
          .toLowerCase();
        if (status === 'success') {
          duplicate = true;
          return;
        }

        const retryCount = Number(existingData.retryCount ?? 0);
        transaction.set(
          eventRef,
          {
            provider: billingProviderAsaas,
            eventId: eventDocId,
            type: eventType,
            receivedAt: nowIsoFactory(),
            processingStatus: 'processing',
            retryCount: Number.isFinite(retryCount) ? retryCount + 1 : 1,
            webhookEnvironment: matchedEnvironment,
            payloadPreview,
          },
          { merge: true },
        );
        return;
      }

      transaction.set(eventRef, {
        provider: billingProviderAsaas,
        eventId: eventDocId,
        type: eventType,
        receivedAt: nowIsoFactory(),
        processingStatus: 'processing',
        retryCount: 0,
        webhookEnvironment: matchedEnvironment,
        payloadPreview,
      });
    });
  } catch (error) {
    logError('asaas webhook dedup persistence failed', {
      eventId: eventDocId,
      eventType,
      webhookEnvironment: matchedEnvironment,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  if (duplicate) {
    return {
      status: 200,
      body: {
        received: true,
        ignored: false,
        duplicate: true,
        eventId: eventDocId,
        eventType,
        webhookEnvironment: matchedEnvironment,
      },
    };
  }

  try {
    const processing = await processBillingWebhookEvent({
      firestore,
      providerKey: billingProviderAsaas,
      event: eventPayload,
      enabledEvents: integrationConfig.webhookEvents,
      stripeClient: null,
      asaasRuntime: {
        environment: matchedEnvironment,
      },
    });

    try {
      await eventRef.set(
        {
          tenantId: processing.tenantId,
          processedAt: nowIsoFactory(),
          processingStatus: 'success',
          errorMessage: '',
        },
        { merge: true },
      );
    } catch (error) {
      logError('asaas webhook success persistence failed', {
        eventId: eventDocId,
        eventType,
        webhookEnvironment: matchedEnvironment,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return {
      status: 200,
      body: {
        received: true,
        ignored: processing.ignored,
        duplicate: false,
        eventId: eventDocId,
        eventType,
        tenantId: processing.tenantId,
        billingStatus: processing.billingStatus,
        provider: billingProviderAsaas,
        webhookEnvironment: matchedEnvironment,
      },
    };
  } catch (error) {
    try {
      await eventRef.set(
        {
          processedAt: nowIsoFactory(),
          processingStatus: 'error',
          errorMessage: error instanceof Error ? error.message : String(error),
        },
        { merge: true },
      );
    } catch (persistError) {
      logError('asaas webhook error persistence failed', {
        eventId: eventDocId,
        eventType,
        webhookEnvironment: matchedEnvironment,
        error:
          persistError instanceof Error
            ? persistError.message
            : String(persistError),
      });
    }

    return {
      status: 500,
      body: {
        error: 'webhook_processing_failed',
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

module.exports = {
  executeHandleAsaasWebhookAction,
};
