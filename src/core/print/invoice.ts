/**
 * The A4 invoice: a full-page document with the business's logo and details, the customer, every
 * line with HSN and GST, the totals in figures and words, what was received (including an advance
 * the customer had paid earlier), the balance due, bank details, a UPI QR code and the terms.
 * The HTML is self-contained (inline styles, logo and QR inside it), so the screen can show it,
 * print it on A4 paper, and turn it into a PDF or PNG.
 */
import { billHeadingParts, type BusinessSettings, type InvoiceSettings } from '../../shared/settings';
import { escapeHtml } from '../export/format';
import { qrSvg, type ReceiptDoc } from './receipt';

export interface InvoiceLine {
  no: number;
  name: string;
  /** Small text under the name (HSN, one-time item...). */
  note?: string;
  qty: string;
  rate: string;
  discount: string;
  /** GST bills only. */
  taxable?: string;
  gstRate?: string;
  tax?: string;
  amount: string;
}

export interface InvoiceTotal {
  label: string;
  value: string;
  strong?: boolean;
  big?: boolean;
}

export interface InvoiceDoc {
  title: string;
  /** "ORIGINAL FOR RECIPIENT" style line, or null. */
  copyLabel?: string | null;
  cancelled: boolean;
  meta: Array<[string, string]>;
  /** Lines under the business's address: GSTIN, state... */
  sellerLines: string[];
  buyer: { name: string; lines: string[] } | null;
  /** Columns for GST (taxable value, rate, tax) are shown. */
  gstColumns: boolean;
  lines: InvoiceLine[];
  totals: InvoiceTotal[];
  amountInWords: string;
  /** Received with the invoice, advance adjusted, balance due. */
  payments: InvoiceTotal[];
  taxTable?: ReceiptDoc['table'];
  notes: string[];
  qr?: { data: string; caption: string };
}

