import 'dart:developer' as developer;
import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;

import '../../../core/models/tenant_entry_decision.dart';
import '../../../core/models/tenant_membership.dart';
import 'tenant_seat_capacity.dart';

class TenantMembershipService {
  TenantMembershipService(this._firestore);

  final FirebaseFirestore _firestore;
  static const String _sellerSoloWorkspace = 'seller_solo_workspace';
  static const String _repWorkspace = 'rep_workspace';
  static const String _brandOwnerWorkspace = 'brand_owner_workspace';
  static const Set<String> _allowedRoles = {
    'owner',
    'gerente',
    'representante',
    'vendedor',
  };
  static const Set<String> _knownWorkspaceTypes = {
    _sellerSoloWorkspace,
    _repWorkspace,
    _brandOwnerWorkspace,
  };
  static const String _defaultReactivationFunctionUrl =
      'https://us-central1-smart-sfa.cloudfunctions.net/reactivateTenantMembership';
  static const String _reactivationFunctionUrlOverride = String.fromEnvironment(
    'TENANT_MEMBERSHIP_REACTIVATE_URL',
    defaultValue: '',
  );

  String get _reactivationFunctionUrl {
    final explicit = _reactivationFunctionUrlOverride.trim();
    if (explicit.isNotEmpty) {
      return explicit;
    }
    return _defaultReactivationFunctionUrl;
  }

  String _resolveWorkspaceType(
    Map<String, dynamic> tenantData, {
    String? membershipWorkspaceType,
  }) {
    String normalize(Object? value) {
      return (value ?? '').toString().trim().toLowerCase();
    }

    final explicit = normalize(tenantData['workspaceType']);
    if (_knownWorkspaceTypes.contains(explicit)) {
      return explicit;
    }

    final fromMembership = normalize(membershipWorkspaceType);
    if (_knownWorkspaceTypes.contains(fromMembership)) {
      return fromMembership;
    }

    final planKey = normalize(tenantData['billingPlanKey']);
    if (planKey == 'solo') {
      return _sellerSoloWorkspace;
    }
    if (planKey == 'team') {
      return _repWorkspace;
    }
    if (planKey == 'enterprise') {
      return _brandOwnerWorkspace;
    }

    final hierarchyModel = normalize(tenantData['hierarchyModel']);
    if (hierarchyModel == 'seller_only') {
      return _sellerSoloWorkspace;
    }

    if (tenantData['allowInvitations'] == false) {
      return _sellerSoloWorkspace;
    }

    // Ambiguous legacy records without workspaceType are treated as
    // Representações to avoid exposing enterprise-only menus by default.
    if (hierarchyModel == 'full_chain') {
      return _repWorkspace;
    }

    return _repWorkspace;
  }

  Stream<List<TenantMembership>> watchMembershipsForTenant(String tenantId) {
    final normalizedTenantId = tenantId.trim();
    if (normalizedTenantId.isEmpty) {
      return Stream.value(const []);
    }

    return _firestore
        .collection('tenant_memberships')
        .where('tenantId', isEqualTo: normalizedTenantId)
        .snapshots()
        .map((snapshot) {
          final memberships = snapshot.docs.map((doc) {
            final data = doc.data();
            data.putIfAbsent('membershipId', () => doc.id);
            return TenantMembership.fromMap(data);
          }).toList();

          memberships.sort((a, b) {
            if (a.isActive != b.isActive) {
              return a.isActive ? -1 : 1;
            }

            if (a.defaultTenant != b.defaultTenant) {
              return a.defaultTenant ? -1 : 1;
            }

            return a.uid.compareTo(b.uid);
          });

          return memberships;
        });
  }

  Stream<List<TenantEntryOption>> watchTenantChoicesForUser(String uid) {
    final normalizedUid = uid.trim();
    if (normalizedUid.isEmpty) {
      return Stream.value(const []);
    }

    return _firestore
        .collection('tenant_memberships')
        .where('uid', isEqualTo: normalizedUid)
        .where('ativo', isEqualTo: true)
        .snapshots()
        .asyncMap((snapshot) async {
          final options = <TenantEntryOption>[];

          for (final doc in snapshot.docs) {
            final data = doc.data();
            data.putIfAbsent('membershipId', () => doc.id);
            final membership = TenantMembership.fromMap(data);
            if (!membership.isActive || membership.isInInactivityPeriod()) {
              continue;
            }

            final tenantId = (data['tenantId'] ?? '').toString().trim();
            if (tenantId.isEmpty) {
              continue;
            }

            final tenantDoc = await _firestore
                .collection('tenants')
                .doc(tenantId)
                .get();
            if (!tenantDoc.exists) {
              continue;
            }

            final tenantData = tenantDoc.data() ?? <String, dynamic>{};
            if (tenantData['ativo'] != true) {
              continue;
            }

            final supersededBy = (tenantData['supersededByTenantId'] ?? '')
                .toString()
                .trim();
            if (supersededBy.isNotEmpty) {
              continue;
            }

            options.add(
              TenantEntryOption(
                membershipId: doc.id,
                tenantId: tenantId,
                tenantName: (tenantData['nomeFantasia'] ?? tenantId).toString(),
                role: (data['role'] ?? 'member').toString(),
                workspaceType: _resolveWorkspaceType(
                  tenantData,
                  membershipWorkspaceType: data['workspaceType']?.toString(),
                ),
                defaultTenant: data['defaultTenant'] == true,
              ),
            );
          }

          options.sort((a, b) {
            if (a.defaultTenant != b.defaultTenant) {
              return a.defaultTenant ? -1 : 1;
            }

            return a.tenantName.toLowerCase().compareTo(
              b.tenantName.toLowerCase(),
            );
          });

          return options;
        });
  }

  Future<void> setDefaultTenantForUser({
    required String uid,
    required String membershipId,
    required String tenantId,
  }) async {
    final normalizedUid = uid.trim();
    final normalizedMembershipId = membershipId.trim();
    final normalizedTenantId = tenantId.trim();
    if (normalizedUid.isEmpty ||
        normalizedMembershipId.isEmpty ||
        normalizedTenantId.isEmpty) {
      throw StateError('Contexto invalido para definir tenant padrao.');
    }

    final memberships = await _firestore
        .collection('tenant_memberships')
        .where('uid', isEqualTo: normalizedUid)
        .get();

    final batch = _firestore.batch();
    for (final doc in memberships.docs) {
      batch.set(doc.reference, {
        'defaultTenant': doc.id == normalizedMembershipId,
        'updatedAt': DateTime.now().toIso8601String(),
      }, SetOptions(merge: true));
    }

    batch.set(_firestore.collection('usuarios').doc(normalizedUid), {
      'defaultTenantId': normalizedTenantId,
      'lastSelectedTenantId': normalizedTenantId,
      'updatedAt': DateTime.now().toIso8601String(),
    }, SetOptions(merge: true));

    await batch.commit();
  }

  Stream<List<Map<String, dynamic>>> watchAuditForTenant(String tenantId) {
    final normalizedTenantId = tenantId.trim();
    if (normalizedTenantId.isEmpty) {
      return Stream.value(const []);
    }

    return _firestore
        .collection('tenant_membership_audit')
        .where('tenantId', isEqualTo: normalizedTenantId)
        .snapshots()
        .map((snapshot) {
          final entries = snapshot.docs.map((doc) {
            final data = Map<String, dynamic>.from(doc.data());
            data['id'] = doc.id;
            return data;
          }).toList();

          entries.sort((a, b) {
            final aTime =
                DateTime.tryParse((a['createdAt'] ?? '').toString()) ??
                DateTime.fromMillisecondsSinceEpoch(0);
            final bTime =
                DateTime.tryParse((b['createdAt'] ?? '').toString()) ??
                DateTime.fromMillisecondsSinceEpoch(0);
            return bTime.compareTo(aTime);
          });

          return entries;
        });
  }

