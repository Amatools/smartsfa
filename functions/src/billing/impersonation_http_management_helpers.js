async function executeCreateImpersonationSessionHttpAction({
  request,
  firestore,
  executeCreateImpersonationSessionAction,
  verifyFirebaseAuthFromRequest,
  resolveUserDisplayLabel,
  normalizeLaunchOrigin,
  sha256Hex,
  randomBytesHex,
  timestampFromDate,
  createCustomToken,
  impersonationDefaultDurationMinutes,
  impersonationMinDurationMinutes,
  impersonationMaxDurationMinutes,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};

  return executeCreateImpersonationSessionAction({
    firestore,
    request,
    payload,
    verifyFirebaseAuthFromRequest,
    resolveUserDisplayLabel,
    normalizeLaunchOrigin,
    sha256Hex,
    randomBytesHex,
    timestampFromDate,
    createCustomToken,
    impersonationDefaultDurationMinutes,
    impersonationMinDurationMinutes,
    impersonationMaxDurationMinutes,
  });
}

async function executeConsumeImpersonationSessionHttpAction({
  request,
  firestore,
  executeConsumeImpersonationSessionAction,
  resolveRequestIp,
  sha256Hex,
  assertImpersonationSessionConsumable,
  mapImpersonationConsumeError,
  timestampFromDate,
  createCustomToken,
  logError,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};

  return executeConsumeImpersonationSessionAction({
    firestore,
    request,
    payload,
    resolveRequestIp,
    sha256Hex,
    assertImpersonationSessionConsumable,
    mapImpersonationConsumeError,
    timestampFromDate,
    createCustomToken,
    logError,
  });
}

async function executeReactivateTenantMembershipHttpAction({
  request,
  firestore,
  executeReactivateTenantMembershipAction,
  verifyFirebaseAuthFromRequest,
  loadTenantMembershipByTenantAndUser,
  writeTenantMembershipAuditEvent,
  readNonNegativeInteger,
  readTenantSeatAllowance,
}) {
  const payload =
    request.body && typeof request.body === 'object' ? request.body : {};

  return executeReactivateTenantMembershipAction({
    firestore,
    request,
    payload,
    verifyFirebaseAuthFromRequest,
    loadTenantMembershipByTenantAndUser,
    writeTenantMembershipAuditEvent,
    readNonNegativeInteger,
    readTenantSeatAllowance,
  });
}

module.exports = {
  executeCreateImpersonationSessionHttpAction,
  executeConsumeImpersonationSessionHttpAction,
  executeReactivateTenantMembershipHttpAction,
};
