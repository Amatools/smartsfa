const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const admin = require('firebase-admin');
const crypto = require('node:crypto');
const {
  formatPlanAmountLabel,
  isValidHttpAbsoluteUrl,
  normalizeBillingPlanKey,
  normalizeBillingSelfServiceAction,
  parseBillingPlanKeyParts,
  readNonNegativeInteger,
  resolveStripePlanPrefixByWorkspaceType,
  sanitizeStripeMetadataValue,
} = require('./src/billing/shared_helpers');
const {
  resolveCheckoutApiProviderSelection,
  resolveTenantBillingProviderKey,
} = require('./src/billing/provider_resolution');
const {
  buildStripePlanMappingFromDocData,
  loadStripePlanMapping,
  resolveStripePlanMappingByPriceId,
  resolveStripeSeatAddonMappingForBasePlan,
} = require('./src/billing/stripe_plan_mappings');
const {
  buildStripeCatalogPlanMetadata,
  buildStripeRecommendedLookupKey,
} = require('./src/billing/stripe_catalog_helpers');
const {
  extractAsaasReferenceInfo,
  mapAsaasCycleToBillingCycle,
  mapBillingStatusToAccountState,
  normalizeAsaasDateToIso,
} = require('./src/billing/asaas_webhook_helpers');
const {
  resolveTenantIdFromAsaasReferences,
  resolveTenantIdFromStripeReferences,
} = require('./src/billing/webhook_tenant_resolution');
const {
  createAsaasWebhookFallbackEventId,
} = require('./src/billing/runtime_secrets');
const {
  ASAAS_DEFAULT_WEBHOOK_EVENTS,
  STRIPE_DEFAULT_WEBHOOK_EVENTS,
  loadBillingProviderRuntime,
  loadAsaasIntegrationRuntime,
  loadStripeIntegrationRuntime,
  readAsaasIntegrationConfig,
} = require('./src/billing/integration_runtime');
const {
  readCheckoutApiConfig,
  resolveAsaasCallbackUrls,
} = require('./src/billing/checkout_config');
const {
  assertPlatformAdminActor,
  assertTenantBillingActorPermission,
} = require('./src/billing/actor_permission_helpers');
const {
  applyTenantBillingActionToProvider: dispatchApplyTenantBillingActionToProvider,
  applyTenantBillingSelfServiceActionToProvider:
    dispatchApplyTenantBillingSelfServiceActionToProvider,
  processBillingWebhookEvent: dispatchProcessBillingWebhookEvent,
  reconcileTenantBillingState: dispatchReconcileTenantBillingState,
} = require('./src/billing/provider_dispatch');
const {
  buildAsaasCheckoutPayload,
  resolveAsaasPortalFallbackUrl,
} = require('./src/billing/asaas_checkout_helpers');
const {
  buildTenantPatchFromAsaasEvent,
} = require('./src/billing/asaas_tenant_patch_helpers');
const {
  applyAsaasWebhookEventToTenant: applyAsaasWebhookEventToTenantHelper,
} = require('./src/billing/asaas_webhook_application_helpers');
const {
  processAsaasWebhookEvent,
} = require('./src/billing/asaas_webhook_processor_helpers');
const {
  loadAsaasInternalPlanMapping,
  resolveAsaasPlanMapping,
  resolveAsaasSeatAddonMappingForBasePlan,
} = require('./src/billing/asaas_plan_mapping_helpers');
const {
  applyAsaasSeatAddonDeltaToActiveSubscription:
    applyAsaasSeatAddonDeltaToActiveSubscriptionHelper,
} = require('./src/billing/asaas_seat_addon_helpers');
const {
  listAsaasCheckoutPlansForTenant,
} = require('./src/billing/asaas_checkout_plan_listing_helpers');
const {
  createAsaasCheckoutSession: createAsaasCheckoutSessionHelper,
} = require('./src/billing/asaas_checkout_session_helpers');
const {
  createAsaasBillingQuote: createAsaasBillingQuoteHelper,
} = require('./src/billing/asaas_quote_helpers');
const {
  applyTenantBillingActionToAsaas,
  applyTenantBillingSelfServiceActionToAsaas,
  fetchAsaasApiJson,
} = require('./src/billing/asaas_actions_helpers');
const {
  reconcileTenantAsaasState: reconcileTenantAsaasStateHelper,
} = require('./src/billing/asaas_reconcile_helpers');
const {
  loadTenantMembershipByTenantAndUser,
} = require('./src/billing/tenant_membership_helpers');
const {
  writeTenantMembershipAuditEvent,
} = require('./src/billing/tenant_membership_audit_helpers');
const {
  proxyBillingRequestToFunction,
} = require('./src/billing/http_proxy_helpers');
const {
  processStripeWebhookEvent: processStripeWebhookEventHelper,
} = require('./src/billing/stripe_webhook_processor_helpers');
const {
  applyStripeWebhookEventToTenant: applyStripeWebhookEventToTenantHelper,
} = require('./src/billing/stripe_webhook_application_helpers');
const {
  reconcileTenantStripePeriodIfMissing,
} = require('./src/billing/stripe_period_reconcile_helpers');
const {
  reconcileTenantStripeState,
} = require('./src/billing/stripe_reconcile_helpers');
const {
  applyTenantBillingActionToStripe,
} = require('./src/billing/stripe_actions_helpers');
const {
  applyStripeSeatAddonDeltaToActiveSubscription:
    applyStripeSeatAddonDeltaToActiveSubscriptionHelper,
} = require('./src/billing/stripe_seat_addon_helpers');
const {
  enforceTenantSeatAllowanceForTenant:
    enforceTenantSeatAllowanceForTenantHelper,
} = require('./src/billing/seat_enforcement_runtime_helpers');
const {
  auditTenantOwnershipIntegrityDaily,
} = require('./src/billing/tenant_ownership_integrity_audit_helpers');
const {
  executeTenantBillingSelfServiceAction,
} = require('./src/billing/self_service_management_helpers');
const {
  executeCreateImpersonationSessionAction,
  executeConsumeImpersonationSessionAction,
} = require('./src/billing/impersonation_session_management_helpers');
const {
  executeReactivateTenantMembershipAction,
} = require('./src/billing/tenant_membership_reactivation_management_helpers');
const {
  executeManageTenantBillingStateAction,
} = require('./src/billing/tenant_billing_state_management_helpers');
const {
  executeUpdateBillingSeatAddonsAction,
} = require('./src/billing/seat_addon_management_helpers');
const {
  executeListBillingCheckoutPlansAction,
} = require('./src/billing/checkout_plan_listing_management_helpers');
const {
  executeCreateBillingCheckoutSessionAction,
} = require('./src/billing/checkout_session_management_helpers');
const {
  executeCreateBillingQuoteAction,
} = require('./src/billing/quote_management_helpers');
const {
  executeCreateBillingPortalSessionAction,
} = require('./src/billing/portal_session_management_helpers');
const {
  executeCreateStripePortalSessionAction,
} = require('./src/billing/stripe_portal_session_management_helpers');
const {
  executeHandleStripeWebhookAction,
} = require('./src/billing/stripe_webhook_management_helpers');
const {
  executeCreateStripeCheckoutSessionHttpAction,
  executeCreateStripePortalSessionHttpAction,
} = require('./src/billing/stripe_http_management_helpers');
const {
  executeListStripeCatalogHttpAction,
  executeCreateStripeCatalogPlanHttpAction,
  executeListStripeCheckoutPlansHttpAction,
} = require('./src/billing/stripe_catalog_http_management_helpers');
const {
  executeReconcileStripeTenantHttpAction,
  executeReconcileAsaasTenantHttpAction,
  executeReconcileAllStripeTenantsHttpAction,
} = require('./src/billing/tenant_reconcile_http_management_helpers');
const {
  executeCreateBillingCheckoutSessionHttpAction,
  executeCreateBillingQuoteHttpAction,
  executeCreateBillingPortalSessionHttpAction,
  executeListBillingCheckoutPlansHttpAction,
} = require('./src/billing/billing_http_management_helpers');
const {
  executeManageTenantBillingStateHttpAction,
  executeUpdateBillingSeatAddonsHttpAction,
} = require('./src/billing/tenant_billing_admin_http_management_helpers');
const {
  executeTenantBillingSelfServiceHttpAction,
} = require('./src/billing/tenant_billing_self_service_http_management_helpers');
const {
  executeCreateImpersonationSessionHttpAction,
  executeConsumeImpersonationSessionHttpAction,
  executeReactivateTenantMembershipHttpAction,
} = require('./src/billing/impersonation_http_management_helpers');
const {
  executeTestSankhyaAuthenticationHttpAction,
  executeSyncSankhyaCatalogModuleHttpAction,
  executeFetchSankhyaOperationTypesHttpAction,
} = require('./src/billing/sankhya_http_management_helpers');
const {
  executeHandleStripeWebhookHttpAction,
  executeHandleAsaasWebhookHttpAction,
} = require('./src/billing/webhook_http_management_helpers');
const {
  executeHandleAsaasWebhookAction,
} = require('./src/billing/asaas_webhook_management_helpers');
const {
  executeCreateStripeCheckoutSessionAction,
} = require('./src/billing/stripe_checkout_session_management_helpers');
const {
  executeListStripeCheckoutPlansAction,
} = require('./src/billing/stripe_checkout_plan_listing_management_helpers');
const {
  executeReconcileStripeTenantAction,
  executeReconcileAsaasTenantAction,
  executeReconcileAllStripeTenantsAction,
} = require('./src/billing/tenant_reconcile_management_helpers');
const {
  executeListStripeCatalogAction,
  executeCreateStripeCatalogPlanAction,
} = require('./src/billing/stripe_catalog_management_helpers');
const {
  executeExpireTenantGraceDailyAction,
  executeEnforceTenantSeatAllowanceHourlyAction,
  executeExpireBillingQuotesHourlyAction,
  executeExpireLegacyOpenBillingQuotesDailyAction,
} = require('./src/billing/tenant_billing_maintenance_helpers');
const {
  executeSyncSankhyaPriceTablesNightlyAction,
} = require('./src/billing/sankhya_price_tables_sync_management_helpers');
const {
  executeSyncSankhyaCatalogModuleAction,
} = require('./src/billing/sankhya_catalog_sync_management_helpers');
const {
  executeValidateEnterpriseOwnerAccess,
} = require('./src/billing/sankhya_access_validation_helpers');
const {
  executeFetchSankhyaOperationTypesAction,
} = require('./src/billing/sankhya_operation_types_management_helpers');
const {
  executeTestSankhyaAuthenticationAction,
} = require('./src/billing/sankhya_authentication_management_helpers');
const {
  buildSankhyaOperationTypesSql,
  mapSankhyaOperationTypeRow,
} = require('./src/billing/sankhya_operation_types_data_helpers');
const {
  executeSyncSankhyaProductsModuleAction,
} = require('./src/billing/sankhya_products_sync_management_helpers');
const {
  executeSyncSankhyaClientesModuleAction,
} = require('./src/billing/sankhya_clientes_sync_management_helpers');
const {
  buildClienteDocId,
  buildSankhyaClientesSql,
  mapSankhyaClienteRow,
  lookupCepAddress,
} = require('./src/billing/sankhya_clientes_data_helpers');
const {
  executeSyncSankhyaTaxRulesModuleAction,
} = require('./src/billing/sankhya_tax_rules_sync_management_helpers');
const {
  buildSankhyaTaxRulesSql,
  mapSankhyaTaxRuleRow,
  buildTaxFingerprintKey,
  computeFingerprintHash,
  buildAutoGroupName,
  buildAutoGroupDescription,
  normalizeDigits,
  formatNcmMasked,
  formatCestMasked,
  nullableString,
  sanitizeKeyToken,
  toIsoDateOrNull,
} = require('./src/billing/sankhya_tax_rules_data_helpers');
const {
  executeSyncSankhyaProductImagesModuleAction,
} = require('./src/billing/sankhya_product_images_sync_management_helpers');
const {
  buildSankhyaProductImageChunksSql,
  detectImageFormat,
  buildFirebaseDownloadUrl,
} = require('./src/billing/sankhya_product_images_data_helpers');
const {
  executeSyncSankhyaPriceTablesModuleAction,
} = require('./src/billing/sankhya_price_tables_module_sync_management_helpers');
const {
  normalizePriceTableCodes,
  buildTenantProductIndex,
  upsertPriceTableDocument,
  upsertDefaultPriceTableDocument,
  readPriceRowsFromPayload,
  buildPriceTableDocId,
  buildDefaultPriceTableDocId,
  buildDefaultProductBasePriceDocId,
  normalizeTextToken,
  buildProductBasePriceDocId,
} = require('./src/billing/sankhya_price_tables_data_helpers');
const {
  fetchSankhyaProductsFiscalData,
} = require('./src/billing/sankhya_products_fiscal_query_helpers');
const {
  mapSankhyaProductToFirestore,
  resolveInternalProductCode,
  nextTenantErpProductInternalSequence,
  buildProductDocId,
} = require('./src/billing/sankhya_products_model_helpers');
const {
  executeSankhyaDbExplorerQuery: executeSankhyaDbExplorerQueryAction,
  extractSankhyaXmlError,
  normalizeDbExplorerRows,
} = require('./src/billing/sankhya_dbexplorer_query_helpers');
const {
  authenticateInSankhya,
  readBearerToken,
  toCodeString,
  isZeroCode,
  toNumberOrNull,
  readInt,
  tryParseJson,
  readRowValueByAliases,
  normalizeOrigemMercadoriaCst,
  normalizeSankhyaNumericCodeList,
  createSankhyaDbExplorerQueryExecutor,
} = require('./src/billing/sankhya_runtime_helpers');
const {
  applyTaxGroupsToExistingProducts,
} = require('./src/billing/sankhya_tax_group_product_link_helpers');
const {
  createBillingProviderOrchestration,
} = require('./src/billing/billing_provider_orchestration_helpers');
const {
  verifyFirebaseAuthFromRequest: verifyFirebaseAuthFromRequestHelper,
  normalizeLaunchOrigin,
  resolveRequestIp,
  sha256Hex: sha256HexHelper,
  resolveUserDisplayLabel,
  assertImpersonationSessionConsumable,
  mapImpersonationConsumeError,
} = require('./src/billing/impersonation_auth_helpers');
const {
  parseDateToUnixMs,
  readMembershipOrderingMs,
  readTenantSeatAllowance,
  shouldEnforceTenantSeatAllowance,
} = require('./src/billing/seat_enforcement_helpers');
const {
  buildTenantPatchFromStripeSubscription,
  readStripeSubscriptionLineItems,
  readStripeSubscriptionPeriodFromInvoices,
  readStripeSubscriptionPriceId,
} = require('./src/billing/stripe_subscription_helpers');

