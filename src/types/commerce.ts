export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  preferredLanguage?: 'fr' | 'en';
}

export interface StoreRecord {
  id: number;
  companyId: number;
  code: string;
  name: string;
  storeType?: 'retail' | 'warehouse' | 'pos';
  parentWarehouseId?: number | null;
  managerUserId?: number | null;
  city: string;
  address: string;
  phone: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface CompanyRecord {
  id: number;
  name: string;
  legalName: string;
  rccm: string;
  nif: string;
  currency: string;
  country: string;
  city: string;
  address: string;
  phone: string;
  logoUrl?: string;
  documentFooter?: string;
  defaultDocLanguage?: 'fr' | 'en';
  aiProvider?: 'gemini' | 'local';
  loyaltyPointsPer1000: number;
  loyaltyPointValueFcfa: number;
}

export interface CompanyContext {
  company: CompanyRecord;
  role: 'owner' | 'manager' | 'cashier' | 'stock_clerk';
  storeIds: number[];
  permissions: string[];
  enabledModules?: string[];
  stores: StoreRecord[];
}

export interface CategoryRecord {
  id: number;
  name: string;
  description: string;
}

export interface ProductRecord {
  id: number;
  companyId: number;
  categoryId: number | null;
  categoryName: string;
  sku: string;
  barcode: string;
  name: string;
  description: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  storeSellingPrice?: number;
  storePrices?: Array<{ storeId: number; sellingPrice: number }>;
  minStockAlert: number;
  imageUrl: string;
  trackBatches: boolean;
  isActive: boolean;
  storeQuantity: number;
  totalQuantity: number;
  stockByStore: Array<{ storeId: number; quantity: number }>;
}

export interface StockRow {
  id: number;
  storeId: number;
  storeName: string;
  productId: number;
  sku: string;
  productName: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  minStockAlert: number;
  quantity: number;
}

export interface StockMovementRow {
  id: number;
  storeId: number;
  storeName: string;
  productId: number;
  productName: string;
  sku: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  unitCost: number;
  reason: string;
  createdAt: string;
}

export interface SupplierRecord {
  id: number;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  taxId: string;
  balanceOwed: number;
}

export interface PurchaseOrderRecord {
  id: number;
  storeId: number;
  supplierId: number;
  supplierName: string;
  poNumber: string;
  status: string;
  totalAmount: number;
  paidAmount: number;
  invoiceNumber: string;
  notes: string;
  items: Array<{
    productId: number;
    productName: string;
    sku: string;
    orderedQty: number;
    receivedQty: number;
    unitCost: number;
  }>;
  createdAt: string;
}

export interface CustomerRecord {
  id: number;
  type: 'individual' | 'business';
  name: string;
  phone: string;
  email: string;
  address: string;
  taxId: string;
  notes: string;
  loyaltyPoints: number;
  creditBalance: number;
  creditLimit?: number;
  lastReminderAt?: string | null;
  totalSpent: number;
}

export interface CashRegisterRecord {
  id: number;
  storeId: number;
  name: string;
  status: 'open' | 'closed';
  openedAt: string;
  openingFloat: number;
  expectedBalance: number;
  countedBalance: number | null;
  discrepancy: number | null;
  closedAt: string | null;
  closingNotes: string;
}

export interface SalePaymentRecord {
  id: number;
  saleId: number;
  method: string;
  amount: number;
  status: 'confirmed' | 'pending_external';
  externalReference: string;
  createdAt: string;
}

export interface SaleRecord {
  id: number;
  storeId: number;
  registerId: number | null;
  customerId: number | null;
  receiptNumber: string;
  status: string;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  amountDue: number;
  changeGiven: number;
  costOfGoods: number;
  notes: string;
  createdAt: string;
  items: Array<{
    id: number;
    productId: number;
    productName: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  payments: SalePaymentRecord[];
}

export interface NotificationRecord {
  id: number;
  storeId: number | null;
  type: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface CommercialDocumentRecord {
  id: number;
  companyId: number;
  storeId: number;
  storeName?: string | null;
  customerId?: number | null;
  customerName?: string | null;
  customerPhone?: string | null;
  saleId?: number | null;
  docType: 'quote' | 'invoice' | 'delivery_note' | 'receipt';
  docNumber: string;
  language: 'fr' | 'en';
  status: string;
  items: Array<{
    productId?: number;
    sku?: string;
    description: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  notes: string;
  verificationToken: string;
  dueDate: string;
  createdAt: string;
}

export interface AnomalyAlertRecord {
  id: number;
  storeId: number | null;
  category: string;
  severity: 'warning' | 'critical';
  title: string;
  description: string;
  metricValue: string;
  status: 'open' | 'acknowledged' | 'resolved';
  createdAt: string;
}

export interface ForecastRow {
  productId: number;
  sku: string;
  productName: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  currentStock: number;
  minStockAlert: number;
  qtySold30d: number;
  dailyVelocity: number;
  daysUntilStockout: number | null;
  status: 'critical' | 'warning' | 'healthy' | 'dormant';
  suggestedOrderQty: number;
  estimatedOrderCost: number;
}

export interface SaasPlanRecord {
  id: number;
  code: 'essential' | 'pro' | 'network';
  name: string;
  monthlyPriceFcfa: number;
  annualPriceFcfa: number;
  maxStores: number;
  maxUsers: number;
  maxProducts: number;
  maxAiCallsMonth: number;
  includedModules: string[];
  features: string[];
}

export interface SaasOverview {
  plans: SaasPlanRecord[];
  subscription: {
    id: number;
    planId: number;
    status: string;
    billingCycle: 'monthly' | 'annual';
    trialEndsAt: string;
    currentPeriodEnd: string;
    paymentProvider: string;
  };
  currentPlan: SaasPlanRecord;
  modules: Array<{
    key: string;
    labelFr: string;
    labelEn: string;
    core: boolean;
    enabled: boolean;
  }>;
  usage: {
    storesCount: number;
    usersCount: number;
    productsCount: number;
    aiCallsThisMonth: number;
  };
  saasInvoices: Array<{
    id: number;
    invoiceNumber: string;
    amountFcfa: number;
    status: string;
    paymentMethod: string;
    externalReference: string;
    issuedAt: string;
    paidAt: string | null;
  }>;
}

export interface DashboardData {
  finance: {
    revenue: number;
    costOfGoodsSold: number;
    grossProfit: number;
    totalExpenses: number;
    estimatedNetProfit: number;
    cashflowNet: number;
    stockCostValue: number;
    customerReceivables: number;
    supplierPayables: number;
    salesCount: number;
  };
  storeComparison: Array<{
    storeId: number;
    storeName: string;
    storeCode: string;
    city: string;
    salesCount: number;
    revenue: number;
    grossProfit: number;
    expenses: number;
    stockValue: number;
  }>;
  lowStockAlerts: Array<{
    storeId: number;
    productId: number;
    productName: string;
    quantity: number;
    minStockAlert: number;
  }>;
  notifications: NotificationRecord[];
  recentAudit: Array<{
    id: number;
    action: string;
    entityType: string;
    createdAt: string;
    userName: string | null;
    details: Record<string, unknown>;
  }>;
  manager: {
    topProducts: Array<{ productId: number; name: string; sku: string; qtySold: number; revenue: number; profit: number }>;
    slowProducts: Array<{ productId: number; name: string; sku: string; qtySold: number; revenue: number; profit: number }>;
    recentMovements: Array<{ id: number; storeId: number; movementType: string; quantityDelta: number; reason: string; productName: string; createdAt: string }>;
    registers: CashRegisterRecord[];
    stockCounts: Array<{ id: number; storeId: number; status: string; notes: string; items: Array<{ productName: string; delta: number }>; createdAt: string }>;
  };
}
