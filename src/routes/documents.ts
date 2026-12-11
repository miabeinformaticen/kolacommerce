import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  commercialDocuments,
  companies,
  customers,
  stores,
  type CommercialDocLine,
} from '../db/schema.ts';
import {
  recordAuditLog,
  requireAuth,
  requireCompanyAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { validateBody } from '../middleware/security.ts';
import { PERMISSIONS } from '../services/permissions.ts';
import { requireModuleEnabled } from '../services/saas.ts';

export const documentsRouter = Router();

const createDocSchema = z.object({
  storeId: z.coerce.number().int().positive(),
  customerId: z.coerce.number().int().positive().nullable().optional(),
  saleId: z.coerce.number().int().positive().nullable().optional(),
  docType: z.enum(['quote', 'invoice', 'delivery_note', 'receipt']),
  language: z.enum(['fr', 'en']).default('fr'),
  discountAmount: z.coerce.number().min(0).default(0),
  notes: z.string().max(1000).optional().default(''),
  dueDate: z.string().max(30).optional().default(''),
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive().optional(),
        sku: z.string().max(60).optional(),
        description: z.string().min(1).max(200),
        quantity: z.coerce.number().int().positive(),
        unitPrice: z.coerce.number().min(0),
      }),
    )
    .min(1),
});

const updateStatusSchema = z.object({
  status: z.enum(['draft', 'issued', 'accepted', 'paid', 'delivered', 'cancelled']),
});

const companySettingsSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  legalName: z.string().max(160).optional(),
  rccm: z.string().max(80).optional(),
  nif: z.string().max(80).optional(),
  address: z.string().max(240).optional(),
  phone: z.string().max(60).optional(),
  logoUrl: z.string().max(500).optional(),
  documentFooter: z.string().max(400).optional(),
  defaultDocLanguage: z.enum(['fr', 'en']).optional(),
  aiProvider: z.enum(['gemini', 'local']).optional(),
});

function buildDocPrefix(docType: string): string {
  switch (docType) {
    case 'quote':
      return 'DEV';
    case 'invoice':
      return 'FAC';
    case 'delivery_note':
      return 'BL';
    default:
      return 'REC';
  }
}

documentsRouter.get('/documents/verify/:token', async (req, res) => {
  try {
    const token = String(req.params['token'] ?? '').trim();
    if (token.length < 8) {
      res.status(400).json({ error: 'Jeton de vérification invalide.' });
      return;
    }

    const rows = await db
      .select({
        docNumber: commercialDocuments.docNumber,
        docType: commercialDocuments.docType,
        language: commercialDocuments.language,
        status: commercialDocuments.status,
        totalAmount: commercialDocuments.totalAmount,
        createdAt: commercialDocuments.createdAt,
        companyName: companies.name,
        companyCity: companies.city,
        companyNif: companies.nif,
      })
      .from(commercialDocuments)
      .innerJoin(companies, eq(commercialDocuments.companyId, companies.id))
      .where(eq(commercialDocuments.verificationToken, token));

    if (rows.length === 0) {
      res.status(404).json({ valid: false, error: 'Document introuvable ou non authentique.' });
      return;
    }

    res.json({ valid: true, document: rows[0] });
  } catch (error) {
    console.error('Document verification failed:', error);
    res.status(500).json({ error: 'Erreur lors de la vérification du document.' });
  }
});