  Future<TenantSeatCapacitySnapshot> loadSeatCapacity(String tenantId) async {
    final normalizedTenantId = tenantId.trim();
    if (normalizedTenantId.isEmpty) {
      throw StateError('Tenant invalido para calcular capacidade de usuarios.');
    }

    final tenantDoc = await _firestore
        .collection('tenants')
        .doc(normalizedTenantId)
        .get();
    final tenantData = tenantDoc.data() ?? <String, dynamic>{};
    final activeMemberships = await _loadActiveMembershipDocs(
      normalizedTenantId,
    );
    final includedSeatsOverride = await _resolveIncludedSeatsOverride(
      tenantData,
    );

    return TenantSeatCapacitySnapshot.fromTenantData(
      tenantData: tenantData,
      activeMembers: activeMemberships.length,
      includedSeatsOverride: includedSeatsOverride,
    );
  }

  Future<void> assertSeatCapacityForActivation({
    required String tenantId,
    String? targetMembershipId,
  }) async {
    final normalizedTenantId = tenantId.trim();
    if (normalizedTenantId.isEmpty) {
      throw StateError('Tenant invalido para validar capacidade de usuarios.');
    }

    final normalizedTargetMembershipId = (targetMembershipId ?? '').trim();
    final tenantDoc = await _firestore
        .collection('tenants')
        .doc(normalizedTenantId)
        .get();
    final tenantData = tenantDoc.data() ?? <String, dynamic>{};
    final activeMemberships = await _loadActiveMembershipDocs(
      normalizedTenantId,
    );
    final targetAlreadyActive =
        normalizedTargetMembershipId.isNotEmpty &&
        activeMemberships.any((doc) => doc.id == normalizedTargetMembershipId);
    final includedSeatsOverride = await _resolveIncludedSeatsOverride(
      tenantData,
    );

    final currentCapacity = TenantSeatCapacitySnapshot.fromTenantData(
      tenantData: tenantData,
      activeMembers: activeMemberships.length,
      includedSeatsOverride: includedSeatsOverride,
    );
    final projectedActiveMembers = targetAlreadyActive
        ? currentCapacity.activeMembers
        : currentCapacity.activeMembers + 1;

    if (projectedActiveMembers > currentCapacity.effectiveLimit) {
      throw StateError(
        'Limite de usuarios ativos atingido (${currentCapacity.activeMembers}/${currentCapacity.effectiveLimit}). '
        'Adicione expansoes de seats para continuar. '
        '[tenantId=$normalizedTenantId included=${currentCapacity.includedSeats} addon=${currentCapacity.addonSeats} projected=$projectedActiveMembers]',
      );
    }
  }

  Future<int?> _resolveIncludedSeatsOverride(
    Map<String, dynamic> tenantData,
  ) async {
    final explicitSeats = _tryReadPositiveInt(
      tenantData['billingSeatsIncluded'],
    );
    if (explicitSeats != null) {
      return explicitSeats;
    }

    final seatEnforcementIncludedSeats = _tryReadPositiveInt(
      tenantData['seatEnforcementIncludedSeats'],
    );
    if (seatEnforcementIncludedSeats != null) {
      return seatEnforcementIncludedSeats;
    }

    final seatEnforcementLimitConfigured = _tryReadPositiveInt(
      tenantData['seatEnforcementLimitConfigured'],
    );
    final seatEnforcementAddonSeats = _tryReadNonNegativeInt(
      tenantData['seatEnforcementAddonSeats'],
    );
    if (seatEnforcementLimitConfigured != null) {
      final inferredIncludedSeats =
          seatEnforcementLimitConfigured - seatEnforcementAddonSeats;
      if (inferredIncludedSeats > 0) {
        return inferredIncludedSeats;
      }
    }

    final billingPlanKey = _normalizeToken(tenantData['billingPlanKey']);
    if (billingPlanKey.isEmpty) {
      return null;
    }

    final billingProvider = _normalizeToken(tenantData['billingProvider']);
    final lookups = <Future<int?>>[];
    if (billingProvider == 'stripe') {
      lookups.add(_lookupStripeIncludedSeats(billingPlanKey));
      lookups.add(_lookupAsaasIncludedSeats(billingPlanKey));
    } else if (billingProvider == 'asaas') {
      lookups.add(_lookupAsaasIncludedSeats(billingPlanKey));
      lookups.add(_lookupStripeIncludedSeats(billingPlanKey));
    } else {
      lookups.add(_lookupStripeIncludedSeats(billingPlanKey));
      lookups.add(_lookupAsaasIncludedSeats(billingPlanKey));
    }

    for (final lookup in lookups) {
      final includedSeats = await lookup;
      if (includedSeats != null) {
        return includedSeats;
      }
    }

    return null;
  }

  Future<int?> _lookupStripeIncludedSeats(String billingPlanKey) async {
    try {
      final snapshot = await _firestore
          .collection('billing_integrations')
          .doc('stripe')
          .collection('plan_mappings')
          .where('billingPlanKey', isEqualTo: billingPlanKey)
          .limit(10)
          .get();

      for (final doc in snapshot.docs) {
        final includedSeats = _extractIncludedSeatsFromPlanDoc(doc.data());
        if (includedSeats != null) {
          return includedSeats;
        }
      }
    } on FirebaseException {
      return null;
    }

    return null;
  }

  Future<int?> _lookupAsaasIncludedSeats(String billingPlanKey) async {
    try {
      final directDoc = await _firestore
          .collection('billing_integrations')
          .doc('asaas')
          .collection('internal_plan_catalog')
          .doc(billingPlanKey)
          .get();
      if (directDoc.exists) {
        final includedSeats = _extractIncludedSeatsFromPlanDoc(
          directDoc.data() ?? <String, dynamic>{},
        );
        if (includedSeats != null) {
          return includedSeats;
        }
      }

      final snapshot = await _firestore
          .collection('billing_integrations')
          .doc('asaas')
          .collection('internal_plan_catalog')
          .where('billingPlanKey', isEqualTo: billingPlanKey)
          .limit(10)
          .get();

      for (final doc in snapshot.docs) {
        final includedSeats = _extractIncludedSeatsFromPlanDoc(doc.data());
        if (includedSeats != null) {
          return includedSeats;
        }
      }
    } on FirebaseException {
      return null;
    }

    return null;
  }

  int? _extractIncludedSeatsFromPlanDoc(Map<String, dynamic> data) {
    if (!_isMappingActive(data)) {
      return null;
    }

    if (!_isBaseMapping(data)) {
      return null;
    }

    return _tryReadPositiveInt(data['includedSeats']);
  }

  bool _isMappingActive(Map<String, dynamic> data) {
    final raw = data['active'];
    if (raw is bool) {
      return raw;
    }
    if (raw is num) {
      return raw != 0;
    }
    if (raw is String) {
      final normalized = raw.trim().toLowerCase();
      return normalized.isEmpty || (normalized != 'false' && normalized != '0');
    }
    return true;
  }

  bool _isBaseMapping(Map<String, dynamic> data) {
    final mappingType = _normalizeToken(data['mappingType']);
    final overageMetric = _normalizeToken(data['overageMetric']);
    if (mappingType == 'overage') {
      return false;
    }
    if (overageMetric == 'extra_usuario') {
      return false;
    }
    return mappingType.isEmpty || mappingType == 'base';
  }

  int? _tryReadPositiveInt(Object? raw) {
    if (raw is int) {
      return raw > 0 ? raw : null;
    }
    if (raw is num) {
      final value = raw.toInt();
      return value > 0 ? value : null;
    }
    if (raw is String) {
      final value = int.tryParse(raw.trim());
      if (value != null && value > 0) {
        return value;
      }
    }
    return null;
  }

  int _tryReadNonNegativeInt(Object? raw, {int fallback = 0}) {
    if (raw is int) {
      return raw < 0 ? 0 : raw;
    }
    if (raw is num) {
      final value = raw.toInt();
      return value < 0 ? 0 : value;
    }
    if (raw is String) {
      final value = int.tryParse(raw.trim());
      if (value != null) {
        return value < 0 ? 0 : value;
      }
    }
    return fallback < 0 ? 0 : fallback;
  }

  String _normalizeToken(Object? raw) {
    return (raw ?? '').toString().trim().toLowerCase();
  }

  Future<List<QueryDocumentSnapshot<Map<String, dynamic>>>>
  _loadActiveMembershipDocs(String tenantId) async {
    final snapshot = await _firestore
        .collection('tenant_memberships')
        .where('tenantId', isEqualTo: tenantId)
        .where('ativo', isEqualTo: true)
        .get();

    return snapshot.docs
        .where((doc) {
          final state = (doc.data()['state'] ?? 'active')
              .toString()
              .trim()
              .toLowerCase();
          return state == 'active';
        })
        .toList(growable: false);
  }

