function createScheduledManagementAdapters({
  admin,
  executeExpireTenantGraceDailyAction,
  executeEnforceTenantSeatAllowanceHourlyAction,
  executeExpireBillingQuotesHourlyAction,
  executeExpireLegacyOpenBillingQuotesDailyAction,
  executeSyncSankhyaPriceTablesNightlyAction,
  executeAuditTenantOwnershipIntegrityDailyAction,
  enforceTenantSeatAllowanceForTenant,
  authenticateInSankhya,
  readBearerToken,
  syncSankhyaPriceTablesModule,
  loggerInfo,
  loggerError,
  loggerLog,
}) {
  async function expireTenantGraceDaily() {
    return executeExpireTenantGraceDailyAction({
      firestore: admin.firestore(),
      nowDate: new Date(),
    });
  }

  async function enforceTenantSeatAllowanceHourly() {
    return executeEnforceTenantSeatAllowanceHourlyAction({
      firestore: admin.firestore(),
      nowDate: new Date(),
      enforceTenantSeatAllowanceForTenant,
      loggerInfo,
    });
  }

  async function expireBillingQuotesHourly() {
    return executeExpireBillingQuotesHourlyAction({
      firestore: admin.firestore(),
      nowDate: new Date(),
    });
  }

  async function expireLegacyOpenBillingQuotesDaily() {
    return executeExpireLegacyOpenBillingQuotesDailyAction({
      firestore: admin.firestore(),
      nowDate: new Date(),
    });
  }

  async function syncSankhyaPriceTablesNightly() {
    return executeSyncSankhyaPriceTablesNightlyAction({
      firestore: admin.firestore(),
      authenticateInSankhya,
      readBearerToken,
      syncSankhyaPriceTablesModule,
      loggerError,
      loggerLog,
    });
  }

  async function auditTenantOwnershipIntegrityDaily() {
    const firestore = admin.firestore();
    const { processed, violations } =
      await executeAuditTenantOwnershipIntegrityDailyAction({
        firestore,
      });

    loggerLog(
      JSON.stringify({
        action: 'auditTenantOwnershipIntegrityDaily',
        processed,
        violations,
      }),
    );
  }

  return {
    expireTenantGraceDaily,
    enforceTenantSeatAllowanceHourly,
    expireBillingQuotesHourly,
    expireLegacyOpenBillingQuotesDaily,
    syncSankhyaPriceTablesNightly,
    auditTenantOwnershipIntegrityDaily,
  };
}

module.exports = {
  createScheduledManagementAdapters,
};
