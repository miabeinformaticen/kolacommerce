export type Role = 'owner' | 'manager' | 'cashier' | 'stock_clerk';

export const PERMISSIONS = {
  COMPANY_MANAGE: 'company.manage',
  STORES_MANAGE: 'stores.manage',
  USERS_MANAGE: 'users.manage',
  CATALOG_READ: 'catalog.read',
  CATALOG_WRITE: 'catalog.write',
  INVENTORY_READ: 'inventory.read',
  INVENTORY_ADJUST: 'inventory.adjust',
  INVENTORY_TRANSFER: 'inventory.transfer',
  PURCHASING_READ: 'purchasing.read',
  PURCHASING_WRITE: 'purchasing.write',
  CUSTOMERS_READ: 'customers.read',
  CUSTOMERS_WRITE: 'customers.write',
  POS_SELL: 'pos.sell',
  POS_DISCOUNT: 'pos.discount',
  POS_REFUND: 'pos.refund',
  CASH_MANAGE: 'cash.manage',
  FINANCE_READ: 'finance.read',
  REPORTS_EXPORT: 'reports.export',
  DOCUMENTS_MANAGE: 'documents.manage',
  INTELLIGENCE_READ: 'intelligence.read',
  AI_USE: 'ai.use',
  BILLING_MANAGE: 'billing.manage',
  API_KEYS_MANAGE: 'api_keys.manage',
} as const;

export const ROLE_DEFAULT_PERMISSIONS: Record<Role, string[]> = {
  owner: Object.values(PERMISSIONS),
  manager: [
    PERMISSIONS.STORES_MANAGE,
    PERMISSIONS.USERS_MANAGE,
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.CATALOG_WRITE,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.INVENTORY_TRANSFER,
    PERMISSIONS.PURCHASING_READ,
    PERMISSIONS.PURCHASING_WRITE,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.CUSTOMERS_WRITE,
    PERMISSIONS.POS_SELL,
    PERMISSIONS.POS_DISCOUNT,
    PERMISSIONS.POS_REFUND,
    PERMISSIONS.CASH_MANAGE,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.DOCUMENTS_MANAGE,
    PERMISSIONS.INTELLIGENCE_READ,
    PERMISSIONS.AI_USE,
  ],
  cashier: [
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.CUSTOMERS_WRITE,
    PERMISSIONS.POS_SELL,
    PERMISSIONS.CASH_MANAGE,
    PERMISSIONS.DOCUMENTS_MANAGE,
  ],
  stock_clerk: [
    PERMISSIONS.CATALOG_READ,
    PERMISSIONS.CATALOG_WRITE,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.INVENTORY_TRANSFER,
    PERMISSIONS.PURCHASING_READ,
    PERMISSIONS.PURCHASING_WRITE,
    PERMISSIONS.INTELLIGENCE_READ,
  ],
};

export function hasPermission(
  role: string,
  customPermissions: string[],
  required: string,
): boolean {
  if (role === 'owner') return true;
  const effective = new Set<string>([
    ...(ROLE_DEFAULT_PERMISSIONS[role as Role] ?? []),
    ...customPermissions,
  ]);
  return effective.has(required);
}

export function canAccessStore(
  role: string,
  storeIds: number[],
  targetStoreId?: number | null,
): boolean {
  if (!targetStoreId) return true;
  if (role === 'owner') return true;
  // An empty scope must not silently grant access to every store.
  if (!storeIds || storeIds.length === 0) return false;
  return storeIds.includes(targetStoreId);
}
