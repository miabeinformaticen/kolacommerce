import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  productBatches,
  products,
  stockCounts,
  stockMovements,
  stockTransfers,
  storeStocks,
  stores,
  type StockCountItem,
} from '../db/schema.ts';
import {
  recordAuditLog,
  requireAuth,
  requireCompanyAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  DomainError,
  adjustStoreStockTx,
  transferStockTx,
} from '../services/commerce-engine.ts';
import { PERMISSIONS } from '../services/permissions.ts';

export const inventoryRouter = Router();

inventoryRouter.get(
  '/companies/:companyId/inventory/overview',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = req.query['storeId'] ? Number(req.query['storeId']) : undefined;

      const stockRows = await db
        .select({
          id: storeStocks.id,
          storeId: storeStocks.storeId,
          storeName: stores.name,
          productId: products.id,
          sku: products.sku,
          productName: products.name,
          unit: products.unit,
          costPrice: products.costPrice,
          sellingPrice: products.sellingPrice,
          minStockAlert: products.minStockAlert,
          quantity: storeStocks.quantity,
          updatedAt: storeStocks.updatedAt,
        })
        .from(storeStocks)
        .innerJoin(products, eq(storeStocks.productId, products.id))
        .innerJoin(stores, eq(storeStocks.storeId, stores.id))
        .where(
          storeId
            ? and(eq(storeStocks.companyId, companyId), eq(storeStocks.storeId, storeId))
            : eq(storeStocks.companyId, companyId),
        );

      const totalCostValuation = stockRows.reduce(
        (sum, r) => sum + r.quantity * r.costPrice,
        0,
      );
      const totalRetailValuation = stockRows.reduce(
        (sum, r) => sum + r.quantity * r.sellingPrice,
        0,
      );
      const lowStockItems = stockRows.filter((r) => r.quantity <= r.minStockAlert);

      res.json({
        stocks: stockRows,
        valuation: {
          totalCostValuation,
          totalRetailValuation,
          potentialMargin: totalRetailValuation - totalCostValuation,
          lowStockCount: lowStockItems.length,
        },
      });
    } catch (error) {
      console.error('Inventory overview failed:', error);
      res.status(500).json({ error: 'Impossible de charger l’état des stocks.' });
    }
  },
);

inventoryRouter.get(
  '/companies/:companyId/inventory/movements',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = req.query['storeId'] ? Number(req.query['storeId']) : undefined;

      const rows = await db
        .select({
          id: stockMovements.id,
          storeId: stockMovements.storeId,
          storeName: stores.name,
          productId: stockMovements.productId,
          productName: products.name,
          sku: products.sku,
          movementType: stockMovements.movementType,
          quantityDelta: stockMovements.quantityDelta,
          quantityBefore: stockMovements.quantityBefore,
          quantityAfter: stockMovements.quantityAfter,
          unitCost: stockMovements.unitCost,
          reason: stockMovements.reason,
          createdAt: stockMovements.createdAt,
        })
        .from(stockMovements)
        .innerJoin(products, eq(stockMovements.productId, products.id))
        .innerJoin(stores, eq(stockMovements.storeId, stores.id))
        .where(
          storeId
            ? and(eq(stockMovements.companyId, companyId), eq(stockMovements.storeId, storeId))
            : eq(stockMovements.companyId, companyId),
        )
        .orderBy(desc(stockMovements.createdAt))
        .limit(150);

      res.json({ movements: rows });
    } catch (error) {
      console.error('Stock movements failed:', error);
      res.status(500).json({ error: 'Impossible de charger les mouvements de stock.' });
    }
  },
);

inventoryRouter.post(
  '/companies/:companyId/inventory/adjustments',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_ADJUST),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { storeId, productId, movementType, quantity, reason, batchNumber, expiresAt, idempotencyKey } =
        req.body ?? {};

      const qty = Math.round(Number(quantity));
      if (!storeId || !productId || !Number.isInteger(qty) || qty === 0) {
        res.status(400).json({ error: 'Boutique, produit et quantité non nulle requis.' });
        return;
      }
      if (!reason || typeof reason !== 'string' || reason.trim().length < 3) {
        res.status(400).json({ error: 'Un motif justifié est obligatoire pour tout ajustement.' });
        return;
      }

      const outboundTypes = ['out', 'damage', 'loss'];
      const allowedTypes = ['in', 'out', 'adjustment', 'damage', 'loss'];
      const cleanType = allowedTypes.includes(movementType) ? movementType : 'adjustment';
      const delta = outboundTypes.includes(cleanType) ? -Math.abs(qty) : qty;

      const result = await db.transaction(async (tx) => {
        const adj = await adjustStoreStockTx(tx, {
          companyId,
          storeId: Number(storeId),
          productId: Number(productId),
          quantityDelta: delta,
          movementType: cleanType,
          reason: reason.trim(),
          idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
          userId: req.authUser!.id,
        });

        if (delta > 0 && batchNumber && expiresAt) {
          await tx.insert(productBatches).values({
            companyId,
            storeId: Number(storeId),
            productId: Number(productId),
            batchNumber: String(batchNumber).trim(),
            quantity: delta,
            expiresAt: String(expiresAt).trim(),
          });
        }

        return adj;
      });

      await recordAuditLog({
        companyId,
        storeId: Number(storeId),
        userId: req.authUser!.id,
        action: 'STOCK_ADJUSTED',
        entityType: 'stock_movement',
        entityId: result.movement.id,
        details: { productId, delta, movementType: cleanType, reason: reason.trim() },
      });

      res.status(201).json(result);
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Stock adjustment failed:', error);
      res.status(500).json({ error: 'Impossible d’enregistrer l’ajustement de stock.' });
    }
  },
);

