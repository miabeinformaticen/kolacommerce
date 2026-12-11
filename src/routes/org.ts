import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  companies,
  companyMemberships,
  companyModules,
  stores,
  users,
} from '../db/schema.ts';
import {
  recordAuditLog,
  requireAuth,
  requireCompanyAccess,
  type AuthRequest,
} from '../middleware/auth.ts';
import { DomainError } from '../services/commerce-engine.ts';
import {
  PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  type Role,
} from '../services/permissions.ts';
import { checkPlanQuota, ensureCompanySaasSetup } from '../services/saas.ts';
import { seedDemoCompanyForUser } from '../services/seed.ts';

export const orgRouter = Router();

orgRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const rows = await db
      .select({
        membershipId: companyMemberships.id,
        role: companyMemberships.role,
        storeIds: companyMemberships.storeIds,
        permissions: companyMemberships.permissions,
        company: companies,
      })
      .from(companyMemberships)
      .innerJoin(companies, eq(companyMemberships.companyId, companies.id))
      .where(
        and(
          eq(companyMemberships.userId, user.id),
          eq(companyMemberships.isActive, true),
        ),
      )
      .orderBy(desc(companies.createdAt));

    const companyIds = rows.map((r) => r.company.id);
    const allStores =
      companyIds.length > 0
        ? await db.select().from(stores).where(and(eq(stores.isActive, true), inArray(stores.companyId, companyIds)))
        : [];
    const allModules =
      companyIds.length > 0
        ? await db.select().from(companyModules).where(inArray(companyModules.companyId, companyIds))
        : [];

    for (const cid of companyIds) {
      await ensureCompanySaasSetup(cid);
    }

    const enriched = rows.map((r) => {
      const compMods = allModules.filter((m) => m.companyId === r.company.id);
      const enabledModules =
        compMods.length > 0
          ? compMods.filter((m) => m.enabled).map((m) => m.moduleKey)
          : ['pos', 'inventory', 'purchasing', 'customers', 'documents', 'intelligence', 'ai_assistant', 'multi_store'];

      return {
        company: r.company,
        role: r.role,
        storeIds: r.storeIds ?? [],
        permissions:
          r.permissions && r.permissions.length > 0
            ? r.permissions
            : (ROLE_DEFAULT_PERMISSIONS[r.role as Role] ?? []),
        enabledModules,
        stores: allStores.filter((s) => {
          if (s.companyId !== r.company.id) return false;
          if (r.role === 'owner' || !r.storeIds || r.storeIds.length === 0) return true;
          return r.storeIds.includes(s.id);
        }),
      };
    });

    res.json({ user, companies: enriched });
  } catch (error) {
    console.error('Failed to load profile:', error);
    res.status(500).json({ error: 'Impossible de charger votre profil.' });
  }
});

orgRouter.post('/companies', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const { name, legalName, rccm, nif, city, address, phone, storeName, storeCity } =
      req.body ?? {};

    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Le nom de l’entreprise est requis.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [company] = await tx
        .insert(companies)
        .values({
          name: name.trim(),
          legalName: typeof legalName === 'string' ? legalName.trim() : name.trim(),
          rccm: typeof rccm === 'string' ? rccm.trim() : '',
          nif: typeof nif === 'string' ? nif.trim() : '',
          city: typeof city === 'string' && city.trim() ? city.trim() : 'Lomé',
          address: typeof address === 'string' ? address.trim() : '',
          phone: typeof phone === 'string' ? phone.trim() : '',
          createdByUserId: user.id,
        })
        .returning();

      const [firstStore] = await tx
        .insert(stores)
        .values({
          companyId: company.id,
          code: 'BTQ-01',
          name:
            typeof storeName === 'string' && storeName.trim()
              ? storeName.trim()
              : `${name.trim()} — Boutique Principale`,
          city:
            typeof storeCity === 'string' && storeCity.trim()
              ? storeCity.trim()
              : company.city,
          address: company.address ?? '',
          phone: company.phone ?? '',
          isDefault: true,
        })
        .returning();

      await tx.insert(companyMemberships).values({
        companyId: company.id,
        userId: user.id,
        role: 'owner',
        storeIds: [],
        permissions: ROLE_DEFAULT_PERMISSIONS.owner,
        isActive: true,
      });

      await ensureCompanySaasSetup(company.id, tx, 'pro');

      return { company, store: firstStore };
    });

    await recordAuditLog({
      companyId: result.company.id,
      storeId: result.store.id,
      userId: user.id,
      action: 'COMPANY_CREATED',
      entityType: 'company',
      entityId: result.company.id,
      details: { name: result.company.name },
    });

    res.status(201).json(result);
  } catch (error) {
    console.error('Company creation failed:', error);
    res.status(500).json({ error: 'Impossible de créer l’entreprise.' });
  }
});

