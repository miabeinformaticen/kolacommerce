import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface ProductVariant {
  name: string;
  sku: string;
  price: number;
}

export interface TransferItem {
  productId: number;
  productName: string;
  sku: string;
  quantity: number;
}

export interface StockCountItem {
  productId: number;
  productName: string;
  sku: string;
  expectedQty: number;
  countedQty: number;
  delta: number;
}

export interface PurchaseOrderItem {
  productId: number;
  productName: string;
  sku: string;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
}

export interface CommercialDocLine {
  productId?: number;
  sku?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

// 1. IDENTITY & ORGANIZATION
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone').default(''),
  preferredLanguage: text('preferred_language').notNull().default('fr'), // fr | en
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const companies = pgTable('companies', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  legalName: text('legal_name').default(''),
  rccm: text('rccm').default(''),
  nif: text('nif').default(''),
  currency: text('currency').notNull().default('XOF'),
  country: text('country').notNull().default('TG'),
  city: text('city').notNull().default('Lomé'),
  address: text('address').default(''),
  phone: text('phone').default(''),
  logoUrl: text('logo_url').default(''),
  documentFooter: text('document_footer').default('Merci pour votre confiance.'),
  defaultDocLanguage: text('default_doc_language').notNull().default('fr'), // fr | en
  aiProvider: text('ai_provider').notNull().default('gemini'), // gemini | local
  loyaltyPointsPer1000: integer('loyalty_points_per_1000').notNull().default(10),
  loyaltyPointValueFcfa: integer('loyalty_point_value_fcfa').notNull().default(5),
  createdByUserId: integer('created_by_user_id')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const stores = pgTable('stores', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  storeType: text('store_type').notNull().default('retail'), // retail | warehouse | pos
  parentWarehouseId: integer('parent_warehouse_id'),
  managerUserId: integer('manager_user_id'),
  city: text('city').notNull().default('Lomé'),
  address: text('address').default(''),
  phone: text('phone').default(''),
  isDefault: boolean('is_default').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const companyMemberships = pgTable(
  'company_memberships',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('cashier'), // owner | manager | cashier | stock_clerk
    storeIds: jsonb('store_ids').$type<number[]>().notNull().default([]),
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('company_user_unique_idx').on(table.companyId, table.userId),
  ],
);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id'),
  userId: integer('user_id').references(() => users.id),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').default(''),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 2. CATALOG & STORE-SPECIFIC PRICING
export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').default(''),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: integer('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    sku: text('sku').notNull(),
    barcode: text('barcode').default(''),
    name: text('name').notNull(),
    description: text('description').default(''),
    unit: text('unit').notNull().default('unité'),
    costPrice: integer('cost_price').notNull().default(0),
    sellingPrice: integer('selling_price').notNull().default(0),
    minStockAlert: integer('min_stock_alert').notNull().default(5),
    imageUrl: text('image_url').default(''),
    trackBatches: boolean('track_batches').notNull().default(false),
    variants: jsonb('variants').$type<ProductVariant[]>().notNull().default([]),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('company_sku_unique_idx').on(table.companyId, table.sku),
  ],
);

export const storeProductPrices = pgTable(
  'store_product_prices',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    sellingPrice: integer('selling_price').notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('store_product_price_unique_idx').on(table.storeId, table.productId),
  ],
);

