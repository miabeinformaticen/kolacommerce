import { and, eq, sql, type ExtractTablesWithRelations } from 'drizzle-orm';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema.ts';
import {
  auditLogs,
  cashMovements,
  cashRegisters,
  companies,
  customers,
  notifications,
  products,
  saleItems,
  salePayments,
  sales,
  stockMovements,
  stockTransfers,
  storeProductPrices,
  storeStocks,
} from '../db/schema.ts';

export type DbTx = PgTransaction<
  NodePgQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

export class DomainError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function adjustStoreStockTx(
  tx: DbTx,
  params: {
    companyId: number;
    storeId: number;
    productId: number;
    quantityDelta: number;
    movementType: string;
    reason: string;
    unitCost?: number;
    referenceType?: string;
    referenceId?: string;
    idempotencyKey?: string;
    userId: number;
  },
) {
  if (params.idempotencyKey) {
    const existingMovements = await tx
      .select()
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.companyId, params.companyId),
          eq(stockMovements.idempotencyKey, params.idempotencyKey),
        ),
      );
    if (existingMovements.length > 0) {
      return { movement: existingMovements[0], idempotentReplay: true };
    }
  }

  const [product] = await tx
    .select()
    .from(products)
    .where(and(eq(products.id, params.productId), eq(products.companyId, params.companyId)));

  if (!product) {
    throw new DomainError(404, `Produit introuvable (#${params.productId}).`);
  }

  // Ensure row exists first, then lock row with FOR UPDATE
  await tx
    .insert(storeStocks)
    .values({
      companyId: params.companyId,
      storeId: params.storeId,
      productId: params.productId,
      quantity: 0,
    })
    .onConflictDoNothing({
      target: [storeStocks.storeId, storeStocks.productId],
    });

  const lockedRows = await tx
    .select()
    .from(storeStocks)
    .where(
      and(
        eq(storeStocks.companyId, params.companyId),
        eq(storeStocks.storeId, params.storeId),
        eq(storeStocks.productId, params.productId),
      ),
    )
    .for('update');

  const stockRow = lockedRows[0];
  const before = stockRow.quantity;
  const after = before + params.quantityDelta;

  if (after < 0) {
    throw new DomainError(
      409,
      `Stock insuffisant pour "${product.name}" (disponible : ${before}, demandé : ${Math.abs(params.quantityDelta)}).`,
    );
  }

  await tx
    .update(storeStocks)
    .set({
      quantity: after,
      updatedAt: new Date(),
    })
    .where(eq(storeStocks.id, stockRow.id));

  const [movement] = await tx
    .insert(stockMovements)
    .values({
      companyId: params.companyId,
      storeId: params.storeId,
      productId: params.productId,
      movementType: params.movementType,
      quantityDelta: params.quantityDelta,
      quantityBefore: before,
      quantityAfter: after,
      unitCost: params.unitCost ?? product.costPrice,
      reason: params.reason,
      referenceType: params.referenceType ?? '',
      referenceId: params.referenceId ?? '',
      idempotencyKey: params.idempotencyKey ?? '',
      createdByUserId: params.userId,
    })
    .returning();

  if (after <= product.minStockAlert && params.quantityDelta < 0) {
    await tx.insert(notifications).values({
      companyId: params.companyId,
      storeId: params.storeId,
      type: 'low_stock',
      severity: after === 0 ? 'critical' : 'warning',
      title: `Alerte stock : ${product.name}`,
      message: `Niveau actuel : ${after} ${product.unit} (seuil : ${product.minStockAlert}).`,
      entityType: 'product',
      entityId: String(product.id),
    });
  }

  return { movement, before, after, product, idempotentReplay: false };
}

export interface SaleItemInput {
  productId: number;
  quantity: number;
  unitPrice?: number;
  discount?: number;
}

export interface SalePaymentInput {
  method: 'cash' | 'tmoney' | 'flooz' | 'card' | 'credit';
  amount: number;
  tenderedAmount?: number;
  externalReference?: string;
  confirmExternal?: boolean;
}

