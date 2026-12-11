import { Router } from 'express';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  cashMovements,
  cashRegisters,
  customers,
  expenses,
  notifications,
  products,
  saleItems,
  salePayments,
  sales,
  stockCounts,
  stockMovements,
  storeStocks,
  stores,
  suppliers,
  syncQueueLogs,
  users,
} from '../db/schema.ts';
import {
  recordAuditLog,
  requireAuth,
  requireCompanyAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  DomainError,
  confirmMobileMoneyPaymentTx,
  executeSaleTx,
  refundSaleTx,
} from '../services/commerce-engine.ts';
import { PERMISSIONS, hasPermission } from '../services/permissions.ts';

export const posFinanceRouter = Router();

// --- CASH REGISTERS ---
posFinanceRouter.get(
  '/companies/:companyId/registers',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CASH_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = req.query['storeId'] ? Number(req.query['storeId']) : undefined;
      const rows = await db
        .select()
        .from(cashRegisters)
        .where(
          storeId
            ? and(eq(cashRegisters.companyId, companyId), eq(cashRegisters.storeId, storeId))
            : eq(cashRegisters.companyId, companyId),
        )
        .orderBy(desc(cashRegisters.openedAt))
        .limit(40);

      res.json({ registers: rows });
    } catch (error) {
      console.error('List registers failed:', error);
      res.status(500).json({ error: 'Impossible de charger les caisses.' });
    }
  },
);

posFinanceRouter.post(
  '/companies/:companyId/registers/open',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CASH_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { storeId, name, openingFloat } = req.body ?? {};
      const stId = Number(storeId);
      const floatAmt = Math.max(0, Math.round(Number(openingFloat ?? 0)));

      if (!stId) {
        res.status(400).json({ error: 'Boutique requise pour ouvrir la caisse.' });
        return;
      }

      const [existingOpen] = await db
        .select()
        .from(cashRegisters)
        .where(
          and(
            eq(cashRegisters.companyId, companyId),
            eq(cashRegisters.storeId, stId),
            eq(cashRegisters.status, 'open'),
          ),
        );

      if (existingOpen) {
        res.status(409).json({
          error: `Une caisse est déjà ouverte dans cette boutique (${existingOpen.name}).`,
        });
        return;
      }

      const [register] = await db
        .insert(cashRegisters)
        .values({
          companyId,
          storeId: stId,
          name: typeof name === 'string' && name.trim() ? name.trim() : 'Caisse Principale',
          status: 'open',
          openedByUserId: req.authUser!.id,
          openingFloat: floatAmt,
          expectedBalance: floatAmt,
        })
        .returning();

      await recordAuditLog({
        companyId,
        storeId: stId,
        userId: req.authUser!.id,
        action: 'REGISTER_OPENED',
        entityType: 'cash_register',
        entityId: register.id,
        details: { openingFloat: floatAmt },
      });

      res.status(201).json({ register });
    } catch (error) {
      console.error('Open register failed:', error);
      res.status(500).json({ error: 'Impossible d’ouvrir la caisse.' });
    }
  },
);

posFinanceRouter.post(
  '/companies/:companyId/registers/:registerId/close',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CASH_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const registerId = Number(req.params['registerId']);
      const { countedBalance, closingNotes } = req.body ?? {};
      const counted = Math.max(0, Math.round(Number(countedBalance ?? 0)));

      const closed = await db.transaction(async (tx) => {
        const [reg] = await tx
          .select()
          .from(cashRegisters)
          .where(and(eq(cashRegisters.id, registerId), eq(cashRegisters.companyId, companyId)))
          .for('update');

        if (!reg) throw new DomainError(404, 'Caisse introuvable.');
        if (reg.status !== 'open') throw new DomainError(409, 'Cette caisse est déjà fermée.');

        const discrepancy = counted - reg.expectedBalance;

        const [saved] = await tx
          .update(cashRegisters)
          .set({
            status: 'closed',
            countedBalance: counted,
            discrepancy,
            closedByUserId: req.authUser!.id,
            closedAt: new Date(),
            closingNotes: typeof closingNotes === 'string' ? closingNotes.trim() : '',
          })
          .where(eq(cashRegisters.id, reg.id))
          .returning();

        if (discrepancy !== 0) {
          await tx.insert(notifications).values({
            companyId,
            storeId: reg.storeId,
            type: 'cash_discrepancy',
            severity: Math.abs(discrepancy) >= 5000 ? 'critical' : 'warning',
            title: `Écart de caisse à la clôture (${reg.name})`,
            message: `Théorique : ${reg.expectedBalance.toLocaleString('fr-FR')} FCFA · Compté : ${counted.toLocaleString('fr-FR')} FCFA · Écart : ${discrepancy.toLocaleString('fr-FR')} FCFA.`,
            entityType: 'cash_register',
            entityId: String(reg.id),
          });
        }

        return saved;
      });

      res.json({ register: closed });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Close register failed:', error);
      res.status(500).json({ error: 'Impossible de fermer la caisse.' });
    }
  },
);