  Future<TenantMembership?> loadById(String membershipId) async {
    final doc = await _firestore
        .collection('tenant_memberships')
        .doc(membershipId)
        .get();
    if (!doc.exists) {
      return null;
    }

    final data = doc.data() ?? <String, Object?>{};
    data.putIfAbsent('membershipId', () => doc.id);
    return TenantMembership.fromMap(data);
  }

  Future<TenantMembership?> loadActiveByTenantAndUid({
    required String tenantId,
    required String uid,
  }) async {
    final normalizedTenantId = tenantId.trim();
    final normalizedUid = uid.trim();
    if (normalizedTenantId.isEmpty || normalizedUid.isEmpty) {
      return null;
    }

    final byPatternId = await loadById('${normalizedTenantId}_$normalizedUid');
    if (byPatternId != null &&
        byPatternId.tenantId == normalizedTenantId &&
        byPatternId.uid == normalizedUid &&
        byPatternId.isActive &&
        !byPatternId.isInInactivityPeriod()) {
      return byPatternId;
    }

    final snapshot = await _firestore
        .collection('tenant_memberships')
        .where('tenantId', isEqualTo: normalizedTenantId)
        .where('uid', isEqualTo: normalizedUid)
        .where('ativo', isEqualTo: true)
        .limit(1)
        .get();

    if (snapshot.docs.isEmpty) {
      return null;
    }

    final data = snapshot.docs.first.data();
    data.putIfAbsent('membershipId', () => snapshot.docs.first.id);
    final membership = TenantMembership.fromMap(data);
    if (!membership.isActive || membership.isInInactivityPeriod()) {
      return null;
    }
    return membership;
  }

  Future<void> setMembershipInactivityPeriodByOwner({
    required String tenantId,
    required String membershipId,
    required String actorUid,
    required DateTime startAt,
    required DateTime endAt,
    String? reason,
  }) async {
    final normalizedTenantId = tenantId.trim();
    final normalizedMembershipId = membershipId.trim();
    final normalizedActorUid = actorUid.trim();
    if (normalizedTenantId.isEmpty ||
        normalizedMembershipId.isEmpty ||
        normalizedActorUid.isEmpty) {
      throw StateError(
        'Contexto invalido para definir periodo de inatividade.',
      );
    }

    final startUtc = DateTime.utc(
      startAt.year,
      startAt.month,
      startAt.day,
      0,
      0,
      0,
      0,
      0,
    );
    final endUtc = DateTime.utc(
      endAt.year,
      endAt.month,
      endAt.day,
      23,
      59,
      59,
      999,
      999,
    );
    if (endUtc.isBefore(startUtc)) {
      throw StateError('Periodo invalido: data final anterior a inicial.');
    }

    await _assertActorIsTenantOwner(
      tenantId: normalizedTenantId,
      actorUid: normalizedActorUid,
    );

    final membershipRef = _firestore
        .collection('tenant_memberships')
        .doc(normalizedMembershipId);
    final snapshot = await membershipRef.get();
    if (!snapshot.exists) {
      throw StateError('Membership nao encontrado.');
    }

    final data = snapshot.data() ?? <String, dynamic>{};
    final targetMembership = TenantMembership.fromMap({
      ...data,
      'membershipId': snapshot.id,
    });
    if (targetMembership.tenantId != normalizedTenantId) {
      throw StateError('Membership nao pertence ao tenant informado.');
    }
    if (targetMembership.role.trim().toLowerCase() == 'owner') {
      throw StateError('Nao e permitido definir inatividade para owner.');
    }

    await membershipRef.set({
      'inactivityStartAt': startUtc.toIso8601String(),
      'inactivityEndAt': endUtc.toIso8601String(),
      'inactivityReason': (reason ?? '').trim(),
      'inactivityUpdatedByUid': normalizedActorUid,
      'inactivityUpdatedAt': DateTime.now().toUtc().toIso8601String(),
      'updatedAt': DateTime.now().toUtc().toIso8601String(),
    }, SetOptions(merge: true));
  }

  Future<void> clearMembershipInactivityPeriodByOwner({
    required String tenantId,
    required String membershipId,
    required String actorUid,
  }) async {
    final normalizedTenantId = tenantId.trim();
    final normalizedMembershipId = membershipId.trim();
    final normalizedActorUid = actorUid.trim();
    if (normalizedTenantId.isEmpty ||
        normalizedMembershipId.isEmpty ||
        normalizedActorUid.isEmpty) {
      throw StateError('Contexto invalido para limpar periodo de inatividade.');
    }

    await _assertActorIsTenantOwner(
      tenantId: normalizedTenantId,
      actorUid: normalizedActorUid,
    );

    final membershipRef = _firestore
        .collection('tenant_memberships')
        .doc(normalizedMembershipId);
    final snapshot = await membershipRef.get();
    if (!snapshot.exists) {
      throw StateError('Membership nao encontrado.');
    }

    final data = snapshot.data() ?? <String, dynamic>{};
    final targetMembership = TenantMembership.fromMap({
      ...data,
      'membershipId': snapshot.id,
    });
    if (targetMembership.tenantId != normalizedTenantId) {
      throw StateError('Membership nao pertence ao tenant informado.');
    }
    if (targetMembership.role.trim().toLowerCase() == 'owner') {
      throw StateError('Nao e permitido alterar inatividade do owner.');
    }

    await membershipRef.set({
      'inactivityStartAt': FieldValue.delete(),
      'inactivityEndAt': FieldValue.delete(),
      'inactivityReason': FieldValue.delete(),
      'inactivityUpdatedByUid': normalizedActorUid,
      'inactivityUpdatedAt': DateTime.now().toUtc().toIso8601String(),
      'updatedAt': DateTime.now().toUtc().toIso8601String(),
    }, SetOptions(merge: true));
  }

  Future<void> _assertActorIsTenantOwner({
    required String tenantId,
    required String actorUid,
  }) async {
    final actorMemberships = await _firestore
        .collection('tenant_memberships')
        .where('tenantId', isEqualTo: tenantId)
        .where('uid', isEqualTo: actorUid)
        .where('ativo', isEqualTo: true)
        .limit(1)
        .get();

    if (actorMemberships.docs.isEmpty) {
      throw StateError('Owner nao encontrado para este tenant.');
    }

    final actorData = actorMemberships.docs.first.data();
    final actorRole = (actorData['role'] ?? '').toString().trim().toLowerCase();
    final actorState = (actorData['state'] ?? 'active')
        .toString()
        .trim()
        .toLowerCase();
    if (actorRole != 'owner' || actorState != 'active') {
      throw StateError(
        'Somente owner ativo pode definir periodo de inatividade.',
      );
    }
  }

  Future<TenantMembership> revokeMembership({
    required String membershipId,
    required String revokedByUid,
    String? reason,
  }) async {
    final actorIdentity = await _resolveAuditActorIdentity(revokedByUid);
    final updated = await _firestore.runTransaction<TenantMembership>((
      tx,
    ) async {
      final membershipRef = _firestore
          .collection('tenant_memberships')
          .doc(membershipId);
      final snapshot = await tx.get(membershipRef);
      if (!snapshot.exists) {
        throw StateError('Membership nao encontrado.');
      }

      final currentData = snapshot.data() ?? <String, dynamic>{};
      currentData.putIfAbsent('membershipId', () => snapshot.id);
      final current = TenantMembership.fromMap(currentData);
      final updated = current.revoke(
        revokedByUid: revokedByUid,
        reason: reason,
      );

      await _applyHierarchyAggregateDelta(
        tx: tx,
        previous: current,
        next: updated,
      );

      _setAuditInTransaction(
        tx: tx,
        tenantId: updated.tenantId,
        membershipId: updated.membershipId,
        action: 'membership_revoked',
        actorUid: actorIdentity.uid,
        actorLabel: actorIdentity.label,
        actorEmail: actorIdentity.email,
        details: {'reason': reason},
      );

      tx.set(membershipRef, updated.toMap(), SetOptions(merge: true));
      return updated;
    });

    return updated;
  }

