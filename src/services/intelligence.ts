import { GoogleGenAI } from '@google/genai';
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiUsageLogs,
  anomalyAlerts,
  cashRegisters,
  companies,
  expenses,
  products,
  saleItems,
  sales,
  stockMovements,
  storeStocks,
  stores,
} from '../db/schema.ts';
import { DomainError } from './commerce-engine.ts';
import { PERMISSIONS, hasPermission } from './permissions.ts';
import { checkPlanQuota } from './saas.ts';

export interface InventoryForecastRow {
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

export async function computeInventoryForecasts(
  companyId: number,
  allowedStoreIds: number[] | null,
  targetStoreId?: number,
): Promise<{
  forecasts: InventoryForecastRow[];
  summary: {
    criticalCount: number;
    warningCount: number;
    dormantCount: number;
    totalSuggestedReorderCost: number;
  };
}> {
  const storeFilter = targetStoreId
    ? [targetStoreId]
    : allowedStoreIds && allowedStoreIds.length > 0
      ? allowedStoreIds
      : null;

  const sinceDate = new Date(Date.now() - 30 * 86_400_000);

  const [allProducts, stockRows, recentSales] = await Promise.all([
    db
      .select()
      .from(products)
      .where(and(eq(products.companyId, companyId), eq(products.isActive, true))),
    storeFilter
      ? db
          .select()
          .from(storeStocks)
          .where(and(eq(storeStocks.companyId, companyId), inArray(storeStocks.storeId, storeFilter)))
      : db.select().from(storeStocks).where(eq(storeStocks.companyId, companyId)),
    storeFilter
      ? db
          .select()
          .from(sales)
          .where(
            and(
              eq(sales.companyId, companyId),
              inArray(sales.storeId, storeFilter),
              gte(sales.createdAt, sinceDate),
            ),
          )
      : db
          .select()
          .from(sales)
          .where(and(eq(sales.companyId, companyId), gte(sales.createdAt, sinceDate))),
  ]);

  const validSaleIds = new Set(
    recentSales.filter((s) => s.status !== 'refunded' && s.status !== 'cancelled').map((s) => s.id),
  );

  const saleItemRows =
    validSaleIds.size > 0
      ? await db
          .select()
          .from(saleItems)
          .where(and(eq(saleItems.companyId, companyId), inArray(saleItems.saleId, Array.from(validSaleIds))))
      : [];

  const stockMap = new Map<number, number>();
  for (const s of stockRows) {
    stockMap.set(s.productId, (stockMap.get(s.productId) ?? 0) + s.quantity);
  }

  const soldMap = new Map<number, number>();
  for (const item of saleItemRows) {
    soldMap.set(item.productId, (soldMap.get(item.productId) ?? 0) + item.quantity);
  }

  const forecasts: InventoryForecastRow[] = allProducts.map((p) => {
    const currentStock = stockMap.get(p.id) ?? 0;
    const qtySold30d = soldMap.get(p.id) ?? 0;
    const dailyVelocity = Number((qtySold30d / 30).toFixed(2));
    const daysUntilStockout =
      dailyVelocity > 0 ? Math.max(0, Math.round(currentStock / dailyVelocity)) : null;

    let status: InventoryForecastRow['status'] = 'healthy';
    if (currentStock <= p.minStockAlert || (daysUntilStockout !== null && daysUntilStockout <= 7)) {
      status = 'critical';
    } else if (daysUntilStockout !== null && daysUntilStockout <= 14) {
      status = 'warning';
    } else if (qtySold30d === 0 && currentStock > 0) {
      status = 'dormant';
    }

    const target14d = Math.max(p.minStockAlert * 2, Math.ceil(dailyVelocity * 14));
    const suggestedOrderQty =
      status === 'critical' || status === 'warning'
        ? Math.max(0, target14d - currentStock)
        : 0;

    return {
      productId: p.id,
      sku: p.sku,
      productName: p.name,
      unit: p.unit,
      costPrice: p.costPrice,
      sellingPrice: p.sellingPrice,
      currentStock,
      minStockAlert: p.minStockAlert,
      qtySold30d,
      dailyVelocity,
      daysUntilStockout,
      status,
      suggestedOrderQty,
      estimatedOrderCost: suggestedOrderQty * p.costPrice,
    };
  });

  forecasts.sort((a, b) => {
    const weight = { critical: 0, warning: 1, dormant: 2, healthy: 3 };
    return weight[a.status] - weight[b.status] || (a.daysUntilStockout ?? 999) - (b.daysUntilStockout ?? 999);
  });

  return {
    forecasts,
    summary: {
      criticalCount: forecasts.filter((f) => f.status === 'critical').length,
      warningCount: forecasts.filter((f) => f.status === 'warning').length,
      dormantCount: forecasts.filter((f) => f.status === 'dormant').length,
      totalSuggestedReorderCost: forecasts.reduce((sum, f) => sum + f.estimatedOrderCost, 0),
    },
  };
}

export async function runAnomalyScan(companyId: number, storeId?: number) {
  const [companyRegisters, companySales, companyProducts, companyMovements, existingAlerts] =
    await Promise.all([
      db
        .select()
        .from(cashRegisters)
        .where(
          storeId
            ? and(eq(cashRegisters.companyId, companyId), eq(cashRegisters.storeId, storeId))
            : eq(cashRegisters.companyId, companyId),
        )
        .orderBy(desc(cashRegisters.openedAt))
        .limit(30),
      db
        .select()
        .from(sales)
        .where(
          storeId
            ? and(eq(sales.companyId, companyId), eq(sales.storeId, storeId))
            : eq(sales.companyId, companyId),
        )
        .orderBy(desc(sales.createdAt))
        .limit(80),
      db.select().from(products).where(eq(products.companyId, companyId)),
      db
        .select()
        .from(stockMovements)
        .where(
          storeId
            ? and(eq(stockMovements.companyId, companyId), eq(stockMovements.storeId, storeId))
            : eq(stockMovements.companyId, companyId),
        )
        .orderBy(desc(stockMovements.createdAt))
        .limit(80),
      db
        .select()
        .from(anomalyAlerts)
        .where(and(eq(anomalyAlerts.companyId, companyId), eq(anomalyAlerts.status, 'open'))),
    ]);

  const openKeys = new Set(
    existingAlerts.map((a) => `${a.category}:${a.entityType}:${a.entityId}`),
  );

  const candidates: Array<{
    storeId: number | null;
    category: string;
    severity: 'warning' | 'critical';
    title: string;
    description: string;
    metricValue: string;
    entityType: string;
    entityId: string;
  }> = [];

  // 1. Cash discrepancies
  for (const reg of companyRegisters) {
    if (reg.status === 'closed' && reg.discrepancy !== null && Math.abs(reg.discrepancy) >= 1000) {
      candidates.push({
        storeId: reg.storeId,
        category: 'cash_discrepancy',
        severity: Math.abs(reg.discrepancy) >= 5000 ? 'critical' : 'warning',
        title: `Écart de caisse détecté (${reg.name})`,
        description: `Écart de ${reg.discrepancy.toLocaleString('fr-FR')} FCFA entre le solde théorique et le comptage à la clôture.`,
        metricValue: `${reg.discrepancy} FCFA`,
        entityType: 'cash_register',
        entityId: String(reg.id),
      });
    }
  }

  // 2. Unusual high sales or heavy discounts
  const validSales = companySales.filter((s) => s.status !== 'refunded' && s.status !== 'cancelled');
  const avgSale =
    validSales.length >= 3
      ? validSales.reduce((sum, s) => sum + s.totalAmount, 0) / validSales.length
      : 0;

  for (const s of validSales) {
    if (avgSale > 0 && s.totalAmount > Math.max(150000, avgSale * 3)) {
      candidates.push({
        storeId: s.storeId,
        category: 'unusual_sale',
        severity: 'warning',
        title: `Vente inhabituellement élevée (${s.receiptNumber})`,
        description: `Montant de ${s.totalAmount.toLocaleString('fr-FR')} FCFA supérieur à 3x la moyenne récente (${Math.round(avgSale).toLocaleString('fr-FR')} FCFA).`,
        metricValue: `${s.totalAmount} FCFA`,
        entityType: 'sale',
        entityId: String(s.id),
      });
    }
    if (s.subtotal > 0 && s.discountAmount > s.subtotal * 0.25) {
      candidates.push({
        storeId: s.storeId,
        category: 'unusual_sale',
        severity: 'critical',
        title: `Remise exceptionnelle > 25% (${s.receiptNumber})`,
        description: `Remise accordée de ${s.discountAmount.toLocaleString('fr-FR')} FCFA sur un sous-total de ${s.subtotal.toLocaleString('fr-FR')} FCFA.`,
        metricValue: `${Math.round((s.discountAmount / s.subtotal) * 100)}%`,
        entityType: 'sale_discount',
        entityId: String(s.id),
      });
    }
  }

  // 3. Price anomalies (below cost selling price)
  for (const p of companyProducts) {
    if (p.costPrice > 0 && p.sellingPrice <= p.costPrice) {
      candidates.push({
        storeId: null,
        category: 'price_anomaly',
        severity: 'critical',
        title: `Vente à perte ou marge nulle : ${p.name}`,
        description: `Prix de vente (${p.sellingPrice.toLocaleString('fr-FR')} FCFA) <= prix d’achat (${p.costPrice.toLocaleString('fr-FR')} FCFA).`,
        metricValue: `${p.sellingPrice - p.costPrice} FCFA`,
        entityType: 'product',
        entityId: String(p.id),
      });
    }
  }

  // 4. Suspicious stock movements (damages/losses or massive outbound adjustments)
  for (const m of companyMovements) {
    if (
      (m.movementType === 'damage' || m.movementType === 'loss') &&
      Math.abs(m.quantityDelta) >= 3
    ) {
      candidates.push({
        storeId: m.storeId,
        category: 'suspicious_stock',
        severity: Math.abs(m.quantityDelta) >= 15 ? 'critical' : 'warning',
        title: `Perte/avarie de stock importante (${m.movementType})`,
        description: `Sortie de ${Math.abs(m.quantityDelta)} unités — Motif : ${m.reason}.`,
        metricValue: `${m.quantityDelta}`,
        entityType: 'stock_movement',
        entityId: String(m.id),
      });
    }
  }

  const inserted = [];
  for (const cand of candidates) {
    const key = `${cand.category}:${cand.entityType}:${cand.entityId}`;
    if (openKeys.has(key)) continue;
    openKeys.add(key);

    const [created] = await db
      .insert(anomalyAlerts)
      .values({
        companyId,
        storeId: cand.storeId,
        category: cand.category,
        severity: cand.severity,
        title: cand.title,
        description: cand.description,
        metricValue: cand.metricValue,
        status: 'open',
        entityType: cand.entityType,
        entityId: cand.entityId,
      })
      .returning();
    inserted.push(created);
  }

  const allAlerts = await db
    .select()
    .from(anomalyAlerts)
    .where(eq(anomalyAlerts.companyId, companyId))
    .orderBy(desc(anomalyAlerts.createdAt))
    .limit(50);

  return { newlyDetected: inserted.length, alerts: allAlerts };
}

export interface VoiceIntentResult {
  intent: 'today_sales' | 'low_stock' | 'pos_add' | 'stock_check' | 'search';
  query: string;
  quantity?: number;
  matchedProducts: Array<{ id: number; name: string; sku: string; sellingPrice: number }>;
  summaryText: string;
}

export async function resolveVoiceCommand(
  companyId: number,
  transcript: string,
  language: 'fr' | 'en' = 'fr',
): Promise<VoiceIntentResult> {
  const clean = transcript.trim();
  const lower = clean.toLowerCase();

  const allProds = await db
    .select({ id: products.id, name: products.name, sku: products.sku, sellingPrice: products.sellingPrice })
    .from(products)
    .where(and(eq(products.companyId, companyId), eq(products.isActive, true)));

  const qtyMatch = lower.match(/\b(\d+)\b/);
  const qty = qtyMatch ? Math.max(1, Number(qtyMatch[1])) : 1;

  const findMatches = (text: string) => {
    const tokens = text
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !['ajouter', 'ajoute', 'vendre', 'stock', 'combien', 'chercher', 'search', 'add', 'check', 'pour', 'avec', 'the', 'des', 'les'].includes(t));
    if (tokens.length === 0) return [];
    return allProds
      .filter((p) => {
        const hay = `${p.name} ${p.sku}`.toLowerCase();
        return tokens.some((tk) => hay.includes(tk));
      })
      .slice(0, 5);
  };