posFinanceRouter.get(
  '/companies/:companyId/cash-movements',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CASH_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(cashMovements)
        .where(eq(cashMovements.companyId, companyId))
        .orderBy(desc(cashMovements.createdAt))
        .limit(100);
      res.json({ movements: rows });
    } catch (error) {
      console.error('Cash movements failed:', error);
      res.status(500).json({ error: 'Impossible de charger les mouvements de trésorerie.' });
    }
  },
);

posFinanceRouter.post(
  '/companies/:companyId/expenses',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CASH_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { storeId, registerId, category, description, amount, paymentMethod } =
        req.body ?? {};
      const amt = Math.round(Number(amount ?? 0));
      if (!storeId || !category || !description || amt <= 0) {
        res.status(400).json({ error: 'Boutique, catégorie, description et montant positif requis.' });
        return;
      }

      const created = await db.transaction(async (tx) => {
        const [exp] = await tx
          .insert(expenses)
          .values({
            companyId,
            storeId: Number(storeId),
            registerId: registerId ? Number(registerId) : null,
            category: String(category).trim(),
            description: String(description).trim(),
            amount: amt,
            paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : 'cash',
            createdByUserId: req.authUser!.id,
          })
          .returning();

        await tx.insert(cashMovements).values({
          companyId,
          storeId: Number(storeId),
          registerId: registerId ? Number(registerId) : null,
          type: 'expense',
          amount: -amt,
          paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : 'cash',
          reason: `Dépense (${category}) : ${description}`,
          referenceId: String(exp.id),
          createdByUserId: req.authUser!.id,
        });

        if (registerId && (!paymentMethod || paymentMethod === 'cash')) {
          await tx
            .update(cashRegisters)
            .set({
              expectedBalance: sql`${cashRegisters.expectedBalance} - ${amt}`,
            })
            .where(and(eq(cashRegisters.id, Number(registerId)), eq(cashRegisters.companyId, companyId)));
        }

        return exp;
      });

      res.status(201).json({ expense: created });
    } catch (error) {
      console.error('Expense failed:', error);
      res.status(500).json({ error: 'Impossible d’enregistrer la dépense.' });
    }
  },
);

posFinanceRouter.get(
  '/companies/:companyId/expenses',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CASH_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(expenses)
        .where(eq(expenses.companyId, companyId))
        .orderBy(desc(expenses.createdAt))
        .limit(80);
      res.json({ expenses: rows });
    } catch (error) {
      console.error('List expenses failed:', error);
      res.status(500).json({ error: 'Impossible de charger les dépenses.' });
    }
  },
);

// --- POS & SALES ---
posFinanceRouter.get(
  '/companies/:companyId/sales',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.POS_SELL),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = req.query['storeId'] ? Number(req.query['storeId']) : undefined;

      const saleRows = await db
        .select()
        .from(sales)
        .where(
          storeId
            ? and(eq(sales.companyId, companyId), eq(sales.storeId, storeId))
            : eq(sales.companyId, companyId),
        )
        .orderBy(desc(sales.createdAt))
        .limit(80);

      const allItems = await db
        .select()
        .from(saleItems)
        .where(eq(saleItems.companyId, companyId));
      const allPayments = await db
        .select()
        .from(salePayments)
        .where(eq(salePayments.companyId, companyId));

      const enriched = saleRows.map((s) => ({
        ...s,
        items: allItems.filter((i) => i.saleId === s.id),
        payments: allPayments.filter((p) => p.saleId === s.id),
      }));

      res.json({ sales: enriched });
    } catch (error) {
      console.error('List sales failed:', error);
      res.status(500).json({ error: 'Impossible de charger les ventes.' });
    }
  },
);

