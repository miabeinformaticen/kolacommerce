import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  cashMovements,
  customers,
  notifications,
  productBatches,
  products,
  purchaseOrders,
  sales,
  supplierPayments,
  suppliers,
} from '../db/schema.ts';
import {
  recordAuditLog,
  requireAuth,
  requireCompanyAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { DomainError, adjustStoreStockTx } from '../services/commerce-engine.ts';
import { PERMISSIONS } from '../services/permissions.ts';

export const purchasingCustomersRouter = Router();

// --- SUPPLIERS ---
purchasingCustomersRouter.get(
  '/companies/:companyId/suppliers',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.PURCHASING_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(suppliers)
        .where(eq(suppliers.companyId, companyId))
        .orderBy(suppliers.name);
      res.json({ suppliers: rows });
    } catch (error) {
      console.error('List suppliers failed:', error);
      res.status(500).json({ error: 'Impossible de charger les fournisseurs.' });
    }
  },
);

purchasingCustomersRouter.post(
  '/companies/:companyId/suppliers',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.PURCHASING_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { name, contactName, phone, email, address, taxId } = req.body ?? {};
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Le nom du fournisseur est requis.' });
        return;
      }

      const [supplier] = await db
        .insert(suppliers)
        .values({
          companyId,
          name: name.trim(),
          contactName: typeof contactName === 'string' ? contactName.trim() : '',
          phone: typeof phone === 'string' ? phone.trim() : '',
          email: typeof email === 'string' ? email.trim() : '',
          address: typeof address === 'string' ? address.trim() : '',
          taxId: typeof taxId === 'string' ? taxId.trim() : '',
        })
        .returning();

      res.status(201).json({ supplier });
    } catch (error) {
      console.error('Create supplier failed:', error);
      res.status(500).json({ error: 'Impossible de créer le fournisseur.' });
    }
  },
);

// --- PURCHASE ORDERS ---
purchasingCustomersRouter.get(
  '/companies/:companyId/purchase-orders',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.PURCHASING_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select({
          id: purchaseOrders.id,
          storeId: purchaseOrders.storeId,
          supplierId: purchaseOrders.supplierId,
          supplierName: suppliers.name,
          poNumber: purchaseOrders.poNumber,
          status: purchaseOrders.status,
          totalAmount: purchaseOrders.totalAmount,
          paidAmount: purchaseOrders.paidAmount,
          invoiceNumber: purchaseOrders.invoiceNumber,
          notes: purchaseOrders.notes,
          items: purchaseOrders.items,
          createdAt: purchaseOrders.createdAt,
        })
        .from(purchaseOrders)
        .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
        .where(eq(purchaseOrders.companyId, companyId))
        .orderBy(desc(purchaseOrders.createdAt));

      res.json({ purchaseOrders: rows });
    } catch (error) {
      console.error('List PO failed:', error);
      res.status(500).json({ error: 'Impossible de charger les bons de commande.' });
    }
  },
);

purchasingCustomersRouter.post(
  '/companies/:companyId/purchase-orders',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.PURCHASING_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { storeId, supplierId, invoiceNumber, notes, items } = req.body ?? {};
      if (!storeId || !supplierId || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Boutique, fournisseur et articles requis.' });
        return;
      }

      const created = await db.transaction(async (tx) => {
        const poItems = [];
        let totalAmount = 0;

        for (const item of items) {
          const pid = Number(item.productId);
          const qty = Math.max(1, Math.round(Number(item.orderedQty ?? 1)));
          const unitCost = Math.max(0, Math.round(Number(item.unitCost ?? 0)));
          const [prod] = await tx
            .select()
            .from(products)
            .where(and(eq(products.id, pid), eq(products.companyId, companyId)));
          if (!prod) continue;

          totalAmount += qty * unitCost;
          poItems.push({
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            orderedQty: qty,
            receivedQty: 0,
            unitCost,
          });
        }

        if (poItems.length === 0) {
          throw new DomainError(400, 'Aucun produit valide dans le bon de commande.');
        }

        const [po] = await tx
          .insert(purchaseOrders)
          .values({
            companyId,
            storeId: Number(storeId),
            supplierId: Number(supplierId),
            poNumber: `BC-${Date.now().toString().slice(-6)}`,
            status: 'ordered',
            totalAmount,
            paidAmount: 0,
            invoiceNumber: typeof invoiceNumber === 'string' ? invoiceNumber.trim() : '',
            notes: typeof notes === 'string' ? notes.trim() : '',
            items: poItems,
            createdByUserId: req.authUser!.id,
          })
          .returning();

        return po;
      });

      res.status(201).json({ purchaseOrder: created });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Create PO failed:', error);
      res.status(500).json({ error: 'Impossible de créer le bon de commande.' });
    }
  },
);

