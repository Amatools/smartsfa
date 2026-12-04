const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createSankhyaSyncAdapterActions,
} = require('../../src/billing/sankhya_sync_adapter_management_helpers');

function createDeps(overrides = {}) {
  const calls = {
    validate: [],
    products: [],
    priceTables: [],
    taxRules: [],
    clientes: [],
    productImages: [],
    applyTaxGroups: [],
    lookupCep: [],
    imageChunks: [],
  };

  const baseDeps = {
    admin: {
      auth: () => ({
        verifyIdToken: async (idToken) => `verified:${String(idToken)}`,
      }),
      firestore: {
        FieldValue: {
          serverTimestamp: () => 'SERVER_TS',
        },
      },
    },
    crypto: { name: 'crypto_stub' },
    executeValidateEnterpriseOwnerAccess: async (input) => {
      calls.validate.push(input);
      return { ok: true };
    },
    executeSyncSankhyaProductsModuleAction: async (input) => {
      calls.products.push(input);
      return { ok: true, source: 'products' };
    },
    executeSyncSankhyaPriceTablesModuleAction: async (input) => {
      calls.priceTables.push(input);
      return { ok: true, source: 'price_tables' };
    },
    executeSyncSankhyaTaxRulesModuleAction: async (input) => {
      calls.taxRules.push(input);
      return { ok: true, source: 'tax_rules' };
    },
    executeSyncSankhyaClientesModuleAction: async (input) => {
      calls.clientes.push(input);
      return { ok: true, source: 'clientes' };
    },
    executeSyncSankhyaProductImagesModuleAction: async (input) => {
      calls.productImages.push(input);
      return { ok: true, source: 'product_images' };
    },
    normalizeDigits: (value) => String(value ?? '').replace(/\D/g, ''),
    fetchImpl: async () => ({ ok: true }),
    sankhyaProductsPath: '/v1/produtos?page=0',
    tryParseJson: () => ({}),
    toCodeString: (value) => String(value ?? '').trim(),
    isZeroCode: () => false,
    temporaryImportLimit: 5,
    fetchSankhyaProductsFiscalData: async (input) => ({ ...input, from: 'fiscal' }),
    normalizeSankhyaNumericCodeList: (value) => value,
    executeSankhyaDbExplorerQuery: async () => [],
    readRowValueByAliases: () => '',
    normalizeOrigemMercadoriaCst: (value) => String(value ?? ''),
    toNumberOrNull: () => 0,
    resolveInternalProductCode: async (input) => ({ ...input, from: 'resolve_internal' }),
    nextTenantErpProductInternalSequence: async () => 1,
    readInt: () => 1,
    mapSankhyaProductToFirestore: (input) => ({ ...input, mapped: true }),
    buildProductDocId: (code) => `prod_${String(code ?? '').trim()}`,
    normalizePriceTableCodes: () => [],
    buildDefaultPriceTableDocId: () => 'default_table',
    upsertDefaultPriceTableDocument: async () => undefined,
    buildTenantProductIndex: async () => new Map(),
    buildPriceTableDocId: () => 'price_table',
    upsertPriceTableDocument: async () => undefined,
    readPriceRowsFromPayload: () => [],
    normalizeTextToken: (value) => String(value ?? '').trim().toLowerCase(),
    buildProductBasePriceDocId: () => 'base_price',
    buildDefaultProductBasePriceDocId: () => 'default_base_price',
    buildSankhyaTaxRulesSql: () => 'select 1',
    mapSankhyaTaxRuleRow: () => ({}),
    computeFingerprintHash: () => 'hash',
    buildTaxFingerprintKey: () => 'fingerprint_key',
    sanitizeKeyToken: (value) => String(value ?? '').trim(),
    buildAutoGroupName: () => 'auto_group',
    buildAutoGroupDescription: () => 'auto_group_description',
    applyTaxGroupsToExistingProducts: async (input) => {
      calls.applyTaxGroups.push(input);
      return { applied: true };
    },
    buildSankhyaClientesSql: () => 'select cliente',
    buildClienteDocId: (value) => `cliente_${String(value ?? '')}`,
    mapSankhyaClienteRow: () => ({}),
    lookupCepAddress: async (cep, options) => {
      calls.lookupCep.push({ cep, options });
      return { cep, city: 'Sao Paulo' };
    },
    buildSankhyaProductImageChunksSql: (productCodes, options) => {
      calls.imageChunks.push({ productCodes, options });
      return 'select image chunks';
    },
    sankhyaImageChunkBytes: 1800,
    detectImageFormat: () => 'image/jpeg',
    buildFirebaseDownloadUrl: () => 'https://storage.example/file.jpg',
    defaultProductMediaScopeKey: 'tenant_default',
    defaultStorageBucket: 'smart-sfa.firebasestorage.app',
    loggerError: () => undefined,
    ...overrides,
  };

  return {
    calls,
    actions: createSankhyaSyncAdapterActions(baseDeps),
    deps: baseDeps,
  };
}