documentsRouter.get(
  '/companies/:companyId/documents',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.DOCUMENTS_MANAGE),
  requireModuleEnabled('documents'),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const docType = typeof req.query['docType'] === 'string' ? req.query['docType'] : undefined;

      const rows = await db
        .select({
          id: commercialDocuments.id,
          companyId: commercialDocuments.companyId,
          storeId: commercialDocuments.storeId,
          storeName: stores.name,
          customerId: commercialDocuments.customerId,
          customerName: customers.name,
          customerPhone: customers.phone,
          saleId: commercialDocuments.saleId,
          docType: commercialDocuments.docType,
          docNumber: commercialDocuments.docNumber,
          language: commercialDocuments.language,
          status: commercialDocuments.status,
          items: commercialDocuments.items,
          subtotal: commercialDocuments.subtotal,
          discountAmount: commercialDocuments.discountAmount,
          totalAmount: commercialDocuments.totalAmount,
          notes: commercialDocuments.notes,
          verificationToken: commercialDocuments.verificationToken,
          dueDate: commercialDocuments.dueDate,
          createdAt: commercialDocuments.createdAt,
        })
        .from(commercialDocuments)
        .leftJoin(stores, eq(commercialDocuments.storeId, stores.id))
        .leftJoin(customers, eq(commercialDocuments.customerId, customers.id))
        .where(
          docType
            ? and(
                eq(commercialDocuments.companyId, companyId),
                eq(commercialDocuments.docType, docType),
              )
            : eq(commercialDocuments.companyId, companyId),
        )
        .orderBy(desc(commercialDocuments.createdAt))
        .limit(100);

      res.json({ documents: rows });
    } catch (error) {
      console.error('List documents failed:', error);
      res.status(500).json({ error: 'Impossible de charger les documents commerciaux.' });
    }
  },
);

documentsRouter.post(
  '/companies/:companyId/documents',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.DOCUMENTS_MANAGE),
  requireModuleEnabled('documents'),
  validateBody(createDocSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const body = req.body as z.infer<typeof createDocSchema>;

      const lines: CommercialDocLine[] = body.items.map((item) => {
        const unitPrice = Math.round(item.unitPrice);
        return {
          productId: item.productId,
          sku: item.sku ?? '',
          description: item.description.trim(),
          quantity: item.quantity,
          unitPrice,
          lineTotal: unitPrice * item.quantity,
        };
      });

      const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
      const discountAmount = Math.min(subtotal, Math.round(body.discountAmount));
      const totalAmount = Math.max(0, subtotal - discountAmount);
      const docNumber = `${buildDocPrefix(body.docType)}-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
      const verificationToken = crypto.randomBytes(12).toString('hex');

      const [created] = await db
        .insert(commercialDocuments)
        .values({
          companyId,
          storeId: body.storeId,
          customerId: body.customerId ?? null,
          saleId: body.saleId ?? null,
          docType: body.docType,
          docNumber,
          language: body.language,
          status: 'issued',
          items: lines,
          subtotal,
          discountAmount,
          totalAmount,
          notes: body.notes,
          verificationToken,
          dueDate: body.dueDate,
          createdByUserId: req.authUser!.id,
        })
        .returning();

      const verifyPayload = JSON.stringify({
        type: 'kolacommerce-doc',
        docNumber: created.docNumber,
        token: created.verificationToken,
      });
      const qrDataUrl = await QRCode.toDataURL(verifyPayload, { width: 160, margin: 1 });

      await recordAuditLog({
        companyId,
        storeId: body.storeId,
        userId: req.authUser!.id,
        action: 'COMMERCIAL_DOCUMENT_CREATED',
        entityType: 'commercial_document',
        entityId: created.id,
        details: { docType: created.docType, docNumber: created.docNumber, totalAmount },
      });

      res.status(201).json({ document: created, qrDataUrl });
    } catch (error) {
      console.error('Create document failed:', error);
      res.status(500).json({ error: 'Impossible de créer le document commercial.' });
    }
  },
);

documentsRouter.patch(
  '/companies/:companyId/documents/:docId/status',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.DOCUMENTS_MANAGE),
  requireModuleEnabled('documents'),
  validateBody(updateStatusSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const docId = Number(req.params['docId']);
      const { status } = req.body as z.infer<typeof updateStatusSchema>;

      const [updated] = await db
        .update(commercialDocuments)
        .set({ status })
        .where(
          and(
            eq(commercialDocuments.id, docId),
            eq(commercialDocuments.companyId, companyId),
          ),
        )
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Document introuvable.' });
        return;
      }

      res.json({ document: updated });
    } catch (error) {
      console.error('Update document status failed:', error);
      res.status(500).json({ error: 'Impossible de mettre à jour le statut du document.' });
    }
  },
);

documentsRouter.post(
  '/companies/:companyId/documents/:docId/convert',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.DOCUMENTS_MANAGE),
  requireModuleEnabled('documents'),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const docId = Number(req.params['docId']);
      const targetType =
        req.body?.targetType === 'delivery_note' ? 'delivery_note' : 'invoice';

      const [source] = await db
        .select()
        .from(commercialDocuments)
        .where(
          and(
            eq(commercialDocuments.id, docId),
            eq(commercialDocuments.companyId, companyId),
          ),
        );

      if (!source) {
        res.status(404).json({ error: 'Document source introuvable.' });
        return;
      }

      const [converted] = await db
        .insert(commercialDocuments)
        .values({
          companyId,
          storeId: source.storeId,
          customerId: source.customerId,
          saleId: source.saleId,
          docType: targetType,
          docNumber: `${buildDocPrefix(targetType)}-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
          language: source.language,
          status: 'issued',
          items: source.items,
          subtotal: source.subtotal,
          discountAmount: source.discountAmount,
          totalAmount: source.totalAmount,
          notes: `${source.notes ? `${source.notes} · ` : ''}Converti depuis ${source.docNumber}`,
          verificationToken: crypto.randomBytes(12).toString('hex'),
          dueDate: source.dueDate,
          createdByUserId: req.authUser!.id,
        })
        .returning();

      if (source.docType === 'quote') {
        await db
          .update(commercialDocuments)
          .set({ status: 'accepted' })
          .where(eq(commercialDocuments.id, source.id));
      }

      res.status(201).json({ document: converted });
    } catch (error) {
      console.error('Convert document failed:', error);
      res.status(500).json({ error: 'Impossible de convertir le document.' });
    }
  },
);

