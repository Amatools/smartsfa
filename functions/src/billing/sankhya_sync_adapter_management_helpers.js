function createSankhyaSyncAdapterActions({
  admin,
  crypto,
  executeValidateEnterpriseOwnerAccess,
  executeSyncSankhyaProductsModuleAction,
  executeSyncSankhyaPriceTablesModuleAction,
  executeSyncSankhyaTaxRulesModuleAction,
  executeSyncSankhyaClientesModuleAction,
  executeSyncSankhyaProductImagesModuleAction,
  normalizeDigits,
  fetchImpl,
  sankhyaProductsPath,
  tryParseJson,
  toCodeString,
  isZeroCode,
  temporaryImportLimit,
  fetchSankhyaProductsFiscalData,
  normalizeSankhyaNumericCodeList,
  executeSankhyaDbExplorerQuery,
  readRowValueByAliases,
  normalizeOrigemMercadoriaCst,
  toNumberOrNull,
  resolveInternalProductCode,
  nextTenantErpProductInternalSequence,
  readInt,
  mapSankhyaProductToFirestore,
  buildProductDocId,
  normalizePriceTableCodes,
  buildDefaultPriceTableDocId,
  upsertDefaultPriceTableDocument,
  buildTenantProductIndex,
  buildPriceTableDocId,
  upsertPriceTableDocument,
  readPriceRowsFromPayload,
  normalizeTextToken,
  buildProductBasePriceDocId,
  buildDefaultProductBasePriceDocId,
  buildSankhyaTaxRulesSql,
  mapSankhyaTaxRuleRow,
  computeFingerprintHash,
  buildTaxFingerprintKey,
  sanitizeKeyToken,
  buildAutoGroupName,
  buildAutoGroupDescription,
  applyTaxGroupsToExistingProducts,
  buildSankhyaClientesSql,
  buildClienteDocId,
  mapSankhyaClienteRow,
  lookupCepAddress,
  buildSankhyaProductImageChunksSql,
  sankhyaImageChunkBytes,
  detectImageFormat,
  buildFirebaseDownloadUrl,
  defaultProductMediaScopeKey,
  defaultStorageBucket,
  loggerError = console.error,
}) {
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

  async function validateEnterpriseOwnerAccess({ firestore, request, tenantId }) {
    return executeValidateEnterpriseOwnerAccess({
      firestore,
      request,
      tenantId,
      verifyIdToken: (idToken) => admin.auth().verifyIdToken(idToken),
    });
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
      fetchImpl,
      sankhyaProductsPath,
      tryParseJson,
      toCodeString,
      isZeroCode,
      temporaryImportLimit,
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
      fetchImpl,
      tryParseJson,
      readPriceRowsFromPayload,
      toCodeString,
      isZeroCode,
      toNumberOrNull,
      normalizeTextToken,
      buildProductBasePriceDocId,
      buildDefaultProductBasePriceDocId,
      updateTenantSyncState,
      loggerError,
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
      loggerError,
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
          fetchImpl,
          loggerError,
        }),
      updateTenantSyncState,
      loggerError,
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
      fetchImpl,
      sankhyaProductsPath,
      tryParseJson,
      toCodeString,
      isZeroCode,
      temporaryImportLimit,
      buildSankhyaProductImageChunksSql: (productCodes) =>
        buildSankhyaProductImageChunksSql(productCodes, {
          chunkSize: sankhyaImageChunkBytes,
          normalizeCodeList: normalizeSankhyaNumericCodeList,
        }),
      executeSankhyaDbExplorerQuery,
      readRowValueByAliases,
      readInt,
      detectImageFormat,
      buildFirebaseDownloadUrl,
      buildProductDocId,
      defaultProductMediaScopeKey,
      defaultStorageBucket,
      admin,
      crypto,
      updateTenantSyncState,
    });
  }

  return {
    validateEnterpriseOwnerAccess,
    syncSankhyaProductsModule,
    syncSankhyaPriceTablesModule,
    syncSankhyaTaxRulesModule,
    syncSankhyaClientesModule,
    syncSankhyaProductImagesModule,
  };
}

module.exports = {
  createSankhyaSyncAdapterActions,
};