export const productPriceHistory = pgTable('product_price_history', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  oldCostPrice: integer('old_cost_price').notNull(),
  newCostPrice: integer('new_cost_price').notNull(),
  oldSellingPrice: integer('old_selling_price').notNull(),
  newSellingPrice: integer('new_selling_price').notNull(),
  changedByUserId: integer('changed_by_user_id').references(() => users.id),
  reason: text('reason').default('Mise à jour tarifaire'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 3. INVENTORY
export const storeStocks = pgTable(
  'store_stocks',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: integer('quantity').notNull().default(0),
    reservedQuantity: integer('reserved_quantity').notNull().default(0),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('store_product_unique_idx').on(table.storeId, table.productId),
  ],
);

export const productBatches = pgTable('product_batches', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  batchNumber: text('batch_number').notNull(),
  quantity: integer('quantity').notNull().default(0),
  expiresAt: text('expires_at').notNull(), // YYYY-MM-DD
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const stockMovements = pgTable('stock_movements', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  movementType: text('movement_type').notNull(),
  quantityDelta: integer('quantity_delta').notNull(),
  quantityBefore: integer('quantity_before').notNull(),
  quantityAfter: integer('quantity_after').notNull(),
  unitCost: integer('unit_cost').notNull().default(0),
  reason: text('reason').notNull(),
  referenceType: text('reference_type').default(''),
  referenceId: text('reference_id').default(''),
  idempotencyKey: text('idempotency_key').default(''),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const stockTransfers = pgTable('stock_transfers', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  fromStoreId: integer('from_store_id')
    .references(() => stores.id)
    .notNull(),
  toStoreId: integer('to_store_id')
    .references(() => stores.id)
    .notNull(),
  status: text('status').notNull().default('completed'),
  notes: text('notes').default(''),
  items: jsonb('items').$type<TransferItem[]>().notNull().default([]),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  completedByUserId: integer('completed_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  completedAt: timestamp('completed_at'),
});

export const stockCounts = pgTable('stock_counts', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull().default('draft'),
  notes: text('notes').default(''),
  items: jsonb('items').$type<StockCountItem[]>().notNull().default([]),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  validatedByUserId: integer('validated_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  validatedAt: timestamp('validated_at'),
});

// 4. PURCHASING & SUPPLIERS
export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  contactName: text('contact_name').default(''),
  phone: text('phone').default(''),
  email: text('email').default(''),
  address: text('address').default(''),
  taxId: text('tax_id').default(''),
  balanceOwed: integer('balance_owed').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const purchaseOrders = pgTable('purchase_orders', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id)
    .notNull(),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id)
    .notNull(),
  poNumber: text('po_number').notNull(),
  status: text('status').notNull().default('ordered'),
  totalAmount: integer('total_amount').notNull().default(0),
  paidAmount: integer('paid_amount').notNull().default(0),
  invoiceNumber: text('invoice_number').default(''),
  notes: text('notes').default(''),
  items: jsonb('items').$type<PurchaseOrderItem[]>().notNull().default([]),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const supplierPayments = pgTable('supplier_payments', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id)
    .notNull(),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id)
    .notNull(),
  purchaseOrderId: integer('purchase_order_id').references(() => purchaseOrders.id),
  amount: integer('amount').notNull(),
  paymentMethod: text('payment_method').notNull().default('cash'),
  reference: text('reference').default(''),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 5. CUSTOMERS
export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull().default('individual'),
  name: text('name').notNull(),
  phone: text('phone').default(''),
  email: text('email').default(''),
  address: text('address').default(''),
  taxId: text('tax_id').default(''),
  notes: text('notes').default(''),
  loyaltyPoints: integer('loyalty_points').notNull().default(0),
  creditBalance: integer('credit_balance').notNull().default(0),
  creditLimit: integer('credit_limit').notNull().default(0), // 0 = pas de plafond défini
  lastReminderAt: timestamp('last_reminder_at'),
  totalSpent: integer('total_spent').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 6. CASH REGISTERS & FINANCE
export const cashRegisters = pgTable('cash_registers', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id)
    .notNull(),
  name: text('name').notNull().default('Caisse Principale'),
  status: text('status').notNull().default('open'),
  openedByUserId: integer('opened_by_user_id')
    .references(() => users.id)
    .notNull(),
  openedAt: timestamp('opened_at').notNull().defaultNow(),
  openingFloat: integer('opening_float').notNull().default(0),
  expectedBalance: integer('expected_balance').notNull().default(0),
  countedBalance: integer('counted_balance'),
  discrepancy: integer('discrepancy'),
  closedByUserId: integer('closed_by_user_id').references(() => users.id),
  closedAt: timestamp('closed_at'),
  closingNotes: text('closing_notes').default(''),
});