purchasingCustomersRouter.post(
  '/companies/:companyId/purchase-orders/:poId/receive',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.PURCHASING_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const poId = Number(req.params['poId']);
      const { receivedItems, invoiceNumber, batchNumber, expiresAt } = req.body ?? {};

      const updatedPo = await db.transaction(async (tx) => {
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(and(eq(purchaseOrders.id, poId), eq(purchaseOrders.companyId, companyId)))
          .for('update');

        if (!po) {
          throw new DomainError(404, 'Bon de commande introuvable.');
        }
        if (po.status === 'received' || po.status === 'cancelled') {
          throw new DomainError(409, 'Ce bon de commande est déjà clôturé.');
        }

        const receiveMap = new Map<number, number>();
        if (Array.isArray(receivedItems)) {
          for (const ri of receivedItems) {
            receiveMap.set(Number(ri.productId), Math.max(0, Math.round(Number(ri.quantity ?? 0))));
          }
        }

        let addedDebt = 0;
        const nextItems = po.items.map((item) => {
          const remaining = Math.max(0, item.orderedQty - item.receivedQty);
          const qtyToReceive =
            receiveMap.size > 0
              ? Math.min(remaining, receiveMap.get(item.productId) ?? 0)
              : remaining;
          if (qtyToReceive > 0) {
            addedDebt += qtyToReceive * item.unitCost;
          }
          return {
            ...item,
            receivedQty: item.receivedQty + qtyToReceive,
            _justReceived: qtyToReceive,
          };
        });

        for (const item of nextItems) {
          if (item._justReceived <= 0) continue;
          await adjustStoreStockTx(tx, {
            companyId,
            storeId: po.storeId,
            productId: item.productId,
            quantityDelta: item._justReceived,
            movementType: 'purchase_receipt',
            reason: `Réception ${po.poNumber}`,
            unitCost: item.unitCost,
            referenceType: 'purchase_order',
            referenceId: String(po.id),
            userId: req.authUser!.id,
          });

          if (batchNumber && expiresAt) {
            await tx.insert(productBatches).values({
              companyId,
              storeId: po.storeId,
              productId: item.productId,
              batchNumber: String(batchNumber).trim(),
              quantity: item._justReceived,
              expiresAt: String(expiresAt).trim(),
            });
          }
        }

        const allReceived = nextItems.every((i) => i.receivedQty >= i.orderedQty);
        const anyReceived = nextItems.some((i) => i.receivedQty > 0);
        const nextStatus = allReceived ? 'received' : anyReceived ? 'partial' : po.status;

        const cleanItems = nextItems.map(({ _justReceived: _, ...rest }) => rest);

        const [savedPo] = await tx
          .update(purchaseOrders)
          .set({
            status: nextStatus,
            items: cleanItems,
            invoiceNumber:
              typeof invoiceNumber === 'string' && invoiceNumber.trim()
                ? invoiceNumber.trim()
                : po.invoiceNumber,
          })
          .where(eq(purchaseOrders.id, po.id))
          .returning();

        if (addedDebt > 0) {
          await tx
            .update(suppliers)
            .set({
              balanceOwed: sql`${suppliers.balanceOwed} + ${addedDebt}`,
            })
            .where(and(eq(suppliers.id, po.supplierId), eq(suppliers.companyId, companyId)));
        }

        return savedPo;
      });

      await recordAuditLog({
        companyId,
        storeId: updatedPo.storeId,
        userId: req.authUser!.id,
        action: 'PO_RECEIVED',
        entityType: 'purchase_order',
        entityId: updatedPo.id,
        details: { poNumber: updatedPo.poNumber, status: updatedPo.status },
      });

      res.json({ purchaseOrder: updatedPo });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('PO receive failed:', error);
      res.status(500).json({ error: 'Erreur lors de la réception fournisseur.' });
    }
  },
);

