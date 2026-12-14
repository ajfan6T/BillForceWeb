/**
 * A4 invoice of a bill (Bills → A4 invoice): the same bill as the receipt, laid out as a full-page
 * invoice with the business's details and logo, the customer's address and GSTIN, HSN and GST per
 * line, the amount in words, and what is still due after the payment received and any advance the
 * customer had paid earlier.
 */
import type { Ctx } from '../../context';
import { today } from '../../context';
import { getSection } from '../../settings';
import { partyBalance } from '../../accounting/ledger';
import { renderInvoiceHtml, type InvoiceDoc, type InvoiceLine, type InvoiceTotal } from '../../print/invoice';
import { upiLink } from '../../print/receipt';
import { gstTable } from '../gst/common';
import { balanceThroughEntry } from '../customers/common';
import { assertBillVisible, customerBalanceLine, getBill, getBillRow, type BillDetail } from './service';
import { formatRate, gstinState, stateLabel } from '../../../shared/gst';
import { amountInWords, formatAmount, formatINR, formatQty } from '../../../shared/money';
import { formatDate } from '../../../shared/dates';
import { PAYMENT_MODE_LABELS } from '../../../shared/constants';

export interface BillInvoice {
  html: string;
  billNo: string;
  /** For the PDF / PNG file, e.g. "Invoice-INV-26-27-0001". */
  fileName: string;
}

/** The customer's advance used by this bill: the advance held just before it, up to what the bill left unpaid. */
export function advanceAdjusted(ctx: Ctx, b: BillDetail): number {
  if (!b.customerId || b.credit <= 0 || b.status !== 'active' || !b.journalEntryId) return 0;
  // The bill puts its unpaid part on the customer's account; take it out to see the balance before it.
  const before = balanceThroughEntry(ctx, 'customer', b.customerId, 'AR', b.date, b.journalEntryId) - b.credit;
  return before < 0 ? Math.min(-before, b.credit) : 0;
}

interface CustomerContact {
  address: string | null;
  email: string | null;
  gstin: string | null;
  state_code: string | null;
}