posFinanceRouter.post(
  '/companies/:companyId/sales',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.POS_SELL),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const membership = req.membership!;
      const allowDiscount = hasPermission(
        membership.role,
        membership.permissions,
        PERMISSIONS.POS_DISCOUNT,
      );

      const {
        storeId,
        registerId,
        customerId,
        items,
        discountAmount,
        payments,
        idempotencyKey,
        notes,
      } = req.body ?? {};

      const result = await db.transaction(async (tx) =>
        executeSaleTx(tx, {
          companyId,
          storeId: Number(storeId),
          registerId: registerId ? Number(registerId) : null,
          customerId: customerId ? Number(customerId) : null,
          items: Array.isArray(items) ? items : [],
          discountAmount: Number(discountAmount ?? 0),
          payments: Array.isArray(payments) ? payments : [],
          idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
          notes: typeof notes === 'string' ? notes : undefined,
          userId: req.authUser!.id,
          allowDiscount,
        }),
      );

      res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Execute sale failed:', error);
      res.status(500).json({ error: 'Erreur lors de l’enregistrement de la vente.' });
    }
  },
);

posFinanceRouter.post(
  '/companies/:companyId/payments/:paymentId/confirm',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.POS_SELL),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const paymentId = Number(req.params['paymentId']);
      const { externalReference } = req.body ?? {};

      const result = await db.transaction(async (tx) =>
        confirmMobileMoneyPaymentTx(tx, {
          companyId,
          paymentId,
          externalReference: typeof externalReference === 'string' ? externalReference : '',
          userId: req.authUser!.id,
        }),
      );

      res.json(result);
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Confirm Mobile Money failed:', error);
      res.status(500).json({ error: 'Impossible de confirmer le paiement Mobile Money.' });
    }
  },
);

posFinanceRouter.post(
  '/companies/:companyId/sales/:saleId/refund',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.POS_REFUND),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const saleId = Number(req.params['saleId']);
      const { reason } = req.body ?? {};

      const sale = await db.transaction(async (tx) =>
        refundSaleTx(tx, {
          companyId,
          saleId,
          reason: typeof reason === 'string' && reason.trim() ? reason.trim() : 'Retour client',
          userId: req.authUser!.id,
        }),
      );

      res.json({ sale });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Refund failed:', error);
      res.status(500).json({ error: 'Erreur lors du remboursement.' });
    }
  },
);

