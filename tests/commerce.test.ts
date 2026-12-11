import crypto from 'crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'net';
import 'dotenv/config';
import { eq, and } from 'drizzle-orm';
import { canAccessStore, hasPermission, PERMISSIONS } from '../src/services/permissions.ts';
import { db, pool } from '../src/db/index.ts';
import {
  apiKeys,
  cashRegisters,
  commercialDocuments,
  companies,
  companyMemberships,
  companyModules,
  customers,
  products,
  storeProductPrices,
  storeStocks,
  stores,
  users,
} from '../src/db/schema.ts';
import {
  DomainError,
  adjustStoreStockTx,
  confirmMobileMoneyPaymentTx,
  executeSaleTx,
  refundSaleTx,
  transferStockTx,
} from '../src/services/commerce-engine.ts';
import { computeInventoryForecasts, runAnomalyScan } from '../src/services/intelligence.ts';
import { checkPlanQuota, ensureCompanySaasSetup, getCompanySaasOverview } from '../src/services/saas.ts';
import { hashApiKey } from '../src/middleware/auth.ts';
import { createApp } from '../server.ts';

test('RBAC permissions and store access boundaries', () => {
  assert.equal(hasPermission('owner', [], PERMISSIONS.COMPANY_MANAGE), true);
  assert.equal(hasPermission('cashier', [], PERMISSIONS.POS_SELL), true);
  assert.equal(hasPermission('cashier', [], PERMISSIONS.POS_DISCOUNT), false);
  assert.equal(hasPermission('cashier', [PERMISSIONS.POS_DISCOUNT], PERMISSIONS.POS_DISCOUNT), true);
  assert.equal(hasPermission('stock_clerk', [], PERMISSIONS.INVENTORY_TRANSFER), true);
  assert.equal(hasPermission('stock_clerk', [], PERMISSIONS.POS_REFUND), false);
  assert.equal(hasPermission('manager', [], PERMISSIONS.DOCUMENTS_MANAGE), true);
  assert.equal(hasPermission('manager', [], PERMISSIONS.INTELLIGENCE_READ), true);
  assert.equal(hasPermission('cashier', [], PERMISSIONS.BILLING_MANAGE), false);

  assert.equal(canAccessStore('owner', [1], 2), true);
  assert.equal(canAccessStore('cashier', [10], 10), true);
  assert.equal(canAccessStore('cashier', [10], 20), false);
});

const hasDbEnv = Boolean(
  process.env['SQL_HOST'] &&
    process.env['SQL_USER'] &&
    process.env['SQL_PASSWORD'] &&
    process.env['SQL_DB_NAME'],
);