const SANKHYA_PRODUCTION_URL = 'https://api.sankhya.com.br/authenticate';
const SANKHYA_SANDBOX_URL =
  'https://api.sandbox.sankhya.com.br/authenticate';
const SANKHYA_PRODUCTS_PATH = '/v1/produtos?page=0';
const SANKHYA_DBEXPLORER_ENDPOINT_PATHS = [
  '/gateway/v1/mge/service.sbr?serviceName=DbExplorerSP.executeQuery',
  '/mge/service.sbr?serviceName=DbExplorerSP.executeQuery',
  '/gateway/mge/service.sbr?serviceName=DbExplorerSP.executeQuery',
  '/v1/mge/service.sbr?serviceName=DbExplorerSP.executeQuery',
];
const TEMPORARY_IMPORT_LIMIT = 5;
const SANKHYA_IMAGE_CHUNK_BYTES = 1800;
const DEFAULT_PRODUCT_MEDIA_SCOPE_KEY = 'tenant_default';
const DEFAULT_STORAGE_BUCKET = 'smart-sfa.firebasestorage.app';
const IMPERSONATION_DEFAULT_DURATION_MINUTES = 15;
const IMPERSONATION_MIN_DURATION_MINUTES = 5;
const IMPERSONATION_MAX_DURATION_MINUTES = 30;
const STRIPE_SYNC_BATCH_LIMIT = 120;
const STRIPE_RUNTIME_SECRETS = [
  'STRIPE_SK_TEST',
  'STRIPE_SK_LIVE',
  'STRIPE_WHSEC_TEST',
  'STRIPE_WHSEC_LIVE',
  'STRIPE_ACTIVE_ENVIRONMENT',
];
const ASAAS_RUNTIME_SECRETS = [
  'ASAAS_WEBHOOK_TOKEN_SANDBOX',
  'ASAAS_WEBHOOK_TOKEN_PRODUCTION',
  'ASAAS_API_KEY_SANDBOX',
  'ASAAS_API_KEY_PRODUCTION',
];
const BILLING_RUNTIME_SECRETS = [
  ...STRIPE_RUNTIME_SECRETS,
  ...ASAAS_RUNTIME_SECRETS,
];
const CLOUD_FUNCTIONS_BASE_URL = 'https://us-central1-smart-sfa.cloudfunctions.net';
const buildCloudFunctionUrl = (functionName) =>
  `${CLOUD_FUNCTIONS_BASE_URL}/${functionName}`;