test('validateEnterpriseOwnerAccess delegates and uses admin verifyIdToken', async () => {
  const { calls, actions } = createDeps({
    executeValidateEnterpriseOwnerAccess: async (input) => {
      calls.validate.push(input);
      return {
        allowed: true,
        decoded: await input.verifyIdToken('token_1'),
      };
    },
  });

  const result = await actions.validateEnterpriseOwnerAccess({
    firestore: { name: 'fs' },
    request: { headers: {} },
    tenantId: 'tenant_1',
  });

  assert.equal(result.allowed, true);
  assert.equal(result.decoded, 'verified:token_1');
  assert.equal(calls.validate.length, 1);
  assert.equal(calls.validate[0].tenantId, 'tenant_1');
});

test('syncSankhyaProductsModule delegates and internal callbacks work', async () => {
  const { calls, actions } = createDeps();

  const result = await actions.syncSankhyaProductsModule({
    firestore: { name: 'fs' },
    tenantId: 'tenant_1',
    baseUrl: 'https://sandbox.sankhya',
    bearerToken: 'bearer',
    xToken: 'x-token',
  });

  assert.equal(result.source, 'products');
  assert.equal(calls.products.length, 1);
  assert.equal(calls.products[0].sankhyaProductsPath, '/v1/produtos?page=0');

  const writes = [];
  const updateFirestore = {
    collection: () => ({
      doc: (id) => ({
        set: async (patch, options) => {
          writes.push({ id, patch, options });
        },
      }),
    }),
  };

  await calls.products[0].updateTenantSyncState({
    firestore: updateFirestore,
    tenantId: 'tenant_1',
    patch: { syncStatus: 'ok' },
  });

  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, 'tenant_1');
  assert.equal(writes[0].patch.updatedAt, 'SERVER_TS');

  const indexFirestore = {
    collection: () => ({
      where: () => ({
        select: () => ({
          get: async () => ({
            docs: [
              {
                id: 'group_1',
                data: () => ({ memberNcms: ['12.34', '5678'] }),
              },
            ],
          }),
        }),
      }),
    }),
  };

  const index = await calls.products[0].buildTenantNcmGroupIndex({
    firestore: indexFirestore,
    tenantId: 'tenant_1',
  });

  assert.equal(index.get('1234'), 'group_1');
  assert.equal(index.get('5678'), 'group_1');
});

test('syncSankhyaPriceTablesModule delegates with expected runtime deps', async () => {
  const { calls, actions } = createDeps();

  const result = await actions.syncSankhyaPriceTablesModule({
    firestore: { name: 'fs' },
    tenantId: 'tenant_2',
    baseUrl: 'https://sandbox.sankhya',
    bearerToken: 'bearer',
    xToken: 'x-token',
  });

  assert.equal(result.source, 'price_tables');
  assert.equal(calls.priceTables.length, 1);
  assert.equal(typeof calls.priceTables[0].updateTenantSyncState, 'function');
  assert.equal(calls.priceTables[0].toCodeString(' 100 '), '100');
});

test('syncSankhyaTaxRulesModule delegates and injects normalizeDigits callback', async () => {
  const { calls, actions } = createDeps();

  const result = await actions.syncSankhyaTaxRulesModule({
    firestore: { name: 'fs' },
    tenantId: 'tenant_3',
    baseUrl: 'https://sandbox.sankhya',
    bearerToken: 'bearer',
    xToken: 'x-token',
  });

  assert.equal(result.source, 'tax_rules');
  assert.equal(calls.taxRules.length, 1);

  await calls.taxRules[0].applyTaxGroupsToExistingProducts({ rows: [] });
  assert.equal(calls.applyTaxGroups.length, 1);
  assert.equal(typeof calls.applyTaxGroups[0].normalizeDigits, 'function');
  assert.equal(calls.applyTaxGroups[0].normalizeDigits('12.34'), '1234');
});

test('syncSankhyaClientesModule delegates and lookupCepAddress wrapper forwards deps', async () => {
  const { calls, actions, deps } = createDeps();

  const result = await actions.syncSankhyaClientesModule({
    firestore: { name: 'fs' },
    tenantId: 'tenant_4',
    baseUrl: 'https://sandbox.sankhya',
    bearerToken: 'bearer',
    xToken: 'x-token',
    codigosFiltro: ['1', '2'],
  });

  assert.equal(result.source, 'clientes');
  assert.equal(calls.clientes.length, 1);

  await calls.clientes[0].lookupCepAddress('01001000');
  assert.equal(calls.lookupCep.length, 1);
  assert.equal(calls.lookupCep[0].options.fetchImpl, deps.fetchImpl);
  assert.equal(calls.lookupCep[0].options.loggerError, deps.loggerError);
});

test('syncSankhyaProductImagesModule delegates and image chunk builder wraps config', async () => {
  const { calls, actions } = createDeps();

  const result = await actions.syncSankhyaProductImagesModule({
    firestore: { name: 'fs' },
    tenantId: 'tenant_5',
    baseUrl: 'https://sandbox.sankhya',
    bearerToken: 'bearer',
    xToken: 'x-token',
  });

  assert.equal(result.source, 'product_images');
  assert.equal(calls.productImages.length, 1);

  calls.productImages[0].buildSankhyaProductImageChunksSql(['P1', 'P2']);
  assert.equal(calls.imageChunks.length, 1);
  assert.equal(calls.imageChunks[0].options.chunkSize, 1800);
  assert.equal(typeof calls.imageChunks[0].options.normalizeCodeList, 'function');
});