  Future<TenantMembership> revokeMembershipByActor({
    required String membershipId,
    required String actorUid,
  }) async {
    final target = await loadById(membershipId);
    if (target == null) {
      throw StateError('Membership nao encontrado.');
    }

    if (!await _canActorManageTarget(
      tenantId: target.tenantId,
      actorUid: actorUid,
      target: target,
    )) {
      throw StateError('Actor sem permissao para revogar este membership.');
    }

    await _assertLastOwnerWillRemain(
      tenantId: target.tenantId,
      targetMembership: target,
      operationLabel: 'revogar',
    );

    final normalizedRole = target.role.trim().toLowerCase();
    if (normalizedRole == 'gerente' || normalizedRole == 'representante') {
      await _assertNoActiveSubordinates(target);
    }

    return revokeMembership(
      membershipId: membershipId,
      revokedByUid: actorUid,
      reason: 'Revogado por política de governança do tenant.',
    );
  }

  Future<TenantMembership> deactivateMembership({
    required String membershipId,
    required String deactivatedByUid,
    String? reason,
  }) async {
    final actorIdentity = await _resolveAuditActorIdentity(deactivatedByUid);
    final updated = await _firestore.runTransaction<TenantMembership>((
      tx,
    ) async {
      final membershipRef = _firestore
          .collection('tenant_memberships')
          .doc(membershipId);
      final snapshot = await tx.get(membershipRef);
      if (!snapshot.exists) {
        throw StateError('Membership nao encontrado.');
      }

      final currentData = snapshot.data() ?? <String, dynamic>{};
      currentData.putIfAbsent('membershipId', () => snapshot.id);
      final current = TenantMembership.fromMap(currentData);
      final updated = current.deactivate(
        deactivatedByUid: deactivatedByUid,
        reason: reason,
      );

      await _applyHierarchyAggregateDelta(
        tx: tx,
        previous: current,
        next: updated,
      );

      _setAuditInTransaction(
        tx: tx,
        tenantId: updated.tenantId,
        membershipId: updated.membershipId,
        action: 'membership_deactivated',
        actorUid: actorIdentity.uid,
        actorLabel: actorIdentity.label,
        actorEmail: actorIdentity.email,
        details: {'reason': reason},
      );

      tx.set(membershipRef, updated.toMap(), SetOptions(merge: true));
      return updated;
    });

    return updated;
  }

  Future<TenantMembership> deactivateMembershipByActor({
    required String membershipId,
    required String actorUid,
  }) async {
    final target = await loadById(membershipId);
    if (target == null) {
      throw StateError('Membership nao encontrado.');
    }

    if (!await _canActorManageTarget(
      tenantId: target.tenantId,
      actorUid: actorUid,
      target: target,
    )) {
      throw StateError('Actor sem permissao para inativar este membership.');
    }

    await _assertLastOwnerWillRemain(
      tenantId: target.tenantId,
      targetMembership: target,
      operationLabel: 'inativar',
    );

    final normalizedRole = target.role.trim().toLowerCase();
    if (normalizedRole == 'gerente' || normalizedRole == 'representante') {
      await _assertNoActiveSubordinates(target);
    }

    return deactivateMembership(
      membershipId: membershipId,
      deactivatedByUid: actorUid,
      reason: 'Inativado temporariamente por governança do tenant.',
    );
  }

  Future<TenantMembership> reactivateMembership({
    required String membershipId,
    String? reactivatedByUid,
    String? reason,
  }) async {
    final normalizedMembershipId = membershipId.trim();
    final actorUidForAudit = (reactivatedByUid ?? 'system').trim();
    TenantMembership? currentMembership;
    _AuditActorIdentity? actorIdentity;

    try {
      currentMembership = await loadById(normalizedMembershipId);
      if (currentMembership == null) {
        throw StateError(
          'Membership nao encontrado. [membershipId=$normalizedMembershipId]',
        );
      }

      actorIdentity = await _resolveAuditActorIdentity(actorUidForAudit);

      if (!currentMembership.isActive) {
        await assertSeatCapacityForActivation(
          tenantId: currentMembership.tenantId,
          targetMembershipId: currentMembership.membershipId,
        );
      }

      final transition = await _firestore
          .runTransaction<_ReactivationTransition>((tx) async {
            final membershipRef = _firestore
                .collection('tenant_memberships')
                .doc(normalizedMembershipId);
            final snapshot = await tx.get(membershipRef);
            if (!snapshot.exists) {
              throw StateError('Membership nao encontrado.');
            }

            final currentData = snapshot.data() ?? <String, dynamic>{};
            currentData.putIfAbsent('membershipId', () => snapshot.id);
            final current = TenantMembership.fromMap(currentData);
            final updated = current.reactivate();

            tx.set(membershipRef, updated.toMap(), SetOptions(merge: true));
            return _ReactivationTransition(previous: current, updated: updated);
          });

      await _tryApplyReactivationSideEffects(
        previous: transition.previous,
        updated: transition.updated,
        actorIdentity: actorIdentity,
        reason: reason,
      );

      return transition.updated;
    } on FirebaseException catch (error, stackTrace) {
      if (error.code.trim().toLowerCase() == 'permission-denied') {
        try {
          return await _reactivateMembershipViaFunction(
            membershipId: normalizedMembershipId,
            tenantId: currentMembership?.tenantId,
            optimisticSource: currentMembership,
          );
        } on StateError catch (fallbackError, fallbackStackTrace) {
          _logReactivationFailure(
            tenantId: currentMembership?.tenantId ?? '',
            membershipId: normalizedMembershipId,
            actorUid: actorUidForAudit,
            targetUid: currentMembership?.uid ?? '',
            failureCode: 'fallback_state_error',
            failureDetail: fallbackError.message.toString(),
            stackTrace: fallbackStackTrace,
          );
          throw StateError(
            'Falha Firestore ao reativar (${error.code}) e fallback HTTP falhou: '
            '${fallbackError.message}',
          );
        } catch (fallbackError, fallbackStackTrace) {
          _logReactivationFailure(
            tenantId: currentMembership?.tenantId ?? '',
            membershipId: normalizedMembershipId,
            actorUid: actorUidForAudit,
            targetUid: currentMembership?.uid ?? '',
            failureCode: 'fallback_unexpected_${fallbackError.runtimeType}',
            failureDetail: fallbackError.toString(),
            stackTrace: fallbackStackTrace,
          );
          throw StateError(
            'Falha Firestore ao reativar (${error.code}) e fallback HTTP retornou erro inesperado.',
          );
        }
      }

      _logReactivationFailure(
        tenantId: currentMembership?.tenantId ?? '',
        membershipId: normalizedMembershipId,
        actorUid: actorUidForAudit,
        targetUid: currentMembership?.uid ?? '',
        failureCode: 'firestore_${error.code}_stage_membership_update',
        failureDetail: error.message ?? error.toString(),
        stackTrace: stackTrace,
      );
      throw StateError(
        'Falha Firestore ao reativar (${error.code}). '
        '${_humanReadableFirebaseMessage(error)} '
        '[tenantId=${currentMembership?.tenantId ?? 'unknown'} membershipId=$normalizedMembershipId actorUid=$actorUidForAudit]',
      );
    } on StateError catch (error, stackTrace) {
      _logReactivationFailure(
        tenantId: currentMembership?.tenantId ?? '',
        membershipId: normalizedMembershipId,
        actorUid: actorUidForAudit,
        targetUid: currentMembership?.uid ?? '',
        failureCode: 'state_error',
        failureDetail: error.message.toString(),
        stackTrace: stackTrace,
      );
      rethrow;
    } catch (error, stackTrace) {
      _logReactivationFailure(
        tenantId: currentMembership?.tenantId ?? '',
        membershipId: normalizedMembershipId,
        actorUid: actorUidForAudit,
        targetUid: currentMembership?.uid ?? '',
        failureCode: 'unexpected_${error.runtimeType}',
        failureDetail: error.toString(),
        stackTrace: stackTrace,
      );
      throw StateError(
        'Erro inesperado ao reativar membership (${error.runtimeType}).',
      );
    }
  }