const STRIPE_CHECKOUT_FUNCTION_URL =
  buildCloudFunctionUrl('createStripeCheckoutSession');
const STRIPE_PORTAL_FUNCTION_URL =
  buildCloudFunctionUrl('createStripePortalSession');
const STRIPE_LIST_PLANS_FUNCTION_URL =
  buildCloudFunctionUrl('listStripeCheckoutPlans');
const BILLING_PROVIDER_STRIPE = 'stripe';
const BILLING_PROVIDER_ASAAS = 'asaas';
const BILLING_PROVIDER_DEFAULT = BILLING_PROVIDER_STRIPE;
const TENANT_SEAT_OVER_LIMIT_GRACE_DAYS = 3;
const TENANT_SEAT_ENFORCEMENT_ACTOR_UID = 'system_seat_enforcement';

const executeSankhyaDbExplorerQuery = createSankhyaDbExplorerQueryExecutor({
  executeSankhyaDbExplorerQueryAction,
  endpointPaths: SANKHYA_DBEXPLORER_ENDPOINT_PATHS,
  fetchImpl: fetch,
  extractSankhyaXmlError,
  normalizeDbExplorerRows,
});

const {
  processBillingWebhookEvent,
  reconcileTenantBillingState,
  applyTenantBillingActionToProvider,
  applyTenantBillingSelfServiceActionToProvider,
  applyStripeSeatAddonDeltaToActiveSubscription,
  applyAsaasSeatAddonDeltaToActiveSubscription,
} = createBillingProviderOrchestration({
  dispatchProcessBillingWebhookEvent,
  processStripeWebhookEventHelper,
  processAsaasWebhookEvent,
  applyStripeWebhookEventToTenantHelper,
  applyAsaasWebhookEventToTenantHelper,
  dispatchReconcileTenantBillingState,
  reconcileTenantStripeState,
  reconcileTenantAsaasStateHelper,
  dispatchApplyTenantBillingActionToProvider,
  applyTenantBillingActionToStripe,
  applyTenantBillingActionToAsaas,
  dispatchApplyTenantBillingSelfServiceActionToProvider,
  applyTenantBillingSelfServiceActionToAsaas,
  applyStripeSeatAddonDeltaToActiveSubscriptionHelper,
  applyAsaasSeatAddonDeltaToActiveSubscriptionHelper,
  constants: {
    STRIPE_DEFAULT_WEBHOOK_EVENTS,
    ASAAS_DEFAULT_WEBHOOK_EVENTS,
    BILLING_PROVIDER_STRIPE,
    normalizeBillingPlanKey,
  },
  resolveTenantIdFromStripeReferences,
  readStripeSubscriptionLineItems,
  resolveStripePlanMappingByPriceId,
  buildTenantPatchFromStripeSubscription,
  reconcileTenantStripePeriodIfMissing,
  buildTenantPatchFromAsaasEvent,
  resolveTenantIdFromAsaasReferences,
  enforceTenantSeatAllowanceForTenant,
  readStripeSubscriptionPriceId,
  readStripeSubscriptionPeriodFromInvoices,
  fetchAsaasApiJson,
  sanitizeStripeMetadataValue,
  readNonNegativeInteger,
  loadStripePlanMapping,
  resolveStripeSeatAddonMappingForBasePlan,
  loadAsaasInternalPlanMapping,
  resolveAsaasSeatAddonMappingForBasePlan,
});

