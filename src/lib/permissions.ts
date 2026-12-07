import type { UserRole } from '../types/database';

/**
 * Temporary override granting full dashboard and operational access to all roles.
 * Set to false when role-specific permissions are ready to be enforced.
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
  canManageTools: boolean;
  canDeleteExpenses: boolean;
  canManageSettings: boolean;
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
      canManageTools: true,
      canDeleteExpenses: true,
      canManageSettings: true,
    };
  }

  return {
    allowUnassignedRole: false,
    canAccessRoute: (allowedRoles) =>
      role !== null && (!allowedRoles || allowedRoles.includes(role)),
    showFullDashboard: role !== null && role !== 'staff',
    canCreateSale: role !== 'accountant',
    canManageSalesDocs: role !== 'accountant',
    canCancelOrder: role === 'owner' || role === 'manager',
    canRecordPayment: role === 'owner' || role === 'manager' || role === 'accountant',
    canVoidOrReverse: role === 'owner' || role === 'manager',
    canDeleteSales: role === 'owner' || role === 'manager',
    canEditCustomers: role === 'owner' || role === 'manager' || role === 'accountant',
    canSeeCustomerStatement: role !== 'staff',
    canManageTools: role === 'owner' || role === 'manager',
    canDeleteExpenses: role === 'owner' || role === 'manager',
    canManageSettings: role === 'owner',
  };
}