purchasingCustomersRouter.post(
  '/companies/:companyId/supplier-payments',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.PURCHASING_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { storeId, supplierId, purchaseOrderId, amount, paymentMethod, reference } =
        req.body ?? {};
      const payAmt = Math.round(Number(amount ?? 0));
      if (!storeId || !supplierId || payAmt <= 0) {
        res.status(400).json({ error: 'Boutique, fournisseur et montant positif requis.' });
        return;
      }

      const payment = await db.transaction(async (tx) => {
        const [sup] = await tx
          .select()
          .from(suppliers)
          .where(and(eq(suppliers.id, Number(supplierId)), eq(suppliers.companyId, companyId)))
          .for('update');
        if (!sup) throw new DomainError(404, 'Fournisseur introuvable.');

        const [sp] = await tx
          .insert(supplierPayments)
          .values({
            companyId,
            storeId: Number(storeId),
            supplierId: sup.id,
            purchaseOrderId: purchaseOrderId ? Number(purchaseOrderId) : null,
            amount: payAmt,
            paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : 'cash',
            reference: typeof reference === 'string' ? reference.trim() : '',
            createdByUserId: req.authUser!.id,
          })
          .returning();

        await tx
          .update(suppliers)
          .set({
            balanceOwed: sql`GREATEST(0, ${suppliers.balanceOwed} - ${payAmt})`,
          })
          .where(eq(suppliers.id, sup.id));

        if (purchaseOrderId) {
          await tx
            .update(purchaseOrders)
            .set({
              paidAmount: sql`LEAST(${purchaseOrders.totalAmount}, ${purchaseOrders.paidAmount} + ${payAmt})`,
            })
            .where(
              and(
                eq(purchaseOrders.id, Number(purchaseOrderId)),
                eq(purchaseOrders.companyId, companyId),
              ),
            );
        }

        await tx.insert(cashMovements).values({
          companyId,
          storeId: Number(storeId),
          type: 'supplier_payment',
          amount: -payAmt,
          paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : 'cash',
          reason: `Règlement fournisseur : ${sup.name}`,
          referenceId: String(sp.id),
          createdByUserId: req.authUser!.id,
        });

        return sp;
      });

      res.status(201).json({ payment });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Supplier payment failed:', error);
      res.status(500).json({ error: 'Erreur lors du paiement fournisseur.' });
    }
  },
);

// --- CUSTOMERS ---
purchasingCustomersRouter.get(
  '/companies/:companyId/customers',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CUSTOMERS_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(customers)
        .where(eq(customers.companyId, companyId))
        .orderBy(desc(customers.totalSpent));
      res.json({ customers: rows });
    } catch (error) {
      console.error('List customers failed:', error);
      res.status(500).json({ error: 'Impossible de charger les clients.' });
    }
  },
);

purchasingCustomersRouter.post(
  '/companies/:companyId/customers',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CUSTOMERS_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { type, name, phone, email, address, taxId, notes, creditLimit } = req.body ?? {};
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Le nom du client est requis.' });
        return;
      }

      const [customer] = await db
        .insert(customers)
        .values({
          companyId,
          type: type === 'business' ? 'business' : 'individual',
          name: name.trim(),
          phone: typeof phone === 'string' ? phone.trim() : '',
          email: typeof email === 'string' ? email.trim() : '',
          address: typeof address === 'string' ? address.trim() : '',
          taxId: typeof taxId === 'string' ? taxId.trim() : '',
          notes: typeof notes === 'string' ? notes.trim() : '',
          creditLimit: Math.max(0, Math.round(Number(creditLimit ?? 0))),
        })
        .returning();

      res.status(201).json({ customer });
    } catch (error) {
      console.error('Create customer failed:', error);
      res.status(500).json({ error: 'Impossible de créer le client.' });
    }
  },
);