if (!admin.apps.length) {
  admin.initializeApp();
}

exports.testSankhyaAuthentication = onRequest(
  { cors: true, region: 'us-central1', timeoutSeconds: 30 },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeTestSankhyaAuthenticationHttpAction({
      request,
      executeTestSankhyaAuthenticationAction,
      sankhyaProductionUrl: SANKHYA_PRODUCTION_URL,
      sankhyaSandboxUrl: SANKHYA_SANDBOX_URL,
      fetchImpl: fetch,
      createAbortSignalTimeout: (timeoutMs) => AbortSignal.timeout(timeoutMs),
      urlSearchParamsClass: URLSearchParams,
    });

    response.status(result.status).json(result.body);
  },
);

exports.syncSankhyaCatalogModule = onRequest(
  { cors: true, region: 'us-central1', timeoutSeconds: 300 },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeSyncSankhyaCatalogModuleHttpAction({
      request,
      firestore: admin.firestore(),
      executeSyncSankhyaCatalogModuleAction,
      validateEnterpriseOwnerAccess,
      authenticateInSankhya,
      readBearerToken,
      syncSankhyaProductsModule,
      syncSankhyaTaxRulesModule,
      syncSankhyaClientesModule,
      syncSankhyaProductImagesModule,
      syncSankhyaPriceTablesModule,
    });

    response.status(result.status).json(result.body);
  },
);