  Future<TenantMembership> _reactivateMembershipViaFunction({
    required String membershipId,
    String? tenantId,
    TenantMembership? optimisticSource,
  }) async {
    final currentUser = FirebaseAuth.instance.currentUser;
    if (currentUser == null) {
      throw StateError('Sessao expirada para fallback de reativacao.');
    }

    final idToken = await currentUser.getIdToken();
    final response = await http
        .post(
          Uri.parse(_reactivationFunctionUrl),
          headers: <String, String>{
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $idToken',
          },
          body: jsonEncode(<String, Object?>{
            'membershipId': membershipId,
            if ((tenantId ?? '').trim().isNotEmpty) 'tenantId': tenantId,
          }),
        )
        .timeout(const Duration(seconds: 40));

    final payload = _decodeJsonMap(response.body);
    if (response.statusCode != 200) {
      throw StateError(
        _readFunctionErrorMessage(
          payload,
          fallback:
              'Falha no fallback HTTP de reativacao (HTTP ${response.statusCode}).',
        ),
      );
    }

    try {
      final refreshed = await loadById(membershipId);
      if (refreshed != null && refreshed.isActive) {
        return refreshed;
      }
    } on FirebaseException {
      // Ignore read-after-write failures and use payload/optimistic fallback.
    }

    final fallbackMembershipData = payload['membership'];
    if (fallbackMembershipData is Map) {
      final normalized = fallbackMembershipData.map(
        (key, value) => MapEntry(key.toString(), value),
      );
      final membership = TenantMembership.fromMap(normalized);
      if (membership.isActive) {
        return membership;
      }
    }

    if (optimisticSource != null) {
      return optimisticSource.reactivate(lastSyncedAt: DateTime.now().toUtc());
    }

    throw StateError(
      'Fallback HTTP retornou sucesso sem refletir membership ativo no cliente.',
    );
  }

  Map<String, dynamic> _decodeJsonMap(String body) {
    if (body.trim().isEmpty) {
      return <String, dynamic>{};
    }

    final decoded = jsonDecode(body);
    if (decoded is Map<String, dynamic>) {
      return decoded;
    }

    if (decoded is Map) {
      return decoded.map((key, value) => MapEntry(key.toString(), value));
    }

    return <String, dynamic>{};
  }

  String _readFunctionErrorMessage(
    Map<String, dynamic> payload, {
    required String fallback,
  }) {
    final message = (payload['message'] ?? '').toString().trim();
    if (message.isNotEmpty) {
      return message;
    }

    final error = (payload['error'] ?? '').toString().trim();
    if (error.isNotEmpty) {
      return '$fallback [$error]';
    }

    return fallback;
  }

  Future<void> _tryApplyReactivationSideEffects({
    required TenantMembership previous,
    required TenantMembership updated,
    required _AuditActorIdentity actorIdentity,
    String? reason,
  }) async {
    try {
      await _firestore.runTransaction((tx) async {
        await _applyHierarchyAggregateDelta(
          tx: tx,
          previous: previous,
          next: updated,
        );
      });
    } on FirebaseException catch (error, stackTrace) {
      _logReactivationFailure(
        tenantId: updated.tenantId,
        membershipId: updated.membershipId,
        actorUid: actorIdentity.uid,
        targetUid: updated.uid,
        failureCode: 'side_effect_hierarchy_${error.code}',
        failureDetail: error.message ?? error.toString(),
        stackTrace: stackTrace,
      );
    } catch (error, stackTrace) {
      _logReactivationFailure(
        tenantId: updated.tenantId,
        membershipId: updated.membershipId,
        actorUid: actorIdentity.uid,
        targetUid: updated.uid,
        failureCode: 'side_effect_hierarchy_${error.runtimeType}',
        failureDetail: error.toString(),
        stackTrace: stackTrace,
      );
    }

    try {
      await _writeAudit(
        tenantId: updated.tenantId,
        membershipId: updated.membershipId,
        action: 'membership_reactivated',
        actorUid: actorIdentity.uid,
        actorLabel: actorIdentity.label,
        actorEmail: actorIdentity.email,
        details: {'reason': reason},
      );
    } on FirebaseException catch (error, stackTrace) {
      _logReactivationFailure(
        tenantId: updated.tenantId,
        membershipId: updated.membershipId,
        actorUid: actorIdentity.uid,
        targetUid: updated.uid,
        failureCode: 'side_effect_audit_${error.code}',
        failureDetail: error.message ?? error.toString(),
        stackTrace: stackTrace,
      );
    } catch (error, stackTrace) {
      _logReactivationFailure(
        tenantId: updated.tenantId,
        membershipId: updated.membershipId,
        actorUid: actorIdentity.uid,
        targetUid: updated.uid,
        failureCode: 'side_effect_audit_${error.runtimeType}',
        failureDetail: error.toString(),
        stackTrace: stackTrace,
      );
    }
  }

  Future<TenantMembership> reactivateMembershipByActor({
    required String membershipId,
    required String actorUid,
  }) async {
    final normalizedMembershipId = membershipId.trim();
    final normalizedActorUid = actorUid.trim();
    try {
      final target = await loadById(normalizedMembershipId);
      if (target == null) {
        throw StateError(
          'Membership nao encontrado. [membershipId=$normalizedMembershipId]',
        );
      }

      if (!await _canActorManageTarget(
        tenantId: target.tenantId,
        actorUid: normalizedActorUid,
        target: target,
      )) {
        final actorDebug = await _loadActorPermissionDebug(
          tenantId: target.tenantId,
          actorUid: normalizedActorUid,
        );
        throw StateError(
          'Actor sem permissao para reativar este membership. '
          '[tenantId=${target.tenantId} actorUid=$normalizedActorUid actorPlatformRole=${actorDebug['platformRole']} actorTenantRole=${actorDebug['tenantRole']} actorTenantState=${actorDebug['tenantState']} targetRole=${target.role} targetUid=${target.uid}]',
        );
      }

      return await reactivateMembership(
        membershipId: normalizedMembershipId,
        reactivatedByUid: normalizedActorUid,
        reason: 'Reativado por governança do tenant.',
      );
    } on FirebaseException catch (error) {
      if (error.code.trim().toLowerCase() == 'permission-denied') {
        return await _reactivateMembershipViaFunction(
          membershipId: normalizedMembershipId,
        );
      }
      rethrow;
    }
  }

  Future<TenantMembership> leaveTenant({
    required String membershipId,
    required String actorUid,
  }) async {
    final target = await loadById(membershipId);
    if (target == null) {
      throw StateError('Membership nao encontrado.');
    }

    if (target.uid != actorUid) {
      throw StateError('Somente o proprio usuario pode sair deste tenant.');
    }

    final actorRole = target.role.trim().toLowerCase();
    if (actorRole == 'owner') {
      throw StateError('Owner nao pode sair via autoatendimento.');
    }

    return revokeMembership(
      membershipId: membershipId,
      revokedByUid: actorUid,
      reason: 'Saida voluntaria do usuario no app.',
    );
  }

  Future<TenantMembership> changeRole({
    required String membershipId,
    required String newRole,
    required String changedByUid,
  }) async {
    final normalizedRole = newRole.trim().toLowerCase();
    if (!_allowedRoles.contains(normalizedRole)) {
      throw StateError('Perfil invalido para membership.');
    }

    final current = await loadById(membershipId);
    if (current == null) {
      throw StateError('Membership nao encontrado.');
    }

    if (current.role.trim().toLowerCase() == normalizedRole) {
      return current;
    }

    final updated = await _firestore.runTransaction<TenantMembership>((
      tx,
    ) async {
      final membershipRef = _firestore
          .collection('tenant_memberships')
          .doc(membershipId);
      final snapshot = await tx.get(membershipRef);
      if (!snapshot.exists) {
        throw StateError('Membership nao encontrado.');
      }

      final currentData = snapshot.data() ?? <String, dynamic>{};
      currentData.putIfAbsent('membershipId', () => snapshot.id);
      final currentInTx = TenantMembership.fromMap(currentData);
      final roleInTx = currentInTx.role.trim().toLowerCase();
      if (roleInTx == normalizedRole) {
        return currentInTx;
      }

      final updatedInTx = currentInTx.copyWith(
        role: normalizedRole,
        ownerId: _ownerIdForRole(current: currentInTx, role: normalizedRole),
        gerenteId: _gerenteIdForRole(
          current: currentInTx,
          role: normalizedRole,
        ),
        representanteId: _representanteIdForRole(
          current: currentInTx,
          role: normalizedRole,
        ),
        vendedorId: _vendedorIdForRole(
          current: currentInTx,
          role: normalizedRole,
        ),
      );

      await _applyHierarchyAggregateDelta(
        tx: tx,
        previous: currentInTx,
        next: updatedInTx,
      );

      tx.set(membershipRef, updatedInTx.toMap(), SetOptions(merge: true));
      return updatedInTx;
    });

    await _writeHierarchyMovement(
      tenantId: updated.tenantId,
      subjectUid: updated.uid,
      subjectRole: updated.role,
      fromMembership: current,
      toMembership: updated,
      reason:
          'membership_role_changed:${current.role.trim().toLowerCase()}->${updated.role.trim().toLowerCase()}',
      actorUid: changedByUid,
    );

    final actorIdentity = await _resolveAuditActorIdentity(changedByUid);

    await _writeAudit(
      tenantId: updated.tenantId,
      membershipId: updated.membershipId,
      action: 'membership_role_changed',
      actorUid: actorIdentity.uid,
      actorLabel: actorIdentity.label,
      actorEmail: actorIdentity.email,
      details: {'oldRole': current.role, 'newRole': updated.role},
    );

    return updated;
  }