inventoryRouter.get(
  '/companies/:companyId/inventory/batches',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select({
          id: productBatches.id,
          storeId: productBatches.storeId,
          storeName: stores.name,
          productId: productBatches.productId,
          productName: products.name,
          batchNumber: productBatches.batchNumber,
          quantity: productBatches.quantity,
          expiresAt: productBatches.expiresAt,
        })
        .from(productBatches)
        .innerJoin(products, eq(productBatches.productId, products.id))
        .innerJoin(stores, eq(productBatches.storeId, stores.id))
        .where(eq(productBatches.companyId, companyId))
        .orderBy(productBatches.expiresAt);

      res.json({ batches: rows });
    } catch (error) {
      console.error('Batches list failed:', error);
      res.status(500).json({ error: 'Impossible de charger les lots et péremptions.' });
    }
  },
);

inventoryRouter.get(
  '/companies/:companyId/inventory/transfers',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(stockTransfers)
        .where(eq(stockTransfers.companyId, companyId))
        .orderBy(desc(stockTransfers.createdAt))
        .limit(50);

      res.json({ transfers: rows });
    } catch (error) {
      console.error('List transfers failed:', error);
      res.status(500).json({ error: 'Impossible de charger les transferts.' });
    }
  },
);

inventoryRouter.post(
  '/companies/:companyId/inventory/transfers',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_TRANSFER),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { fromStoreId, toStoreId, items, notes } = req.body ?? {};
      const transfer = await db.transaction(async (tx) =>
        transferStockTx(tx, {
          companyId,
          fromStoreId: Number(fromStoreId),
          toStoreId: Number(toStoreId),
          items: Array.isArray(items)
            ? items.map((i) => ({
                productId: Number(i.productId),
                quantity: Math.round(Number(i.quantity)),
              }))
            : [],
          notes: typeof notes === 'string' ? notes : '',
          userId: req.authUser!.id,
        }),
      );

      res.status(201).json({ transfer });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Transfer failed:', error);
      res.status(500).json({ error: 'Erreur lors du transfert entre boutiques.' });
    }
  },
);

inventoryRouter.get(
  '/companies/:companyId/inventory/counts',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(stockCounts)
        .where(eq(stockCounts.companyId, companyId))
        .orderBy(desc(stockCounts.createdAt))
        .limit(30);

      res.json({ counts: rows });
    } catch (error) {
      console.error('Stock counts failed:', error);
      res.status(500).json({ error: 'Impossible de charger les inventaires physiques.' });
    }
  },
);

inventoryRouter.post(
  '/companies/:companyId/inventory/counts',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_ADJUST),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { storeId, notes, items, validateNow } = req.body ?? {};
      if (!storeId || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Boutique et lignes comptées requises.' });
        return;
      }

      const result = await db.transaction(async (tx) => {
        const currentStocks = await tx
          .select({
            productId: storeStocks.productId,
            quantity: storeStocks.quantity,
            name: products.name,
            sku: products.sku,
          })
          .from(storeStocks)
          .innerJoin(products, eq(storeStocks.productId, products.id))
          .where(
            and(
              eq(storeStocks.companyId, companyId),
              eq(storeStocks.storeId, Number(storeId)),
            ),
          );

        const stockMap = new Map(currentStocks.map((s) => [s.productId, s]));
        const countItems: StockCountItem[] = [];

        for (const raw of items) {
          const pid = Number(raw.productId);
          const countedQty = Math.max(0, Math.round(Number(raw.countedQty ?? 0)));
          const info = stockMap.get(pid);
          if (!info) continue;
          const delta = countedQty - info.quantity;
          countItems.push({
            productId: pid,
            productName: info.name,
            sku: info.sku,
            expectedQty: info.quantity,
            countedQty,
            delta,
          });

          if (validateNow && delta !== 0) {
            await adjustStoreStockTx(tx, {
              companyId,
              storeId: Number(storeId),
              productId: pid,
              quantityDelta: delta,
              movementType: 'adjustment',
              reason: `Inventaire physique (${notes || 'écart constaté'})`,
              referenceType: 'stock_count',
              userId: req.authUser!.id,
            });
          }
        }

        const [countRecord] = await tx
          .insert(stockCounts)
          .values({
            companyId,
            storeId: Number(storeId),
            status: validateNow ? 'validated' : 'draft',
            notes: typeof notes === 'string' ? notes : '',
            items: countItems,
            createdByUserId: req.authUser!.id,
            validatedByUserId: validateNow ? req.authUser!.id : null,
            validatedAt: validateNow ? new Date() : null,
          })
          .returning();

        return countRecord;
      });

      res.status(201).json({ count: result });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Create stock count failed:', error);
      res.status(500).json({ error: 'Impossible d’enregistrer l’inventaire physique.' });
    }
  },
);
