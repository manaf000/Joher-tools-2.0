import type { UserRole } from '../types/database';

/**
 * Full-access mode respects active team roles while RLS remains enforced by Supabase.
 */
export const FULL_ACCESS_ALL_ROLES = true;

export interface RolePermissions {
  allowUnassignedRole: boolean;
  canAccessRoute: (allowedRoles?: UserRole[]) => boolean;
  showFullDashboard: boolean;
  canCreateSale: boolean;
  canManageSalesDocs: boolean;
  canCancelOrder: boolean;
  canRecordPayment: boolean;
  canVoidOrReverse: boolean;
  canDeleteSales: boolean;
  canEditCustomers: boolean;
  canSeeCustomerStatement: boolean;
  canManageProducts: boolean;
  canManageTools: boolean;
  canDeleteExpenses: boolean;
  canManageSettings: boolean;
  canImport: boolean;
}

export function getPermissions(role: UserRole | null): RolePermissions {
  if (FULL_ACCESS_ALL_ROLES) {
    return {
      allowUnassignedRole: true,
      canAccessRoute: () => true,
      showFullDashboard: true,
      canCreateSale: true,
      canManageSalesDocs: true,
      canCancelOrder: true,
      canRecordPayment: true,
      canVoidOrReverse: true,
      canDeleteSales: true,
      canEditCustomers: true,
      canSeeCustomerStatement: true,
      canManageProducts: true,
      canManageTools: true,
      canDeleteExpenses: true,
      canManageSettings: true,
      canImport: true,
    };
  }

  const isOwnerOrManager = role === 'owner' || role === 'manager';

  return {
    allowUnassignedRole: false,
    canAccessRoute: (allowedRoles) =>
      role !== null && (!allowedRoles || allowedRoles.includes(role)),
    showFullDashboard: role !== null && role !== 'staff',
    canCreateSale: role !== 'accountant',
    canManageSalesDocs: role !== 'accountant',
    canCancelOrder: isOwnerOrManager,
    canRecordPayment: role === 'owner' || role === 'manager' || role === 'accountant',
    canVoidOrReverse: isOwnerOrManager,
    canDeleteSales: isOwnerOrManager,
    canEditCustomers: role === 'owner' || role === 'manager' || role === 'accountant',
    canSeeCustomerStatement: role !== 'staff',
    canManageProducts: isOwnerOrManager,
    canManageTools: isOwnerOrManager,
    canDeleteExpenses: isOwnerOrManager,
    canManageSettings: role === 'owner',
    canImport: isOwnerOrManager,
  };
}