export function billInvoiceDoc(ctx: Ctx, b: BillDetail): InvoiceDoc {
  const business = getSection(ctx, 'business');
  const settings = getSection(ctx, 'invoice');
  const g = b.gst;
  const regular = g.mode === 'regular';

  const meta: Array<[string, string]> = [
    ['Invoice No', b.billNo],
    ['Invoice date', formatDate(b.date)],
  ];
  if (regular && g.placeOfSupply) meta.push(['Place of supply', stateLabel(g.placeOfSupply)]);

  const sellerLines: string[] = [];
  if (g.mode !== 'none' && g.sellerGstin) {
    sellerLines.push(`GSTIN: ${g.sellerGstin}`);
    const state = gstinState(g.sellerGstin);
    if (state) sellerLines.push(`State: ${stateLabel(state)}`);
  }

  let buyer: InvoiceDoc['buyer'] = null;
  if (b.customerName) {
    const c = b.customerId
      ? ctx.db.get<CustomerContact>('SELECT address, email, gstin, state_code FROM customers WHERE id = ?', [b.customerId])
      : undefined;
    const lines: string[] = [];
    if (c?.address) lines.push(c.address);
    if (b.customerPhone) lines.push(`Phone: ${b.customerPhone}`);
    if (c?.email) lines.push(`Email: ${c.email}`);
    const gstin = g.customerGstin ?? c?.gstin ?? null;
    if (gstin) lines.push(`GSTIN: ${gstin}`);
    const state = (gstin && gstinState(gstin)) || c?.state_code || null;
    if (state && g.mode !== 'none') lines.push(`State: ${stateLabel(state)}`);
    buyer = { name: b.customerName, lines };
  }

  const lines: InvoiceLine[] = b.items.map((i, n) => {
    const note = regular && i.hsn ? `HSN ${i.hsn}` : undefined;
    const base = {
      no: n + 1,
      name: i.itemName,
      note,
      qty: `${formatQty(i.qty)}${i.unit ? ` ${i.unit}` : ''}`,
      rate: formatAmount(i.rate),
      discount: i.discount ? `${formatAmount(i.discount)}${i.discountPct ? ` (${formatQty(i.discountPct)}%)` : ''}` : '—',
    };
    if (!regular) return { ...base, amount: formatAmount(i.amount) };
    const tax = i.cgst + i.sgst + i.igst;
    const taxable = i.taxable ?? 0;
    return { ...base, taxable: formatAmount(taxable), gstRate: formatRate(i.gstRate ?? 0), tax: formatAmount(tax), amount: formatAmount(taxable + tax) };
  });

  const totals: InvoiceTotal[] = [];
  if (regular) {
    totals.push({ label: 'Total taxable value', value: formatINR(g.taxable ?? 0) });
    if (g.cgst) totals.push({ label: 'CGST', value: formatINR(g.cgst) });
    if (g.sgst) totals.push({ label: 'SGST', value: formatINR(g.sgst) });
    if (g.igst) totals.push({ label: 'IGST', value: formatINR(g.igst) });
  } else {
    totals.push({ label: 'Subtotal', value: formatINR(b.subtotal) });
    if (b.itemDiscount > 0) totals.push({ label: 'Item discount', value: `-${formatINR(b.itemDiscount)}` });
  }
  if (!regular && b.billDiscount > 0) totals.push({ label: `Discount${b.billDiscountPct ? ` (${formatQty(b.billDiscountPct)}%)` : ''}`, value: `-${formatINR(b.billDiscount)}` });
  if (b.roundOff !== 0) totals.push({ label: 'Round off', value: formatINR(b.roundOff, { plus: true }) });
  totals.push({ label: 'Invoice total', value: formatINR(b.total), big: true });

  // What the customer has paid and what is left.
  const payments: InvoiceTotal[] = b.payments.map((p) => ({
    label: `Received by ${PAYMENT_MODE_LABELS[p.mode]}${p.reference ? ` (${p.reference})` : ''}`,
    value: formatINR(p.amount),
  }));
  const advance = advanceAdjusted(ctx, b);
  if (advance > 0) payments.push({ label: 'Advance adjusted', value: formatINR(advance) });
  const due = b.status === 'active' ? b.credit - advance : 0;
  if (b.status === 'active') payments.push({ label: due > 0 ? 'Balance due' : 'Balance due (paid in full)', value: formatINR(due), strong: true });

  const notes: string[] = [];
  const discount = b.itemDiscount + b.billDiscount;
  if (regular && discount > 0) notes.push(`Discount given: ${formatINR(discount)} (included in the taxable value).`);
  if (regular && g.inclusive && g.tax) notes.push(`Rates include GST of ${formatINR(g.tax)}.`);
  if (g.mode === 'composition') notes.push('Composition taxable person, not eligible to collect tax on supplies.');
  for (const c of b.creditNotes.filter((x) => x.status === 'active')) {
    notes.push(`${c.kind === 'return' ? 'Goods returned' : 'Credit note'} ${c.cnNo} on ${formatDate(c.date)}: ${formatINR(c.total)}`);
  }
  if (b.customerId && b.status === 'active' && (b.credit > 0 || advance > 0)) {
    notes.push(customerBalanceLine(partyBalance(ctx, 'customer', b.customerId, { account: 'AR' }), today(ctx)));
  }
  if (b.remarks) notes.push(`Remarks: ${b.remarks}`);
  if (b.status === 'cancelled') notes.push(`Cancelled${b.cancelledAt ? ` on ${formatDate(b.cancelledAt)}` : ''}${b.cancelReason ? `: ${b.cancelReason}` : ''}`);

  let qr: InvoiceDoc['qr'];
  const upiId = business.upiId?.trim();
  if (settings.showUpiQr && upiId && due > 0) {
    qr = { data: upiLink(upiId, business.upiName?.trim() || business.name || 'Shop', due, `Invoice ${b.billNo}`), caption: `Scan to pay ${formatINR(due)} by UPI` };
  }

  return {
    title: regular ? 'TAX INVOICE' : g.mode === 'composition' ? 'BILL OF SUPPLY' : 'INVOICE',
    copyLabel: regular ? 'ORIGINAL FOR RECIPIENT' : null,
    cancelled: b.status === 'cancelled',
    meta,
    sellerLines,
    buyer,
    gstColumns: regular,
    lines,
    totals,
    amountInWords: amountInWords(b.total),
    payments,
    taxTable: regular ? gstTable(b.items, g.interState) : undefined,
    notes,
    qr,
  };
}

export function billInvoice(ctx: Ctx, id: number): BillInvoice {
  assertBillVisible(ctx, getBillRow(ctx, id));
  const b = getBill(ctx, id);
  const html = renderInvoiceHtml(billInvoiceDoc(ctx, b), getSection(ctx, 'business'), getSection(ctx, 'invoice'));
  return { html, billNo: b.billNo, fileName: `Invoice-${b.billNo.replace(/[^A-Za-z0-9]+/g, '-')}` };
}