documentsRouter.get(
  '/companies/:companyId/documents/:docId/qr',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.DOCUMENTS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const docId = Number(req.params['docId']);
      const [doc] = await db
        .select()
        .from(commercialDocuments)
        .where(
          and(
            eq(commercialDocuments.id, docId),
            eq(commercialDocuments.companyId, companyId),
          ),
        );

      if (!doc) {
        res.status(404).json({ error: 'Document introuvable.' });
        return;
      }

      const payload = JSON.stringify({
        type: 'kolacommerce-doc',
        docNumber: doc.docNumber,
        docType: doc.docType,
        totalAmount: doc.totalAmount,
        token: doc.verificationToken,
      });
      const qrDataUrl = await QRCode.toDataURL(payload, { width: 180, margin: 1 });
      res.json({ qrDataUrl, verificationToken: doc.verificationToken });
    } catch (error) {
      console.error('QR generation failed:', error);
      res.status(500).json({ error: 'Impossible de générer le QR code.' });
    }
  },
);

documentsRouter.patch(
  '/companies/:companyId/settings',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.COMPANY_MANAGE),
  validateBody(companySettingsSchema),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const body = req.body as z.infer<typeof companySettingsSchema>;

      const [updated] = await db
        .update(companies)
        .set({
          ...(body.name ? { name: body.name.trim() } : {}),
          ...(body.legalName !== undefined ? { legalName: body.legalName.trim() } : {}),
          ...(body.rccm !== undefined ? { rccm: body.rccm.trim() } : {}),
          ...(body.nif !== undefined ? { nif: body.nif.trim() } : {}),
          ...(body.address !== undefined ? { address: body.address.trim() } : {}),
          ...(body.phone !== undefined ? { phone: body.phone.trim() } : {}),
          ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl.trim() } : {}),
          ...(body.documentFooter !== undefined ? { documentFooter: body.documentFooter.trim() } : {}),
          ...(body.defaultDocLanguage ? { defaultDocLanguage: body.defaultDocLanguage } : {}),
          ...(body.aiProvider ? { aiProvider: body.aiProvider } : {}),
        })
        .where(eq(companies.id, companyId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Entreprise introuvable.' });
        return;
      }

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'COMPANY_SETTINGS_UPDATED',
        entityType: 'company',
        entityId: companyId,
        details: { defaultDocLanguage: updated.defaultDocLanguage, aiProvider: updated.aiProvider },
      });

      res.json({ company: updated });
    } catch (error) {
      console.error('Company settings update failed:', error);
      res.status(500).json({ error: 'Impossible de mettre à jour les paramètres de l’entreprise.' });
    }
  },
);