// --- DASHBOARDS & FINANCE (OWNER + MANAGER VIEWS) ---
posFinanceRouter.get(
  '/companies/:companyId/dashboards',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = req.query['storeId'] ? Number(req.query['storeId']) : undefined;

      const [companyStores, allSales, allSaleItems, allExpenses, allStocks, allProducts, allCustomers, allSuppliers, allCashMovements, allRegisters, allCounts, recentAudit, unreadNotifs, recentMovements] =
        await Promise.all([
          db.select().from(stores).where(eq(stores.companyId, companyId)),
          db.select().from(sales).where(eq(sales.companyId, companyId)).orderBy(desc(sales.createdAt)),
          db.select().from(saleItems).where(eq(saleItems.companyId, companyId)),
          db.select().from(expenses).where(eq(expenses.companyId, companyId)),
          db.select().from(storeStocks).where(eq(storeStocks.companyId, companyId)),
          db.select().from(products).where(eq(products.companyId, companyId)),
          db.select().from(customers).where(eq(customers.companyId, companyId)),
          db.select().from(suppliers).where(eq(suppliers.companyId, companyId)),
          db.select().from(cashMovements).where(eq(cashMovements.companyId, companyId)),
          db.select().from(cashRegisters).where(eq(cashRegisters.companyId, companyId)).orderBy(desc(cashRegisters.openedAt)),
          db.select().from(stockCounts).where(eq(stockCounts.companyId, companyId)).orderBy(desc(stockCounts.createdAt)),
          db
            .select({
              id: auditLogs.id,
              action: auditLogs.action,
              entityType: auditLogs.entityType,
              createdAt: auditLogs.createdAt,
              userName: users.fullName,
              details: auditLogs.details,
            })
            .from(auditLogs)
            .leftJoin(users, eq(auditLogs.userId, users.id))
            .where(eq(auditLogs.companyId, companyId))
            .orderBy(desc(auditLogs.createdAt))
            .limit(15),
          db
            .select()
            .from(notifications)
            .where(and(eq(notifications.companyId, companyId), eq(notifications.isRead, false)))
            .orderBy(desc(notifications.createdAt))
            .limit(20),
          db
            .select({
              id: stockMovements.id,
              storeId: stockMovements.storeId,
              movementType: stockMovements.movementType,
              quantityDelta: stockMovements.quantityDelta,
              reason: stockMovements.reason,
              createdAt: stockMovements.createdAt,
              productName: products.name,
            })
            .from(stockMovements)
            .innerJoin(products, eq(stockMovements.productId, products.id))
            .where(eq(stockMovements.companyId, companyId))
            .orderBy(desc(stockMovements.createdAt))
            .limit(15),
        ]);

      const activeSales = allSales.filter((s) => s.status !== 'refunded' && s.status !== 'cancelled');
      const scopedSales = storeId ? activeSales.filter((s) => s.storeId === storeId) : activeSales;
      const scopedExpenses = storeId ? allExpenses.filter((e) => e.storeId === storeId) : allExpenses;
      const scopedStocks = storeId ? allStocks.filter((st) => st.storeId === storeId) : allStocks;
      const scopedCashMovements = storeId
        ? allCashMovements.filter((cm) => cm.storeId === storeId)
        : allCashMovements;

      const productMap = new Map(allProducts.map((p) => [p.id, p]));

      // Strictly separate Revenue vs Gross Profit vs Operating Expenses vs Net Cashflow
      const revenue = scopedSales.reduce((sum, s) => sum + s.totalAmount, 0);
      const costOfGoodsSold = scopedSales.reduce((sum, s) => sum + s.costOfGoods, 0);
      const grossProfit = revenue - costOfGoodsSold;
      const totalExpenses = scopedExpenses.reduce((sum, e) => sum + e.amount, 0);
      const estimatedNetProfit = grossProfit - totalExpenses;
      const cashflowNet = scopedCashMovements.reduce((sum, m) => sum + m.amount, 0);

      const stockCostValue = scopedStocks.reduce((sum, st) => {
        const p = productMap.get(st.productId);
        return sum + st.quantity * (p?.costPrice ?? 0);
      }, 0);

      const customerReceivables = allCustomers.reduce((sum, c) => sum + c.creditBalance, 0);
      const supplierPayables = allSuppliers.reduce((sum, s) => sum + s.balanceOwed, 0);

      const lowStockAlerts = scopedStocks
        .map((st) => {
          const p = productMap.get(st.productId);
          if (!p || st.quantity > p.minStockAlert) return null;
          return {
            storeId: st.storeId,
            productId: p.id,
            productName: p.name,
            quantity: st.quantity,
            minStockAlert: p.minStockAlert,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const storeComparison = companyStores.map((st) => {
        const sSales = activeSales.filter((s) => s.storeId === st.id);
        const sRev = sSales.reduce((sum, s) => sum + s.totalAmount, 0);
        const sCogs = sSales.reduce((sum, s) => sum + s.costOfGoods, 0);
        const sExp = allExpenses
          .filter((e) => e.storeId === st.id)
          .reduce((sum, e) => sum + e.amount, 0);
        const sStockVal = allStocks
          .filter((sk) => sk.storeId === st.id)
          .reduce((sum, sk) => sum + sk.quantity * (productMap.get(sk.productId)?.costPrice ?? 0), 0);

        return {
          storeId: st.id,
          storeName: st.name,
          storeCode: st.code,
          city: st.city,
          salesCount: sSales.length,
          revenue: sRev,
          grossProfit: sRev - sCogs,
          expenses: sExp,
          stockValue: sStockVal,
        };
      });

      // Manager product performance ranking
      const scopedSaleIds = new Set(scopedSales.map((s) => s.id));
      const productPerfMap = new Map<
        number,
        { productId: number; name: string; sku: string; qtySold: number; revenue: number; profit: number }
      >();
      for (const p of allProducts) {
        productPerfMap.set(p.id, {
          productId: p.id,
          name: p.name,
          sku: p.sku,
          qtySold: 0,
          revenue: 0,
          profit: 0,
        });
      }
      for (const item of allSaleItems) {
        if (!scopedSaleIds.has(item.saleId)) continue;
        const entry = productPerfMap.get(item.productId);
        if (entry) {
          entry.qtySold += item.quantity;
          entry.revenue += item.lineTotal;
          entry.profit += item.lineTotal - item.unitCost * item.quantity;
        }
      }
      const productPerformance = Array.from(productPerfMap.values()).sort(
        (a, b) => b.revenue - a.revenue,
      );

      res.json({
        finance: {
          revenue,
          costOfGoodsSold,
          grossProfit,
          totalExpenses,
          estimatedNetProfit,
          cashflowNet,
          stockCostValue,
          customerReceivables,
          supplierPayables,
          salesCount: scopedSales.length,
        },
        storeComparison,
        lowStockAlerts,
        notifications: unreadNotifs,
        recentAudit,
        manager: {
          topProducts: productPerformance.slice(0, 5),
          slowProducts: [...productPerformance].reverse().slice(0, 5),
          recentMovements: storeId
            ? recentMovements.filter((m) => m.storeId === storeId)
            : recentMovements,
          registers: storeId
            ? allRegisters.filter((r) => r.storeId === storeId).slice(0, 10)
            : allRegisters.slice(0, 10),
          stockCounts: storeId
            ? allCounts.filter((c) => c.storeId === storeId).slice(0, 5)
            : allCounts.slice(0, 5),
        },
      });
    } catch (error) {
      console.error('Dashboards failed:', error);
      res.status(500).json({ error: 'Impossible de générer les tableaux de bord.' });
    }
  },
);

// --- NOTIFICATIONS & GLOBAL SEARCH ---
posFinanceRouter.get(
  '/companies/:companyId/notifications',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.companyId, companyId))
        .orderBy(desc(notifications.createdAt))
        .limit(50);
      res.json({ notifications: rows });
    } catch (error) {
      console.error('Notifications failed:', error);
      res.status(500).json({ error: 'Impossible de charger les notifications.' });
    }
  },
);

