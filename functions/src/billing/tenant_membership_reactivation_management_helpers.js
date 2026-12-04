function normalizeMembershipState(rawState) {
  return String(rawState ?? 'active').trim().toLowerCase();
}

function resolveIncludedSeatsForActivation({
  tenantData,
  readNonNegativeInteger,
  readTenantSeatAllowance,
}) {
  const billingIncludedSeats = readNonNegativeInteger(
    tenantData.billingSeatsIncluded,
    0,
  );
  if (billingIncludedSeats > 0) {
    return billingIncludedSeats;
  }

  const seatEnforcementIncludedSeats = readNonNegativeInteger(
    tenantData.seatEnforcementIncludedSeats,
    0,
  );
  if (seatEnforcementIncludedSeats > 0) {
    return seatEnforcementIncludedSeats;
  }

  const seatEnforcementLimitConfigured = readNonNegativeInteger(
    tenantData.seatEnforcementLimitConfigured,
    0,
  );
  const seatEnforcementAddonSeats = readNonNegativeInteger(
    tenantData.seatEnforcementAddonSeats,
    0,
  );
  const inferredIncludedSeats =
    seatEnforcementLimitConfigured - seatEnforcementAddonSeats;
  if (inferredIncludedSeats > 0) {
    return inferredIncludedSeats;
  }

  const seatAllowance = readTenantSeatAllowance(tenantData);
  return readNonNegativeInteger(seatAllowance.includedSeats, 1);
}

function resolveAddonSeatsForActivation({ tenantData, readNonNegativeInteger }) {
  return readNonNegativeInteger(
    tenantData.billingSeatsAddon,
    readNonNegativeInteger(
      tenantData.billingSeatAddons,
      readNonNegativeInteger(tenantData.seatEnforcementAddonSeats, 0),
    ),
  );
}