export async function executeSaleTx(
  tx: DbTx,
  params: {
    companyId: number;
    storeId: number;
    registerId?: number | null;
    customerId?: number | null;
    items: SaleItemInput[];
    discountAmount?: number;
    payments: SalePaymentInput[];
    idempotencyKey?: string;
    notes?: string;
    userId: number;
    allowDiscount: boolean;
  },
) {
  if (!params.items || params.items.length === 0) {
    throw new DomainError(400, 'Le panier est vide.');
  }

  if (params.idempotencyKey) {
    const existingSales = await tx
      .select()
      .from(sales)
      .where(
        and(
          eq(sales.companyId, params.companyId),
          eq(sales.idempotencyKey, params.idempotencyKey),
        ),
      );
    if (existingSales.length > 0) {
      const existingSale = existingSales[0];
      const existingItems = await tx
        .select()
        .from(saleItems)
        .where(eq(saleItems.saleId, existingSale.id));
      const existingPayments = await tx
        .select()
        .from(salePayments)
        .where(eq(salePayments.saleId, existingSale.id));
      return {
        sale: existingSale,
        items: existingItems,
        payments: existingPayments,
        idempotentReplay: true,
      };
    }
  }

  const [company] = await tx
    .select()
    .from(companies)
    .where(eq(companies.id, params.companyId));
  if (!company) {
    throw new DomainError(404, 'Entreprise introuvable.');
  }

  // Load store-specific price overrides for this store
  const storePriceRows = await tx
    .select()
    .from(storeProductPrices)
    .where(
      and(
        eq(storeProductPrices.companyId, params.companyId),
        eq(storeProductPrices.storeId, params.storeId),
      ),
    );
  const storePriceMap = new Map(storePriceRows.map((sp) => [sp.productId, sp.sellingPrice]));

  // Sort items by productId to prevent concurrent deadlocks
  const sortedItems = [...params.items].sort((a, b) => a.productId - b.productId);

  let subtotal = 0;
  let totalCostOfGoods = 0;
  const preparedLines: Array<{
    productId: number;
    productName: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    discount: number;
    lineTotal: number;
  }> = [];

  for (const item of sortedItems) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new DomainError(400, 'Les quantités vendues doivent être des entiers positifs.');
    }

    const [product] = await tx
      .select()
      .from(products)
      .where(and(eq(products.id, item.productId), eq(products.companyId, params.companyId)));

    if (!product || !product.isActive) {
      throw new DomainError(404, `Produit introuvable ou inactif (#${item.productId}).`);
    }

    const lineDiscount = Math.max(0, Math.round(item.discount ?? 0));
    if (lineDiscount > 0 && !params.allowDiscount) {
      throw new DomainError(403, 'Vous n’êtes pas autorisé à accorder des remises.');
    }

    const storeSpecificPrice = storePriceMap.get(product.id);
    const effectiveDefaultPrice =
      storeSpecificPrice !== undefined ? storeSpecificPrice : product.sellingPrice;
    const unitPrice =
      item.unitPrice !== undefined ? Math.round(item.unitPrice) : effectiveDefaultPrice;
    const rawLine = unitPrice * item.quantity;
    const lineTotal = Math.max(0, rawLine - lineDiscount);

    subtotal += lineTotal;
    totalCostOfGoods += product.costPrice * item.quantity;

    preparedLines.push({
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      quantity: item.quantity,
      unitPrice,
      unitCost: product.costPrice,
      discount: lineDiscount,
      lineTotal,
    });
  }

  const globalDiscount = Math.max(0, Math.round(params.discountAmount ?? 0));
  if (globalDiscount > 0 && !params.allowDiscount) {
    throw new DomainError(403, 'Vous n’êtes pas autorisé à appliquer une remise globale.');
  }

  const totalAmount = Math.max(0, subtotal - globalDiscount);

  let register: typeof cashRegisters.$inferSelect | undefined;
  if (params.registerId) {
    const [foundReg] = await tx
      .select()
      .from(cashRegisters)
      .where(
        and(
          eq(cashRegisters.id, params.registerId),
          eq(cashRegisters.companyId, params.companyId),
          eq(cashRegisters.storeId, params.storeId),
        ),
      )
      .for('update');
    if (!foundReg || foundReg.status !== 'open') {
      throw new DomainError(409, 'La caisse sélectionnée n’est pas ouverte.');
    }
    register = foundReg;
  }

  let confirmedPaid = 0;
  let pendingMobileMoney = 0;
  let creditAmount = 0;
  let changeGiven = 0;

  const paymentRecords: Array<{
    method: string;
    amount: number;
    status: 'confirmed' | 'pending_external';
    externalReference: string;
  }> = [];

  for (const p of params.payments) {
    const amt = Math.round(p.amount);
    if (amt <= 0) continue;

    if (p.method === 'cash') {
      const tendered = p.tenderedAmount !== undefined ? Math.round(p.tenderedAmount) : amt;
      if (tendered > amt) {
        changeGiven += tendered - amt;
      }
      confirmedPaid += amt;
      paymentRecords.push({
        method: 'cash',
        amount: amt,
        status: 'confirmed',
        externalReference: '',
      });
    } else if (p.method === 'tmoney' || p.method === 'flooz') {
      const ref = (p.externalReference ?? '').trim();
      const isConfirmed = Boolean(ref && p.confirmExternal === true);
      if (isConfirmed) {
        confirmedPaid += amt;
      } else {
        pendingMobileMoney += amt;
      }
      paymentRecords.push({
        method: p.method,
        amount: amt,
        status: isConfirmed ? 'confirmed' : 'pending_external',
        externalReference: ref,
      });
    } else if (p.method === 'card') {
      confirmedPaid += amt;
      paymentRecords.push({
        method: 'card',
        amount: amt,
        status: 'confirmed',
        externalReference: (p.externalReference ?? '').trim(),
      });
    } else if (p.method === 'credit') {
      if (!params.customerId) {
        throw new DomainError(400, 'Un client doit être sélectionné pour enregistrer une vente à crédit.');
      }
      creditAmount += amt;
    }
  }

  const paidAmount = Math.min(totalAmount, confirmedPaid);
  const amountDue = Math.max(0, totalAmount - paidAmount);

  // Enforce customer credit limit BEFORE committing sale or deducting stock
  const creditIncrease = creditAmount > 0 ? Math.min(creditAmount, amountDue) : amountDue;
  const effectiveCreditAddition =
    pendingMobileMoney === 0 ? creditIncrease : Math.max(0, amountDue - pendingMobileMoney);

  if (params.customerId) {
    const [cust] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.id, params.customerId), eq(customers.companyId, params.companyId)))
      .for('update');

    if (!cust) {
      throw new DomainError(404, 'Client introuvable.');
    }

    if (
      effectiveCreditAddition > 0 &&
      cust.creditLimit > 0 &&
      cust.creditBalance + effectiveCreditAddition > cust.creditLimit
    ) {
      throw new DomainError(
        409,
        `Plafond de crédit dépassé pour ${cust.name} (encours actuel : ${cust.creditBalance.toLocaleString('fr-FR')} FCFA, plafond : ${cust.creditLimit.toLocaleString('fr-FR')} FCFA).`,
      );
    }
  } else if (amountDue > 0 && pendingMobileMoney === 0) {
    throw new DomainError(400, 'Sélectionnez un client pour un paiement partiel ou à crédit.');
  }

  let status: 'completed' | 'partial' | 'pending_payment' = 'completed';
  if (amountDue > 0) {
    if (pendingMobileMoney > 0 && paidAmount === 0) {
      status = 'pending_payment';
    } else {
      status = 'partial';
    }
  }

  const receiptNumber = `TCK-${params.storeId}-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;

  const [sale] = await tx
    .insert(sales)
    .values({
      companyId: params.companyId,
      storeId: params.storeId,
      registerId: register?.id ?? null,
      customerId: params.customerId ?? null,
      receiptNumber,
      status,
      subtotal,
      discountAmount: globalDiscount,
      totalAmount,
      paidAmount,
      amountDue,
      changeGiven,
      costOfGoods: totalCostOfGoods,
      idempotencyKey: params.idempotencyKey ?? '',
      notes: params.notes ?? '',
      cashierUserId: params.userId,
    })
    .returning();

  const insertedItems = await tx
    .insert(saleItems)
    .values(
      preparedLines.map((line) => ({
        companyId: params.companyId,
        saleId: sale.id,
        ...line,
      })),
    )
    .returning();

  // Deduct stock atomically inside the same transaction
  for (const line of preparedLines) {
    await adjustStoreStockTx(tx, {
      companyId: params.companyId,
      storeId: params.storeId,
      productId: line.productId,
      quantityDelta: -line.quantity,
      movementType: 'sale',
      reason: `Vente ${receiptNumber}`,
      unitCost: line.unitCost,
      referenceType: 'sale',
      referenceId: String(sale.id),
      userId: params.userId,
    });
  }

  const insertedPayments =
    paymentRecords.length > 0
      ? await tx
          .insert(salePayments)
          .values(
            paymentRecords.map((pr) => ({
              companyId: params.companyId,
              storeId: params.storeId,
              saleId: sale.id,
              registerId: register?.id ?? null,
              method: pr.method,
              amount: pr.amount,
              status: pr.status,
              externalReference: pr.externalReference,
              idempotencyKey: params.idempotencyKey ?? '',
              createdByUserId: params.userId,
            })),
          )
          .returning()
      : [];

  let registerCashDelta = 0;
  for (const pr of insertedPayments) {
    if (pr.status === 'confirmed') {
      if (pr.method === 'cash') {
        registerCashDelta += pr.amount;
      }
      await tx.insert(cashMovements).values({
        companyId: params.companyId,
        storeId: params.storeId,
        registerId: register?.id ?? null,
        type: 'sale',
        amount: pr.amount,
        paymentMethod: pr.method,
        reason: `Encaissement vente ${receiptNumber}`,
        referenceId: String(sale.id),
        createdByUserId: params.userId,
      });
    } else if (pr.status === 'pending_external') {
      await tx.insert(notifications).values({
        companyId: params.companyId,
        storeId: params.storeId,
        type: 'mobile_money_pending',
        severity: 'warning',
        title: `Paiement ${pr.method.toUpperCase()} en attente (${receiptNumber})`,
        message: `Montant de ${pr.amount.toLocaleString('fr-FR')} FCFA en attente de référence opérateur confirmée.`,
        entityType: 'sale',
        entityId: String(sale.id),
      });
    }
  }

  if (register && registerCashDelta > 0) {
    await tx
      .update(cashRegisters)
      .set({
        expectedBalance: sql`${cashRegisters.expectedBalance} + ${registerCashDelta}`,
      })
      .where(eq(cashRegisters.id, register.id));
  }

  if (params.customerId) {
    const earnedPoints = Math.floor((paidAmount / 1000) * company.loyaltyPointsPer1000);
    await tx
      .update(customers)
      .set({
        totalSpent: sql`${customers.totalSpent} + ${totalAmount}`,
        loyaltyPoints: sql`${customers.loyaltyPoints} + ${earnedPoints}`,
        creditBalance: sql`${customers.creditBalance} + ${effectiveCreditAddition}`,
      })
      .where(and(eq(customers.id, params.customerId), eq(customers.companyId, params.companyId)));
  }

  await tx.insert(auditLogs).values({
    companyId: params.companyId,
    storeId: params.storeId,
    userId: params.userId,
    action: 'SALE_CREATED',
    entityType: 'sale',
    entityId: String(sale.id),
    details: {
      receiptNumber,
      totalAmount,
      paidAmount,
      amountDue,
      status,
    },
  });

  return {
    sale,
    items: insertedItems,
    payments: insertedPayments,
    idempotentReplay: false,
  };
}

export async function confirmMobileMoneyPaymentTx(
  tx: DbTx,
  params: {
    companyId: number;
    paymentId: number;
    externalReference: string;
    userId: number;
  },
) {
  const cleanRef = params.externalReference.trim();
  if (cleanRef.length < 4) {
    throw new DomainError(400, 'Veuillez saisir la référence réelle de transaction opérateur (Flooz/TMoney).');
  }

  const [payment] = await tx
    .select()
    .from(salePayments)
    .where(and(eq(salePayments.id, params.paymentId), eq(salePayments.companyId, params.companyId)))
    .for('update');

  if (!payment) {
    throw new DomainError(404, 'Paiement introuvable.');
  }
  if (payment.status === 'confirmed') {
    return { payment, alreadyConfirmed: true };
  }

  const [updatedPayment] = await tx
    .update(salePayments)
    .set({
      status: 'confirmed',
      externalReference: cleanRef,
    })
    .where(eq(salePayments.id, payment.id))
    .returning();

  const [sale] = await tx
    .select()
    .from(sales)
    .where(and(eq(sales.id, payment.saleId), eq(sales.companyId, params.companyId)))
    .for('update');

  if (!sale) {
    throw new DomainError(404, 'Vente associée introuvable.');
  }

  const newPaid = Math.min(sale.totalAmount, sale.paidAmount + payment.amount);
  const newDue = Math.max(0, sale.totalAmount - newPaid);
  const newStatus = newDue === 0 ? 'completed' : 'partial';

  await tx
    .update(sales)
    .set({
      paidAmount: newPaid,
      amountDue: newDue,
      status: newStatus,
    })
    .where(eq(sales.id, sale.id));

  await tx.insert(cashMovements).values({
    companyId: params.companyId,
    storeId: payment.storeId,
    registerId: payment.registerId,
    type: 'sale',
    amount: payment.amount,
    paymentMethod: payment.method,
    reason: `Confirmation ${payment.method.toUpperCase()} (${cleanRef}) — ${sale.receiptNumber}`,
    referenceId: String(sale.id),
    createdByUserId: params.userId,
  });

  await tx.insert(auditLogs).values({
    companyId: params.companyId,
    storeId: payment.storeId,
    userId: params.userId,
    action: 'MOBILE_MONEY_CONFIRMED',
    entityType: 'sale_payment',
    entityId: String(payment.id),
    details: { saleId: sale.id, externalReference: cleanRef, amount: payment.amount },
  });

  return { payment: updatedPayment, saleStatus: newStatus, alreadyConfirmed: false };
}

export async function refundSaleTx(
  tx: DbTx,
  params: {
    companyId: number;
    saleId: number;
    reason: string;
    userId: number;
  },
) {
  const [sale] = await tx
    .select()
    .from(sales)
    .where(and(eq(sales.id, params.saleId), eq(sales.companyId, params.companyId)))
    .for('update');

  if (!sale) {
    throw new DomainError(404, 'Vente introuvable.');
  }
  if (sale.status === 'refunded' || sale.status === 'cancelled') {
    throw new DomainError(409, 'Cette vente a déjà été remboursée ou annulée.');
  }

  const items = await tx
    .select()
    .from(saleItems)
    .where(and(eq(saleItems.saleId, sale.id), eq(saleItems.companyId, params.companyId)));

  for (const item of [...items].sort((a, b) => a.productId - b.productId)) {
    await adjustStoreStockTx(tx, {
      companyId: params.companyId,
      storeId: sale.storeId,
      productId: item.productId,
      quantityDelta: item.quantity,
      movementType: 'return',
      reason: `Remboursement ${sale.receiptNumber} : ${params.reason}`,
      unitCost: item.unitCost,
      referenceType: 'sale_refund',
      referenceId: String(sale.id),
      userId: params.userId,
    });
  }

  const [updatedSale] = await tx
    .update(sales)
    .set({ status: 'refunded' })
    .where(eq(sales.id, sale.id))
    .returning();

  if (sale.paidAmount > 0) {
    await tx.insert(cashMovements).values({
      companyId: params.companyId,
      storeId: sale.storeId,
      registerId: sale.registerId,
      type: 'refund',
      amount: -sale.paidAmount,
      paymentMethod: 'cash',
      reason: `Remboursement vente ${sale.receiptNumber} : ${params.reason}`,
      referenceId: String(sale.id),
      createdByUserId: params.userId,
    });

    if (sale.registerId) {
      await tx
        .update(cashRegisters)
        .set({
          expectedBalance: sql`${cashRegisters.expectedBalance} - ${sale.paidAmount}`,
        })
        .where(eq(cashRegisters.id, sale.registerId));
    }
  }

  if (sale.customerId && sale.amountDue > 0) {
    await tx
      .update(customers)
      .set({
        creditBalance: sql`GREATEST(0, ${customers.creditBalance} - ${sale.amountDue})`,
      })
      .where(and(eq(customers.id, sale.customerId), eq(customers.companyId, params.companyId)));
  }

  await tx.insert(auditLogs).values({
    companyId: params.companyId,
    storeId: sale.storeId,
    userId: params.userId,
    action: 'SALE_REFUNDED',
    entityType: 'sale',
    entityId: String(sale.id),
    details: { receiptNumber: sale.receiptNumber, reason: params.reason, refundedAmount: sale.paidAmount },
  });

  return updatedSale;
}

export async function transferStockTx(
  tx: DbTx,
  params: {
    companyId: number;
    fromStoreId: number;
    toStoreId: number;
    items: Array<{ productId: number; quantity: number }>;
    notes?: string;
    userId: number;
  },
) {
  if (params.fromStoreId === params.toStoreId) {
    throw new DomainError(400, 'Les boutiques source et destination doivent être différentes.');
  }
  if (!params.items || params.items.length === 0) {
    throw new DomainError(400, 'Veuillez ajouter au moins un produit au transfert.');
  }

  const sortedItems = [...params.items].sort((a, b) => a.productId - b.productId);
  const transferLines: schema.TransferItem[] = [];

  for (const item of sortedItems) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new DomainError(400, 'La quantité transférée doit être positive.');
    }

    const outResult = await adjustStoreStockTx(tx, {
      companyId: params.companyId,
      storeId: params.fromStoreId,
      productId: item.productId,
      quantityDelta: -item.quantity,
      movementType: 'transfer_out',
      reason: `Transfert vers boutique #${params.toStoreId}`,
      referenceType: 'transfer',
      userId: params.userId,
    });

    await adjustStoreStockTx(tx, {
      companyId: params.companyId,
      storeId: params.toStoreId,
      productId: item.productId,
      quantityDelta: item.quantity,
      movementType: 'transfer_in',
      reason: `Transfert depuis boutique #${params.fromStoreId}`,
      referenceType: 'transfer',
      userId: params.userId,
    });

    transferLines.push({
      productId: item.productId,
      productName: outResult.product?.name ?? `Produit #${item.productId}`,
      sku: outResult.product?.sku ?? '',
      quantity: item.quantity,
    });
  }

  const [transfer] = await tx
    .insert(stockTransfers)
    .values({
      companyId: params.companyId,
      fromStoreId: params.fromStoreId,
      toStoreId: params.toStoreId,
      status: 'completed',
      notes: params.notes ?? '',
      items: transferLines,
      createdByUserId: params.userId,
      completedByUserId: params.userId,
      completedAt: new Date(),
    })
    .returning();

  await tx.insert(auditLogs).values({
    companyId: params.companyId,
    storeId: params.fromStoreId,
    userId: params.userId,
    action: 'STOCK_TRANSFER_COMPLETED',
    entityType: 'stock_transfer',
    entityId: String(transfer.id),
    details: { fromStoreId: params.fromStoreId, toStoreId: params.toStoreId, itemsCount: transferLines.length },
  });

  return transfer;
}
