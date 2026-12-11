import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  apiKeys,
  auditLogs,
  companies,
  companyModules,
  companySubscriptions,
  customers,
  dataRequests,
  products,
  saasInvoices,
  sales,
  storeStocks,
  stores,
  subscriptionPlans,
  userConsents,
  users,
} from '../db/schema.ts';
import {
  hashApiKey,
  recordAuditLog,
  requireApiKey,
  requireAuth,
  requireCompanyAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { externalApiRateLimiter, validateBody } from '../middleware/security.ts';
import { PERMISSIONS } from '../services/permissions.ts';
import {
  MODULE_CATALOG,
  ensureSubscriptionPlans,
  getCompanySaasOverview,
  type ModuleKey,
} from '../services/saas.ts';

export const saasComplianceRouter = Router();

const changePlanSchema = z.object({
  planCode: z.enum(['essential', 'pro', 'network']),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  paymentProvider: z.enum(['tmoney', 'flooz', 'card', 'bank_transfer']).default('tmoney'),
});

const payInvoiceSchema = z.object({
  externalReference: z.string().min(4).max(120),
  paymentMethod: z.enum(['tmoney', 'flooz', 'card', 'bank_transfer']).default('tmoney'),
});

const toggleModuleSchema = z.object({
  enabled: z.boolean(),
});

const createApiKeySchema = z.object({
  name: z.string().min(2).max(80),
  scopes: z.array(z.string()).min(1).default(['catalog:read', 'inventory:read']),
});

const userPrefSchema = z.object({
  preferredLanguage: z.enum(['fr', 'en']),
});

const consentSchema = z.object({
  consentType: z.enum(['terms_of_service', 'privacy_policy', 'ai_processing']),
  version: z.string().max(30).default('2026.1'),
  accepted: z.boolean(),
});

// --- SAAS SUBSCRIPTIONS & MODULES ---
saasComplianceRouter.get('/saas/plans', async (_req, res) => {
  try {
    const plans = await ensureSubscriptionPlans();
    res.json({ plans, modulesCatalog: MODULE_CATALOG });
  } catch (error) {
    console.error('List SaaS plans failed:', error);
    res.status(500).json({ error: 'Impossible de charger les plans SaaS.' });
  }
});

saasComplianceRouter.get(
  '/companies/:companyId/subscription',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const overview = await getCompanySaasOverview(companyId);
      res.json(overview);
    } catch (error) {
      console.error('Subscription overview failed:', error);
      res.status(500).json({ error: 'Impossible de charger l’abonnement SaaS.' });
    }
  },
);