export const cashMovements = pgTable('cash_movements', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id)
    .notNull(),
  registerId: integer('register_id').references(() => cashRegisters.id),
  type: text('type').notNull(),
  amount: integer('amount').notNull(),
  paymentMethod: text('payment_method').notNull().default('cash'),
  reason: text('reason').notNull(),
  referenceId: text('reference_id').default(''),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id)
    .notNull(),
  registerId: integer('register_id').references(() => cashRegisters.id),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: integer('amount').notNull(),
  paymentMethod: text('payment_method').notNull().default('cash'),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 7. SALES & POS
export const sales = pgTable(
  'sales',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    storeId: integer('store_id')
      .references(() => stores.id)
      .notNull(),
    registerId: integer('register_id').references(() => cashRegisters.id),
    customerId: integer('customer_id').references(() => customers.id),
    receiptNumber: text('receipt_number').notNull(),
    status: text('status').notNull().default('completed'),
    subtotal: integer('subtotal').notNull(),
    discountAmount: integer('discount_amount').notNull().default(0),
    totalAmount: integer('total_amount').notNull(),
    paidAmount: integer('paid_amount').notNull().default(0),
    amountDue: integer('amount_due').notNull().default(0),
    changeGiven: integer('change_given').notNull().default(0),
    costOfGoods: integer('cost_of_goods').notNull().default(0),
    idempotencyKey: text('idempotency_key').default(''),
    notes: text('notes').default(''),
    cashierUserId: integer('cashier_user_id').references(() => users.id),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('company_receipt_unique_idx').on(table.companyId, table.receiptNumber),
  ],
);

export const saleItems = pgTable('sale_items', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  saleId: integer('sale_id')
    .references(() => sales.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id)
    .notNull(),
  productName: text('product_name').notNull(),
  sku: text('sku').notNull(),
  quantity: integer('quantity').notNull(),
  unitPrice: integer('unit_price').notNull(),
  unitCost: integer('unit_cost').notNull().default(0),
  discount: integer('discount').notNull().default(0),
  lineTotal: integer('line_total').notNull(),
});

export const salePayments = pgTable('sale_payments', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id')
    .references(() => stores.id)
    .notNull(),
  saleId: integer('sale_id')
    .references(() => sales.id, { onDelete: 'cascade' })
    .notNull(),
  registerId: integer('register_id').references(() => cashRegisters.id),
  method: text('method').notNull(),
  amount: integer('amount').notNull(),
  status: text('status').notNull().default('confirmed'),
  externalReference: text('external_reference').default(''),
  idempotencyKey: text('idempotency_key').default(''),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 8. COMMERCIAL DOCUMENTS (Quotes, Invoices, Delivery Notes, Receipts)
export const commercialDocuments = pgTable(
  'commercial_documents',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    storeId: integer('store_id')
      .references(() => stores.id)
      .notNull(),
    customerId: integer('customer_id').references(() => customers.id),
    saleId: integer('sale_id').references(() => sales.id),
    docType: text('doc_type').notNull(), // quote | invoice | delivery_note | receipt
    docNumber: text('doc_number').notNull(),
    language: text('language').notNull().default('fr'), // fr | en
    status: text('status').notNull().default('issued'), // draft | issued | accepted | paid | delivered | cancelled
    items: jsonb('items').$type<CommercialDocLine[]>().notNull().default([]),
    subtotal: integer('subtotal').notNull().default(0),
    discountAmount: integer('discount_amount').notNull().default(0),
    totalAmount: integer('total_amount').notNull().default(0),
    notes: text('notes').default(''),
    verificationToken: text('verification_token').notNull(),
    dueDate: text('due_date').default(''),
    createdByUserId: integer('created_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('company_doc_number_unique_idx').on(table.companyId, table.docNumber),
  ],
);

// 9. MODULARITY, API KEYS, ANOMALIES & AI
export const companyModules = pgTable(
  'company_modules',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    moduleKey: text('module_key').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('company_module_unique_idx').on(table.companyId, table.moduleKey),
  ],
);

