async function executeHandleStripeWebhookAction({
  firestore,
  request,
  loadStripeIntegrationRuntime,
  processBillingWebhookEvent,
  billingProviderStripe,
  bufferFromJson,
}) {
  const integrationReady = await loadStripeIntegrationRuntime({
    firestore,
    requireWebhookSecret: true,
  });
  if (!integrationReady.ok) {
    return {
      status: integrationReady.status,
      body: {
        error: integrationReady.error,
        message: integrationReady.message,
      },
    };
  }

  const signatureHeader = String(request.headers?.['stripe-signature'] ?? '').trim();
  if (!signatureHeader) {
    return {
      status: 400,
      body: {
        error: 'missing_signature',
        message: 'Header stripe-signature ausente.',
      },
    };
  }

  let event;
  try {
    const rawBody = request.rawBody ?? bufferFromJson(request.body ?? {});
    event = integrationReady.stripeClient.webhooks.constructEvent(
      rawBody,
      signatureHeader,
      integrationReady.webhookSecret,
    );
  } catch (error) {
    return {
      status: 400,
      body: {
        error: 'invalid_webhook_signature',
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }

  try {
    const processing = await processBillingWebhookEvent({
      firestore,
      providerKey: billingProviderStripe,
      event,
      enabledEvents: integrationReady.enabledEvents,
      stripeClient: integrationReady.stripeClient,
    });

    return {
      status: 200,
      body: {
        received: true,
        ignored: processing.ignored,
        duplicate: processing.duplicate,
        tenantId: processing.tenantId,
      },
    };
  } catch (error) {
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
  executeHandleStripeWebhookAction,
};
