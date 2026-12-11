import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { anomalyAlerts, products } from '../db/schema.ts';
import {
  requireAuth,
  requireCompanyAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { aiRateLimiter, validateBody } from '../middleware/security.ts';
import { DomainError } from '../services/commerce-engine.ts';
import {
  askCommercialAssistant,
  computeInventoryForecasts,
  resolveVoiceCommand,
  runAnomalyScan,
} from '../services/intelligence.ts';
import { PERMISSIONS } from '../services/permissions.ts';
import { requireModuleEnabled } from '../services/saas.ts';

export const intelligenceRouter = Router();

const anomalyStatusSchema = z.object({
  status: z.enum(['open', 'acknowledged', 'resolved']),
});

const voiceSchema = z.object({
  transcript: z.string().min(1).max(300),
  language: z.enum(['fr', 'en']).optional().default('fr'),
});

const aiChatSchema = z.object({
  prompt: z.string().min(2).max(1500),
  language: z.enum(['fr', 'en']).optional().default('fr'),
  provider: z.enum(['gemini', 'local']).optional(),
});

intelligenceRouter.get(
  '/companies/:companyId/anomalies',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INTELLIGENCE_READ),
  requireModuleEnabled('intelligence'),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(anomalyAlerts)
        .where(eq(anomalyAlerts.companyId, companyId))
        .orderBy(desc(anomalyAlerts.createdAt))
        .limit(60);
      res.json({ alerts: rows });
    } catch (error) {
      console.error('List anomalies failed:', error);
      res.status(500).json({ error: 'Impossible de charger les alertes d’anomalies.' });
    }
  },
);

intelligenceRouter.post(
  '/companies/:companyId/anomalies/scan',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INTELLIGENCE_READ),
  requireModuleEnabled('intelligence'),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = req.body?.storeId ? Number(req.body.storeId) : undefined;
      const result = await runAnomalyScan(companyId, storeId);
      res.json(result);
    } catch (error) {
      console.error('Anomaly scan failed:', error);
      res.status(500).json({ error: 'Impossible d’exécuter l’analyse d’anomalies.' });
    }
  },
);

intelligenceRouter.patch(
  '/companies/:companyId/anomalies/:alertId',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INTELLIGENCE_READ),
  requireModuleEnabled('intelligence'),
  validateBody(anomalyStatusSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const alertId = Number(req.params['alertId']);
      const { status } = req.body as z.infer<typeof anomalyStatusSchema>;

      const [updated] = await db
        .update(anomalyAlerts)
        .set({ status })
        .where(and(eq(anomalyAlerts.id, alertId), eq(anomalyAlerts.companyId, companyId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Alerte introuvable.' });
        return;
      }

      res.json({ alert: updated });
    } catch (error) {
      console.error('Update anomaly failed:', error);
      res.status(500).json({ error: 'Impossible de mettre à jour l’alerte.' });
    }
  },
);

intelligenceRouter.get(
  '/companies/:companyId/forecasts',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.INVENTORY_READ),
  requireModuleEnabled('intelligence'),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = req.query['storeId'] ? Number(req.query['storeId']) : undefined;
      const membership = req.membership!;
      const allowedStores =
        membership.role === 'owner' || membership.storeIds.length === 0
          ? null
          : membership.storeIds;

      const data = await computeInventoryForecasts(companyId, allowedStores, storeId);
      res.json(data);
    } catch (error) {
      console.error('Forecasts failed:', error);
      res.status(500).json({ error: 'Impossible de calculer les prévisions de stock.' });
    }
  },
);

intelligenceRouter.get(
  '/companies/:companyId/products/:productId/qr',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_READ),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const productId = Number(req.params['productId']);
      const [product] = await db
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.companyId, companyId)));

      if (!product) {
        res.status(404).json({ error: 'Produit introuvable.' });
        return;
      }

      const payload = JSON.stringify({
        type: 'kolacommerce-product',
        productId: product.id,
        sku: product.sku,
        barcode: product.barcode,
      });
      const qrDataUrl = await QRCode.toDataURL(payload, { width: 200, margin: 1 });
      res.json({
        qrDataUrl,
        sku: product.sku,
        barcode: product.barcode,
        name: product.name,
        sellingPrice: product.sellingPrice,
      });
    } catch (error) {
      console.error('Product QR generation failed:', error);
      res.status(500).json({ error: 'Impossible de générer le QR code produit.' });
    }
  },
);

intelligenceRouter.post(
  '/companies/:companyId/voice/parse',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.CATALOG_READ),
  validateBody(voiceSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { transcript, language } = req.body as z.infer<typeof voiceSchema>;
      const result = await resolveVoiceCommand(companyId, transcript, language);
      res.json(result);
    } catch (error) {
      console.error('Voice parse failed:', error);
      res.status(500).json({ error: 'Impossible d’analyser la commande vocale.' });
    }
  },
);

intelligenceRouter.post(
  '/companies/:companyId/ai/assistant',
  aiRateLimiter,
  requireAuth,
  requireCompanyAccess(PERMISSIONS.AI_USE),
  requireModuleEnabled('ai_assistant'),
  validateBody(aiChatSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const { prompt, language, provider } = req.body as z.infer<typeof aiChatSchema>;
      const membership = req.membership!;

      const result = await askCommercialAssistant({
        companyId,
        userId: req.authUser!.id,
        role: membership.role,
        permissions: membership.permissions,
        allowedStoreIds: membership.storeIds,
        prompt,
        language,
        providerOverride: provider,
        taskType: 'chat',
      });

      res.json(result);
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('AI assistant failed:', error);
      res.status(502).json({ error: 'Le service IA n’a pas pu répondre pour le moment.' });
    }
  },
);

intelligenceRouter.post(
  '/companies/:companyId/ai/daily-summary',
  aiRateLimiter,
  requireAuth,
  requireCompanyAccess(PERMISSIONS.AI_USE),
  requireModuleEnabled('ai_assistant'),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const language = req.body?.language === 'en' ? 'en' : 'fr';
      const provider =
        req.body?.provider === 'local' || req.body?.provider === 'gemini'
          ? req.body.provider
          : undefined;
      const membership = req.membership!;

      const prompt =
        language === 'en'
          ? 'Produce an executive daily business briefing covering revenue, urgent replenishment orders, dormant inventory, and anomaly priorities.'
          : 'Produis un bilan exécutif commercial complet du jour : ventes, priorités de réapprovisionnement, stocks dormants et anomalies à traiter.';

      const result = await askCommercialAssistant({
        companyId,
        userId: req.authUser!.id,
        role: membership.role,
        permissions: membership.permissions,
        allowedStoreIds: membership.storeIds,
        prompt,
        language,
        providerOverride: provider,
        taskType: 'daily_summary',
      });

      res.json(result);
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('AI daily summary failed:', error);
      res.status(502).json({ error: 'Impossible de générer le résumé commercial.' });
    }
  },
);