exports.createImpersonationSession = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 60,
    serviceAccount: 'smart-sfa@appspot.gserviceaccount.com',
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeCreateImpersonationSessionHttpAction({
      request,
      firestore: admin.firestore(),
      executeCreateImpersonationSessionAction,
      verifyFirebaseAuthFromRequest,
      resolveUserDisplayLabel,
      normalizeLaunchOrigin,
      sha256Hex,
      randomBytesHex: (size) => crypto.randomBytes(size).toString('hex'),
      timestampFromDate: (date) => admin.firestore.Timestamp.fromDate(date),
      createCustomToken: (uid, customClaims) =>
        admin.auth().createCustomToken(uid, customClaims),
      impersonationDefaultDurationMinutes:
        IMPERSONATION_DEFAULT_DURATION_MINUTES,
      impersonationMinDurationMinutes: IMPERSONATION_MIN_DURATION_MINUTES,
      impersonationMaxDurationMinutes: IMPERSONATION_MAX_DURATION_MINUTES,
    });

    response.status(result.status).json(result.body);
  },
);

exports.createStripeCheckoutSession = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 60,
    secrets: STRIPE_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeCreateStripeCheckoutSessionHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      normalizeBillingPlanKey,
      isValidHttpAbsoluteUrl,
      executeCreateStripeCheckoutSessionAction,
      assertTenantBillingActorPermission,
      readCheckoutApiConfig,
      loadStripeIntegrationRuntime,
      loadStripePlanMapping,
      resolveStripeSeatAddonMappingForBasePlan,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
    });

    response.status(result.status).json(result.body);
  },
);

exports.createStripePortalSession = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 45,
    secrets: STRIPE_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeCreateStripePortalSessionHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      isValidHttpAbsoluteUrl,
      executeCreateStripePortalSessionAction,
      assertTenantBillingActorPermission,
      readCheckoutApiConfig,
      loadStripeIntegrationRuntime,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
    });

    response.status(result.status).json(result.body);
  },
);

exports.handleStripeWebhook = onRequest(
  {
    cors: false,
    region: 'us-central1',
    timeoutSeconds: 120,
    secrets: STRIPE_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeHandleStripeWebhookHttpAction({
      request,
      firestore: admin.firestore(),
      executeHandleStripeWebhookAction,
      loadStripeIntegrationRuntime,
      processBillingWebhookEvent,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
      bufferFromJson: (value) => Buffer.from(JSON.stringify(value ?? {})),
    });

    response.status(result.status).json(result.body);
  },
);

exports.handleAsaasWebhook = onRequest(
  {
    cors: false,
    region: 'us-central1',
    timeoutSeconds: 120,
    secrets: ASAAS_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeHandleAsaasWebhookHttpAction({
      request,
      firestore: admin.firestore(),
      executeHandleAsaasWebhookAction,
      readAsaasIntegrationConfig,
      processBillingWebhookEvent,
      createAsaasWebhookFallbackEventId,
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
      sandboxWebhookToken: process.env.ASAAS_WEBHOOK_TOKEN_SANDBOX,
      productionWebhookToken: process.env.ASAAS_WEBHOOK_TOKEN_PRODUCTION,
      logError: console.error,
    });

    response.status(result.status).json(result.body);
  },
);

exports.reconcileStripeTenant = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 90,
    secrets: STRIPE_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeReconcileStripeTenantHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeReconcileStripeTenantAction,
      assertPlatformAdminActor,
      loadStripeIntegrationRuntime,
      reconcileTenantBillingState,
      timestampFromDate: (date) => admin.firestore.Timestamp.fromDate(date),
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
    });

    response.status(result.status).json(result.body);
  },
);

exports.reconcileAsaasTenant = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 90,
    secrets: ASAAS_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeReconcileAsaasTenantHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeReconcileAsaasTenantAction,
      assertPlatformAdminActor,
      loadBillingProviderRuntime,
      reconcileTenantBillingState,
      timestampFromDate: (date) => admin.firestore.Timestamp.fromDate(date),
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    });

    response.status(result.status).json(result.body);
  },
);

exports.reconcileAllStripeTenants = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 540,
    secrets: STRIPE_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeReconcileAllStripeTenantsHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeReconcileAllStripeTenantsAction,
      stripeSyncBatchLimit: STRIPE_SYNC_BATCH_LIMIT,
      assertPlatformAdminActor,
      loadStripeIntegrationRuntime,
      reconcileTenantBillingState,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
    });

    response.status(result.status).json(result.body);
  },
);

exports.manageTenantBillingState = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 90,
    secrets: BILLING_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeManageTenantBillingStateHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeManageTenantBillingStateAction,
      assertPlatformAdminActor,
      readCheckoutApiConfig,
      resolveTenantBillingProviderKey,
      loadBillingProviderRuntime,
      applyTenantBillingActionToProvider,
      enforceTenantSeatAllowanceForTenant,
      timestampFromDate: (date) => admin.firestore.Timestamp.fromDate(date),
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    });

    response.status(result.status).json(result.body);
  },
);