orgRouter.post('/companies/seed-demo', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const result = await seedDemoCompanyForUser(user.id, user.email);
    res.status(201).json(result);
  } catch (error) {
    console.error('Demo seed failed:', error);
    res.status(500).json({ error: 'Impossible de créer l’entreprise de démonstration.' });
  }
});

orgRouter.get(
  '/companies/:companyId/stores',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select()
        .from(stores)
        .where(eq(stores.companyId, companyId))
        .orderBy(stores.id);

      const membership = req.membership!;
      const accessible = rows.filter((s) => {
        if (membership.role === 'owner' || membership.storeIds.length === 0) return true;
        return membership.storeIds.includes(s.id);
      });

      res.json({ stores: accessible });
    } catch (error) {
      console.error('List stores failed:', error);
      res.status(500).json({ error: 'Impossible de charger les boutiques.' });
    }
  },
);

orgRouter.post(
  '/companies/:companyId/stores',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.STORES_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      await checkPlanQuota(companyId, 'stores');

      const { name, code, city, address, phone, storeType, parentWarehouseId, managerUserId } =
        req.body ?? {};
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Le nom de la boutique est requis.' });
        return;
      }

      const validTypes = ['retail', 'warehouse', 'pos'];
      const cleanType = validTypes.includes(storeType) ? storeType : 'retail';

      const [store] = await db
        .insert(stores)
        .values({
          companyId,
          code:
            typeof code === 'string' && code.trim()
              ? code.trim().toUpperCase()
              : `${cleanType === 'warehouse' ? 'ENT' : 'BTQ'}-${Date.now().toString().slice(-4)}`,
          name: name.trim(),
          storeType: cleanType,
          parentWarehouseId: parentWarehouseId ? Number(parentWarehouseId) : null,
          managerUserId: managerUserId ? Number(managerUserId) : null,
          city: typeof city === 'string' && city.trim() ? city.trim() : 'Lomé',
          address: typeof address === 'string' ? address.trim() : '',
          phone: typeof phone === 'string' ? phone.trim() : '',
        })
        .returning();

      await recordAuditLog({
        companyId,
        storeId: store.id,
        userId: req.authUser!.id,
        action: 'STORE_CREATED',
        entityType: 'store',
        entityId: store.id,
        details: { name: store.name, code: store.code, storeType: cleanType },
      });

      res.status(201).json({ store });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Create store failed:', error);
      res.status(500).json({ error: 'Impossible de créer l’établissement.' });
    }
  },
);

orgRouter.patch(
  '/companies/:companyId/stores/:storeId',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.STORES_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const storeId = Number(req.params['storeId']);
      const { name, city, address, phone, storeType, parentWarehouseId, managerUserId } =
        req.body ?? {};
      const validTypes = ['retail', 'warehouse', 'pos'];

      const [updated] = await db
        .update(stores)
        .set({
          ...(typeof name === 'string' && name.trim() ? { name: name.trim() } : {}),
          ...(typeof city === 'string' && city.trim() ? { city: city.trim() } : {}),
          ...(typeof address === 'string' ? { address: address.trim() } : {}),
          ...(typeof phone === 'string' ? { phone: phone.trim() } : {}),
          ...(validTypes.includes(storeType) ? { storeType } : {}),
          ...(parentWarehouseId !== undefined
            ? { parentWarehouseId: parentWarehouseId ? Number(parentWarehouseId) : null }
            : {}),
          ...(managerUserId !== undefined
            ? { managerUserId: managerUserId ? Number(managerUserId) : null }
            : {}),
        })
        .where(and(eq(stores.id, storeId), eq(stores.companyId, companyId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Établissement introuvable.' });
        return;
      }

      res.json({ store: updated });
    } catch (error) {
      console.error('Update store failed:', error);
      res.status(500).json({ error: 'Impossible de modifier l’établissement.' });
    }
  },
);

orgRouter.get(
  '/companies/:companyId/members',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.USERS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select({
          membershipId: companyMemberships.id,
          role: companyMemberships.role,
          storeIds: companyMemberships.storeIds,
          permissions: companyMemberships.permissions,
          isActive: companyMemberships.isActive,
          createdAt: companyMemberships.createdAt,
          userId: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
        })
        .from(companyMemberships)
        .innerJoin(users, eq(companyMemberships.userId, users.id))
        .where(eq(companyMemberships.companyId, companyId))
        .orderBy(companyMemberships.id);

      res.json({ members: rows });
    } catch (error) {
      console.error('List members failed:', error);
      res.status(500).json({ error: 'Impossible de charger les utilisateurs.' });
    }
  },
);