  if (
    lower.includes('ventes du jour') ||
    lower.includes('chiffre') ||
    lower.includes("today's sales") ||
    lower.includes('today sales')
  ) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todaySales = await db
      .select()
      .from(sales)
      .where(and(eq(sales.companyId, companyId), gte(sales.createdAt, startOfDay)));
    const valid = todaySales.filter((s) => s.status !== 'refunded');
    const total = valid.reduce((sum, s) => sum + s.totalAmount, 0);
    return {
      intent: 'today_sales',
      query: clean,
      matchedProducts: [],
      summaryText:
        language === 'en'
          ? `Today's sales: ${valid.length} tickets totaling ${total.toLocaleString('en-US')} FCFA.`
          : `Ventes du jour : ${valid.length} ticket(s) pour un total de ${total.toLocaleString('fr-FR')} FCFA.`,
    };
  }

  if (lower.includes('rupture') || lower.includes('alerte') || lower.includes('low stock')) {
    const fc = await computeInventoryForecasts(companyId, null);
    const criticalNames = fc.forecasts
      .filter((f) => f.status === 'critical')
      .slice(0, 4)
      .map((f) => `${f.productName} (${f.currentStock})`);
    return {
      intent: 'low_stock',
      query: clean,
      matchedProducts: [],
      summaryText:
        language === 'en'
          ? `Low stock alerts: ${fc.summary.criticalCount} critical items (${criticalNames.join(', ') || 'none'}).`
          : `Alertes de stock : ${fc.summary.criticalCount} article(s) critiques (${criticalNames.join(', ') || 'aucun'}).`,
    };
  }

  if (lower.startsWith('ajouter') || lower.startsWith('ajoute') || lower.startsWith('vendre') || lower.startsWith('add ')) {
    const matched = findMatches(lower);
    return {
      intent: 'pos_add',
      query: clean,
      quantity: qty,
      matchedProducts: matched,
      summaryText:
        matched.length > 0
          ? language === 'en'
            ? `Added ${qty} x ${matched[0].name} to cart.`
            : `Ajout POS détecté : ${qty} x ${matched[0].name}.`
          : language === 'en'
            ? `No product matched "${clean}".`
            : `Aucun produit trouvé pour "${clean}".`,
    };
  }

  if (lower.includes('stock') || lower.includes('combien')) {
    const matched = findMatches(lower);
    const stocks =
      matched.length > 0
        ? await db
            .select()
            .from(storeStocks)
            .where(and(eq(storeStocks.companyId, companyId), eq(storeStocks.productId, matched[0].id)))
        : [];
    const totalQty = stocks.reduce((sum, s) => sum + s.quantity, 0);
    return {
      intent: 'stock_check',
      query: clean,
      matchedProducts: matched,
      summaryText:
        matched.length > 0
          ? language === 'en'
            ? `${matched[0].name}: ${totalQty} in stock.`
            : `Stock pour ${matched[0].name} : ${totalQty} unité(s) au total.`
          : language === 'en'
            ? `No matching product found.`
            : `Produit non identifié pour la vérification de stock.`,
    };
  }

  const matched = findMatches(lower);
  return {
    intent: 'search',
    query: clean,
    matchedProducts: matched,
    summaryText:
      matched.length > 0
        ? `${matched.length} produit(s) trouvé(s) : ${matched.map((m) => m.name).join(', ')}.`
        : language === 'en'
          ? `No product found for "${clean}".`
          : `Aucun produit trouvé pour "${clean}".`,
  };
}