  Future<TenantMembership> changeRoleByActor({
    required String membershipId,
    required String newRole,
    required String actorUid,
  }) async {
    final target = await loadById(membershipId);
    if (target == null) {
      throw StateError('Membership nao encontrado.');
    }

    if (!await _canActorManageTarget(
      tenantId: target.tenantId,
      actorUid: actorUid,
      target: target,
    )) {
      throw StateError('Actor sem permissao para alterar este membership.');
    }

    final normalizedRequestedRole = newRole.trim().toLowerCase();
    if (normalizedRequestedRole != 'owner') {
      await _assertLastOwnerWillRemain(
        tenantId: target.tenantId,
        targetMembership: target,
        operationLabel: 'alterar perfil do owner',
      );
    }

    await _assertRoleChangeKeepsHierarchy(
      current: target,
      requestedRole: newRole,
    );

    return changeRole(
      membershipId: membershipId,
      newRole: newRole,
      changedByUid: actorUid,
    );
  }

  Future<Map<String, bool>> loadGovernancePolicy(String tenantId) async {
    final tenantDoc = await _firestore
        .collection('tenants')
        .doc(tenantId)
        .get();
    if (!tenantDoc.exists) {
      return _defaultGovernancePolicy();
    }

    final data = tenantDoc.data() ?? <String, dynamic>{};
    final policy =
        data['policy'] as Map<String, dynamic>? ?? <String, dynamic>{};
    return {
      'allowManagerDisableRepresentative':
          policy['allowManagerDisableRepresentative'] as bool? ?? false,
      'allowRepresentativeDisableSeller':
          policy['allowRepresentativeDisableSeller'] as bool? ?? true,
      'allowManagerSendInvites':
          policy['allowManagerSendInvites'] as bool? ?? false,
      'allowRepresentativeSendInvites':
          policy['allowRepresentativeSendInvites'] as bool? ?? false,
      // Personal workspace is controlled by user preference, not tenant policy.
      'allowPersonalWorkspace': true,
    };
  }

  Future<void> updateGovernancePolicy({
    required String tenantId,
    required bool allowManagerDisableRepresentative,
    required bool allowRepresentativeDisableSeller,
    required bool allowManagerSendInvites,
    required bool allowRepresentativeSendInvites,
    required bool allowPersonalWorkspace,
    required String updatedByUid,
  }) async {
    final actorIdentity = await _resolveAuditActorIdentity(updatedByUid);
    await _firestore.collection('tenants').doc(tenantId).set({
      'policy': {
        'allowManagerDisableRepresentative': allowManagerDisableRepresentative,
        'allowRepresentativeDisableSeller': allowRepresentativeDisableSeller,
        'allowManagerSendInvites': allowManagerSendInvites,
        'allowRepresentativeSendInvites': allowRepresentativeSendInvites,
        // Keep as true for backward compatibility with existing documents.
        'allowPersonalWorkspace': true,
      },
      'updatedAt': DateTime.now().toIso8601String(),
    }, SetOptions(merge: true));

    await _writeAudit(
      tenantId: tenantId,
      membershipId: '',
      action: 'tenant_policy_updated',
      actorUid: actorIdentity.uid,
      actorLabel: actorIdentity.label,
      actorEmail: actorIdentity.email,
      details: {
        'allowManagerDisableRepresentative': allowManagerDisableRepresentative,
        'allowRepresentativeDisableSeller': allowRepresentativeDisableSeller,
        'allowManagerSendInvites': allowManagerSendInvites,
        'allowRepresentativeSendInvites': allowRepresentativeSendInvites,
        'allowPersonalWorkspace': true,
      },
    );
  }

  Future<void> _writeHierarchyMovement({
    required String tenantId,
    required String subjectUid,
    required String subjectRole,
    required TenantMembership fromMembership,
    required TenantMembership toMembership,
    required String reason,
    required String actorUid,
  }) async {
    final movementRef = _firestore
        .collection('tenant_hierarchy_movements')
        .doc();
    final now = DateTime.now().toIso8601String();

    await movementRef.set({
      'movementId': movementRef.id,
      'tenantId': tenantId,
      'subjectUid': subjectUid,
      'subjectRole': subjectRole,
      'fromOwnerId': fromMembership.ownerId,
      'fromGerenteId': fromMembership.gerenteId,
      'fromRepresentanteId': fromMembership.representanteId,
      'fromVendedorId': fromMembership.vendedorId,
      'toOwnerId': toMembership.ownerId,
      'toGerenteId': toMembership.gerenteId,
      'toRepresentanteId': toMembership.representanteId,
      'toVendedorId': toMembership.vendedorId,
      'reason': reason,
      'actorUid': actorUid,
      'createdAt': now,
    });
  }

  Future<TenantMembership> syncMembershipState({
    required String membershipId,
    required bool activeInErp,
    String? revokedByUid,
    String? reason,
  }) async {
    if (activeInErp) {
      return reactivateMembership(
        membershipId: membershipId,
        reactivatedByUid: revokedByUid ?? 'erp_sync',
        reason: reason ?? 'Reativado por sincronização do ERP.',
      );
    }

    return revokeMembership(
      membershipId: membershipId,
      revokedByUid: revokedByUid ?? 'erp_sync',
      reason: reason ?? 'Desligamento detectado no ERP.',
    );
  }

  String _ownerIdForRole({
    required TenantMembership current,
    required String role,
  }) {
    if (role == 'owner') {
      return current.uid;
    }

    if (role == 'vendedor' && current.ownerId.trim().isEmpty) {
      return '';
    }

    if (current.ownerId.trim().isNotEmpty) {
      return current.ownerId;
    }

    return current.uid;
  }

  String _gerenteIdForRole({
    required TenantMembership current,
    required String role,
  }) {
    if (role == 'owner' || role == 'gerente') {
      return current.uid;
    }

    if (role == 'representante') {
      if (current.gerenteId.trim().isNotEmpty) {
        return current.gerenteId;
      }
      if (current.ownerId.trim().isNotEmpty) {
        return current.ownerId;
      }
      return current.uid;
    }

    if (role == 'vendedor') {
      if (current.ownerId.trim().isEmpty) {
        return '';
      }
      if (current.gerenteId.trim().isNotEmpty) {
        return current.gerenteId;
      }
      return current.ownerId;
    }

    return current.gerenteId;
  }

  String _representanteIdForRole({
    required TenantMembership current,
    required String role,
  }) {
    if (role == 'owner' || role == 'gerente' || role == 'representante') {
      return current.uid;
    }

    if (role == 'vendedor') {
      if (current.ownerId.trim().isEmpty) {
        return '';
      }
      if (current.representanteId.trim().isNotEmpty) {
        return current.representanteId;
      }
      return current.uid;
    }

    return current.representanteId;
  }

  String _vendedorIdForRole({
    required TenantMembership current,
    required String role,
  }) {
    if (role == 'owner' || role == 'gerente' || role == 'representante') {
      return current.uid;
    }

    if (role == 'vendedor') {
      return current.uid;
    }

    return current.vendedorId;
  }