async function executeReactivateTenantMembershipAction({
  firestore,
  request,
  payload,
  verifyFirebaseAuthFromRequest,
  loadTenantMembershipByTenantAndUser,
  writeTenantMembershipAuditEvent,
  readNonNegativeInteger,
  readTenantSeatAllowance,
  nowDate = new Date(),
  logError = console.error,
}) {
  const normalizedPayload =
    payload && typeof payload === 'object' ? payload : {};

  const membershipId = String(normalizedPayload.membershipId ?? '').trim();
  const tenantIdFromPayload = String(normalizedPayload.tenantId ?? '').trim();
  if (!membershipId) {
    return {
      status: 400,
      body: {
        error: 'invalid_payload',
        message: 'membershipId e obrigatorio.',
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
  const actorIsPlatformAdmin =
    actorPlatformRole === 'platform_admin' &&
    actorUserData.ativoGlobal !== false &&
    actorUserData.maintainerConsoleEnabled !== false;

  const membershipRef = firestore.collection('tenant_memberships').doc(membershipId);
  const membershipDoc = await membershipRef.get();
  if (!membershipDoc.exists) {
    return {
      status: 404,
      body: {
        error: 'membership_not_found',
        message: 'Membership nao encontrado.',
      },
    };
  }

  const membershipData = membershipDoc.data() || {};
  const tenantId = String(membershipData.tenantId ?? '').trim();
  const targetUid = String(membershipData.uid ?? '').trim();
  const targetRole = String(membershipData.role ?? '').trim().toLowerCase();
  const targetOwnerId = String(membershipData.ownerId ?? '').trim();

  if (!tenantId) {
    return {
      status: 400,
      body: {
        error: 'invalid_membership_tenant',
        message: 'Membership sem tenantId valido.',
      },
    };
  }

  if (tenantIdFromPayload && tenantIdFromPayload !== tenantId) {
    return {
      status: 400,
      body: {
        error: 'tenant_mismatch',
        message: 'tenantId do payload nao confere com o membership informado.',
      },
    };
  }

  if (targetUid === actorUid && !actorIsPlatformAdmin) {
    return {
      status: 403,
      body: {
        error: 'self_reactivation_forbidden',
        message: 'Nao e permitido reativar o proprio membership por este fluxo.',
      },
    };
  }

  let canManageTarget = actorIsPlatformAdmin;
  let actorMembership = null;

  if (!canManageTarget) {
    actorMembership = await loadTenantMembershipByTenantAndUser({
      firestore,
      tenantId,
      uid: actorUid,
    });

    if (!actorMembership) {
      return {
        status: 403,
        body: {
          error: 'actor_membership_not_found',
          message: 'Usuario autenticado sem membership ativa no tenant.',
        },
      };
    }

    const actorRole = String(actorMembership.role ?? '').trim().toLowerCase();
    const actorState = normalizeMembershipState(actorMembership.state);
    const actorActive = actorMembership.ativo === true && actorState === 'active';
    if (!actorActive) {
      return {
        status: 403,
        body: {
          error: 'actor_membership_inactive',
          message: 'Somente membership ativo pode reativar usuarios.',
        },
      };
    }

    if (actorRole === 'owner') {
      canManageTarget = targetRole !== 'owner' && targetOwnerId === actorUid;
    } else if (actorRole === 'representante') {
      canManageTarget =
        targetRole === 'vendedor' &&
        String(membershipData.representanteId ?? '').trim() === actorUid &&
        String(membershipData.gerenteId ?? '').trim() ===
          String(actorMembership.gerenteId ?? '').trim() &&
        targetOwnerId === String(actorMembership.ownerId ?? '').trim();
    }
  }

  if (!canManageTarget) {
    return {
      status: 403,
      body: {
        error: 'actor_cannot_manage_target',
        message: 'Actor sem permissao para reativar este membership.',
      },
    };
  }

  const tenantDoc = await firestore.collection('tenants').doc(tenantId).get();
  const tenantData = tenantDoc.data() || {};
  const activeMembershipSnapshot = await firestore
    .collection('tenant_memberships')
    .where('tenantId', '==', tenantId)
    .where('ativo', '==', true)
    .get();

  const activeMemberships = activeMembershipSnapshot.docs.filter((doc) => {
    const data = doc.data() || {};
    return normalizeMembershipState(data.state) === 'active';
  });

  const targetAlreadyActive =
    membershipData.ativo === true &&
    normalizeMembershipState(membershipData.state) === 'active';

  const includedSeats = resolveIncludedSeatsForActivation({
    tenantData,
    readNonNegativeInteger,
    readTenantSeatAllowance,
  });
  const addonSeats = resolveAddonSeatsForActivation({
    tenantData,
    readNonNegativeInteger,
  });
  const configuredLimit = Math.max(1, includedSeats + addonSeats);
  const effectiveLimit = Math.max(configuredLimit, activeMemberships.length);
  const projectedActiveMembers = targetAlreadyActive
    ? activeMemberships.length
    : activeMemberships.length + 1;

  if (projectedActiveMembers > effectiveLimit) {
    return {
      status: 409,
      body: {
        error: 'seat_limit_reached',
        message:
          `Limite de usuarios ativos atingido (${activeMemberships.length}/${effectiveLimit}). ` +
          'Adicione expansoes de seats para continuar.',
        details: {
          tenantId,
          includedSeats,
          addonSeats,
          configuredLimit,
          effectiveLimit,
          activeMembers: activeMemberships.length,
          projectedActiveMembers,
        },
      },
    };
  }

  const nowIso = nowDate.toISOString();
  await membershipRef.set(
    {
      ativo: true,
      state: 'active',
      revokedByUid: null,
      revokedReason: null,
      revokedAt: null,
      lastSyncedAt: nowIso,
      updatedAt: nowIso,
    },
    { merge: true },
  );

  try {
    await writeTenantMembershipAuditEvent({
      firestore,
      tenantId,
      membershipId,
      action: 'membership_reactivated',
      actorUid,
      details: {
        reason: 'reactivated_via_function_fallback',
        actorRole: actorIsPlatformAdmin
          ? 'platform_admin'
          : String(actorMembership?.role ?? '').trim().toLowerCase(),
      },
      createdAtIso: nowIso,
    });
  } catch (error) {
    logError('reactivateTenantMembership audit write failed', {
      tenantId,
      membershipId,
      actorUid,
      error,
    });
  }

  return {
    status: 200,
    body: {
      ok: true,
      tenantId,
      membershipId,
      actorUid,
      activeMembers: projectedActiveMembers,
      effectiveLimit,
      includedSeats,
      addonSeats,
      membership: {
        membershipId,
        tenantId,
        uid: targetUid,
        role: targetRole,
        ativo: true,
        defaultTenant: membershipData.defaultTenant === true,
        ownerId: String(membershipData.ownerId ?? ''),
        gerenteId: String(membershipData.gerenteId ?? ''),
        representanteId: String(membershipData.representanteId ?? ''),
        vendedorId: String(membershipData.vendedorId ?? ''),
        state: 'active',
        activeSellerChildrenCount: Number(
          membershipData.activeSellerChildrenCount || 0,
        ),
        activeRepresentativeChildrenCount: Number(
          membershipData.activeRepresentativeChildrenCount || 0,
        ),
        activeSubordinateCount: Number(
          membershipData.activeSubordinateCount || 0,
        ),
        userName: String(membershipData.userName ?? ''),
        userEmail: String(membershipData.userEmail ?? ''),
      },
    },
  };
}

module.exports = {
  executeReactivateTenantMembershipAction,
};
