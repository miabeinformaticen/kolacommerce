import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  categories,
  productPriceHistory,
  products,
  storeProductPrices,
  storeStocks,
  stores,
} from '../db/schema.ts';
import {
  recordAuditLog,
  requireAuth,
  requireCompanyAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { DomainError } from '../services/commerce-engine.ts';
import { PERMISSIONS } from '../services/permissions.ts';
import { checkPlanQuota } from '../services/saas.ts';

export const catalogRouter = Router();

catalogRouter.get(
  '/companies/:companyId/categories',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(categories)
        .where(eq(categories.companyId, companyId))
        .orderBy(categories.name);
      res.json({ categories: rows });
    } catch (error) {
      console.error('List categories failed:', error);
      res.status(500).json({ error: 'Impossible de charger les catégories.' });
    }
  },
);

catalogRouter.post(
  '/companies/:companyId/categories',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { name, description } = req.body ?? {};
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Le nom de catégorie est requis.' });
        return;
      }

      const [category] = await db
        .insert(categories)
        .values({
          companyId,
          name: name.trim(),
          description: typeof description === 'string' ? description.trim() : '',
        })
        .returning();

      res.status(201).json({ category });
    } catch (error) {
      console.error('Create category failed:', error);
      res.status(500).json({ error: 'Impossible de créer la catégorie.' });
    }
  },
);

catalogRouter.get(
  '/companies/:companyId/products',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = req.query['storeId'] ? Number(req.query['storeId']) : undefined;

      const productRows = await db
        .select()
        .from(products)
        .where(eq(products.companyId, companyId))
        .orderBy(desc(products.id));

      const catRows = await db
        .select()
        .from(categories)
        .where(eq(categories.companyId, companyId));

      const stockRows = await db
        .select()
        .from(storeStocks)
        .where(eq(storeStocks.companyId, companyId));

      const storePriceRows = await db
        .select()
        .from(storeProductPrices)
        .where(eq(storeProductPrices.companyId, companyId));

      const catMap = new Map(catRows.map((c) => [c.id, c.name]));

      const enriched = productRows.map((p) => {
        const stocks = stockRows.filter((s) => s.productId === p.id);
        const sPrices = storePriceRows.filter((sp) => sp.productId === p.id);
        const storeSpecific = storeId
          ? sPrices.find((sp) => sp.storeId === storeId)?.sellingPrice
          : undefined;
        const storeStock = storeId
          ? stocks.find((s) => s.storeId === storeId)?.quantity ?? 0
          : stocks.reduce((sum, s) => sum + s.quantity, 0);

        return {
          ...p,
          categoryName: p.categoryId ? catMap.get(p.categoryId) ?? 'Général' : 'Général',
          storeSellingPrice: storeSpecific !== undefined ? storeSpecific : p.sellingPrice,
          storePrices: sPrices.map((sp) => ({
            storeId: sp.storeId,
            sellingPrice: sp.sellingPrice,
          })),
          storeQuantity: storeStock,
          totalQuantity: stocks.reduce((sum, s) => sum + s.quantity, 0),
          stockByStore: stocks.map((s) => ({
            storeId: s.storeId,
            quantity: s.quantity,
          })),
        };
      });

      res.json({ products: enriched });
    } catch (error) {
      console.error('List products failed:', error);
      res.status(500).json({ error: 'Impossible de charger les produits.' });
    }
  },
);