export async function askCommercialAssistant(params: {
  companyId: number;
  userId: number;
  role: string;
  permissions: string[];
  allowedStoreIds: number[];
  prompt: string;
  language: 'fr' | 'en';
  providerOverride?: 'gemini' | 'local';
  taskType?: 'chat' | 'daily_summary';
}) {
  await checkPlanQuota(params.companyId, 'ai_calls');

  const [company] = await db.select().from(companies).where(eq(companies.id, params.companyId));
  if (!company) throw new DomainError(404, 'Entreprise introuvable.');

  const selectedProvider =
    params.providerOverride ?? (company.aiProvider === 'local' ? 'local' : 'gemini');

  const canReadFinance = hasPermission(params.role, params.permissions, PERMISSIONS.FINANCE_READ);
  const storeScope =
    params.role === 'owner' || params.allowedStoreIds.length === 0 ? null : params.allowedStoreIds;

  const [companyStores, allSales, allExpenses, forecastsResult, openAlerts] = await Promise.all([
    db.select().from(stores).where(eq(stores.companyId, params.companyId)),
    storeScope
      ? db
          .select()
          .from(sales)
          .where(and(eq(sales.companyId, params.companyId), inArray(sales.storeId, storeScope)))
          .orderBy(desc(sales.createdAt))
          .limit(50)
      : db
          .select()
          .from(sales)
          .where(eq(sales.companyId, params.companyId))
          .orderBy(desc(sales.createdAt))
          .limit(50),
    canReadFinance
      ? storeScope
          ? db
              .select()
              .from(expenses)
              .where(
                and(eq(expenses.companyId, params.companyId), inArray(expenses.storeId, storeScope)),
              )
              .limit(50)
          : db.select().from(expenses).where(eq(expenses.companyId, params.companyId)).limit(50)
      : Promise.resolve([]),
    computeInventoryForecasts(params.companyId, storeScope),
    db
      .select()
      .from(anomalyAlerts)
      .where(and(eq(anomalyAlerts.companyId, params.companyId), eq(anomalyAlerts.status, 'open')))
      .limit(10),
  ]);

  const authorizedStores = storeScope
    ? companyStores.filter((s) => storeScope.includes(s.id))
    : companyStores;

  const activeSales = allSales.filter((s) => s.status !== 'refunded' && s.status !== 'cancelled');
  const totalRevenue = activeSales.reduce((sum, s) => sum + s.totalAmount, 0);
  const totalExpenses = allExpenses.reduce((sum, e) => sum + e.amount, 0);

  const contextPayload = {
    companyName: company.name,
    currency: company.currency,
    userRole: params.role,
    authorizedStores: authorizedStores.map((s) => ({
      name: s.name,
      type: s.storeType,
      city: s.city,
    })),
    salesCount: activeSales.length,
    ...(canReadFinance
      ? {
          revenueFcfa: totalRevenue,
          expensesFcfa: totalExpenses,
        }
      : { financialDetails: 'Restricted by user RBAC permissions' }),
    inventorySummary: forecastsResult.summary,
    criticalStockItems: forecastsResult.forecasts
      .filter((f) => f.status === 'critical' || f.status === 'warning')
      .slice(0, 8)
      .map((f) => ({
        name: f.productName,
        stock: f.currentStock,
        daysUntilStockout: f.daysUntilStockout,
        suggestedOrderQty: f.suggestedOrderQty,
      })),
    dormantProducts: forecastsResult.forecasts
      .filter((f) => f.status === 'dormant')
      .slice(0, 5)
      .map((f) => f.productName),
    openAnomalies: openAlerts.map((a) => ({
      category: a.category,
      severity: a.severity,
      title: a.title,
    })),
  };

  let answerText = '';
  let modelUsed = 'deterministic-local-v1';

  if (selectedProvider === 'local') {
    const critList = contextPayload.criticalStockItems
      .slice(0, 3)
      .map((c) => `${c.name} (stock ${c.stock}, cmd +${c.suggestedOrderQty})`)
      .join('; ');
    answerText =
      params.language === 'en'
        ? `Local Summary for ${company.name} (${authorizedStores.length} accessible store(s)): ${activeSales.length} recent sales${canReadFinance ? ` totaling ${totalRevenue.toLocaleString('en-US')} ${company.currency}` : ''}. Critical/warning stock items: ${forecastsResult.summary.criticalCount + forecastsResult.summary.warningCount} (${critList || 'none'}). Open anomalies: ${openAlerts.length}.`
        : `Synthèse locale pour ${company.name} (${authorizedStores.length} établissement(s) accessible(s)) : ${activeSales.length} ventes récentes${canReadFinance ? ` pour un CA de ${totalRevenue.toLocaleString('fr-FR')} ${company.currency}` : ''}. Produits à réapprovisionner : ${forecastsResult.summary.criticalCount + forecastsResult.summary.warningCount} (${critList || 'aucun'}). Anomalies ouvertes : ${openAlerts.length}.`;
  } else {
    const apiKey = process.env['GEMINI_API_KEY'];
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new DomainError(
        503,
        'Clé GEMINI_API_KEY non configurée côté serveur. Basculez sur le moteur local ou configurez GEMINI_API_KEY dans les secrets.',
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const systemPrompt =
      params.language === 'en'
        ? `You are the KolaCommerce commercial analyst. Answer concisely in English using ONLY the verified JSON business context provided. Never invent figures or expose unauthorized financial numbers if financialDetails is restricted. Give actionable commercial and stock recommendations in FCFA.`
        : `Tu es l'analyste commercial de KolaCommerce. Réponds de manière claire, structurée et actionnable en français à partir UNIQUEMENT du contexte JSON vérifié ci-dessous. N'invente aucun chiffre et respecte les restrictions RBAC. Exprime les montants en FCFA.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `${systemPrompt}\n\nCONTEXT:\n${JSON.stringify(contextPayload)}\n\nQUESTION:\n${params.prompt}`,
    });

    answerText = response.text?.trim() ?? '';
    if (!answerText) {
      throw new DomainError(502, 'Réponse vide reçue du moteur Gemini.');
    }
    modelUsed = 'gemini-4-hydrogen';
  }

  await db.insert(aiUsageLogs).values({
    companyId: params.companyId,
    userId: params.userId,
    provider: selectedProvider,
    model: modelUsed,
    taskType: params.taskType ?? 'chat',
    promptSummary: params.prompt.slice(0, 120),
    estimatedCostMicros: selectedProvider === 'gemini' ? 150 : 0,
  });

  return {
    provider: selectedProvider,
    model: modelUsed,
    answer: answerText,
    contextStats: {
      accessibleStores: authorizedStores.length,
      criticalItems: forecastsResult.summary.criticalCount,
      openAnomalies: openAlerts.length,
    },
  };
}
