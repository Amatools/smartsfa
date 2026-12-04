async function executeHandleStripeWebhookHttpAction({
  request,
  firestore,
  executeHandleStripeWebhookAction,
  loadStripeIntegrationRuntime,
  processBillingWebhookEvent,
  billingProviderStripe,
  bufferFromJson,
}) {
  return executeHandleStripeWebhookAction({
    firestore,
    request,
    loadStripeIntegrationRuntime,
    processBillingWebhookEvent,
    billingProviderStripe,
    bufferFromJson,
  });
}

async function executeHandleAsaasWebhookHttpAction({
  request,
  firestore,
  executeHandleAsaasWebhookAction,
  readAsaasIntegrationConfig,
  processBillingWebhookEvent,
  createAsaasWebhookFallbackEventId,
  billingProviderAsaas,
  sandboxWebhookToken,
  productionWebhookToken,
  logError,
}) {
  return executeHandleAsaasWebhookAction({
    firestore,
    request,
    readAsaasIntegrationConfig,
    processBillingWebhookEvent,
    createAsaasWebhookFallbackEventId,
    billingProviderAsaas,
    sandboxWebhookToken,
    productionWebhookToken,
    logError,
  });
}

module.exports = {
  executeHandleStripeWebhookHttpAction,
  executeHandleAsaasWebhookHttpAction,
};
