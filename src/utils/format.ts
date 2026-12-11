import { jsPDF } from 'jspdf';
import type {
  CommercialDocumentRecord,
  CompanyRecord,
  DashboardData,
  SaleRecord,
} from '../types/commerce.ts';

export function formatFcfa(amount: number | null | undefined): string {
  const num = Math.round(Number(amount ?? 0));
  return `${num.toLocaleString('fr-FR')} FCFA`;
}

export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateShort(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>,
) {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvBody = [headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))].join(
    '\r\n',
  );
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadReceiptPdf(
  sale: SaleRecord,
  companyName: string,
  storeName: string,
  language: 'fr' | 'en' = 'fr',
  footer?: string,
) {
  const doc = new jsPDF({ unit: 'mm', format: [80, 185] });
  const isEn = language === 'en';
  let y = 10;

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(companyName, 40, y, { align: 'center' });
  y += 5;

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(storeName, 40, y, { align: 'center' });
  y += 4;
  doc.text(`${isEn ? 'Receipt' : 'Reçu'} : ${sale.receiptNumber}`, 40, y, { align: 'center' });
  y += 4;
  doc.text(formatDateTime(sale.createdAt), 40, y, { align: 'center' });
  y += 4;
  doc.line(5, y, 75, y);
  y += 5;

  doc.setFontSize(8);
  for (const item of sale.items ?? []) {
    doc.setFont('helvetica', 'bold');
    doc.text(item.productName.slice(0, 34), 5, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.text(`${item.quantity} x ${item.unitPrice.toLocaleString('fr-FR')}`, 5, y);
    doc.text(`${item.lineTotal.toLocaleString('fr-FR')} FCFA`, 75, y, { align: 'right' });
    y += 4.5;
  }

  doc.line(5, y, 75, y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('TOTAL :', 5, y);
  doc.text(formatFcfa(sale.totalAmount), 75, y, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(isEn ? 'Confirmed paid :' : 'Payé confirmé :', 5, y);
  doc.text(formatFcfa(sale.paidAmount), 75, y, { align: 'right' });
  y += 4;

  if (sale.amountDue > 0) {
    doc.text(isEn ? 'Balance due :' : 'Reste dû :', 5, y);
    doc.text(formatFcfa(sale.amountDue), 75, y, { align: 'right' });
    y += 4;
  }
  if (sale.changeGiven > 0) {
    doc.text(isEn ? 'Change given :' : 'Monnaie rendue :', 5, y);
    doc.text(formatFcfa(sale.changeGiven), 75, y, { align: 'right' });
    y += 4;
  }

  y += 4;
  doc.text(
    footer || (isEn ? 'Thank you for your business!' : 'Merci pour votre confiance !'),
    40,
    y,
    { align: 'center' },
  );

  doc.save(`${sale.receiptNumber}.pdf`);
}

export function downloadCommercialDocumentPdf(
  document: CommercialDocumentRecord,
  company: CompanyRecord,
  storeName: string,
  qrDataUrl?: string,
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const isEn = document.language === 'en';

  const titleMap: Record<string, { fr: string; en: string }> = {
    quote: { fr: 'DEVIS COMMERCIAL', en: 'COMMERCIAL QUOTE' },
    invoice: { fr: 'FACTURE', en: 'INVOICE' },
    delivery_note: { fr: 'BON DE LIVRAISON', en: 'DELIVERY NOTE' },
    receipt: { fr: 'REÇU OFFICIEL', en: 'OFFICIAL RECEIPT' },
  };

  let y = 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(company.legalName || company.name, 15, y);

  doc.setFontSize(14);
  doc.text(titleMap[document.docType]?.[isEn ? 'en' : 'fr'] ?? 'DOCUMENT', 195, y, {
    align: 'right',
  });
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `${company.address || company.city} · ${company.phone || ''}`,
    15,
    y,
  );
  doc.text(`${isEn ? 'Number' : 'Numéro'} : ${document.docNumber}`, 195, y, { align: 'right' });
  y += 5;
  doc.text(
    `RCCM : ${company.rccm || '—'} · NIF : ${company.nif || '—'}`,
    15,
    y,
  );
  doc.text(`${isEn ? 'Issued' : 'Émis le'} : ${formatDateShort(document.createdAt)}`, 195, y, {
    align: 'right',
  });
  y += 5;
  doc.text(`${isEn ? 'Establishment' : 'Établissement'} : ${storeName}`, 15, y);
  if (document.dueDate) {
    doc.text(`${isEn ? 'Due / Valid until' : 'Échéance / Validité'} : ${document.dueDate}`, 195, y, {
      align: 'right',
    });
  }
  y += 8;

  // Customer block
  doc.setDrawColor(210);
  doc.line(15, y, 195, y);
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text(isEn ? 'BILL TO / CUSTOMER :' : 'CLIENT / DESTINATAIRE :', 15, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.text(document.customerName || (isEn ? 'Walk-in customer' : 'Client comptoir'), 15, y);
  if (document.customerPhone) {
    doc.text(document.customerPhone, 15, y + 4.5);
  }
  y += 12;

  // Items header
  doc.setFillColor(245, 247, 250);
  doc.rect(15, y - 4, 180, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.text(isEn ? 'Description' : 'Désignation', 17, y);
  doc.text(isEn ? 'Qty' : 'Qté', 125, y, { align: 'right' });
  doc.text(isEn ? 'Unit Price' : 'P.U. (FCFA)', 158, y, { align: 'right' });
  doc.text(isEn ? 'Line Total' : 'Total (FCFA)', 193, y, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  for (const line of document.items) {
    doc.text(line.description.slice(0, 55), 17, y);
    doc.text(String(line.quantity), 125, y, { align: 'right' });
    doc.text(line.unitPrice.toLocaleString('fr-FR'), 158, y, { align: 'right' });
    doc.text(line.lineTotal.toLocaleString('fr-FR'), 193, y, { align: 'right' });
    y += 6;
  }

  y += 4;
  doc.line(120, y, 195, y);
  y += 6;
  doc.text(isEn ? 'Subtotal :' : 'Sous-total :', 130, y);
  doc.text(formatFcfa(document.subtotal), 193, y, { align: 'right' });
  y += 5;

  if (document.discountAmount > 0) {
    doc.text(isEn ? 'Discount :' : 'Remise :', 130, y);
    doc.text(`- ${formatFcfa(document.discountAmount)}`, 193, y, { align: 'right' });
    y += 5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(isEn ? 'TOTAL DUE :' : 'NET À PAYER :', 130, y);
  doc.text(formatFcfa(document.totalAmount), 193, y, { align: 'right' });
  y += 10;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (document.notes) {
    doc.text(`${isEn ? 'Notes' : 'Observations'} : ${document.notes}`, 15, y);
    y += 8;
  }

  if (qrDataUrl && qrDataUrl.startsWith('data:image/png')) {
    doc.addImage(qrDataUrl, 'PNG', 15, y, 28, 28);
    doc.setFontSize(8);
    doc.text(
      isEn
        ? `Authenticity verification token: ${document.verificationToken}`
        : `Code de vérification d'authenticité : ${document.verificationToken}`,
      46,
      y + 12,
    );
    y += 32;
  }

  doc.setFontSize(8);
  doc.setTextColor(100);
  doc.text(
    company.documentFooter ||
      (isEn ? 'Thank you for your business.' : 'Merci pour votre confiance.'),
    105,
    280,
    { align: 'center' },
  );

  doc.save(`${document.docNumber}.pdf`);
}

export function downloadFinanceReportPdf(
  companyName: string,
  scopeLabel: string,
  data: DashboardData,
) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(`Rapport Financier & Activité — ${companyName}`, 15, y);
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Périmètre : ${scopeLabel} · Généré le ${formatDateTime(new Date())}`, 15, y);
  y += 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Synthèse Financière (Séparation stricte CA / Marge / Trésorerie)', 15, y);
  y += 7;

  const lines: Array<[string, string]> = [
    ['Chiffre d’affaires (CA)', formatFcfa(data.finance.revenue)],
    ['Coût d’achat des marchandises vendues (COGS)', formatFcfa(data.finance.costOfGoodsSold)],
    ['Marge brute commerciale', formatFcfa(data.finance.grossProfit)],
    ['Dépenses opérationnelles', formatFcfa(data.finance.totalExpenses)],
    ['Bénéfice net estimé', formatFcfa(data.finance.estimatedNetProfit)],
    ['Flux net de trésorerie (encaissements - décaissements)', formatFcfa(data.finance.cashflowNet)],
    ['Valorisation du stock (au prix d’achat)', formatFcfa(data.finance.stockCostValue)],
    ['Créances clients à recouvrer', formatFcfa(data.finance.customerReceivables)],
    ['Dettes fournisseurs à régler', formatFcfa(data.finance.supplierPayables)],
  ];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  for (const [label, val] of lines) {
    doc.text(label, 15, y);
    doc.text(val, 195, y, { align: 'right' });
    y += 6.5;
  }

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Comparatif par Boutique', 15, y);
  y += 7;

  doc.setFontSize(9);
  doc.text('Boutique', 15, y);
  doc.text('Ventes', 95, y, { align: 'right' });
  doc.text('CA (FCFA)', 130, y, { align: 'right' });
  doc.text('Marge brute', 165, y, { align: 'right' });
  doc.text('Stock (coût)', 195, y, { align: 'right' });
  y += 3;
  doc.line(15, y, 195, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  for (const st of data.storeComparison) {
    doc.text(st.storeName.slice(0, 38), 15, y);
    doc.text(String(st.salesCount), 95, y, { align: 'right' });
    doc.text(st.revenue.toLocaleString('fr-FR'), 130, y, { align: 'right' });
    doc.text(st.grossProfit.toLocaleString('fr-FR'), 165, y, { align: 'right' });
    doc.text(st.stockValue.toLocaleString('fr-FR'), 195, y, { align: 'right' });
    y += 6;
  }

  doc.save(`rapport-financier-${Date.now()}.pdf`);
}