purchasingCustomersRouter.patch(
  '/companies/:companyId/customers/:customerId',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CUSTOMERS_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const customerId = Number(req.params['customerId']);
      const { creditLimit, phone, email, address, notes } = req.body ?? {};

      const [updated] = await db
        .update(customers)
        .set({
          ...(creditLimit !== undefined
            ? { creditLimit: Math.max(0, Math.round(Number(creditLimit))) }
            : {}),
          ...(typeof phone === 'string' ? { phone: phone.trim() } : {}),
          ...(typeof email === 'string' ? { email: email.trim() } : {}),
          ...(typeof address === 'string' ? { address: address.trim() } : {}),
          ...(typeof notes === 'string' ? { notes: notes.trim() } : {}),
        })
        .where(and(eq(customers.id, customerId), eq(customers.companyId, companyId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Client introuvable.' });
        return;
      }

      res.json({ customer: updated });
    } catch (error) {
      console.error('Update customer failed:', error);
      res.status(500).json({ error: 'Impossible de mettre à jour le client.' });
    }
  },
);

purchasingCustomersRouter.post(
  '/companies/:companyId/customers/:customerId/remind',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CUSTOMERS_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const customerId = Number(req.params['customerId']);
      const channel = typeof req.body?.channel === 'string' ? req.body.channel : 'sms_whatsapp';

      const [updated] = await db
        .update(customers)
        .set({ lastReminderAt: new Date() })
        .where(and(eq(customers.id, customerId), eq(customers.companyId, companyId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Client introuvable.' });
        return;
      }

      await db.insert(notifications).values({
        companyId,
        type: 'customer_reminder',
        severity: 'info',
        title: `Relance créance envoyée : ${updated.name}`,
        message: `Montant dû : ${updated.creditBalance.toLocaleString('fr-FR')} FCFA (canal : ${channel}).`,
        entityType: 'customer',
        entityId: String(updated.id),
      });

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'CUSTOMER_REMINDER_LOGGED',
        entityType: 'customer',
        entityId: updated.id,
        details: { creditBalance: updated.creditBalance, channel },
      });

      res.json({ customer: updated });
    } catch (error) {
      console.error('Customer reminder failed:', error);
      res.status(500).json({ error: 'Impossible d’enregistrer la relance client.' });
    }
  },
);

purchasingCustomersRouter.get(
  '/companies/:companyId/customers/:customerId/history',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CUSTOMERS_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const customerId = Number(req.params['customerId']);
      const rows = await db
        .select()
        .from(sales)
        .where(and(eq(sales.companyId, companyId), eq(sales.customerId, customerId)))
        .orderBy(desc(sales.createdAt));
      res.json({ sales: rows });
    } catch (error) {
      console.error('Customer history failed:', error);
      res.status(500).json({ error: 'Impossible de charger l’historique client.' });
    }
  },
);

purchasingCustomersRouter.post(
  '/companies/:companyId/customers/:customerId/repay',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CUSTOMERS_WRITE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const customerId = Number(req.params['customerId']);
      const { storeId, amount, paymentMethod } = req.body ?? {};
      const amt = Math.round(Number(amount ?? 0));
      if (!storeId || amt <= 0) {
        res.status(400).json({ error: 'Boutique et montant positif requis.' });
        return;
      }

      const updated = await db.transaction(async (tx) => {
        const [cust] = await tx
          .select()
          .from(customers)
          .where(and(eq(customers.id, customerId), eq(customers.companyId, companyId)))
          .for('update');
        if (!cust) throw new DomainError(404, 'Client introuvable.');

        const applied = Math.min(cust.creditBalance, amt);
        const [saved] = await tx
          .update(customers)
          .set({
            creditBalance: Math.max(0, cust.creditBalance - applied),
          })
          .where(eq(customers.id, cust.id))
          .returning();

        await tx.insert(cashMovements).values({
          companyId,
          storeId: Number(storeId),
          type: 'in',
          amount: applied,
          paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : 'cash',
          reason: `Règlement créance client : ${cust.name}`,
          referenceId: String(cust.id),
          createdByUserId: req.authUser!.id,
        });

        return saved;
      });

      res.json({ customer: updated });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Customer repay failed:', error);
      res.status(500).json({ error: 'Erreur lors de l’encaissement de créance.' });
    }
  },
);