export const apiKeys = pgTable('api_keys', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  keyPrefix: text('key_prefix').notNull(),
  keyHash: text('key_hash').notNull(),
  scopes: jsonb('scopes').$type<string[]>().notNull().default(['catalog:read', 'inventory:read']),
  isActive: boolean('is_active').notNull().default(true),
  lastUsedAt: timestamp('last_used_at'),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const anomalyAlerts = pgTable('anomaly_alerts', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id'),
  category: text('category').notNull(), // cash_discrepancy | unusual_sale | price_anomaly | suspicious_stock | user_activity
  severity: text('severity').notNull().default('warning'), // warning | critical
  title: text('title').notNull(),
  description: text('description').notNull(),
  metricValue: text('metric_value').default(''),
  status: text('status').notNull().default('open'), // open | acknowledged | resolved
  entityType: text('entity_type').default(''),
  entityId: text('entity_id').default(''),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const aiUsageLogs = pgTable('ai_usage_logs', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id),
  provider: text('provider').notNull(), // gemini | local
  model: text('model').notNull(),
  taskType: text('task_type').notNull(),
  promptSummary: text('prompt_summary').default(''),
  estimatedCostMicros: integer('estimated_cost_micros').notNull().default(0),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// 10. SAAS SUBSCRIPTIONS & BILLING (Separate from client commercial accounting!)
export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // essential | pro | network
  name: text('name').notNull(),
  monthlyPriceFcfa: integer('monthly_price_fcfa').notNull(),
  annualPriceFcfa: integer('annual_price_fcfa').notNull(),
  maxStores: integer('max_stores').notNull(),
  maxUsers: integer('max_users').notNull(),
  maxProducts: integer('max_products').notNull(),
  maxAiCallsMonth: integer('max_ai_calls_month').notNull(),
  includedModules: jsonb('included_modules').$type<string[]>().notNull().default([]),
  features: jsonb('features').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
});

export const companySubscriptions = pgTable('company_subscriptions', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  planId: integer('plan_id')
    .references(() => subscriptionPlans.id)
    .notNull(),
  status: text('status').notNull().default('trial'), // trial | active | past_due | suspended
  billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly | annual
  trialEndsAt: timestamp('trial_ends_at').notNull(),
  currentPeriodEnd: timestamp('current_period_end').notNull(),
  paymentProvider: text('payment_provider').notNull().default('tmoney'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const saasInvoices = pgTable('saas_invoices', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  subscriptionId: integer('subscription_id')
    .references(() => companySubscriptions.id, { onDelete: 'cascade' })
    .notNull(),
  invoiceNumber: text('invoice_number').notNull(),
  amountFcfa: integer('amount_fcfa').notNull(),
  status: text('status').notNull().default('pending'), // pending | paid | void
  paymentMethod: text('payment_method').notNull().default('tmoney'),
  externalReference: text('external_reference').default(''),
  issuedAt: timestamp('issued_at').notNull().defaultNow(),
  paidAt: timestamp('paid_at'),
});

// 11. LEGAL & COMPLIANCE (GDPR / Togo personal data protection)
export const userConsents = pgTable('user_consents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  companyId: integer('company_id').references(() => companies.id, { onDelete: 'cascade' }),
  consentType: text('consent_type').notNull(), // terms_of_service | privacy_policy | ai_processing
  version: text('version').notNull().default('2026.1'),
  accepted: boolean('accepted').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const dataRequests = pgTable('data_requests', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  requestType: text('request_type').notNull(), // export | deletion
  status: text('status').notNull().default('completed'), // completed | pending_review | rejected
  notes: text('notes').default(''),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  processedAt: timestamp('processed_at'),
});

// 12. NOTIFICATIONS & OFFLINE SYNC
export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id')
    .references(() => companies.id, { onDelete: 'cascade' })
    .notNull(),
  storeId: integer('store_id'),
  type: text('type').notNull(),
  severity: text('severity').notNull().default('info'),
  title: text('title').notNull(),
  message: text('message').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  entityType: text('entity_type').default(''),
  entityId: text('entity_id').default(''),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const syncQueueLogs = pgTable(
  'sync_queue_logs',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    clientOperationId: text('client_operation_id').notNull(),
    operationType: text('operation_type').notNull(),
    status: text('status').notNull(),
    serverResult: jsonb('server_result').$type<Record<string, unknown>>().notNull().default({}),
    createdByUserId: integer('created_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('company_sync_op_unique_idx').on(table.companyId, table.clientOperationId),
  ],
);