export function renderInvoiceHtml(doc: InvoiceDoc, business: BusinessSettings, settings: InvoiceSettings): string {
  const e = escapeHtml;
  const multiline = (s: string) => e(s).replace(/\n/g, '<br>');
  const show = billHeadingParts(business);

  const contact = [business.phone ? `Phone: ${e(business.phone)}` : '', business.email ? `Email: ${e(business.email)}` : ''].filter(Boolean).join(' &nbsp;·&nbsp; ');
  const seller = `
    <div class="seller">
      ${show.logo ? `<img class="logo" src="${e(business.logo)}" alt="">` : ''}
      <div class="seller-text">
        <div class="biz">${e(business.name || 'Your business')}</div>
        ${business.address ? `<div>${multiline(business.address)}</div>` : ''}
        ${contact ? `<div>${contact}</div>` : ''}
        ${doc.sellerLines.map((l) => `<div class="b">${e(l)}</div>`).join('')}
      </div>
    </div>`;

  const titleBlock = `
    <div class="title-block">
      <div class="title">${e(doc.title)}</div>
      ${doc.copyLabel ? `<div class="copy">${e(doc.copyLabel)}</div>` : ''}
      <table class="meta">${doc.meta.map(([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`).join('')}</table>
    </div>`;

  const buyer = doc.buyer
    ? `<div class="box"><div class="label">Bill to</div><div class="party">${e(doc.buyer.name)}</div>${doc.buyer.lines.map((l) => `<div>${multiline(l)}</div>`).join('')}</div>`
    : `<div class="box"><div class="label">Bill to</div><div class="party">Cash customer</div></div>`;

  const head = doc.gstColumns
    ? ['#', 'Item', 'Qty', 'Rate', 'Discount', 'Taxable value', 'GST', 'Tax', 'Amount']
    : ['#', 'Item', 'Qty', 'Rate', 'Discount', 'Amount'];
  const rows = doc.lines
    .map((l) => {
      const cells = doc.gstColumns
        ? [l.no, `${e(l.name)}${l.note ? `<div class="note">${e(l.note)}</div>` : ''}`, e(l.qty), e(l.rate), e(l.discount), e(l.taxable ?? ''), e(l.gstRate ?? ''), e(l.tax ?? ''), e(l.amount)]
        : [l.no, `${e(l.name)}${l.note ? `<div class="note">${e(l.note)}</div>` : ''}`, e(l.qty), e(l.rate), e(l.discount), e(l.amount)];
      return `<tr>${cells.map((c, i) => `<td class="${i === 1 ? 'l' : i === 0 ? 'c' : 'r'}">${c}</td>`).join('')}</tr>`;
    })
    .join('');
  const items = `<table class="items"><thead><tr>${head.map((h, i) => `<th class="${i === 1 ? 'l' : i === 0 ? 'c' : 'r'}">${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;

  const totalsRows = (list: InvoiceTotal[]) =>
    list.map((t) => `<tr class="${t.big ? 'big' : t.strong ? 'strong' : ''}"><th>${e(t.label)}</th><td>${e(t.value)}</td></tr>`).join('');

  const tax = doc.taxTable
    ? `<table class="tax"><thead><tr>${doc.taxTable.head.map((h, i) => `<th class="${i === 0 ? 'l' : 'r'}">${e(h)}</th>`).join('')}</tr></thead><tbody>${doc.taxTable.rows
        .map((r, ri) => `<tr${ri === doc.taxTable!.rows.length - 1 && doc.taxTable!.rows.length > 1 ? ' class="strong"' : ''}>${r.map((c, i) => `<td class="${i === 0 ? 'l' : 'r'}">${e(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`
    : '';

  const hasBank = !!settings.accountNumber.trim();
  const bank = hasBank
    ? `<div class="box"><div class="label">Bank details</div><table class="kv">${[
        ['Bank', settings.bankName],
        ['Account name', settings.accountName || business.name],
        ['Account no.', settings.accountNumber],
        ['IFSC', settings.ifsc],
        ['Branch', settings.branch],
      ]
        .filter(([, v]) => v && v.trim())
        .map(([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`)
        .join('')}</table></div>`
    : '';
  const qr = doc.qr ? `<div class="box qr">${qrSvg(doc.qr.data, 30)}<div>${e(doc.qr.caption)}</div></div>` : '';

  const notes = doc.notes.length ? `<div class="notes">${doc.notes.map((n) => `<div>${e(n)}</div>`).join('')}</div>` : '';
  const terms = settings.terms.trim() ? `<div class="terms"><div class="label">Terms &amp; conditions</div><div>${multiline(settings.terms.trim())}</div></div>` : '';

  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(doc.title)} ${e(doc.meta[0]?.[1] ?? '')}</title><style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
body { width: 210mm; min-height: 297mm; padding: 12mm 12mm 14mm; font-family: "Segoe UI", Arial, "Nirmala UI", sans-serif; font-size: 11.5px; color: #111827; line-height: 1.4; position: relative; }
.top { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; padding-bottom: 10px; border-bottom: 2px solid #1f2937; }
.seller { display: flex; gap: 12px; align-items: flex-start; min-width: 0; }
.logo { max-width: 46mm; max-height: 24mm; object-fit: contain; }
.seller-text { min-width: 0; color: #374151; }
.biz { font-size: 19px; font-weight: 800; color: #111827; letter-spacing: 0.01em; margin-bottom: 2px; }
.b { font-weight: 700; color: #111827; }
.title-block { text-align: right; flex: none; }
.title { font-size: 20px; font-weight: 800; letter-spacing: 0.08em; color: #111827; }
.copy { font-size: 9.5px; letter-spacing: 0.08em; color: #6b7280; margin-top: 1px; }
.meta { margin: 8px 0 0 auto; border-collapse: collapse; }
.meta th { text-align: left; font-weight: 600; color: #6b7280; padding: 1px 10px 1px 0; white-space: nowrap; }
.meta td { text-align: right; font-weight: 700; padding: 1px 0; white-space: nowrap; }
.parties { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0; }
.box { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px 10px; color: #374151; }
.label { font-size: 9.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #6b7280; margin-bottom: 3px; }
.party { font-size: 13.5px; font-weight: 700; color: #111827; }
table { width: 100%; border-collapse: collapse; }
.items th { background: #1f2937; color: #fff; font-weight: 600; font-size: 10.5px; padding: 6px 6px; }
.items td { padding: 6px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
.items tbody tr:nth-child(even) td { background: #f9fafb; }
.note { font-size: 9.5px; color: #6b7280; margin-top: 1px; }
.l { text-align: left; } .r { text-align: right; white-space: nowrap; } .c { text-align: center; width: 22px; }
.summary { display: grid; grid-template-columns: 1fr 78mm; gap: 14px; margin-top: 10px; align-items: start; }
.words { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px 10px; }
.words b { color: #111827; }
.sums th { text-align: left; font-weight: 500; color: #374151; padding: 3px 8px; }
.sums td { text-align: right; padding: 3px 8px; white-space: nowrap; }
.sums tr.strong th, .sums tr.strong td { font-weight: 800; color: #111827; }
.sums tr.big th, .sums tr.big td { font-size: 14px; font-weight: 800; color: #fff; background: #1f2937; padding: 6px 8px; }
.pay { margin-top: 6px; border-top: 1px dashed #9ca3af; }
.tax { margin-top: 10px; font-size: 10px; }
.tax th { background: #f3f4f6; font-weight: 600; padding: 4px 6px; border-bottom: 1px solid #d1d5db; }
.tax td { padding: 3px 6px; border-bottom: 1px solid #f3f4f6; }
.tax tr.strong td { font-weight: 700; }
.lower { display: grid; grid-template-columns: 1fr auto 60mm; gap: 12px; margin-top: 12px; align-items: end; }
.kv th { text-align: left; font-weight: 500; color: #6b7280; padding: 1px 8px 1px 0; white-space: nowrap; }
.kv td { font-weight: 600; color: #111827; padding: 1px 0; }
.qr { text-align: center; font-size: 9.5px; }
.qr svg { display: block; margin: 0 auto 2px; }
.sign { text-align: right; align-self: end; }
.sign .for { font-weight: 700; color: #111827; }
.sign .line { margin-top: 34px; border-top: 1px solid #6b7280; padding-top: 3px; color: #374151; }
.notes { margin-top: 10px; color: #374151; }
.terms { margin-top: 10px; color: #374151; font-size: 10.5px; }
.foot { margin-top: 14px; text-align: center; font-size: 9.5px; color: #9ca3af; }
.stamp { position: absolute; top: 95mm; left: 50%; transform: translateX(-50%) rotate(-18deg); font-size: 64px; font-weight: 900; color: rgba(220, 38, 38, 0.16); border: 6px solid rgba(220, 38, 38, 0.16); padding: 4px 22px; letter-spacing: 0.1em; }
</style></head><body>
${doc.cancelled ? '<div class="stamp">CANCELLED</div>' : ''}
<div class="top">${seller}${titleBlock}</div>
<div class="parties">${buyer}${bank || (doc.qr ? '' : '<div></div>')}${!bank && doc.qr ? qr : ''}</div>
${items}
<div class="summary">
  <div>
    <div class="words"><div class="label">Amount in words</div><b>${e(doc.amountInWords)}</b></div>
    ${tax}
    ${notes}
  </div>
  <div>
    <table class="sums">${totalsRows(doc.totals)}</table>
    ${doc.payments.length ? `<table class="sums pay">${totalsRows(doc.payments)}</table>` : ''}
  </div>
</div>
<div class="lower">
  ${terms || '<div></div>'}
  ${bank && doc.qr ? qr : '<div></div>'}
  <div class="sign"><div class="for">For ${e(business.name || 'the business')}</div><div class="line">${e(settings.signatory || 'Authorised Signatory')}</div></div>
</div>
<div class="foot">This is a computer-generated invoice.</div>
</body></html>`;
}