exports.expireTenantGraceDaily = onSchedule(
  { region: 'us-central1', timeoutSeconds: 540, schedule: '23 2 * * *' },
  async () => {
    return executeExpireTenantGraceDailyAction({
      firestore: admin.firestore(),
      nowDate: new Date(),
    });
  },
);

exports.enforceTenantSeatAllowanceHourly = onSchedule(
  { region: 'us-central1', timeoutSeconds: 540, schedule: '11 * * * *' },
  async () => {
    return executeEnforceTenantSeatAllowanceHourlyAction({
      firestore: admin.firestore(),
      nowDate: new Date(),
      enforceTenantSeatAllowanceForTenant,
      loggerInfo: console.info,
    });
  },
);

exports.expireBillingQuotesHourly = onSchedule(
  { region: 'us-central1', timeoutSeconds: 540, schedule: '37 * * * *' },
  async () => {
    return executeExpireBillingQuotesHourlyAction({
      firestore: admin.firestore(),
      nowDate: new Date(),
    });
  },
);

exports.expireLegacyOpenBillingQuotesDaily = onSchedule(
  { region: 'us-central1', timeoutSeconds: 540, schedule: '43 4 * * *' },
  async () => {
    return executeExpireLegacyOpenBillingQuotesDailyAction({
      firestore: admin.firestore(),
      nowDate: new Date(),
    });
  },
);

exports.listStripeCatalog = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 90,
    secrets: STRIPE_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST' && request.method !== 'GET') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeListStripeCatalogHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeListStripeCatalogAction,
      assertPlatformAdminActor,
      loadStripeIntegrationRuntime,
    });

    response.status(result.status).json(result.body);
  },
);

exports.createStripeCatalogPlan = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 90,
    secrets: STRIPE_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeCreateStripeCatalogPlanHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeCreateStripeCatalogPlanAction,
      assertPlatformAdminActor,
      loadStripeIntegrationRuntime,
      normalizeBillingPlanKey,
      buildStripeRecommendedLookupKey,
      buildStripeCatalogPlanMetadata,
      timestampFromDate: (date) => admin.firestore.Timestamp.fromDate(date),
    });

    response.status(result.status).json(result.body);
  },
);

exports.listStripeCheckoutPlans = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 45,
  },
  async (request, response) => {
    if (request.method !== 'POST' && request.method !== 'GET') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeListStripeCheckoutPlansHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeListStripeCheckoutPlansAction,
      assertTenantBillingActorPermission,
      readCheckoutApiConfig,
      resolveStripePlanPrefixByWorkspaceType,
      buildStripePlanMappingFromDocData,
      formatPlanAmountLabel,
      normalizeBillingPlanKey,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
    });

    response.status(result.status).json(result.body);
  },
);

exports.createBillingCheckoutSession = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 60,
    secrets: BILLING_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeCreateBillingCheckoutSessionHttpAction({
      request,
      response,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeCreateBillingCheckoutSessionAction,
      assertTenantBillingActorPermission,
      readCheckoutApiConfig,
      resolveCheckoutApiProviderSelection,
      proxyBillingRequestToFunction,
      stripeCheckoutFunctionUrl: STRIPE_CHECKOUT_FUNCTION_URL,
      createAsaasCheckoutSession,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    });

    if (result.handledByProxy) {
      return;
    }

    response.status(result.status).json(result.body);
  },
);

exports.createBillingQuote = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 45,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeCreateBillingQuoteHttpAction({
      request,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeCreateBillingQuoteAction,
      assertTenantBillingActorPermission,
      readCheckoutApiConfig,
      resolveCheckoutApiProviderSelection,
      createAsaasBillingQuote,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    });

    response.status(result.status).json(result.body);
  },
);

exports.createBillingPortalSession = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 45,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeCreateBillingPortalSessionHttpAction({
      request,
      response,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeCreateBillingPortalSessionAction,
      assertTenantBillingActorPermission,
      readCheckoutApiConfig,
      resolveCheckoutApiProviderSelection,
      proxyBillingRequestToFunction,
      stripePortalFunctionUrl: STRIPE_PORTAL_FUNCTION_URL,
      readAsaasIntegrationConfig,
      resolveAsaasPortalFallbackUrl,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    });

    if (result.handledByProxy) {
      return;
    }

    response.status(result.status).json(result.body);
  },
);

exports.updateBillingSeatAddons = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 60,
    secrets: BILLING_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeUpdateBillingSeatAddonsHttpAction({
      request,
      firestore: admin.firestore(),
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
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    });

    response.status(result.status).json(result.body);
  },
);

exports.listBillingCheckoutPlans = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 45,
  },
  async (request, response) => {
    if (request.method !== 'POST' && request.method !== 'GET') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeListBillingCheckoutPlansHttpAction({
      request,
      response,
      firestore: admin.firestore(),
      verifyFirebaseAuthFromRequest,
      executeListBillingCheckoutPlansAction,
      assertTenantBillingActorPermission,
      readCheckoutApiConfig,
      resolveCheckoutApiProviderSelection,
      proxyBillingRequestToFunction,
      stripeListPlansFunctionUrl: STRIPE_LIST_PLANS_FUNCTION_URL,
      listAsaasCheckoutPlansForTenant,
      billingProviderStripe: BILLING_PROVIDER_STRIPE,
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    });

    if (result.handledByProxy) {
      return;
    }

    response.status(result.status).json(result.body);
  },
);

