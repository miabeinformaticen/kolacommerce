import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { NextFunction, Response } from 'express';
import { db } from '../db/index.ts';
import {
  aiUsageLogs,
  companyMemberships,
  companyModules,
  companySubscriptions,
  products,
  saasInvoices,
  stores,
  subscriptionPlans,
} from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { DomainError, type DbTx } from './commerce-engine.ts';

export const MODULE_CATALOG = [
  { key: 'pos', labelFr: 'Point de vente (POS)', labelEn: 'Point of Sale (POS)', core: true },
  { key: 'inventory', labelFr: 'Stocks & Entrepôts', labelEn: 'Inventory & Warehouses', core: true },
  { key: 'purchasing', labelFr: 'Achats & Fournisseurs', labelEn: 'Purchasing & Suppliers', core: false },
  { key: 'customers', labelFr: 'Clients & Fidélité', labelEn: 'Customers & Loyalty', core: false },
  { key: 'documents', labelFr: 'Devis, Factures & QR', labelEn: 'Quotes, Invoices & QR', core: false },
  { key: 'intelligence', labelFr: 'Prévisions & Anomalies', labelEn: 'Forecasts & Anomalies', core: false },
  { key: 'ai_assistant', labelFr: 'Assistant IA Commercial', labelEn: 'AI Business Assistant', core: false },
  { key: 'multi_store', labelFr: 'Multi-établissements', labelEn: 'Multi-establishments', core: false },
  { key: 'api_access', labelFr: 'API Externe & Clés', labelEn: 'External API & Keys', core: false },
] as const;

export type ModuleKey = (typeof MODULE_CATALOG)[number]['key'];

export const DEFAULT_SUBSCRIPTION_PLANS = [
  {
    code: 'essential',
    name: 'Essentiel',
    monthlyPriceFcfa: 15000,
    annualPriceFcfa: 150000,
    maxStores: 1,
    maxUsers: 4,
    maxProducts: 300,
    maxAiCallsMonth: 30,
    includedModules: ['pos', 'inventory', 'purchasing', 'customers', 'documents'],
    features: [
      '1 boutique / point de vente',
      'Jusqu’à 4 utilisateurs avec RBAC',
      '300 fiches produits & QR codes',
      'Devis, factures PDF et caisse Mobile Money',
    ],
  },
  {
    code: 'pro',
    name: 'Pro',
    monthlyPriceFcfa: 39000,
    annualPriceFcfa: 390000,
    maxStores: 5,
    maxUsers: 20,
    maxProducts: 3000,
    maxAiCallsMonth: 300,
    includedModules: [
      'pos',
      'inventory',
      'purchasing',
      'customers',
      'documents',
      'intelligence',
      'ai_assistant',
      'multi_store',
    ],
    features: [
      'Jusqu’à 5 boutiques & entrepôts liés',
      'Tarification spécifique par boutique',
      'Détection d’anomalies & prévisions de rupture',
      'Assistant IA Gemini (300 requêtes / mois)',
    ],
  },
  {
    code: 'network',
    name: 'Réseau',
    monthlyPriceFcfa: 89000,
    annualPriceFcfa: 890000,
    maxStores: 50,
    maxUsers: 150,
    maxProducts: 30000,
    maxAiCallsMonth: 2500,
    includedModules: MODULE_CATALOG.map((m) => m.key),
    features: [
      'Jusqu’à 50 établissements & entrepôts centraux',
      'Clés API externes & intégrations ERP',
      'Assistant IA avancé (2 500 requêtes / mois)',
      'Support prioritaire & exports conformité complets',
    ],
  },
];

export async function ensureSubscriptionPlans(executor: DbTx | typeof db = db) {
  for (const plan of DEFAULT_SUBSCRIPTION_PLANS) {
    await executor
      .insert(subscriptionPlans)
      .values(plan)
      .onConflictDoNothing({ target: subscriptionPlans.code });
  }
  return executor.select().from(subscriptionPlans).orderBy(subscriptionPlans.monthlyPriceFcfa);
}

export async function ensureCompanySaasSetup(
  companyId: number,
  executor: DbTx | typeof db = db,
  defaultPlanCode: 'essential' | 'pro' | 'network' = 'pro',
) {
  const plans = await ensureSubscriptionPlans(executor);
  const existingSub = await executor
    .select()
    .from(companySubscriptions)
    .where(eq(companySubscriptions.companyId, companyId));

  let subscription = existingSub[0];
  const targetPlan = plans.find((p) => p.code === defaultPlanCode) ?? plans[1] ?? plans[0];

  if (!subscription && targetPlan) {
    const now = new Date();
    const trialEnd = new Date(now.getTime() + 14 * 86_400_000);
    const [createdSub] = await executor
      .insert(companySubscriptions)
      .values({
        companyId,
        planId: targetPlan.id,
        status: 'trial',
        billingCycle: 'monthly',
        trialEndsAt: trialEnd,
        currentPeriodEnd: trialEnd,
        paymentProvider: 'tmoney',
      })
      .onConflictDoNothing({ target: companySubscriptions.companyId })
      .returning();
    subscription = createdSub;
  }

  const existingModules = await executor
    .select()
    .from(companyModules)
    .where(eq(companyModules.companyId, companyId));

  if (existingModules.length === 0) {
    const planModules = new Set(targetPlan?.includedModules ?? MODULE_CATALOG.map((m) => m.key));
    for (const mod of MODULE_CATALOG) {
      await executor
        .insert(companyModules)
        .values({
          companyId,
          moduleKey: mod.key,
          enabled: planModules.has(mod.key),
          config: {},
        })
        .onConflictDoNothing({
          target: [companyModules.companyId, companyModules.moduleKey],
        });
    }
  }

  return subscription;
}