catalogRouter.post(
  '/companies/:companyId/products',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      await checkPlanQuota(companyId, 'products');
      const {
        name,
        sku,
        barcode,
        categoryId,
        description,
        unit,
        costPrice,
        sellingPrice,
        minStockAlert,
        imageUrl,
        trackBatches,
        initialStockStoreId,
        initialStockQty,
      } = req.body ?? {};

      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Le nom du produit est requis.' });
        return;
      }

      const cleanSku =
        typeof sku === 'string' && sku.trim()
          ? sku.trim().toUpperCase()
          : `PRD-${Date.now().toString().slice(-6)}`;

      const cost = Math.max(0, Math.round(Number(costPrice ?? 0)));
      const sell = Math.max(0, Math.round(Number(sellingPrice ?? 0)));
      const alertQty = Math.max(0, Math.round(Number(minStockAlert ?? 5)));

      const created = await db.transaction(async (tx) => {
        const [product] = await tx
          .insert(products)
          .values({
            companyId,
            categoryId: categoryId ? Number(categoryId) : null,
            sku: cleanSku,
            barcode: typeof barcode === 'string' ? barcode.trim() : '',
            name: name.trim(),
            description: typeof description === 'string' ? description.trim() : '',
            unit: typeof unit === 'string' && unit.trim() ? unit.trim() : 'unité',
            costPrice: cost,
            sellingPrice: sell,
            minStockAlert: alertQty,
            imageUrl: typeof imageUrl === 'string' ? imageUrl.trim() : '',
            trackBatches: Boolean(trackBatches),
          })
          .returning();

        const companyStores = await tx
          .select()
          .from(stores)
          .where(eq(stores.companyId, companyId));

        for (const st of companyStores) {
          const qty =
            initialStockStoreId && Number(initialStockStoreId) === st.id
              ? Math.max(0, Math.round(Number(initialStockQty ?? 0)))
              : 0;
          await tx.insert(storeStocks).values({
            companyId,
            storeId: st.id,
            productId: product.id,
            quantity: qty,
          });
        }

        return product;
      });

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'PRODUCT_CREATED',
        entityType: 'product',
        entityId: created.id,
        details: { sku: created.sku, name: created.name, sellingPrice: created.sellingPrice },
      });

      res.status(201).json({ product: created });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Create product failed:', error);
      res.status(500).json({ error: 'Impossible de créer le produit (SKU peut-être déjà utilisé).' });
    }
  },
);

catalogRouter.put(
  '/companies/:companyId/stores/:storeId/prices',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = Number(req.params['storeId']);
      const productId = Number(req.body?.productId);
      const sellingPrice = Math.max(0, Math.round(Number(req.body?.sellingPrice ?? -1)));

      if (!productId || sellingPrice < 0) {
        res.status(400).json({ error: 'productId et sellingPrice valides requis.' });
        return;
      }

      const [saved] = await db
        .insert(storeProductPrices)
        .values({
          companyId,
          storeId,
          productId,
          sellingPrice,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [storeProductPrices.storeId, storeProductPrices.productId],
          set: { sellingPrice, updatedAt: new Date() },
        })
        .returning();

      await recordAuditLog({
        companyId,
        storeId,
        userId: req.authUser!.id,
        action: 'STORE_PRICE_UPDATED',
        entityType: 'store_product_price',
        entityId: saved.id,
        details: { productId, storeId, sellingPrice },
      });

      res.json({ storePrice: saved });
    } catch (error) {
      console.error('Store price update failed:', error);
      res.status(500).json({ error: 'Impossible d’enregistrer le tarif spécifique boutique.' });
    }
  },
);