posFinanceRouter.patch(
  '/companies/:companyId/notifications/:notifId/read',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const notifId = Number(req.params['notifId']);
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.id, notifId), eq(notifications.companyId, companyId)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Mark notification read failed:', error);
      res.status(500).json({ error: 'Impossible de marquer comme lu.' });
    }
  },
);

posFinanceRouter.get(
  '/companies/:companyId/search',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      if (q.length < 2) {
        res.json({ products: [], customers: [], suppliers: [], sales: [] });
        return;
      }
      const pattern = `%${q}%`;

      const [matchedProducts, matchedCustomers, matchedSuppliers, matchedSales] =
        await Promise.all([
          db
            .select({ id: products.id, name: products.name, sku: products.sku, sellingPrice: products.sellingPrice })
            .from(products)
            .where(
              and(
                eq(products.companyId, companyId),
                or(
                  ilike(products.name, pattern),
                  ilike(products.sku, pattern),
                  ilike(products.barcode, pattern),
                ),
              ),
            )
            .limit(8),
          db
            .select({ id: customers.id, name: customers.name, phone: customers.phone, creditBalance: customers.creditBalance })
            .from(customers)
            .where(
              and(
                eq(customers.companyId, companyId),
                or(ilike(customers.name, pattern), ilike(customers.phone, pattern)),
              ),
            )
            .limit(8),
          db
            .select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone })
            .from(suppliers)
            .where(and(eq(suppliers.companyId, companyId), ilike(suppliers.name, pattern)))
            .limit(8),
          db
            .select({ id: sales.id, receiptNumber: sales.receiptNumber, totalAmount: sales.totalAmount, status: sales.status })
            .from(sales)
            .where(and(eq(sales.companyId, companyId), ilike(sales.receiptNumber, pattern)))
            .limit(8),
        ]);

      res.json({
        products: matchedProducts,
        customers: matchedCustomers,
        suppliers: matchedSuppliers,
        sales: matchedSales,
      });
    } catch (error) {
      console.error('Global search failed:', error);
      res.status(500).json({ error: 'Erreur lors de la recherche.' });
    }
  },
);