orgRouter.post(
  '/companies/:companyId/members',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.USERS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      await checkPlanQuota(companyId, 'users');
      const { email, fullName, phone, role, storeIds, permissions } = req.body ?? {};
      if (!email || typeof email !== 'string' || !email.includes('@')) {
        res.status(400).json({ error: 'Adresse email valide requise.' });
        return;
      }

      const validRoles: Role[] = ['owner', 'manager', 'cashier', 'stock_clerk'];
      const chosenRole: Role = validRoles.includes(role) ? role : 'cashier';
      const cleanEmail = email.trim().toLowerCase();

      const result = await db.transaction(async (tx) => {
        const existingUsers = await tx
          .select()
          .from(users)
          .where(eq(users.email, cleanEmail));

        let targetUser = existingUsers[0];
        if (!targetUser) {
          const [created] = await tx
            .insert(users)
            .values({
              uid: `invited_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
              email: cleanEmail,
              fullName:
                typeof fullName === 'string' && fullName.trim()
                  ? fullName.trim()
                  : cleanEmail.split('@')[0],
              phone: typeof phone === 'string' ? phone.trim() : '',
            })
            .returning();
          targetUser = created;
        }

        const chosenPerms =
          Array.isArray(permissions) && permissions.length > 0
            ? permissions.filter((p): p is string => typeof p === 'string')
            : ROLE_DEFAULT_PERMISSIONS[chosenRole];

        const chosenStores = Array.isArray(storeIds)
          ? storeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
          : [];

        const [membership] = await tx
          .insert(companyMemberships)
          .values({
            companyId,
            userId: targetUser.id,
            role: chosenRole,
            storeIds: chosenStores,
            permissions: chosenPerms,
            isActive: true,
          })
          .onConflictDoUpdate({
            target: [companyMemberships.companyId, companyMemberships.userId],
            set: {
              role: chosenRole,
              storeIds: chosenStores,
              permissions: chosenPerms,
              isActive: true,
            },
          })
          .returning();

        return { membership, user: targetUser };
      });

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'MEMBER_UPSERTED',
        entityType: 'membership',
        entityId: result.membership.id,
        details: { targetEmail: cleanEmail, role: chosenRole },
      });

      res.status(201).json(result);
    } catch (error) {
      console.error('Add member failed:', error);
      res.status(500).json({ error: 'Impossible d’ajouter cet utilisateur.' });
    }
  },
);

orgRouter.patch(
  '/companies/:companyId/members/:membershipId',
  requireAuth,
  requireCompanyAccess(PERMISSIONS.USERS_MANAGE),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const membershipId = Number(req.params['membershipId']);
      const { role, storeIds, permissions, isActive } = req.body ?? {};

      const [updated] = await db
        .update(companyMemberships)
        .set({
          ...(typeof role === 'string' ? { role } : {}),
          ...(Array.isArray(storeIds) ? { storeIds: storeIds.map(Number) } : {}),
          ...(Array.isArray(permissions) ? { permissions } : {}),
          ...(typeof isActive === 'boolean' ? { isActive } : {}),
        })
        .where(
          and(
            eq(companyMemberships.id, membershipId),
            eq(companyMemberships.companyId, companyId),
          ),
        )
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Membre introuvable.' });
        return;
      }

      await recordAuditLog({
        companyId,
        userId: req.authUser!.id,
        action: 'MEMBER_UPDATED',
        entityType: 'membership',
        entityId: membershipId,
        details: { role: updated.role, isActive: updated.isActive },
      });

      res.json({ membership: updated });
    } catch (error) {
      console.error('Update member failed:', error);
      res.status(500).json({ error: 'Impossible de modifier ce membre.' });
    }
  },
);

orgRouter.get(
  '/companies/:companyId/audit-logs',
  requireAuth,
  requireCompanyAccess(),
  async (req: AuthRequest, res) => {
    try {
      const companyId = Number(req.params['companyId']);
      const rows = await db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          details: auditLogs.details,
          storeId: auditLogs.storeId,
          createdAt: auditLogs.createdAt,
          userName: users.fullName,
          userEmail: users.email,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.userId, users.id))
        .where(eq(auditLogs.companyId, companyId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);

      res.json({ auditLogs: rows });
    } catch (error) {
      console.error('Audit logs failed:', error);
      res.status(500).json({ error: 'Impossible de charger le journal d’audit.' });
    }
  },
);