export async function getCompanySaasOverview(companyId: number) {
  await ensureCompanySaasSetup(companyId);

  const [plans, subRows, moduleRows, invoiceRows, storeCountRes, userCountRes, prodCountRes, aiCountRes] =
    await Promise.all([
      db.select().from(subscriptionPlans).orderBy(subscriptionPlans.monthlyPriceFcfa),
      db.select().from(companySubscriptions).where(eq(companySubscriptions.companyId, companyId)),
      db.select().from(companyModules).where(eq(companyModules.companyId, companyId)),
      db
        .select()
        .from(saasInvoices)
        .where(eq(saasInvoices.companyId, companyId))
        .orderBy(desc(saasInvoices.issuedAt))
        .limit(20),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(stores)
        .where(and(eq(stores.companyId, companyId), eq(stores.isActive, true))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(companyMemberships)
        .where(and(eq(companyMemberships.companyId, companyId), eq(companyMemberships.isActive, true))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(products)
        .where(and(eq(products.companyId, companyId), eq(products.isActive, true))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(aiUsageLogs)
        .where(
          and(
            eq(aiUsageLogs.companyId, companyId),
            gte(aiUsageLogs.createdAt, new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
          ),
        ),
    ]);

  const subscription = subRows[0];
  const currentPlan = plans.find((p) => p.id === subscription?.planId) ?? plans[0];

  return {
    plans,
    subscription,
    currentPlan,
    modules: MODULE_CATALOG.map((meta) => {
      const row = moduleRows.find((r) => r.moduleKey === meta.key);
      return {
        ...meta,
        enabled: row ? row.enabled : true,
        config: row?.config ?? {},
      };
    }),
    usage: {
      storesCount: storeCountRes[0]?.count ?? 0,
      usersCount: userCountRes[0]?.count ?? 0,
      productsCount: prodCountRes[0]?.count ?? 0,
      aiCallsThisMonth: aiCountRes[0]?.count ?? 0,
    },
    saasInvoices: invoiceRows,
  };
}

export async function checkPlanQuota(
  companyId: number,
  resource: 'stores' | 'users' | 'products' | 'ai_calls',
): Promise<void> {
  const overview = await getCompanySaasOverview(companyId);
  if (!overview.subscription || !overview.currentPlan) return;

  if (overview.subscription.status === 'suspended') {
    throw new DomainError(
      403,
      'Abonnement suspendu. Veuillez régulariser votre facture SaaS pour continuer.',
    );
  }

  const plan = overview.currentPlan;
  const { usage } = overview;

  if (resource === 'stores' && usage.storesCount >= plan.maxStores) {
    throw new DomainError(
      403,
      `Quota plan ${plan.name} atteint : maximum ${plan.maxStores} boutique(s). Passez au plan supérieur.`,
    );
  }
  if (resource === 'users' && usage.usersCount >= plan.maxUsers) {
    throw new DomainError(
      403,
      `Quota plan ${plan.name} atteint : maximum ${plan.maxUsers} utilisateur(s). Passez au plan supérieur.`,
    );
  }
  if (resource === 'products' && usage.productsCount >= plan.maxProducts) {
    throw new DomainError(
      403,
      `Quota plan ${plan.name} atteint : maximum ${plan.maxProducts} produit(s). Passez au plan supérieur.`,
    );
  }
  if (resource === 'ai_calls' && usage.aiCallsThisMonth >= plan.maxAiCallsMonth) {
    throw new DomainError(
      403,
      `Quota IA mensuel du plan ${plan.name} atteint (${plan.maxAiCallsMonth} requêtes/mois).`,
    );
  }
}

export async function isModuleEnabled(companyId: number, moduleKey: ModuleKey): Promise<boolean> {
  await ensureCompanySaasSetup(companyId);
  const [row] = await db
    .select()
    .from(companyModules)
    .where(and(eq(companyModules.companyId, companyId), eq(companyModules.moduleKey, moduleKey)));
  return row ? row.enabled : true;
}

export function requireModuleEnabled(moduleKey: ModuleKey) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const companyId = Number(req.params['companyId']) || req.apiKeyCompanyId;
      if (!companyId) {
        next();
        return;
      }
      const enabled = await isModuleEnabled(companyId, moduleKey);
      if (!enabled) {
        res.status(403).json({
          error: `Le module "${moduleKey}" est désactivé pour cette entreprise.`,
          moduleKey,
        });
        return;
      }
      next();
    } catch (error) {
      console.error('Module gate check failed:', error);
      res.status(500).json({ error: 'Impossible de vérifier l’activation du module.' });
    }
  };
}