// --- FLUTTER / OFFLINE SYNC PREPARATION ---
posFinanceRouter.get(
  '/companies/:companyId/sync/bootstrap',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = Number(req.query['storeId']);
      if (!storeId) {
        res.status(400).json({ error: 'storeId requis pour synchroniser le cache local.' });
        return;
      }

      const [catalog, stocks, customerList] = await Promise.all([
        db.select().from(products).where(and(eq(products.companyId, companyId), eq(products.isActive, true))),
        db
          .select()
          .from(storeStocks)
          .where(and(eq(storeStocks.companyId, companyId), eq(storeStocks.storeId, storeId))),
        db.select().from(customers).where(eq(customers.companyId, companyId)),
      ]);

      const stockMap = new Map(stocks.map((s) => [s.productId, s.quantity]));

      res.json({
        serverTimestamp: new Date().toISOString(),
        storeId,
        products: catalog.map((p) => ({
          ...p,
          availableQuantity: stockMap.get(p.id) ?? 0,
        })),
        customers: customerList,
      });
    } catch (error) {
      console.error('Sync bootstrap failed:', error);
      res.status(500).json({ error: 'Erreur lors de la synchronisation du catalogue.' });
    }
  },
);

posFinanceRouter.post(
  '/companies/:companyId/sync/batch',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.POS_SELL),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { storeId, operations } = req.body ?? {};
      const stId = Number(storeId);
      if (!stId || !Array.isArray(operations)) {
        res.status(400).json({ error: 'storeId et tableau operations requis.' });
        return;
      }

      const allowDiscount = hasPermission(
        req.membership!.role,
        req.membership!.permissions,
        PERMISSIONS.POS_DISCOUNT,
      );

      const results = [];
      for (const op of operations) {
        const opId = String(op.clientOperationId ?? '');
        if (!opId) continue;

        const existing = await db
          .select()
          .from(syncQueueLogs)
          .where(
            and(
              eq(syncQueueLogs.companyId, companyId),
              eq(syncQueueLogs.clientOperationId, opId),
            ),
          );

        if (existing.length > 0) {
          results.push({ ...existing[0], idempotentReplay: true });
          continue;
        }

        try {
          if (op.operationType === 'offline_sale') {
            const saleRes = await db.transaction(async (tx) =>
              executeSaleTx(tx, {
                companyId,
                storeId: stId,
                registerId: op.payload?.registerId ? Number(op.payload.registerId) : null,
                customerId: op.payload?.customerId ? Number(op.payload.customerId) : null,
                items: op.payload?.items ?? [],
                discountAmount: op.payload?.discountAmount ?? 0,
                payments: op.payload?.payments ?? [],
                idempotencyKey: opId,
                notes: `[SYNC HORS-LIGNE] ${op.payload?.notes ?? ''}`,
                userId: req.authUser!.id,
                allowDiscount,
              }),
            );

            await db.insert(syncQueueLogs).values({
              companyId,
              storeId: stId,
              clientOperationId: opId,
              operationType: 'offline_sale',
              status: 'processed',
              serverResult: { saleId: saleRes.sale.id, receiptNumber: saleRes.sale.receiptNumber },
              createdByUserId: req.authUser!.id,
            });

            results.push({
              clientOperationId: opId,
              status: 'processed',
              receiptNumber: saleRes.sale.receiptNumber,
            });
          } else {
            results.push({
              clientOperationId: opId,
              status: 'rejected',
              error: 'Type d’opération non supporté',
            });
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Conflit serveur';
          const status = err instanceof DomainError && err.statusCode === 409 ? 'conflict' : 'rejected';

          await db.insert(syncQueueLogs).values({
            companyId,
            storeId: stId,
            clientOperationId: opId,
            operationType: String(op.operationType ?? 'unknown'),
            status,
            serverResult: { error: message },
            createdByUserId: req.authUser!.id,
          });

          results.push({ clientOperationId: opId, status, error: message });
        }
      }

      res.json({ results });
    } catch (error) {
      console.error('Sync batch failed:', error);
      res.status(500).json({ error: 'Erreur lors de la synchronisation hors-ligne.' });
    }
  },
);