saasComplianceRouter.post(
  '/companies/:companyId/subscription/change',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.BILLING_MANAGE),
  validateBody(changePlanSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const body = req.body as z.infer<typeof changePlanSchema>;

      await getCompanySaasOverview(companyId);

      const [plan] = await db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.code, body.planCode));

      if (!plan) {
        res.status(404).json({ error: 'Plan introuvable.' });
        return;
      }

      const amountFcfa =
        body.billingCycle === 'annual' ? plan.annualPriceFcfa : plan.monthlyPriceFcfa;

      const result = await db.transaction(async (tx) => {
        const nextPeriodEnd = new Date(
          Date.now() + (body.billingCycle === 'annual' ? 365 : 30) * 86_400_000,
        );

        const [sub] = await tx
          .update(companySubscriptions)
          .set({
            planId: plan.id,
            billingCycle: body.billingCycle,
            paymentProvider: body.paymentProvider,
            currentPeriodEnd: nextPeriodEnd,
            updatedAt: new Date(),
          })
          .where(eq(companySubscriptions.companyId, companyId))
          .returning();

        const includedSet = new Set(plan.includedModules ?? []);
        for (const mod of MODULE_CATALOG) {
          await tx
            .insert(companyModules)
            .values({
              companyId,
              moduleKey: mod.key,
              enabled: mod.core ? true : includedSet.has(mod.key),
              config: {},
            })
            .onConflictDoUpdate({
              target: [companyModules.companyId, companyModules.moduleKey],
              set: {
                enabled: mod.core ? true : includedSet.has(mod.key),
                updatedAt: new Date(),
              },
            });
        }

        const [invoice] = await tx
          .insert(saasInvoices)
          .values({
            companyId,
            subscriptionId: sub.id,
            invoiceNumber: `SAAS-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
            amountFcfa,
            status: 'pending',
            paymentMethod: body.paymentProvider,
          })
          .returning();

        return { subscription: sub, invoice };
      });

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'SAAS_PLAN_CHANGED',
        entityType: 'company_subscription',
        entityId: result.subscription.id,
        details: { planCode: body.planCode, billingCycle: body.billingCycle, amountFcfa },
      });

      res.status(201).json(result);
    } catch (error) {
      console.error('Change SaaS plan failed:', error);
      res.status(500).json({ error: 'Impossible de modifier le plan SaaS.' });
    }
  },
);

saasComplianceRouter.post(
  '/companies/:companyId/subscription/invoices/:invoiceId/pay',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.BILLING_MANAGE),
  validateBody(payInvoiceSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const invoiceId = Number(req.params['invoiceId']);
      const body = req.body as z.infer<typeof payInvoiceSchema>;

      const [existing] = await db
        .select()
        .from(saasInvoices)
        .where(and(eq(saasInvoices.id, invoiceId), eq(saasInvoices.companyId, companyId)));

      if (!existing) {
        res.status(404).json({ error: 'Facture SaaS introuvable.' });
        return;
      }

      const [paidInvoice] = await db
        .update(saasInvoices)
        .set({
          status: 'paid',
          paymentMethod: body.paymentMethod,
          externalReference: body.externalReference.trim(),
          paidAt: new Date(),
        })
        .where(eq(saasInvoices.id, existing.id))
        .returning();

      await db
        .update(companySubscriptions)
        .set({
          status: 'active',
          updatedAt: new Date(),
        })
        .where(eq(companySubscriptions.id, existing.subscriptionId));

      res.json({ invoice: paidInvoice });
    } catch (error) {
      console.error('Pay SaaS invoice failed:', error);
      res.status(500).json({ error: 'Impossible de confirmer le règlement de la facture SaaS.' });
    }
  },
);

saasComplianceRouter.patch(
  '/companies/:companyId/modules/:moduleKey',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.COMPANY_MANAGE),
  validateBody(toggleModuleSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const moduleKey = String(req.params['moduleKey']) as ModuleKey;
      const { enabled } = req.body as z.infer<typeof toggleModuleSchema>;

      const meta = MODULE_CATALOG.find((m) => m.key === moduleKey);
      if (!meta) {
        res.status(404).json({ error: 'Module inconnu.' });
        return;
      }
      if (meta.core && !enabled) {
        res.status(400).json({ error: 'Les modules cœur (POS, Stocks) ne peuvent pas être désactivés.' });
        return;
      }

      const [updated] = await db
        .insert(companyModules)
        .values({
          companyId,
          moduleKey,
          enabled,
          config: {},
        })
        .onConflictDoUpdate({
          target: [companyModules.companyId, companyModules.moduleKey],
          set: { enabled, updatedAt: new Date() },
        })
        .returning();

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'MODULE_TOGGLED',
        entityType: 'company_module',
        entityId: moduleKey,
        details: { moduleKey, enabled },
      });

      res.json({ module: updated });
    } catch (error) {
      console.error('Toggle module failed:', error);
      res.status(500).json({ error: 'Impossible de modifier l’état du module.' });
    }
  },
);

// --- API KEYS & EXTERNAL V1 ENDPOINTS ---
saasComplianceRouter.get(
  '/companies/:companyId/api-keys',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.API_KEYS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select({
          id: apiKeys.id,
          name: apiKeys.name,
          keyPrefix: apiKeys.keyPrefix,
          scopes: apiKeys.scopes,
          isActive: apiKeys.isActive,
          lastUsedAt: apiKeys.lastUsedAt,
          createdAt: apiKeys.createdAt,
        })
        .from(apiKeys)
        .where(eq(apiKeys.companyId, companyId))
        .orderBy(desc(apiKeys.createdAt));
      res.json({ apiKeys: rows });
    } catch (error) {
      console.error('List API keys failed:', error);
      res.status(500).json({ error: 'Impossible de charger les clés API.' });
    }
  },
);

saasComplianceRouter.post(
  '/companies/:companyId/api-keys',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.API_KEYS_MANAGE),
  validateBody(createApiKeySchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const body = req.body as z.infer<typeof createApiKeySchema>;

      const rawSecret = `kc_live_${crypto.randomBytes(24).toString('hex')}`;
      const prefix = rawSecret.slice(0, 14);
      const keyHash = hashApiKey(rawSecret);

      const [created] = await db
        .insert(apiKeys)
        .values({
          companyId,
          name: body.name.trim(),
          keyPrefix: prefix,
          keyHash,
          scopes: body.scopes,
          isActive: true,
          createdByUserId: req.authUser!.id,
        })
        .returning({
          id: apiKeys.id,
          name: apiKeys.name,
          keyPrefix: apiKeys.keyPrefix,
          scopes: apiKeys.scopes,
          isActive: apiKeys.isActive,
          createdAt: apiKeys.createdAt,
        });

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'API_KEY_CREATED',
        entityType: 'api_key',
        entityId: created.id,
        details: { name: created.name, prefix },
      });

      res.status(201).json({ apiKey: created, rawKey: rawSecret });
    } catch (error) {
      console.error('Create API key failed:', error);
      res.status(500).json({ error: 'Impossible de créer la clé API.' });
    }
  },
);

saasComplianceRouter.delete(
  '/companies/:companyId/api-keys/:keyId',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.API_KEYS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const keyId = Number(req.params['keyId']);

      const [revoked] = await db
        .update(apiKeys)
        .set({ isActive: false })
        .where(and(eq(apiKeys.id, keyId), eq(apiKeys.companyId, companyId)))
        .returning({ id: apiKeys.id, isActive: apiKeys.isActive });

      if (!revoked) {
        res.status(404).json({ error: 'Clé API introuvable.' });
        return;
      }

      res.json({ apiKey: revoked });
    } catch (error) {
      console.error('Revoke API key failed:', error);
      res.status(500).json({ error: 'Impossible de révoquer la clé API.' });
    }
  },
);

saasComplianceRouter.get(
  '/external/catalog',
  externalApiRateLimiter,
  requireApiKey('catalog:read'),
  async (req: AuthRequest, res) => {
    try {
      const companyId = req.apiKeyCompanyId!;
      const rows = await db
        .select({
          id: products.id,
          sku: products.sku,
          barcode: products.barcode,
          name: products.name,
          unit: products.unit,
          sellingPrice: products.sellingPrice,
          isActive: products.isActive,
        })
        .from(products)
        .where(and(eq(products.companyId, companyId), eq(products.isActive, true)));
      res.json({ companyId, products: rows });
    } catch (error) {
      console.error('External catalog failed:', error);
      res.status(500).json({ error: 'Erreur API externe catalogue.' });
    }
  },
);

saasComplianceRouter.get(
  '/external/stocks',
  externalApiRateLimiter,
  requireApiKey('inventory:read'),
  async (req: AuthRequest, res) => {
    try {
      const companyId = req.apiKeyCompanyId!;
      const rows = await db
        .select({
          storeId: storeStocks.storeId,
          storeName: stores.name,
          storeCode: stores.code,
          productId: products.id,
          sku: products.sku,
          productName: products.name,
          quantity: storeStocks.quantity,
        })
        .from(storeStocks)
        .innerJoin(products, eq(storeStocks.productId, products.id))
        .innerJoin(stores, eq(storeStocks.storeId, stores.id))
        .where(eq(storeStocks.companyId, companyId));
      res.json({ companyId, stocks: rows });
    } catch (error) {
      console.error('External stocks failed:', error);
      res.status(500).json({ error: 'Erreur API externe stocks.' });
    }
  },
);

// --- USER LANGUAGE & COMPLIANCE ---
saasComplianceRouter.patch(
  '/me/preferences',
  requireAuth,
  validateBody(userPrefSchema),
  async (req: AuthRequest, res) => {
    try {
      const { preferredLanguage } = req.body as z.infer<typeof userPrefSchema>;
      const [updated] = await db
        .update(users)
        .set({ preferredLanguage })
        .where(eq(users.id, req.authUser!.id))
        .returning();

      res.json({
        user: {
          id: updated.id,
          uid: updated.uid,
          email: updated.email,
          fullName: updated.fullName,
          preferredLanguage: updated.preferredLanguage,
        },
      });
    } catch (error) {
      console.error('Update user preference failed:', error);
      res.status(500).json({ error: 'Impossible de enregistrer la préférence de langue.' });
    }
  },
);

saasComplianceRouter.get(
  '/companies/:companyId/compliance',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const [consents, requests] = await Promise.all([
        db
          .select()
          .from(userConsents)
          .where(and(eq(userConsents.userId, req.authUser!.id), eq(userConsents.companyId, companyId)))
          .orderBy(desc(userConsents.createdAt)),
        db
          .select()
          .from(dataRequests)
          .where(eq(dataRequests.companyId, companyId))
          .orderBy(desc(dataRequests.createdAt))
          .limit(20),
      ]);
      res.json({ consents, dataRequests: requests });
    } catch (error) {
      console.error('Compliance overview failed:', error);
      res.status(500).json({ error: 'Impossible de charger les données de conformité.' });
    }
  },
);

saasComplianceRouter.post(
  '/companies/:companyId/consents',
  requireAuth,
  requireCompanyAccess(),
  validateBody(consentSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const body = req.body as z.infer<typeof consentSchema>;
      const [consent] = await db
        .insert(userConsents)
        .values({
          userId: req.authUser!.id,
          companyId,
          consentType: body.consentType,
          version: body.version,
          accepted: body.accepted,
        })
        .returning();

      res.status(201).json({ consent });
    } catch (error) {
      console.error('Save consent failed:', error);
      res.status(500).json({ error: 'Impossible d’enregistrer le consentement.' });
    }
  },
);

saasComplianceRouter.get(
  '/companies/:companyId/compliance/export',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.REPORTS_EXPORT),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const [company] = await db.select().from(companies).where(eq(companies.id, companyId));
      const [companyStores, companyProducts, companyCustomers, companySales, recentLogs] =
        await Promise.all([
          db.select().from(stores).where(eq(stores.companyId, companyId)),
          db.select().from(products).where(eq(products.companyId, companyId)),
          db.select().from(customers).where(eq(customers.companyId, companyId)),
          db.select().from(sales).where(eq(sales.companyId, companyId)).orderBy(desc(sales.createdAt)).limit(500),
          db.select().from(auditLogs).where(eq(auditLogs.companyId, companyId)).orderBy(desc(auditLogs.createdAt)).limit(200),
        ]);

      await db.insert(dataRequests).values({
        companyId,
        userId: req.authUser!.id,
        requestType: 'export',
        status: 'completed',
        notes: 'Export JSON complet conforme',
        processedAt: new Date(),
      });

      res.json({
        exportedAt: new Date().toISOString(),
        company,
        stores: companyStores,
        products: companyProducts,
        customers: companyCustomers,
        sales: companySales,
        auditLogs: recentLogs,
      });
    } catch (error) {
      console.error('Compliance export failed:', error);
      res.status(500).json({ error: 'Impossible de générer l’export des données.' });
    }
  },
);

saasComplianceRouter.post(
  '/companies/:companyId/compliance/delete-request',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const notes =
        typeof req.body?.notes === 'string' && req.body.notes.trim()
          ? req.body.notes.trim()
          : 'Demande d’effacement / anonymisation des données personnelles';

      const [request] = await db
        .insert(dataRequests)
        .values({
          companyId,
          userId: req.authUser!.id,
          requestType: 'deletion',
          status: 'pending_review',
          notes,
        })
        .returning();

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'DATA_DELETION_REQUESTED',
        entityType: 'data_request',
        entityId: request.id,
        details: { notes },
      });

      res.status(201).json({ dataRequest: request });
    } catch (error) {
      console.error('Data deletion request failed:', error);
      res.status(500).json({ error: 'Impossible d’enregistrer la demande de suppression.' });
    }
  },
);
