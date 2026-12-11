import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { apiKeys, auditLogs, companyMemberships, companyModules, stores, users } from '../db/schema.ts';
import { canAccessStore, hasPermission } from '../services/permissions.ts';

export interface AuthUserRecord {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  preferredLanguage: string;
}

export interface MembershipRecord {
  id: number;
  companyId: number;
  userId: number;
  role: string;
  storeIds: number[];
  permissions: string[];
  isActive: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthUserRecord;
  membership?: MembershipRecord;
  apiKeyCompanyId?: number;
  apiKeyScopes?: string[];
}

export async function upsertUserFromFirebase(
  uid: string,
  email: string,
  fullName?: string,
): Promise<AuthUserRecord> {
  try {
    const cleanEmail = email || `${uid}@user.local`;
    const cleanName = fullName?.trim() || cleanEmail.split('@')[0] || 'Utilisateur';
    const result = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        fullName: cleanName,
        preferredLanguage: 'fr',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
        },
      })
      .returning();

    const row = result[0];
    return {
      id: row.id,
      uid: row.uid,
      email: row.email,
      fullName: row.fullName,
      preferredLanguage: row.preferredLanguage ?? 'fr',
    };
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Impossible de synchroniser le compte utilisateur.', { cause: error });
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise : jeton manquant.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentification requise : jeton vide.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const dbUser = await upsertUserFromFirebase(
      decoded.uid,
      decoded.email ?? '',
      typeof decoded.name === 'string' ? decoded.name : undefined,
    );
    req.authUser = dbUser;
    next();
  } catch (error) {
    console.error('Firebase token verification failed:', error);
    res.status(401).json({ error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
  }
};

export function requireCompanyAccess(requiredPermission?: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.authUser;
      if (!user) {
        res.status(401).json({ error: 'Utilisateur non authentifié.' });
        return;
      }

      const companyId = Number(req.params['companyId']);
      if (!Number.isInteger(companyId) || companyId <= 0) {
        res.status(400).json({ error: 'Identifiant entreprise invalide.' });
        return;
      }

      const memberships = await db
        .select()
        .from(companyMemberships)
        .where(
          and(
            eq(companyMemberships.companyId, companyId),
            eq(companyMemberships.userId, user.id),
            eq(companyMemberships.isActive, true),
          ),
        );

      const membership = memberships[0];
      if (!membership) {
        res.status(403).json({
          error: 'Accès refusé : vous ne faites pas partie de cette entreprise.',
        });
        return;
      }

      if (
        requiredPermission &&
        !hasPermission(membership.role, membership.permissions ?? [], requiredPermission)
      ) {
        res.status(403).json({
          error: `Permission insuffisante (${requiredPermission}).`,
        });
        return;
      }

      const bodyStoreId =
        req.body && typeof req.body === 'object' && 'storeId' in req.body
          ? Number((req.body as Record<string, unknown>)['storeId'])
          : undefined;
      const queryStoreId = req.query['storeId'] ? Number(req.query['storeId']) : undefined;
      const paramStoreId = req.params['storeId'] ? Number(req.params['storeId']) : undefined;
      const targetStoreId = paramStoreId || bodyStoreId || queryStoreId;

      if (targetStoreId !== undefined) {
        if (!Number.isInteger(targetStoreId) || targetStoreId <= 0) {
          res.status(400).json({ error: 'Identifiant boutique invalide.' });
          return;
        }
        if (!canAccessStore(membership.role, membership.storeIds ?? [], targetStoreId)) {
          res.status(403).json({
            error: 'Accès refusé : vous n’êtes pas habilité sur cette boutique.',
          });
          return;
        }
        const [store] = await db
          .select({ id: stores.id })
          .from(stores)
          .where(and(eq(stores.id, targetStoreId), eq(stores.companyId, companyId)));
        if (!store) {
          res.status(404).json({ error: 'Boutique introuvable dans cette entreprise.' });
          return;
        }
      }

      req.membership = {
        id: membership.id,
        companyId: membership.companyId,
        userId: membership.userId,
        role: membership.role,
        storeIds: membership.storeIds ?? [],
        permissions: membership.permissions ?? [],
        isActive: membership.isActive,
      };

      next();
    } catch (error) {
      console.error('Company access check failed:', error);
      res.status(500).json({ error: 'Erreur lors de la vérification des accès.' });
    }
  };
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function requireApiKey(requiredScope: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawKey = req.headers['x-api-key'];
      if (!rawKey || typeof rawKey !== 'string' || !rawKey.trim()) {
        res.status(401).json({ error: 'Clé API manquante (en-tête x-api-key requis).' });
        return;
      }

      const keyHash = hashApiKey(rawKey.trim());
      const [keyRecord] = await db
        .select()
        .from(apiKeys)
        .where(and(eq(apiKeys.keyHash, keyHash), eq(apiKeys.isActive, true)));

      if (!keyRecord) {
        res.status(401).json({ error: 'Clé API invalide ou révoquée.' });
        return;
      }

      const [apiMod] = await db
        .select()
        .from(companyModules)
        .where(
          and(
            eq(companyModules.companyId, keyRecord.companyId),
            eq(companyModules.moduleKey, 'api_access'),
          ),
        );

      if (apiMod && !apiMod.enabled) {
        res.status(403).json({ error: 'Le module API Externe est désactivé pour cette entreprise.' });
        return;
      }

      const scopes = keyRecord.scopes ?? [];
      if (!scopes.includes('*') && !scopes.includes(requiredScope)) {
        res.status(403).json({ error: `Portée API insuffisante (${requiredScope}).` });
        return;
      }

      await db
        .update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeys.id, keyRecord.id));

      req.apiKeyCompanyId = keyRecord.companyId;
      req.apiKeyScopes = scopes;
      next();
    } catch (error) {
      console.error('API key auth failed:', error);
      res.status(500).json({ error: 'Erreur lors de la vérification de la clé API.' });
    }
  };
}

export async function recordAuditLog(params: {
  companyId: number;
  storeId?: number | null;
  userId?: number | null;
  action: string;
  entityType: string;
  entityId?: string | number;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      companyId: params.companyId,
      storeId: params.storeId ?? null,
      userId: params.userId ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined ? String(params.entityId) : '',
      details: params.details ?? {},
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}
