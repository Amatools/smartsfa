part of 'maintainer_console_page.dart';

enum _MaintainerConsoleTab {
  home,
  billing,
  clients,
  users,
  audit,
  impersonation,
  apiCheckout,
  stripe,
  asaas,
}

class _MaintainerBillingWorkspaceRow {
  const _MaintainerBillingWorkspaceRow({
    required this.workspace,
    required this.ownerMembership,
    required this.ownerAccount,
    required this.activeMembersCount,
  });

  final MaintainerTenantBillingWorkspace workspace;
  final MaintainerUserTenantMembership? ownerMembership;
  final MaintainerUserAccount? ownerAccount;
  final int activeMembersCount;
}

class _MaintainerBillingSeatTotals {
  const _MaintainerBillingSeatTotals({
    required this.totalSeats,
    required this.activeMembers,
    required this.regularMembers,
    required this.irregularMembers,
  });

  final int totalSeats;
  final int activeMembers;
  final int regularMembers;
  final int irregularMembers;
}

class _MaintainerManualSeatAdjustmentInput {
  const _MaintainerManualSeatAdjustmentInput({
    required this.includedSeats,
    required this.addonSeats,
    required this.overrideDays,
    required this.reason,
  });

  final int includedSeats;
  final int addonSeats;
  final int overrideDays;
  final String reason;
}

class _MaintainerBillingTablePageModel {
  const _MaintainerBillingTablePageModel({
    required this.totalRows,
    required this.maxPageIndex,
    required this.effectivePageIndex,
    required this.firstRowIndex,
    required this.pageRows,
    required this.pageStart,
    required this.pageEnd,
    required this.canGoPrevious,
    required this.canGoNext,
  });

  final int totalRows;
  final int maxPageIndex;
  final int effectivePageIndex;
  final int firstRowIndex;
  final List<_MaintainerBillingWorkspaceRow> pageRows;
  final int pageStart;
  final int pageEnd;
  final bool canGoPrevious;
  final bool canGoNext;
}

enum _MaintainerUserScope { clients, platformUsers }

enum _StripePlanSection { individual, representacoes, enterprise, outros }

class _StripeCatalogImportSelection {
  const _StripeCatalogImportSelection({
    required this.section,
    required this.productId,
    required this.productName,
    required this.priceId,
    required this.lookupKey,
    required this.priceNickname,
    required this.unitAmount,
    required this.currency,
    required this.recurringInterval,
    required this.recurringIntervalCount,
    required this.planDisplayAmount,
    required this.suggestedSlug,
  });

  final _StripePlanSection section;
  final String productId;
  final String productName;
  final String priceId;
  final String lookupKey;
  final String priceNickname;
  final int unitAmount;
  final String currency;
  final String recurringInterval;
  final int recurringIntervalCount;
  final String planDisplayAmount;
  final String suggestedSlug;
}

enum _MaintainerUserAction {
  editProfile,
  editPermissionMatrix,
  deleteUser,
  toggleAccount,
  requestDeleteAccount,
  grant7days,
  grant30days,
  normalizeBilling,
  suspendBilling,
}

enum _MaintainerBillingAction {
  grant7days,
  grant30days,
  normalizeBilling,
  adjustSeatsManual,
  reconcileAsaas,
  suspendBilling,
  clearPlanLink,
  requestCloseWorkspace,
  requestDeleteWorkspace,
}

enum _MaintainerUserSortField {
  user,
  uid,
  tenants,
  account,
  billing,
  graceUntil,
  updatedAt,
}