  Future<void> _writeAudit({
    required String tenantId,
    required String membershipId,
    required String action,
    required String actorUid,
    String? actorLabel,
    String? actorEmail,
    Map<String, Object?>? details,
  }) {
    final payload = <String, Object?>{
      'tenantId': tenantId,
      'membershipId': membershipId,
      'action': action,
      'actorUid': actorUid,
      'details': details,
      'createdAt': DateTime.now().toIso8601String(),
    };
    if (actorLabel != null && actorLabel.trim().isNotEmpty) {
      payload['actorLabel'] = actorLabel.trim();
    }
    if (actorEmail != null && actorEmail.trim().isNotEmpty) {
      payload['actorEmail'] = actorEmail.trim();
    }
    return _firestore.collection('tenant_membership_audit').add(payload);
  }

  void _setAuditInTransaction({
    required Transaction tx,
    required String tenantId,
    required String membershipId,
    required String action,
    required String actorUid,
    String? actorLabel,
    String? actorEmail,
    Map<String, Object?>? details,
  }) {
    final auditRef = _firestore.collection('tenant_membership_audit').doc();
    final payload = <String, Object?>{
      'tenantId': tenantId,
      'membershipId': membershipId,
      'action': action,
      'actorUid': actorUid,
      'details': details,
      'createdAt': DateTime.now().toIso8601String(),
    };
    if (actorLabel != null && actorLabel.trim().isNotEmpty) {
      payload['actorLabel'] = actorLabel.trim();
    }
    if (actorEmail != null && actorEmail.trim().isNotEmpty) {
      payload['actorEmail'] = actorEmail.trim();
    }
    tx.set(auditRef, payload);
  }

  Future<_AuditActorIdentity> _resolveAuditActorIdentity(
    String actorUid,
  ) async {
    final normalizedUid = actorUid.trim();
    if (normalizedUid.isEmpty) {
      return const _AuditActorIdentity(uid: 'unknown', label: 'Desconhecido');
    }

    if (normalizedUid == 'system') {
      return const _AuditActorIdentity(uid: 'system', label: 'Sistema');
    }

    if (normalizedUid == 'erp_sync') {
      return const _AuditActorIdentity(
        uid: 'erp_sync',
        label: 'Sincronização ERP',
      );
    }

    try {
      final userDoc = await _firestore
          .collection('usuarios')
          .doc(normalizedUid)
          .get();
      final userData = userDoc.data() ?? <String, dynamic>{};
      final displayName =
          (userData['displayName'] ??
                  userData['userName'] ??
                  userData['nome'] ??
                  '')
              .toString()
              .trim();
      final email = (userData['email'] ?? userData['userEmail'] ?? '')
          .toString()
          .trim();

      if (displayName.isNotEmpty && email.isNotEmpty) {
        return _AuditActorIdentity(
          uid: normalizedUid,
          label: '$displayName <$email>',
          email: email,
        );
      }

      if (displayName.isNotEmpty) {
        return _AuditActorIdentity(
          uid: normalizedUid,
          label: displayName,
          email: email.isEmpty ? null : email,
        );
      }

      if (email.isNotEmpty) {
        return _AuditActorIdentity(
          uid: normalizedUid,
          label: email,
          email: email,
        );
      }
    } catch (_) {
      // Best effort: fallback to uid when profile lookup is unavailable.
    }

    return _AuditActorIdentity(uid: normalizedUid, label: normalizedUid);
  }

  Future<bool> _canActorManageTarget({
    required String tenantId,
    required String actorUid,
    required TenantMembership target,
  }) async {
    if (target.uid == actorUid) {
      return false;
    }

    final actorUserDoc = await _firestore
        .collection('usuarios')
        .doc(actorUid)
        .get();
    final actorUserData = actorUserDoc.data() ?? <String, dynamic>{};
    final platformRole = (actorUserData['platformRole'] ?? '')
        .toString()
        .trim()
        .toLowerCase();
    if (platformRole == 'platform_admin') {
      return true;
    }

    final actorSnapshot = await _firestore
        .collection('tenant_memberships')
        .where('tenantId', isEqualTo: tenantId)
        .where('uid', isEqualTo: actorUid)
        .where('ativo', isEqualTo: true)
        .where('state', isEqualTo: 'active')
        .limit(1)
        .get();

    if (actorSnapshot.docs.isEmpty) {
      return false;
    }

    final actorRole = (actorSnapshot.docs.first.data()['role'] ?? '')
        .toString()
        .toLowerCase();
    final actorData = actorSnapshot.docs.first.data();
    final targetRole = target.role.trim().toLowerCase();
    final tenantDoc = await _firestore
        .collection('tenants')
        .doc(tenantId)
        .get();
    final workspaceType = _resolveWorkspaceType(
      tenantDoc.data() ?? <String, dynamic>{},
      membershipWorkspaceType: actorData['workspaceType']?.toString(),
    );
    final policy = await loadGovernancePolicy(tenantId);

    if (workspaceType == 'rep_workspace') {
      if (actorRole == 'owner') {
        return targetRole != 'owner' && target.ownerId == actorUid;
      }

      if (actorRole == 'representante') {
        return policy['allowRepresentativeDisableSeller'] == true &&
            targetRole == 'vendedor' &&
            target.representanteId == actorUid &&
            target.gerenteId == (actorData['gerenteId'] ?? '').toString() &&
            target.ownerId == (actorData['ownerId'] ?? '').toString();
      }

      return false;
    }

    if (workspaceType == 'brand_owner_workspace' && actorRole == 'owner') {
      final targetBelongsToOwner = target.ownerId == actorUid;
      return targetRole != 'owner' && targetBelongsToOwner;
    }

    if (workspaceType == 'brand_owner_workspace' && actorRole == 'gerente') {
      return policy['allowManagerDisableRepresentative'] == true &&
          targetRole == 'representante' &&
          target.gerenteId == actorUid &&
          target.ownerId == (actorData['ownerId'] ?? '').toString();
    }

    if (workspaceType == 'brand_owner_workspace' &&
        actorRole == 'representante') {
      return policy['allowRepresentativeDisableSeller'] == true &&
          targetRole == 'vendedor' &&
          target.representanteId == actorUid &&
          target.gerenteId == (actorData['gerenteId'] ?? '').toString() &&
          target.ownerId == (actorData['ownerId'] ?? '').toString();
    }

    return false;
  }

  Future<void> _assertNoActiveSubordinates(TenantMembership target) async {
    final normalizedRole = target.role.trim().toLowerCase();
    if (normalizedRole != 'gerente' && normalizedRole != 'representante') {
      return;
    }

    final hasTrackedSubordinates =
        target.activeSubordinateCount > 0 ||
        target.activeSellerChildrenCount > 0 ||
        target.activeRepresentativeChildrenCount > 0;
    if (hasTrackedSubordinates) {
      if (normalizedRole == 'gerente') {
        throw StateError(
          'Nao e possivel inativar ou alterar gerente com equipe ativa. Realoque representantes/vendedores antes.',
        );
      }
      throw StateError(
        'Nao e possivel inativar ou alterar representante com vendedores ativos. Realoque vendedores antes.',
      );
    }

    final query = _firestore
        .collection('tenant_memberships')
        .where('tenantId', isEqualTo: target.tenantId)
        .where('ativo', isEqualTo: true)
        .where('state', isEqualTo: 'active')
        .where(
          normalizedRole == 'gerente' ? 'gerenteId' : 'representanteId',
          isEqualTo: target.uid,
        );

    final snapshot = await query.get();
    final hasSubordinate = snapshot.docs.any((doc) {
      final data = doc.data();
      final uid = (data['uid'] ?? '').toString();
      if (uid == target.uid) {
        return false;
      }
      final role = (data['role'] ?? '').toString().trim().toLowerCase();
      if (normalizedRole == 'gerente') {
        return role == 'representante' || role == 'vendedor';
      }
      return role == 'vendedor';
    });

    if (!hasSubordinate) {
      return;
    }

    if (normalizedRole == 'gerente') {
      throw StateError(
        'Nao e possivel inativar ou alterar gerente com equipe ativa. Realoque representantes/vendedores antes.',
      );
    }

    throw StateError(
      'Nao e possivel inativar ou alterar representante com vendedores ativos. Realoque vendedores antes.',
    );
  }