exports.consumeImpersonationSession = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 60,
    serviceAccount: 'smart-sfa@appspot.gserviceaccount.com',
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeConsumeImpersonationSessionHttpAction({
      request,
      firestore: admin.firestore(),
      executeConsumeImpersonationSessionAction,
      resolveRequestIp,
      sha256Hex,
      assertImpersonationSessionConsumable,
      mapImpersonationConsumeError,
      timestampFromDate: (date) => admin.firestore.Timestamp.fromDate(date),
      createCustomToken: (uid, customClaims) =>
        admin.auth().createCustomToken(uid, customClaims),
      logError: console.error,
    });

    response.status(result.status).json(result.body);
  },
);

async function validateEnterpriseOwnerAccess({ firestore, request, tenantId }) {
  return executeValidateEnterpriseOwnerAccess({
    firestore,
    request,
    tenantId,
    verifyIdToken: (idToken) => admin.auth().verifyIdToken(idToken),
    loadTenantMembershipByTenantAndUser,
  });
}

exports.fetchSankhyaOperationTypes = onRequest(
  { cors: true, region: 'us-central1', timeoutSeconds: 30 },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeFetchSankhyaOperationTypesHttpAction({
      request,
      executeFetchSankhyaOperationTypesAction,
      authenticateInSankhya,
      readBearerToken,
      buildSankhyaOperationTypesSql,
      executeSankhyaDbExplorerQuery,
      mapSankhyaOperationTypeRow,
    });

    response.status(result.status).json(result.body);
  },
);

exports.syncSankhyaPriceTablesNightly = onSchedule(
  {
    region: 'us-central1',
    schedule: '0 3 * * *',
    timeZone: 'America/Sao_Paulo',
    timeoutSeconds: 540,
  },
  async () => {
    return executeSyncSankhyaPriceTablesNightlyAction({
      firestore: admin.firestore(),
      authenticateInSankhya,
      readBearerToken,
      syncSankhyaPriceTablesModule,
      loggerError: console.error,
      loggerLog: console.log,
    });
  },
);

