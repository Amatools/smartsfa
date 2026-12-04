async function executeCreateImpersonationSessionAction({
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
  nowDate = new Date(),
  logError = console.error,
}) {
  const normalizedPayload =
    payload && typeof payload === 'object' ? payload : {};

  const targetUid = String(normalizedPayload.targetUid ?? '').trim();
  const targetTenantId = String(normalizedPayload.targetTenantId ?? '').trim();
  const targetMembershipId = String(normalizedPayload.targetMembershipId ?? '').trim();
  const reason = String(normalizedPayload.reason ?? '').trim();
  const launchOrigin = String(normalizedPayload.launchOrigin ?? '').trim();

  const durationInput = Number(
    normalizedPayload.durationMinutes ?? impersonationDefaultDurationMinutes,
  );
  const durationMinutes = Number.isFinite(durationInput)
    ? Math.max(
        impersonationMinDurationMinutes,
        Math.min(impersonationMaxDurationMinutes, Math.floor(durationInput)),
      )
    : impersonationDefaultDurationMinutes;

  if (!targetUid || !targetTenantId || !targetMembershipId) {
    return {
      status: 400,
      body: {
        error: 'missing_target',
        message: 'targetUid, targetTenantId e targetMembershipId sao obrigatorios.',
      },
    };
  }

  if (reason.length < 8) {
    return {
      status: 400,
      body: {
        error: 'missing_reason',
        message: 'Informe motivo com ao menos 8 caracteres.',
      },
    };
  }

  const authContext = await verifyFirebaseAuthFromRequest(request);
  if (!authContext.ok) {
    return {
      status: authContext.status,
      body: {
        error: authContext.error,
        message: authContext.message,
      },
    };
  }

  const actorUid = String(authContext.uid ?? '').trim();
  const actorUserDoc = await firestore.collection('usuarios').doc(actorUid).get();
  const actorUserData = actorUserDoc.data() || {};
  const actorPlatformRole = String(actorUserData.platformRole ?? '')
    .trim()
    .toLowerCase();
  const actorActiveGlobal = actorUserData.ativoGlobal !== false;
  const actorConsoleEnabled = actorUserData.maintainerConsoleEnabled !== false;

  if (actorPlatformRole !== 'platform_admin' || !actorActiveGlobal || !actorConsoleEnabled) {
    return {
      status: 403,
      body: {
        error: 'forbidden',
        message: 'Apenas platform_admin com console habilitado pode iniciar acesso assistido.',
      },
    };
  }

  if (actorUid === targetUid) {
    return {
      status: 400,
      body: {
        error: 'self_impersonation_not_allowed',
        message: 'Nao e permitido criar acesso assistido para a propria conta.',
      },
    };
  }

  const targetUserDoc = await firestore.collection('usuarios').doc(targetUid).get();
  if (!targetUserDoc.exists) {
    return {
      status: 404,
      body: {
        error: 'target_not_found',
        message: 'Usuario alvo nao encontrado.',
      },
    };
  }

  const targetUserData = targetUserDoc.data() || {};
  const targetActiveGlobal = targetUserData.ativoGlobal !== false;
  if (!targetActiveGlobal) {
    return {
      status: 400,
      body: {
        error: 'target_inactive',
        message: 'Nao e permitido acesso assistido para conta alvo inativa.',
      },
    };
  }

  const targetMembershipDoc = await firestore
    .collection('tenant_memberships')
    .doc(targetMembershipId)
    .get();

  if (!targetMembershipDoc.exists) {
    return {
      status: 404,
      body: {
        error: 'membership_not_found',
        message: 'Membership alvo nao encontrado.',
      },
    };
  }

  const targetMembershipData = targetMembershipDoc.data() || {};
  const membershipUid = String(targetMembershipData.uid ?? '').trim();
  const membershipTenantId = String(targetMembershipData.tenantId ?? '').trim();
  const membershipActive = targetMembershipData.ativo === true;
  const membershipState = String(targetMembershipData.state ?? 'active')
    .trim()
    .toLowerCase();

  if (
    membershipUid !== targetUid ||
    membershipTenantId !== targetTenantId ||
    !membershipActive ||
    membershipState !== 'active'
  ) {
    return {
      status: 400,
      body: {
        error: 'invalid_membership_target',
        message: 'Membership alvo invalido para o usuario/tenant informado.',
      },
    };
  }

  const sessionRef = firestore.collection('platform_impersonation_sessions').doc();
  const sessionId = sessionRef.id;
  const sessionKey = randomBytesHex(24);
  const sessionKeyHash = sha256Hex(sessionKey);
  const expiresAtDate = new Date(
    nowDate.getTime() + durationMinutes * 60 * 1000,
  );

  const actorEmail = String(actorUserData.email ?? authContext.email ?? '').trim();
  const actorLabel = resolveUserDisplayLabel(actorUserData, actorEmail, actorUid);
  const targetEmail = String(targetUserData.email ?? '').trim();
  const targetLabel = resolveUserDisplayLabel(targetUserData, targetEmail, targetUid);

  await sessionRef.set({
    sessionId,
    status: 'issued',
    actorUid,
    actorEmail,
    actorLabel,
    targetUid,
    targetTenantId,
    targetMembershipId,
    targetEmail,
    targetDisplayName: targetLabel,
    reason,
    durationMinutes,
    sessionKeyHash,
    createdAt: timestampFromDate(nowDate),
    expiresAt: timestampFromDate(expiresAtDate),
    consumedAt: null,
    consumedByIp: '',
    consumedUserAgent: '',
    revokedAt: null,
    revokedByUid: '',
    revokedReason: '',
  });

  await firestore.collection('platform_admin_audit').add({
    action: 'impersonation_session_started',
    actorUid,
    actorEmail,
    actorLabel,
    targetUid,
    targetEmail,
    targetDisplayName: targetLabel,
    details: {
      targetTenantId,
      targetMembershipId,
      reason,
      durationMinutes,
      sessionId,
    },
    createdAt: timestampFromDate(nowDate),
  });

  const normalizedOrigin = normalizeLaunchOrigin(launchOrigin, request);
  const launchQuery =
    `impersonationSession=${encodeURIComponent(sessionId)}` +
    `&impersonationKey=${encodeURIComponent(sessionKey)}` +
    `&impersonationTenantId=${encodeURIComponent(targetTenantId)}` +
    `&impersonationMembershipId=${encodeURIComponent(targetMembershipId)}` +
    `&mode=web`;
  const launchUrl = normalizedOrigin
    ? `${normalizedOrigin}/?${launchQuery}`
    : `/?${launchQuery}`;

  let adminRestoreCustomToken = '';
  try {
    adminRestoreCustomToken = await createCustomToken(actorUid, {
      maintainerRestore: true,
      impersonationSessionId: sessionId,
    });
  } catch (error) {
    logError('createImpersonationSession admin restore token failed', error);
  }

  return {
    status: 200,
    body: {
      success: true,
      sessionId,
      sessionKey,
      adminRestoreCustomToken,
      launchUrl,
      targetUid,
      targetTenantId,
      targetMembershipId,
      expiresAt: expiresAtDate.toISOString(),
    },
  };
}