  Future<void> _assertRoleChangeKeepsHierarchy({
    required TenantMembership current,
    required String requestedRole,
  }) async {
    final normalizedCurrentRole = current.role.trim().toLowerCase();
    final normalizedRequestedRole = requestedRole.trim().toLowerCase();
    if (normalizedCurrentRole == normalizedRequestedRole) {
      return;
    }

    if (normalizedCurrentRole == 'gerente' ||
        normalizedCurrentRole == 'representante') {
      await _assertNoActiveSubordinates(current);
    }
  }

  Future<void> _assertLastOwnerWillRemain({
    required String tenantId,
    required TenantMembership targetMembership,
    required String operationLabel,
  }) async {
    if (!targetMembership.isActive) {
      return;
    }

    final normalizedRole = targetMembership.role.trim().toLowerCase();
    if (normalizedRole != 'owner') {
      return;
    }

    final activeOwners = await _loadActiveOwnersForTenant(tenantId);
    var activeOwnersExcludingTarget = 0;
    for (final owner in activeOwners) {
      if (owner.uid.trim() != targetMembership.uid.trim()) {
        activeOwnersExcludingTarget += 1;
      }
    }

    if (activeOwnersExcludingTarget > 0) {
      return;
    }

    throw StateError(
      'Nao e permitido $operationLabel o ultimo owner ativo deste workspace. Transfira ownership antes de continuar.',
    );
  }

  Future<List<TenantMembership>> _loadActiveOwnersForTenant(
    String tenantId,
  ) async {
    final snapshot = await _firestore
        .collection('tenant_memberships')
        .where('tenantId', isEqualTo: tenantId)
        .where('ativo', isEqualTo: true)
        .get();

    return snapshot.docs
        .map((doc) {
          final data = doc.data();
          data.putIfAbsent('membershipId', () => doc.id);
          return TenantMembership.fromMap(data);
        })
        .where((membership) {
          if (!membership.isActive) {
            return false;
          }
          if (membership.isInInactivityPeriod()) {
            return false;
          }
          return membership.role.trim().toLowerCase() == 'owner';
        })
        .toList(growable: false);
  }

  Future<void> _applyHierarchyAggregateDelta({
    required Transaction tx,
    required TenantMembership previous,
    required TenantMembership next,
  }) async {
    final deltasByParentUid = <String, _AggregateDelta>{};

    void applyDelta(TenantMembership membership, int signal) {
      if (!membership.isActive) {
        return;
      }

      final role = membership.role.trim().toLowerCase();
      if (role == 'vendedor') {
        final parentUid = membership.representanteId.trim();
        if (parentUid.isEmpty || parentUid == membership.uid) {
          return;
        }
        final delta = deltasByParentUid.putIfAbsent(
          parentUid,
          () => _AggregateDelta(),
        );
        delta.sellerChildren += signal;
        return;
      }

      if (role == 'representante') {
        final parentUid = membership.gerenteId.trim();
        if (parentUid.isEmpty || parentUid == membership.uid) {
          return;
        }
        final delta = deltasByParentUid.putIfAbsent(
          parentUid,
          () => _AggregateDelta(),
        );
        delta.representativeChildren += signal;
      }
    }

    applyDelta(previous, -1);
    applyDelta(next, 1);

    for (final entry in deltasByParentUid.entries) {
      final parentUid = entry.key;
      final delta = entry.value;
      if (delta.sellerChildren == 0 && delta.representativeChildren == 0) {
        continue;
      }

      final parentMembershipId = '${next.tenantId}_$parentUid';
      final parentRef = _firestore
          .collection('tenant_memberships')
          .doc(parentMembershipId);
      final parentSnapshot = await tx.get(parentRef);
      if (!parentSnapshot.exists) {
        continue;
      }

      final parentData = parentSnapshot.data() ?? <String, dynamic>{};
      parentData.putIfAbsent('membershipId', () => parentSnapshot.id);
      final parent = TenantMembership.fromMap(parentData);
      final parentRole = parent.role.trim().toLowerCase();

      // Owner aggregate counters are not used for governance checks and
      // updating owner membership docs from this flow can be blocked by
      // Firestore rules in client-side transactions.
      if (parentRole == 'owner') {
        continue;
      }

      var sellerCount = parent.activeSellerChildrenCount;
      var representativeCount = parent.activeRepresentativeChildrenCount;

      if (parentRole == 'representante') {
        sellerCount = _clampToNonNegative(sellerCount + delta.sellerChildren);
      }

      if (parentRole == 'gerente') {
        representativeCount = _clampToNonNegative(
          representativeCount + delta.representativeChildren,
        );
      }

      final subordinateCount = _clampToNonNegative(
        sellerCount + representativeCount,
      );

      tx.set(parentRef, {
        'activeSellerChildrenCount': sellerCount,
        'activeRepresentativeChildrenCount': representativeCount,
        'activeSubordinateCount': subordinateCount,
      }, SetOptions(merge: true));
    }
  }

  int _clampToNonNegative(int value) {
    if (value < 0) {
      return 0;
    }
    return value;
  }

  Future<Map<String, String>> _loadActorPermissionDebug({
    required String tenantId,
    required String actorUid,
  }) async {
    final userDoc = await _firestore.collection('usuarios').doc(actorUid).get();
    final userData = userDoc.data() ?? <String, dynamic>{};
    final platformRole = (userData['platformRole'] ?? '').toString().trim();

    final membershipSnapshot = await _firestore
        .collection('tenant_memberships')
        .where('tenantId', isEqualTo: tenantId)
        .where('uid', isEqualTo: actorUid)
        .limit(1)
        .get();

    if (membershipSnapshot.docs.isEmpty) {
      return {
        'platformRole': platformRole.isEmpty ? 'none' : platformRole,
        'tenantRole': 'none',
        'tenantState': 'membership_not_found',
      };
    }

    final membershipData = membershipSnapshot.docs.first.data();
    final tenantRole = (membershipData['role'] ?? '').toString().trim();
    final ativo = membershipData['ativo'] == true;
    final state = (membershipData['state'] ?? '').toString().trim();
    return {
      'platformRole': platformRole.isEmpty ? 'none' : platformRole,
      'tenantRole': tenantRole.isEmpty ? 'none' : tenantRole,
      'tenantState': 'ativo=$ativo,state=${state.isEmpty ? 'empty' : state}',
    };
  }

  void _logReactivationFailure({
    required String tenantId,
    required String membershipId,
    required String actorUid,
    required String targetUid,
    required String failureCode,
    required String failureDetail,
    StackTrace? stackTrace,
  }) {
    developer.log(
      'reactivateMembership_failed '
      'tenantId=$tenantId membershipId=$membershipId actorUid=$actorUid '
      'targetUid=$targetUid failureCode=$failureCode detail=$failureDetail',
      name: 'TenantMembershipService',
      error: failureDetail,
      stackTrace: stackTrace,
    );
  }

  String _humanReadableFirebaseMessage(FirebaseException error) {
    final message = (error.message ?? '').trim();
    if (message.isNotEmpty) {
      return message;
    }

    switch (error.code.trim().toLowerCase()) {
      case 'permission-denied':
        return 'Permissao negada pela regra do Firestore para este perfil.';
      case 'unauthenticated':
        return 'Sessao expirada ou usuario nao autenticado.';
      case 'failed-precondition':
        return 'Pre-condicao invalida para concluir a reativacao.';
      default:
        return 'Falha sem detalhe adicional retornado pelo Firestore.';
    }
  }

  Map<String, bool> _defaultGovernancePolicy() {
    return {
      'allowManagerDisableRepresentative': false,
      'allowRepresentativeDisableSeller': true,
      'allowManagerSendInvites': false,
      'allowRepresentativeSendInvites': false,
      'allowPersonalWorkspace': true,
    };
  }
}

class _AggregateDelta {
  int sellerChildren = 0;
  int representativeChildren = 0;
}

class _AuditActorIdentity {
  const _AuditActorIdentity({
    required this.uid,
    required this.label,
    this.email,
  });

  final String uid;
  final String label;
  final String? email;
}

class _ReactivationTransition {
  const _ReactivationTransition({
    required this.previous,
    required this.updated,
  });

  final TenantMembership previous;
  final TenantMembership updated;
}
