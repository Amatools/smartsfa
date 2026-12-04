async function executeTestSankhyaAuthenticationHttpAction({
  request,
  executeTestSankhyaAuthenticationAction,
  sankhyaProductionUrl,
  sankhyaSandboxUrl,
  fetchImpl,
  createAbortSignalTimeout,
  urlSearchParamsClass,
}) {
  return executeTestSankhyaAuthenticationAction({
    requestBody: request.body,
    sankhyaProductionUrl,
    sankhyaSandboxUrl,
    fetchImpl,
    createAbortSignalTimeout,
    urlSearchParamsClass,
  });
}

async function executeSyncSankhyaCatalogModuleHttpAction({
  request,
  firestore,
  executeSyncSankhyaCatalogModuleAction,
  validateEnterpriseOwnerAccess,
  authenticateInSankhya,
  readBearerToken,
  syncSankhyaProductsModule,
  syncSankhyaTaxRulesModule,
  syncSankhyaClientesModule,
  syncSankhyaProductImagesModule,
  syncSankhyaPriceTablesModule,
}) {
  return executeSyncSankhyaCatalogModuleAction({
    firestore,
    request,
    requestBody: request.body,
    validateEnterpriseOwnerAccess,
    authenticateInSankhya,
    readBearerToken,
    syncSankhyaProductsModule,
    syncSankhyaTaxRulesModule,
    syncSankhyaClientesModule,
    syncSankhyaProductImagesModule,
    syncSankhyaPriceTablesModule,
  });
}

async function executeFetchSankhyaOperationTypesHttpAction({
  request,
  executeFetchSankhyaOperationTypesAction,
  authenticateInSankhya,
  readBearerToken,
  buildSankhyaOperationTypesSql,
  executeSankhyaDbExplorerQuery,
  mapSankhyaOperationTypeRow,
}) {
  return executeFetchSankhyaOperationTypesAction({
    requestBody: request.body,
    authenticateInSankhya,
    readBearerToken,
    buildSankhyaOperationTypesSql,
    executeSankhyaDbExplorerQuery,
    mapSankhyaOperationTypeRow,
  });
}

module.exports = {
  executeTestSankhyaAuthenticationHttpAction,
  executeSyncSankhyaCatalogModuleHttpAction,
  executeFetchSankhyaOperationTypesHttpAction,
};
