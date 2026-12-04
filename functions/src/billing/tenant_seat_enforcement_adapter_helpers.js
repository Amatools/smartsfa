function createTenantSeatEnforcementAdapter({
  enforceTenantSeatAllowanceForTenantHelper,
  shouldEnforceTenantSeatAllowance,
  readTenantSeatAllowance,
  readMembershipOrderingMs,
  parseDateToUnixMs,
  writeTenantMembershipAuditEvent,
  seatGraceDays,
  seatEnforcementActorUid,
}) {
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
      seatGraceDays,
      seatEnforcementActorUid,
    });
  }

  return {
    enforceTenantSeatAllowanceForTenant,
  };
}

module.exports = {
  createTenantSeatEnforcementAdapter,
};