test(
  'PostgreSQL end-to-end business workflows: isolation, transfers, POS, Mobile Money, idempotency, concurrency, refunds, pricing, credit limit, intelligence, SaaS & HTTP API security',
  { skip: !hasDbEnv },
  async () => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;

    // 1. Create two users & two independent companies for strict isolation test
    const [u1] = await db
      .insert(users)
      .values({ uid: `test_u1_${suffix}`, email: `u1_${suffix}@test.tg`, fullName: 'Propriétaire A' })
      .returning();
    const [u2] = await db
      .insert(users)
      .values({ uid: `test_u2_${suffix}`, email: `u2_${suffix}@test.tg`, fullName: 'Propriétaire B' })
      .returning();

    const [compA] = await db
      .insert(companies)
      .values({ name: `Entreprise A ${suffix}`, createdByUserId: u1.id })
      .returning();
    const [compB] = await db
      .insert(companies)
      .values({ name: `Entreprise B ${suffix}`, createdByUserId: u2.id })
      .returning();

    const app = createApp();
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      await db.insert(companyMemberships).values([
        { companyId: compA.id, userId: u1.id, role: 'owner', storeIds: [], permissions: [] },
        { companyId: compB.id, userId: u2.id, role: 'owner', storeIds: [], permissions: [] },
      ]);

      // Verify u1 has no membership on compB
      const crossMembership = await db
        .select()
        .from(companyMemberships)
        .where(and(eq(companyMemberships.companyId, compB.id), eq(companyMemberships.userId, u1.id)));
      assert.equal(crossMembership.length, 0);

      // 2. Create two stores in Company A
      const [store1, store2] = await db
        .insert(stores)
        .values([
          { companyId: compA.id, code: 'T1', name: 'Boutique Test Lomé', storeType: 'retail', isDefault: true },
          { companyId: compA.id, code: 'T2', name: 'Boutique Test Kara', storeType: 'retail', isDefault: false },
        ])
        .returning();

      // 3. Create products & stock entry
      const [prod] = await db
        .insert(products)
        .values({
          companyId: compA.id,
          sku: `SKU-${suffix}`,
          name: 'Riz Test 25kg',
          costPrice: 12000,
          sellingPrice: 15000,
          minStockAlert: 2,
        })
        .returning();

      await db
        .insert(products)
        .values({
          companyId: compB.id,
          sku: `SKUB-${suffix}`,
          name: 'Produit Secret CompB',
          costPrice: 5000,
          sellingPrice: 8000,
          minStockAlert: 1,
        });

      await db.transaction(async (tx) => {
        await adjustStoreStockTx(tx, {
          companyId: compA.id,
          storeId: store1.id,
          productId: prod.id,
          quantityDelta: 10,
          movementType: 'in',
          reason: 'Entrée initiale test',
          userId: u1.id,
        });
      });

      // 4. Transfer 4 units from store1 -> store2 (leaving 6 in store1)
      await db.transaction(async (tx) => {
        await transferStockTx(tx, {
          companyId: compA.id,
          fromStoreId: store1.id,
          toStoreId: store2.id,
          items: [{ productId: prod.id, quantity: 4 }],
          userId: u1.id,
        });
      });

      const [s1AfterTransfer] = await db
        .select()
        .from(storeStocks)
        .where(and(eq(storeStocks.storeId, store1.id), eq(storeStocks.productId, prod.id)));
      const [s2AfterTransfer] = await db
        .select()
        .from(storeStocks)
        .where(and(eq(storeStocks.storeId, store2.id), eq(storeStocks.productId, prod.id)));

      assert.equal(s1AfterTransfer.quantity, 6);
      assert.equal(s2AfterTransfer.quantity, 4);

      // 4b. Store-specific price override on store2 (16 500 FCFA instead of 15 000 FCFA)
      await db.insert(storeProductPrices).values({
        companyId: compA.id,
        storeId: store2.id,
        productId: prod.id,
        sellingPrice: 16500,
      });

      const store2Sale = await db.transaction(async (tx) =>
        executeSaleTx(tx, {
          companyId: compA.id,
          storeId: store2.id,
          items: [{ productId: prod.id, quantity: 1 }],
          payments: [{ method: 'cash', amount: 16500 }],
          idempotencyKey: `store2-price-${suffix}`,
          userId: u1.id,
          allowDiscount: true,
        }),
      );
      assert.equal(store2Sale.sale.totalAmount, 16500);

      // 5. Open cash register & create customer with creditLimit = 10 000 FCFA
      const [reg] = await db
        .insert(cashRegisters)
        .values({
          companyId: compA.id,
          storeId: store1.id,
          name: 'Caisse Test',
          status: 'open',
          openedByUserId: u1.id,
          openingFloat: 20000,
          expectedBalance: 20000,
        })
        .returning();

      const [cust] = await db
        .insert(customers)
        .values({
          companyId: compA.id,
          name: 'Client Test',
          phone: '+22890000000',
          creditLimit: 10000,
        })
        .returning();

      // Credit limit enforcement: 15 000 FCFA on credit > 10 000 limit must reject with 409 DomainError
      await assert.rejects(
        () =>
          db.transaction(async (tx) =>
            executeSaleTx(tx, {
              companyId: compA.id,
              storeId: store1.id,
              registerId: reg.id,
              customerId: cust.id,
              items: [{ productId: prod.id, quantity: 1 }],
              payments: [{ method: 'credit', amount: 15000 }],
              idempotencyKey: `credit-limit-fail-${suffix}`,
              userId: u1.id,
              allowDiscount: true,
            }),
          ),
        (err: unknown) => err instanceof DomainError && err.statusCode === 409,
      );

      // 6. Idempotent Sale with Mobile Money (pending_external, never simulated!)
      const idemKey = `idem-sale-${suffix}`;
      const sale1Res = await db.transaction(async (tx) =>
        executeSaleTx(tx, {
          companyId: compA.id,
          storeId: store1.id,
          registerId: reg.id,
          customerId: cust.id,
          items: [{ productId: prod.id, quantity: 2 }],
          payments: [{ method: 'tmoney', amount: 30000 }],
          idempotencyKey: idemKey,
          userId: u1.id,
          allowDiscount: true,
        }),
      );

      assert.equal(sale1Res.sale.status, 'pending_payment');
      assert.equal(sale1Res.sale.paidAmount, 0);
      assert.equal(sale1Res.payments[0].status, 'pending_external');

      // Replay with same idempotencyKey: stock must NOT decrement a second time (still 4 left)
      const replayRes = await db.transaction(async (tx) =>
        executeSaleTx(tx, {
          companyId: compA.id,
          storeId: store1.id,
          registerId: reg.id,
          customerId: cust.id,
          items: [{ productId: prod.id, quantity: 2 }],
          payments: [{ method: 'tmoney', amount: 30000 }],
          idempotencyKey: idemKey,
          userId: u1.id,
          allowDiscount: true,
        }),
      );
      assert.equal(replayRes.idempotentReplay, true);
      assert.equal(replayRes.sale.id, sale1Res.sale.id);

      const [s1AfterSale] = await db
        .select()
        .from(storeStocks)
        .where(and(eq(storeStocks.storeId, store1.id), eq(storeStocks.productId, prod.id)));
      assert.equal(s1AfterSale.quantity, 4);

      // 7. Confirm Mobile Money payment explicitly with operator ref
      const confirmed = await db.transaction(async (tx) =>
        confirmMobileMoneyPaymentTx(tx, {
          companyId: compA.id,
          paymentId: sale1Res.payments[0].id,
          externalReference: 'TM-9928172',
          userId: u1.id,
        }),
      );
      assert.equal(confirmed.saleStatus, 'completed');

      // 8. Concurrency test: 2 parallel sales each requesting 3 units out of 4 remaining -> only 1 can succeed!
      const results = await Promise.allSettled([
        db.transaction(async (tx) =>
          executeSaleTx(tx, {
            companyId: compA.id,
            storeId: store1.id,
            registerId: reg.id,
            items: [{ productId: prod.id, quantity: 3 }],
            payments: [{ method: 'cash', amount: 45000 }],
            idempotencyKey: `conc-1-${suffix}`,
            userId: u1.id,
            allowDiscount: true,
          }),
        ),
        db.transaction(async (tx) =>
          executeSaleTx(tx, {
            companyId: compA.id,
            storeId: store1.id,
            registerId: reg.id,
            items: [{ productId: prod.id, quantity: 3 }],
            payments: [{ method: 'cash', amount: 45000 }],
            idempotencyKey: `conc-2-${suffix}`,
            userId: u1.id,
            allowDiscount: true,
          }),
        ),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.ok((rejected[0] as PromiseRejectedResult).reason instanceof DomainError);

      // Verify stock is 1 (4 - 3 = 1, never negative!)
      const [s1AfterConcurrency] = await db
        .select()
        .from(storeStocks)
        .where(and(eq(storeStocks.storeId, store1.id), eq(storeStocks.productId, prod.id)));
      assert.equal(s1AfterConcurrency.quantity, 1);

      // 9. Refund first sale -> restores 2 units (1 + 2 = 3)
      await db.transaction(async (tx) =>
        refundSaleTx(tx, {
          companyId: compA.id,
          saleId: sale1Res.sale.id,
          reason: 'Test retour client',
          userId: u1.id,
        }),
      );

      const [s1AfterRefund] = await db
        .select()
        .from(storeStocks)
        .where(and(eq(storeStocks.storeId, store1.id), eq(storeStocks.productId, prod.id)));
      assert.equal(s1AfterRefund.quantity, 3);

      // 10. Intelligence: forecasts + anomaly scan on cash discrepancy
      await db
        .update(cashRegisters)
        .set({ status: 'closed', discrepancy: -8500, closedAt: new Date() })
        .where(eq(cashRegisters.id, reg.id));

      const scan = await runAnomalyScan(compA.id);
      assert.ok(scan.newlyDetected >= 1);
      assert.ok(scan.alerts.some((a) => a.category === 'cash_discrepancy'));

      const fc = await computeInventoryForecasts(compA.id, null);
      assert.ok(fc.forecasts.length >= 1);
      assert.equal(fc.forecasts[0].productId, prod.id);

      // 11. SaaS trial setup, quota check & module gating
      await ensureCompanySaasSetup(compA.id, db, 'essential');
      const saasOverview = await getCompanySaasOverview(compA.id);
      assert.equal(saasOverview.subscription.status, 'trial');
      assert.equal(saasOverview.currentPlan.code, 'essential');
      // Essential allows max 1 store, compA already has 2 -> checkPlanQuota('stores') throws 403
      await assert.rejects(
        () => checkPlanQuota(compA.id, 'stores'),
        (err: unknown) => err instanceof DomainError && err.statusCode === 403,
      );

      // 12. Live Express HTTP Security, Auth, Public Verification & API Key Isolation
      const healthRes = await fetch(`${baseUrl}/api/v1/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(healthRes.headers.get('x-frame-options'), 'SAMEORIGIN');

      const plansRes = await fetch(`${baseUrl}/api/v1/saas/plans`);
      assert.equal(plansRes.status, 200);
      const plansJson = (await plansRes.json()) as { plans: Array<{ code: string }> };
      assert.equal(plansJson.plans.length, 3);

      const unauthMe = await fetch(`${baseUrl}/api/v1/me`);
      assert.equal(unauthMe.status, 401);

      // Public document verification endpoint
      const verifyToken = `kc-test-${crypto.randomBytes(6).toString('hex')}`;
      await db.insert(commercialDocuments).values({
        companyId: compA.id,
        storeId: store1.id,
        docType: 'invoice',
        docNumber: `FAC-T-${suffix}`,
        language: 'en',
        status: 'sent',
        items: [{ description: 'Riz Test 25kg', quantity: 1, unitPrice: 15000, lineTotal: 15000 }],
        subtotal: 15000,
        discountAmount: 0,
        totalAmount: 15000,
        verificationToken: verifyToken,
      });

      const verifyOk = await fetch(`${baseUrl}/api/v1/documents/verify/${verifyToken}`);
      assert.equal(verifyOk.status, 200);
      const verifyJson = (await verifyOk.json()) as { valid: boolean; document: { docNumber: string } };
      assert.equal(verifyJson.valid, true);
      assert.equal(verifyJson.document.docNumber, `FAC-T-${suffix}`);

      const verifyMissing = await fetch(`${baseUrl}/api/v1/documents/verify/non-existent-token`);
      assert.equal(verifyMissing.status, 404);

      // External API Key authentication & cross-tenant isolation
      const rawApiKey = `kc_test_${crypto.randomBytes(16).toString('hex')}`;
      await db.insert(apiKeys).values({
        companyId: compA.id,
        name: 'Test ERP Key',
        keyPrefix: rawApiKey.slice(0, 14),
        keyHash: hashApiKey(rawApiKey),
        scopes: ['catalog:read'],
        isActive: true,
        createdByUserId: u1.id,
      });

      const noKeyExt = await fetch(`${baseUrl}/api/v1/external/catalog`);
      assert.equal(noKeyExt.status, 401);

      // Enable api_access for compA, verify scoped response contains ONLY compA products
      await db
        .update(companyModules)
        .set({ enabled: true })
        .where(and(eq(companyModules.companyId, compA.id), eq(companyModules.moduleKey, 'api_access')));

      const withKeyExt = await fetch(`${baseUrl}/api/v1/external/catalog`, {
        headers: { 'x-api-key': rawApiKey },
      });
      assert.equal(withKeyExt.status, 200);
      const extData = (await withKeyExt.json()) as {
        companyId: number;
        products: Array<{ name: string }>;
      };
      assert.equal(extData.companyId, compA.id);
      assert.ok(extData.products.some((p) => p.name === 'Riz Test 25kg'));
      assert.ok(!extData.products.some((p) => p.name === 'Produit Secret CompB'));

      // Disable api_access module -> must return 403
      await db
        .update(companyModules)
        .set({ enabled: false })
        .where(and(eq(companyModules.companyId, compA.id), eq(companyModules.moduleKey, 'api_access')));

      const disabledModRes = await fetch(`${baseUrl}/api/v1/external/catalog`, {
        headers: { 'x-api-key': rawApiKey },
      });
      assert.equal(disabledModRes.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      // Cleanup test records cleanly
      await db.delete(companies).where(eq(companies.id, compA.id));
      await db.delete(companies).where(eq(companies.id, compB.id));
      await db.delete(users).where(eq(users.id, u1.id));
      await db.delete(users).where(eq(users.id, u2.id));
    }
  },
);

test.after(async () => {
  await pool.end();
});