async function updateTenantSyncState({ firestore, tenantId, patch }) {
  const ref = firestore.collection('tenant_sync_state').doc(tenantId);
  await ref.set(
    {
      tenantId,
      ...patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

async function buildTenantNcmGroupIndex({ firestore, tenantId }) {
  const snapshot = await firestore
    .collection('tax_rule_groups')
    .where('tenantId', '==', tenantId)
    .select('memberNcms')
    .get();

  const index = new Map();
  for (const doc of snapshot.docs) {
    const memberNcms = doc.data()?.memberNcms;
    if (!Array.isArray(memberNcms)) {
      continue;
    }
    for (const ncmDigits of memberNcms) {
      const digits = normalizeDigits(ncmDigits);
      if (digits) {
        index.set(digits, doc.id);
      }
    }
  }
  return index;
}

async function syncSankhyaProductsModule({
  firestore,
  tenantId,
  baseUrl,
  bearerToken,
  xToken,
}) {
  return executeSyncSankhyaProductsModuleAction({
    firestore,
    tenantId,
    baseUrl,
    bearerToken,
    xToken,
    fetchImpl: fetch,
    sankhyaProductsPath: SANKHYA_PRODUCTS_PATH,
    tryParseJson,
    toCodeString,
    isZeroCode,
    temporaryImportLimit: TEMPORARY_IMPORT_LIMIT,
    buildTenantNcmGroupIndex,
    fetchSankhyaProductsFiscalData: (input) =>
      fetchSankhyaProductsFiscalData({
        ...input,
        normalizeSankhyaNumericCodeList,
        executeSankhyaDbExplorerQuery,
        toCodeString,
        readRowValueByAliases,
        isZeroCode,
        normalizeOrigemMercadoriaCst,
        toNumberOrNull,
      }),
    resolveInternalProductCode: (input) =>
      resolveInternalProductCode({
        ...input,
        nextTenantErpProductInternalSequence: (seqInput) =>
          nextTenantErpProductInternalSequence({
            ...seqInput,
            readInt,
            admin,
          }),
      }),
    mapSankhyaProductToFirestore: (input) =>
      mapSankhyaProductToFirestore({
        ...input,
        normalizeOrigemMercadoriaCst,
        toNumberOrNull,
        normalizeDigits,
        buildProductDocId,
      }),
    updateTenantSyncState,
    readInt,
  });
}

async function syncSankhyaPriceTablesModule({
  firestore,
  tenantId,
  baseUrl,
  bearerToken,
  xToken,
}) {
  return executeSyncSankhyaPriceTablesModuleAction({
    firestore,
    tenantId,
    baseUrl,
    bearerToken,
    xToken,
    normalizePriceTableCodes,
    buildDefaultPriceTableDocId,
    upsertDefaultPriceTableDocument,
    buildTenantProductIndex,
    buildPriceTableDocId,
    upsertPriceTableDocument,
    fetchImpl: fetch,
    tryParseJson,
    readPriceRowsFromPayload,
    toCodeString,
    isZeroCode,
    toNumberOrNull,
    normalizeTextToken,
    buildProductBasePriceDocId,
    buildDefaultProductBasePriceDocId,
    updateTenantSyncState,
    loggerError: console.error,
  });
}

async function syncSankhyaTaxRulesModule({
  firestore,
  tenantId,
  baseUrl,
  bearerToken,
  xToken,
}) {
  return executeSyncSankhyaTaxRulesModuleAction({
    firestore,
    tenantId,
    baseUrl,
    bearerToken,
    xToken,
    buildSankhyaTaxRulesSql,
    executeSankhyaDbExplorerQuery,
    mapSankhyaTaxRuleRow,
    normalizeDigits,
    computeFingerprintHash,
    buildTaxFingerprintKey,
    sanitizeKeyToken,
    buildAutoGroupName,
    buildAutoGroupDescription,
    applyTaxGroupsToExistingProducts: (input) =>
      applyTaxGroupsToExistingProducts({
        ...input,
        normalizeDigits,
      }),
    updateTenantSyncState,
    loggerError: console.error,
  });
}

async function syncSankhyaClientesModule({
  firestore,
  tenantId,
  baseUrl,
  bearerToken,
  xToken,
  codigosFiltro,
}) {
  return executeSyncSankhyaClientesModuleAction({
    firestore,
    tenantId,
    baseUrl,
    bearerToken,
    xToken,
    codigosFiltro,
    buildSankhyaClientesSql,
    executeSankhyaDbExplorerQuery,
    buildClienteDocId,
    readRowValueByAliases,
    mapSankhyaClienteRow,
    lookupCepAddress: async (cep) =>
      lookupCepAddress(cep, {
        fetchImpl: fetch,
        loggerError: console.error,
      }),
    updateTenantSyncState,
    loggerError: console.error,
  });
}

async function syncSankhyaProductImagesModule({
  firestore,
  tenantId,
  baseUrl,
  bearerToken,
  xToken,
}) {
  return executeSyncSankhyaProductImagesModuleAction({
    firestore,
    tenantId,
    baseUrl,
    bearerToken,
    xToken,
    fetchImpl: fetch,
    sankhyaProductsPath: SANKHYA_PRODUCTS_PATH,
    tryParseJson,
    toCodeString,
    isZeroCode,
    temporaryImportLimit: TEMPORARY_IMPORT_LIMIT,
    buildSankhyaProductImageChunksSql: (productCodes) =>
      buildSankhyaProductImageChunksSql(productCodes, {
        chunkSize: SANKHYA_IMAGE_CHUNK_BYTES,
        normalizeCodeList: normalizeSankhyaNumericCodeList,
      }),
    executeSankhyaDbExplorerQuery,
    readRowValueByAliases,
    readInt,
    detectImageFormat,
    buildFirebaseDownloadUrl,
    buildProductDocId,
    defaultProductMediaScopeKey: DEFAULT_PRODUCT_MEDIA_SCOPE_KEY,
    defaultStorageBucket: DEFAULT_STORAGE_BUCKET,
    admin,
    crypto,
    updateTenantSyncState,
  });
}

async function verifyFirebaseAuthFromRequest(request) {
  return verifyFirebaseAuthFromRequestHelper({
    request,
    verifyIdToken: (idToken) => admin.auth().verifyIdToken(idToken),
  });
}

function sha256Hex(value) {
  return sha256HexHelper(value, { crypto });
}

exports.reactivateTenantMembership = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 60,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeReactivateTenantMembershipHttpAction({
      request,
      firestore: admin.firestore(),
      executeReactivateTenantMembershipAction,
      verifyFirebaseAuthFromRequest,
      loadTenantMembershipByTenantAndUser,
      writeTenantMembershipAuditEvent,
      readNonNegativeInteger,
      readTenantSeatAllowance,
    });

    response.status(result.status).json(result.body);
  },
);

exports.manageTenantBillingSelfService = onRequest(
  {
    cors: true,
    region: 'us-central1',
    timeoutSeconds: 60,
    secrets: BILLING_RUNTIME_SECRETS,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ error: 'method_not_allowed' });
      return;
    }

    const result = await executeTenantBillingSelfServiceHttpAction({
      request,
      firestore: admin.firestore(),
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
      timestampFromDate: (date) => admin.firestore.Timestamp.fromDate(date),
      billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    });

    response.status(result.status).json(result.body);
  },
);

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
    billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    normalizeBillingPlanKey,
    resolveAsaasCallbackUrls,
    loadAsaasIntegrationRuntime,
    resolveAsaasPlanMapping,
    buildAsaasCheckoutPayload,
    fetchAsaasApiJson,
    createAsaasBillingQuote,
  });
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
    billingProviderAsaas: BILLING_PROVIDER_ASAAS,
    normalizeBillingPlanKey,
    readNonNegativeInteger,
    loadAsaasInternalPlanMapping,
    resolveAsaasSeatAddonMappingForBasePlan,
  });
}

async function enforceTenantSeatAllowanceForTenant({
  firestore,
  tenantId,
  tenantDoc = null,
  nowDate = new Date(),
}) {
  return enforceTenantSeatAllowanceForTenantHelper({
    firestore,
    tenantId,
    tenantDoc,
    nowDate,
    shouldEnforceTenantSeatAllowance,
    readTenantSeatAllowance,
    readMembershipOrderingMs,
    parseDateToUnixMs,
    writeTenantMembershipAuditEvent,
    seatGraceDays: TENANT_SEAT_OVER_LIMIT_GRACE_DAYS,
    seatEnforcementActorUid: TENANT_SEAT_ENFORCEMENT_ACTOR_UID,
  });
}

exports.auditTenantOwnershipIntegrityDaily = onSchedule(
  { region: 'us-central1', timeoutSeconds: 540, schedule: '17 3 * * *' },
  async () => {
    const firestore = admin.firestore();
    const { processed, violations } = await auditTenantOwnershipIntegrityDaily({
      firestore,
    });

    console.log(
      JSON.stringify({
        action: 'auditTenantOwnershipIntegrityDaily',
        processed,
        violations,
      }),
    );
  },
);