catalogRouter.patch(
  '/companies/:companyId/products/:productId',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const productId = Number(req.params['productId']);
      const {
        name,
        barcode,
        categoryId,
        unit,
        costPrice,
        sellingPrice,
        minStockAlert,
        isActive,
        priceChangeReason,
      } = req.body ?? {};

      const updated = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(products)
          .where(and(eq(products.id, productId), eq(products.companyId, companyId)));

        if (!existing) return null;

        const nextCost =
          costPrice !== undefined ? Math.max(0, Math.round(Number(costPrice))) : existing.costPrice;
        const nextSell =
          sellingPrice !== undefined
            ? Math.max(0, Math.round(Number(sellingPrice)))
            : existing.sellingPrice;

        const [row] = await tx
          .update(products)
          .set({
            ...(typeof name === 'string' && name.trim() ? { name: name.trim() } : {}),
            ...(typeof barcode === 'string' ? { barcode: barcode.trim() } : {}),
            ...(categoryId !== undefined ? { categoryId: categoryId ? Number(categoryId) : null } : {}),
            ...(typeof unit === 'string' && unit.trim() ? { unit: unit.trim() } : {}),
            costPrice: nextCost,
            sellingPrice: nextSell,
            ...(minStockAlert !== undefined
              ? { minStockAlert: Math.max(0, Math.round(Number(minStockAlert))) }
              : {}),
            ...(typeof isActive === 'boolean' ? { isActive } : {}),
            updatedAt: new Date(),
          })
          .where(eq(products.id, productId))
          .returning();

        if (nextCost !== existing.costPrice || nextSell !== existing.sellingPrice) {
          await tx.insert(productPriceHistory).values({
            companyId,
            productId,
            oldCostPrice: existing.costPrice,
            newCostPrice: nextCost,
            oldSellingPrice: existing.sellingPrice,
            newSellingPrice: nextSell,
            changedByUserId: req.authUser!.id,
            reason:
              typeof priceChangeReason === 'string' && priceChangeReason.trim()
                ? priceChangeReason.trim()
                : 'Mise à jour tarifaire',
          });
        }

        return row;
      });

      if (!updated) {
        res.status(404).json({ error: 'Produit introuvable.' });
        return;
      }

      res.json({ product: updated });
    } catch (error) {
      console.error('Update product failed:', error);
      res.status(500).json({ error: 'Impossible de mettre à jour le produit.' });
    }
  },
);

catalogRouter.get(
  '/companies/:companyId/products/:productId/price-history',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const productId = Number(req.params['productId']);
      const rows = await db
        .select()
        .from(productPriceHistory)
        .where(
          and(
            eq(productPriceHistory.companyId, companyId),
            eq(productPriceHistory.productId, productId),
          ),
        )
        .orderBy(desc(productPriceHistory.createdAt));

      res.json({ history: rows });
    } catch (error) {
      console.error('Price history failed:', error);
      res.status(500).json({ error: 'Impossible de charger l’historique des prix.' });
    }
  },
);

catalogRouter.post(
  '/companies/:companyId/products/import-csv',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { rows } = req.body ?? {};
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'Aucune ligne CSV valide fournie.' });
        return;
      }

      const importedCount = await db.transaction(async (tx) => {
        const companyStores = await tx
          .select()
          .from(stores)
          .where(eq(stores.companyId, companyId));
        let count = 0;

        for (const r of rows.slice(0, 200)) {
          if (!r || typeof r.name !== 'string' || !r.name.trim()) continue;
          const sku =
            typeof r.sku === 'string' && r.sku.trim()
              ? r.sku.trim().toUpperCase()
              : `CSV-${Date.now().toString().slice(-5)}-${count}`;
          const [prod] = await tx
            .insert(products)
            .values({
              companyId,
              sku,
              barcode: typeof r.barcode === 'string' ? r.barcode.trim() : '',
              name: r.name.trim(),
              unit: typeof r.unit === 'string' && r.unit.trim() ? r.unit.trim() : 'unité',
              costPrice: Math.max(0, Math.round(Number(r.costPrice ?? 0))),
              sellingPrice: Math.max(0, Math.round(Number(r.sellingPrice ?? 0))),
              minStockAlert: Math.max(0, Math.round(Number(r.minStockAlert ?? 5))),
            })
            .onConflictDoNothing({ target: [products.companyId, products.sku] })
            .returning();

          if (prod) {
            count++;
            for (const st of companyStores) {
              await tx.insert(storeStocks).values({
                companyId,
                storeId: st.id,
                productId: prod.id,
                quantity: 0,
              });
            }
          }
        }
        return count;
      });

      res.status(201).json({ importedCount });
    } catch (error) {
      console.error('CSV import failed:', error);
      res.status(500).json({ error: 'Erreur lors de l’importation CSV.' });
    }
  },
);
