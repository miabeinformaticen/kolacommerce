import crypto from 'crypto';
import { db } from '../db/index.ts';
import {
  auditLogs,
  cashMovements,
  cashRegisters,
  categories,
  commercialDocuments,
  companies,
  companyMemberships,
  customers,
  expenses,
  notifications,
  productBatches,
  products,
  purchaseOrders,
  saleItems,
  salePayments,
  sales,
  stockMovements,
  storeProductPrices,
  storeStocks,
  stores,
  suppliers,
} from '../db/schema.ts';
import { PERMISSIONS, ROLE_DEFAULT_PERMISSIONS } from './permissions.ts';
import { ensureCompanySaasSetup } from './saas.ts';

export async function seedDemoCompanyForUser(userId: number, userEmail: string) {
  return db.transaction(async (tx) => {
    const [company] = await tx
      .insert(companies)
      .values({
        name: 'Togo Négoce & Distribution',
        legalName: 'Togo Négoce & Distribution SARL',
        rccm: 'TG-LFW-01-2024-B12-00482',
        nif: '1001849203',
        currency: 'XOF',
        country: 'TG',
        city: 'Lomé',
        address: 'Boulevard du 13 Janvier, Nyékonakpoè, Lomé',
        phone: '+228 90 12 45 78',
        loyaltyPointsPer1000: 10,
        loyaltyPointValueFcfa: 5,
        createdByUserId: userId,
      })
      .returning();

    const [warehouseLome] = await tx
      .insert(stores)
      .values({
        companyId: company.id,
        code: 'ENT-LOM',
        name: 'Entrepôt Central — Zone Portuaire',
        storeType: 'warehouse',
        city: 'Lomé',
        address: 'Boulevard de la Marina, Zone Portuaire',
        phone: '+228 22 27 90 10',
        isDefault: false,
      })
      .returning();

    const [storeLome, storeKara] = await tx
      .insert(stores)
      .values([
        {
          companyId: company.id,
          code: 'LOM-01',
          name: 'Lomé — Grand Marché (Assigamé)',
          storeType: 'retail',
          parentWarehouseId: warehouseLome.id,
          managerUserId: userId,
          city: 'Lomé',
          address: 'Rue du Commerce, Assigamé',
          phone: '+228 22 21 34 90',
          isDefault: true,
        },
        {
          companyId: company.id,
          code: 'KAR-01',
          name: 'Kara — Centre Commercial',
          storeType: 'pos',
          parentWarehouseId: warehouseLome.id,
          city: 'Kara',
          address: 'Avenue de la Kozah, Kara',
          phone: '+228 26 60 11 42',
          isDefault: false,
        },
      ])
      .returning();

    await tx.insert(companyMemberships).values({
      companyId: company.id,
      userId,
      role: 'owner',
      storeIds: [],
      permissions: ROLE_DEFAULT_PERMISSIONS.owner,
      isActive: true,
    });

    const [catAlim, catText, catElec, catCosm] = await tx
      .insert(categories)
      .values([
        { companyId: company.id, name: 'Alimentation & Boissons', description: 'Riz, huiles, conserves et boissons' },
        { companyId: company.id, name: 'Textiles & Pagnes', description: 'Pagnes Wax et tissus' },
        { companyId: company.id, name: 'Électronique & Téléphonie', description: 'Téléphones et accessoires' },
        { companyId: company.id, name: 'Hygiène & Maison', description: 'Savons, détergents et entretien' },
      ])
      .returning();

    const insertedProducts = await tx
      .insert(products)
      .values([
        {
          companyId: company.id,
          categoryId: catAlim.id,
          sku: 'ALIM-RIZ-25',
          barcode: '6181000010012',
          name: 'Riz Parfumé Jasmin 25 kg',
          description: 'Sac de riz parfumé long grain qualité supérieure',
          unit: 'sac',
          costPrice: 13500,
          sellingPrice: 15500,
          minStockAlert: 10,
          imageUrl: '/src/assets/images/prod_riz_parfume_1796955479612.jpg',
          trackBatches: true,
        },
        {
          companyId: company.id,
          categoryId: catAlim.id,
          sku: 'ALIM-HUI-05',
          barcode: '6181000010029',
          name: 'Huile Végétale Raffinée 5L',
          description: 'Bidon d’huile végétale de cuisson 5 litres',
          unit: 'bidon',
          costPrice: 5200,
          sellingPrice: 6250,
          minStockAlert: 12,
          imageUrl: '/src/assets/images/prod_huile_vegetale_1796955478737.jpg',
          trackBatches: true,
        },
        {
          companyId: company.id,
          categoryId: catText.id,
          sku: 'TEX-WAX-06',
          barcode: '6181000020011',
          name: 'Pagne Wax Hollandais 6 Yards',
          description: 'Pièce complète 6 yards pur coton motifs géométriques',
          unit: 'pièce',
          costPrice: 22000,
          sellingPrice: 28500,
          minStockAlert: 6,
          imageUrl: '/src/assets/images/prod_pagne_wax_1796955480850.jpg',
          trackBatches: false,
        },
        {
          companyId: company.id,
          categoryId: catElec.id,
          sku: 'ELEC-PHN-01',
          barcode: '6181000030010',
          name: 'Smartphone Nova X4 128 Go',
          description: 'Double SIM 4G LTE, batterie 5000 mAh, garantie 12 mois',
          unit: 'unité',
          costPrice: 72000,
          sellingPrice: 89000,
          minStockAlert: 4,
          imageUrl: '/src/assets/images/prod_telephone_pro_1796955479282.jpg',
          trackBatches: false,
        },
        {
          companyId: company.id,
          categoryId: catAlim.id,
          sku: 'ALIM-SUC-01',
          barcode: '6181000010050',
          name: 'Sucre Blanc Cristallisé 1 kg',
          description: 'Paquet standard 1 kg',
          unit: 'paquet',
          costPrice: 650,
          sellingPrice: 850,
          minStockAlert: 25,
          imageUrl: '',
          trackBatches: true,
        },
        {
          companyId: company.id,
          categoryId: catCosm.id,
          sku: 'HYG-SAV-12',
          barcode: '6181000040019',
          name: 'Carton Savon Ménager (12 pains)',
          description: 'Savon multi-usage haute mousse, carton de 12',
          unit: 'carton',
          costPrice: 4100,
          sellingPrice: 5200,
          minStockAlert: 8,
          imageUrl: '',
          trackBatches: false,
        },
      ])
      .returning();

    // Seed stock levels per store (including one low-stock item to demonstrate real alerts)
    const lomeQuantities = [42, 30, 18, 9, 8, 22]; // Sucre (8 < 25) triggers low stock alert!
    const karaQuantities = [25, 16, 11, 3, 40, 14]; // Smartphone (3 < 4) triggers low stock alert!

    for (let i = 0; i < insertedProducts.length; i++) {
      const p = insertedProducts[i];
      await tx.insert(storeStocks).values([
        {
          companyId: company.id,
          storeId: warehouseLome.id,
          productId: p.id,
          quantity: (lomeQuantities[i] ?? 10) * 2,
        },
        {
          companyId: company.id,
          storeId: storeLome.id,
          productId: p.id,
          quantity: lomeQuantities[i],
        },
        {
          companyId: company.id,
          storeId: storeKara.id,
          productId: p.id,
          quantity: karaQuantities[i],
        },
      ]);

      await tx.insert(stockMovements).values([
        {
          companyId: company.id,
          storeId: warehouseLome.id,
          productId: p.id,
          movementType: 'in',
          quantityDelta: (lomeQuantities[i] ?? 10) * 2,
          quantityBefore: 0,
          quantityAfter: (lomeQuantities[i] ?? 10) * 2,
          unitCost: p.costPrice,
          reason: 'Dotation entrepôt central',
          createdByUserId: userId,
        },
        {
          companyId: company.id,
          storeId: storeLome.id,
          productId: p.id,
          movementType: 'in',
          quantityDelta: lomeQuantities[i],
          quantityBefore: 0,
          quantityAfter: lomeQuantities[i],
          unitCost: p.costPrice,
          reason: 'Stock initial à l’ouverture',
          createdByUserId: userId,
        },
        {
          companyId: company.id,
          storeId: storeKara.id,
          productId: p.id,
          movementType: 'in',
          quantityDelta: karaQuantities[i],
          quantityBefore: 0,
          quantityAfter: karaQuantities[i],
          unitCost: p.costPrice,
          reason: 'Stock initial à l’ouverture',
          createdByUserId: userId,
        },
      ]);
    }

    // Store-specific tariff for Kara (transport adjustment)
    await tx.insert(storeProductPrices).values({
      companyId: company.id,
      storeId: storeKara.id,
      productId: insertedProducts[0].id,
      sellingPrice: 16000,
    });

    // Batches for perishable items
    await tx.insert(productBatches).values([
      {
        companyId: company.id,
        storeId: storeLome.id,
        productId: insertedProducts[0].id,
        batchNumber: 'LOT-RIZ-2026-08',
        quantity: 42,
        expiresAt: '2027-06-30',
      },
      {
        companyId: company.id,
        storeId: storeLome.id,
        productId: insertedProducts[1].id,
        batchNumber: 'LOT-HUI-2026-11',
        quantity: 30,
        expiresAt: '2027-01-15',
      },
    ]);

    const [sup1, sup2] = await tx
      .insert(suppliers)
      .values([
        {
          companyId: company.id,
          name: 'Port Autonome Import-Export SARL',
          contactName: 'Koffi Mensah',
          phone: '+228 90 44 18 22',
          email: 'commandes@paie-togo.tg',
          address: 'Zone Portuaire, Lomé',
          taxId: '1000492811',
          balanceOwed: 270000,
        },
        {
          companyId: company.id,
          name: 'Comptoir Textile du Golfe',
          contactName: 'Afiwa Lawson',
          phone: '+228 91 55 09 30',
          email: 'ventes@textilegolfe.tg',
          address: 'Avenue de la Libération, Lomé',
          taxId: '1000772190',
          balanceOwed: 0,
        },
      ])
      .returning();

    await tx.insert(purchaseOrders).values({
      companyId: company.id,
      storeId: storeLome.id,
      supplierId: sup1.id,
      poNumber: 'BC-2026-001',
      status: 'received',
      totalAmount: 540000,
      paidAmount: 270000,
      invoiceNumber: 'FAC-PAIE-882',
      notes: 'Règlement 50% à réception, solde à 30 jours',
      items: [
        {
          productId: insertedProducts[0].id,
          productName: insertedProducts[0].name,
          sku: insertedProducts[0].sku,
          orderedQty: 40,
          receivedQty: 40,
          unitCost: 13500,
        },
      ],
      createdByUserId: userId,
    });

    const [cust1, cust2] = await tx
      .insert(customers)
      .values([
        {
          companyId: company.id,
          type: 'business',
          name: 'Hôtel La Concorde Lomé',
          phone: '+228 22 26 80 00',
          email: 'achats@hotelconcorde.tg',
          address: 'Tokoin, Lomé',
          taxId: '1001122334',
          notes: 'Client grand compte, facturation mensuelle autorisée',
          loyaltyPoints: 450,
          creditBalance: 31000,
          creditLimit: 250000,
          totalSpent: 185000,
        },
        {
          companyId: company.id,
          type: 'individual',
          name: 'Kossi Adjavon',
          phone: '+228 92 18 74 05',
          email: 'kossi.adjavon@mail.tg',
          address: 'Bè-Kpota, Lomé',
          notes: 'Client fidèle',
          loyaltyPoints: 120,
          creditBalance: 0,
          creditLimit: 50000,
          totalSpent: 57000,
        },
      ])
      .returning();

    // Open cash register in Lomé
    const [regLome] = await tx
      .insert(cashRegisters)
      .values({
        companyId: company.id,
        storeId: storeLome.id,
        name: 'Caisse Principale Assigamé',
        status: 'open',
        openedByUserId: userId,
        openingFloat: 50000,
        expectedBalance: 162750,
      })
      .returning();

    // Seed two real historical sales
    const [sale1] = await tx
      .insert(sales)
      .values({
        companyId: company.id,
        storeId: storeLome.id,
        registerId: regLome.id,
        customerId: cust2.id,
        receiptNumber: 'TCK-LOM-0001',
        status: 'completed',
        subtotal: 57000,
        discountAmount: 0,
        totalAmount: 57000,
        paidAmount: 57000,
        amountDue: 0,
        changeGiven: 3000,
        costOfGoods: 44000,
        cashierUserId: userId,
      })
      .returning();

    await tx.insert(saleItems).values([
      {
        companyId: company.id,
        saleId: sale1.id,
        productId: insertedProducts[2].id,
        productName: insertedProducts[2].name,
        sku: insertedProducts[2].sku,
        quantity: 2,
        unitPrice: 28500,
        unitCost: 22000,
        discount: 0,
        lineTotal: 57000,
      },
    ]);

    await tx.insert(salePayments).values([
      {
        companyId: company.id,
        storeId: storeLome.id,
        saleId: sale1.id,
        registerId: regLome.id,
        method: 'cash',
        amount: 57000,
        status: 'confirmed',
        createdByUserId: userId,
      },
    ]);

    const [sale2] = await tx
      .insert(sales)
      .values({
        companyId: company.id,
        storeId: storeLome.id,
        registerId: regLome.id,
        customerId: cust1.id,
        receiptNumber: 'TCK-LOM-0002',
        status: 'partial',
        subtotal: 86750,
        discountAmount: 0,
        totalAmount: 86750,
        paidAmount: 55750,
        amountDue: 31000,
        changeGiven: 0,
        costOfGoods: 73100,
        notes: 'Paiement mixte espèces + crédit entreprise',
        cashierUserId: userId,
      })
      .returning();

    await tx.insert(saleItems).values([
      {
        companyId: company.id,
        saleId: sale2.id,
        productId: insertedProducts[0].id,
        productName: insertedProducts[0].name,
        sku: insertedProducts[0].sku,
        quantity: 5,
        unitPrice: 15500,
        unitCost: 13500,
        discount: 0,
        lineTotal: 77500,
      },
      {
        companyId: company.id,
        saleId: sale2.id,
        productId: insertedProducts[1].id,
        productName: insertedProducts[1].name,
        sku: insertedProducts[1].sku,
        quantity: 1,
        unitPrice: 6250,
        unitCost: 5200,
        discount: 0,
        lineTotal: 6250,
      },
      {
        companyId: company.id,
        saleId: sale2.id,
        productId: insertedProducts[4].id,
        productName: insertedProducts[4].name,
        sku: insertedProducts[4].sku,
        quantity: 3,
        unitPrice: 850,
        unitCost: 650,
        discount: 0,
        lineTotal: 2550,
      },
    ]);

    await tx.insert(salePayments).values([
      {
        companyId: company.id,
        storeId: storeLome.id,
        saleId: sale2.id,
        registerId: regLome.id,
        method: 'cash',
        amount: 55750,
        status: 'confirmed',
        createdByUserId: userId,
      },
    ]);

    await tx.insert(cashMovements).values([
      {
        companyId: company.id,
        storeId: storeLome.id,
        registerId: regLome.id,
        type: 'sale',
        amount: 57000,
        paymentMethod: 'cash',
        reason: 'Vente TCK-LOM-0001',
        referenceId: String(sale1.id),
        createdByUserId: userId,
      },
      {
        companyId: company.id,
        storeId: storeLome.id,
        registerId: regLome.id,
        type: 'sale',
        amount: 55750,
        paymentMethod: 'cash',
        reason: 'Acompte vente TCK-LOM-0002',
        referenceId: String(sale2.id),
        createdByUserId: userId,
      },
    ]);

    await tx.insert(expenses).values({
      companyId: company.id,
      storeId: storeLome.id,
      registerId: regLome.id,
      category: 'Transport & Livraison',
      description: 'Livraison tricycle Assigamé -> Tokoin',
      amount: 3500,
      paymentMethod: 'cash',
      createdByUserId: userId,
    });

    await tx.insert(notifications).values([
      {
        companyId: company.id,
        storeId: storeLome.id,
        type: 'low_stock',
        severity: 'warning',
        title: 'Seuil d’alerte atteint : Sucre Blanc Cristallisé 1 kg',
        message: 'Boutique Lomé : 8 unités restantes (seuil minimum : 25).',
        entityType: 'product',
        entityId: String(insertedProducts[4].id),
      },
      {
        companyId: company.id,
        storeId: storeKara.id,
        type: 'low_stock',
        severity: 'critical',
        title: 'Stock critique : Smartphone Nova X4 128 Go',
        message: 'Boutique Kara : 3 unités restantes (seuil minimum : 4).',
        entityType: 'product',
        entityId: String(insertedProducts[3].id),
      },
    ]);

    await tx.insert(commercialDocuments).values([
      {
        companyId: company.id,
        storeId: storeLome.id,
        customerId: cust1.id,
        docType: 'quote',
        docNumber: 'DEV-2026-001',
        language: 'fr',
        status: 'issued',
        items: [
          {
            productId: insertedProducts[0].id,
            sku: insertedProducts[0].sku,
            description: insertedProducts[0].name,
            quantity: 10,
            unitPrice: 15500,
            lineTotal: 155000,
          },
          {
            productId: insertedProducts[1].id,
            sku: insertedProducts[1].sku,
            description: insertedProducts[1].name,
            quantity: 4,
            unitPrice: 6250,
            lineTotal: 25000,
          },
        ],
        subtotal: 180000,
        discountAmount: 5000,
        totalAmount: 175000,
        notes: 'Offre valable 15 jours — Livraison incluse sur Lomé',
        verificationToken: crypto.randomBytes(12).toString('hex'),
        dueDate: '2026-12-31',
        createdByUserId: userId,
      },
      {
        companyId: company.id,
        storeId: storeLome.id,
        customerId: cust1.id,
        saleId: sale2.id,
        docType: 'invoice',
        docNumber: 'FAC-2026-001',
        language: 'fr',
        status: 'issued',
        items: [
          {
            productId: insertedProducts[0].id,
            sku: insertedProducts[0].sku,
            description: insertedProducts[0].name,
            quantity: 5,
            unitPrice: 15500,
            lineTotal: 77500,
          },
          {
            productId: insertedProducts[1].id,
            sku: insertedProducts[1].sku,
            description: insertedProducts[1].name,
            quantity: 1,
            unitPrice: 6250,
            lineTotal: 6250,
          },
          {
            productId: insertedProducts[4].id,
            sku: insertedProducts[4].sku,
            description: insertedProducts[4].name,
            quantity: 3,
            unitPrice: 850,
            lineTotal: 2550,
          },
        ],
        subtotal: 86300,
        discountAmount: 0,
        totalAmount: 86750,
        notes: 'Solde restant dû : 31 000 FCFA sous 30 jours',
        verificationToken: crypto.randomBytes(12).toString('hex'),
        dueDate: '2026-12-30',
        createdByUserId: userId,
      },
    ]);

    await ensureCompanySaasSetup(company.id, tx, 'pro');

    await tx.insert(auditLogs).values({
      companyId: company.id,
      storeId: storeLome.id,
      userId,
      action: 'COMPANY_SEEDED',
      entityType: 'company',
      entityId: String(company.id),
      details: { initiatedBy: userEmail, storesCreated: 3, productsCreated: insertedProducts.length },
    });

    return {
      company,
      stores: [warehouseLome, storeLome, storeKara],
      permissionsCount: Object.keys(PERMISSIONS).length,
    };
  });
}