async function executeConsumeImpersonationSessionAction({
  firestore,
  request,
  payload,
  resolveRequestIp,
  sha256Hex,
  assertImpersonationSessionConsumable,
  mapImpersonationConsumeError,
  timestampFromDate,
  createCustomToken,
  nowDate = new Date(),
  consumedAtDateFactory = () => new Date(),
  logError = console.error,
}) {
  const normalizedPayload =
    payload && typeof payload === 'object' ? payload : {};

  const sessionId = String(normalizedPayload.sessionId ?? '').trim();
  const sessionKey = String(normalizedPayload.sessionKey ?? '').trim();
  if (!sessionId || !sessionKey) {
    return {
      status: 400,
      body: {
        error: 'missing_session_data',
        message: 'sessionId e sessionKey sao obrigatorios.',
      },
    };
  }

  const sessionRef = firestore.collection('platform_impersonation_sessions').doc(sessionId);
  const requestIp = resolveRequestIp(request);
  const userAgent = String(request.headers?.['user-agent'] ?? '')
    .trim()
    .slice(0, 300);
  const sessionKeyHash = sha256Hex(sessionKey);

  let sessionData = null;
  try {
    await firestore.runTransaction(async (tx) => {
      const sessionDoc = await tx.get(sessionRef);
      if (!sessionDoc.exists) {
        throw new Error('session_not_found');
      }

      const data = sessionDoc.data() || {};
      assertImpersonationSessionConsumable({
        data,
        sessionKeyHash,
        nowDate,
      });
      sessionData = data;
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : String(error);
    const responseMap = mapImpersonationConsumeError(code);
    return {
      status: responseMap.status,
      body: {
        error: responseMap.error,
        message: responseMap.message,
      },
    };
  }

  const actorUid = String(sessionData?.actorUid ?? '').trim();
  const actorEmail = String(sessionData?.actorEmail ?? '').trim();
  const actorLabel = String(sessionData?.actorLabel ?? '').trim();
  const targetUid = String(sessionData?.targetUid ?? '').trim();
  const targetTenantId = String(sessionData?.targetTenantId ?? '').trim();
  const targetMembershipId = String(sessionData?.targetMembershipId ?? '').trim();
  const targetEmail = String(sessionData?.targetEmail ?? '').trim();
  const targetDisplayName = String(sessionData?.targetDisplayName ?? '').trim();
  const reason = String(sessionData?.reason ?? '').trim();
  const expiresAtTimestamp = sessionData?.expiresAt;
  const expiresAtDate =
    expiresAtTimestamp && typeof expiresAtTimestamp.toDate === 'function'
      ? expiresAtTimestamp.toDate()
      : null;

  if (!targetUid) {
    return {
      status: 400,
      body: {
        error: 'invalid_target_uid',
        message: 'Sessao de impersonation sem usuario alvo valido.',
      },
    };
  }

  const targetUserDoc = await firestore.collection('usuarios').doc(targetUid).get();
  if (!targetUserDoc.exists) {
    return {
      status: 404,
      body: {
        error: 'target_not_found',
        message: 'Usuario alvo nao encontrado para consumo da sessao.',
      },
    };
  }

  const targetUserData = targetUserDoc.data() || {};
  if (targetUserData.ativoGlobal === false) {
    return {
      status: 400,
      body: {
        error: 'target_inactive',
        message: 'Conta alvo inativa para acesso assistido.',
      },
    };
  }

  let customToken = '';
  try {
    customToken = await createCustomToken(targetUid, {
      impersonation: true,
      impersonatedByUid: actorUid,
      impersonationSessionId: sessionId,
      impersonationTenantId: targetTenantId,
      impersonationMembershipId: targetMembershipId,
    });
  } catch (error) {
    logError('consumeImpersonationSession createCustomToken failed', error);
    return {
      status: 500,
      body: {
        error: 'custom_token_generation_failed',
        message:
          'Falha interna ao preparar autenticacao da sessao assistida. Tente novamente.',
      },
    };
  }

  const consumedAtDate = consumedAtDateFactory();
  try {
    await firestore.runTransaction(async (tx) => {
      const sessionDoc = await tx.get(sessionRef);
      if (!sessionDoc.exists) {
        throw new Error('session_not_found');
      }

      const data = sessionDoc.data() || {};
      assertImpersonationSessionConsumable({
        data,
        sessionKeyHash,
        nowDate: consumedAtDate,
      });

      tx.update(sessionRef, {
        status: 'consumed',
        consumedAt: timestampFromDate(consumedAtDate),
        consumedByIp: requestIp,
        consumedUserAgent: userAgent,
      });
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : String(error);
    const responseMap = mapImpersonationConsumeError(code);
    return {
      status: responseMap.status,
      body: {
        error: responseMap.error,
        message: responseMap.message,
      },
    };
  }

  try {
    await firestore.collection('platform_admin_audit').add({
      action: 'impersonation_session_consumed',
      actorUid,
      actorEmail,
      actorLabel,
      targetUid,
      targetEmail,
      targetDisplayName,
      details: {
        targetTenantId,
        targetMembershipId,
        reason,
        sessionId,
        consumedByIp: requestIp,
      },
      createdAt: timestampFromDate(consumedAtDate),
    });
  } catch (error) {
    logError('consumeImpersonationSession audit write failed', error);
  }

  return {
    status: 200,
    body: {
      success: true,
      customToken,
      targetUid,
      targetTenantId,
      targetMembershipId,
      expiresAt: expiresAtDate ? expiresAtDate.toISOString() : '',
    },
  };
}

module.exports = {
  executeCreateImpersonationSessionAction,
  executeConsumeImpersonationSessionAction,
};
