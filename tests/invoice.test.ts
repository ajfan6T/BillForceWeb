import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { call, fails, makeApp, register, today } from './helpers';

// A 1x1 PNG, the way Settings > Business saves a logo.
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('an A4 invoice carries the business, the customer, GST, the advance used and the balance due', async () => {
  const { app, close } = makeApp();
  try {
    const t = await register(app, 'Super Station');
    await call(app, 'settings.update', { section: 'business', values: { address: '12 MG Road, Pune', phone: '98200 11111', email: 'info@superstation.in', logo: LOGO, upiId: 'superstation@okaxis' } }, t);
    await call(app, 'settings.update', { section: 'gst', values: { registration: 'regular', gstin: '27AAPFU0939F1ZV' } }, t);
    await call(app, 'settings.update', { section: 'invoice', values: { bankName: 'HDFC Bank', accountNumber: '50200012345678', ifsc: 'hdfc0001234', terms: 'Payment within 15 days.' } }, t);
    assert.equal((await call(app, 'settings.get', undefined, t)).invoice.ifsc, 'HDFC0001234');
    assert.equal(await fails(app, 'settings.update', { section: 'invoice', values: { ifsc: 'BAD' } }, t), 'VALIDATION');

    const cust = await call(app, 'customers.create', { name: 'Kumar Traders', phone: '99000 22222', address: '5 Station Road, Mumbai', email: 'accounts@kumar.in', gstin: '27AABCK1234L1ZM' }, t);
    // The customer pays an advance of ₹1,000 before the goods.
    await call(app, 'receipts.create', { customerId: cust.id, date: today, amount: 100000, mode: 'upi' }, t);
    // Bill of ₹2,360 (₹2,000 + 18% GST): ₹500 paid now, the rest on the customer's account.
    const bill = await call(
      app,
      'sales.create',
      { date: today, customerId: cust.id, items: [{ itemName: 'Steel rack', qty: 2, rate: 100000, gstRate: 18, hsn: '9403' }], payments: [{ mode: 'cash', amount: 50000 }] },
      t,
    );
    const inv = await call(app, 'sales.invoice', { id: bill.id }, t);
    assert.equal(inv.billNo, bill.billNo);
    assert.match(inv.fileName, /^Invoice-[A-Za-z0-9-]+$/);
    const html: string = inv.html;
    fs.writeFileSync(path.join(process.env.BILLFORCE_INVOICE_OUT ?? '/dev/null'), html);

    // A4, business details and logo.
    assert.match(html, /@page \{ size: A4/);
    for (const s of ['Super Station', '12 MG Road, Pune', 'info@superstation.in', 'GSTIN: 27AAPFU0939F1ZV', 'TAX INVOICE', LOGO]) assert.ok(html.includes(s), s);
    // The customer with address and GSTIN.
    for (const s of ['Kumar Traders', '5 Station Road, Mumbai', 'accounts@kumar.in', 'GSTIN: 27AABCK1234L1ZM']) assert.ok(html.includes(s), s);
    // Lines with HSN and GST, the total in words.
    assert.ok(html.includes('Steel rack') && html.includes('HSN 9403'));
    assert.ok(html.includes('Rupees'), 'amount in words');
    // Paid now, advance used, nothing left (₹2,360 - ₹500 - ₹1,000 advance = ₹860 due).
    assert.ok(html.includes('Received by Cash'));
    assert.ok(html.includes('Advance adjusted'));
    const total = bill.total as number;
    const due = total - 50000 - 100000;
    assert.ok(html.includes(`Balance due</th><td>₹${(due / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`), `due ${due}`);
    // Bank details, UPI QR for what is due, terms and signature.
    for (const s of ['HDFC Bank', '50200012345678', 'HDFC0001234', 'Scan to pay', 'Payment within 15 days.', 'Authorised Signatory']) assert.ok(html.includes(s), s);

    // A walk-in bill paid in full: cash customer, nothing due, no QR.
    const cash = await call(app, 'sales.create', { date: today, items: [{ itemName: 'Tea', qty: 1, rate: 2000, gstRate: 5 }], payments: [{ mode: 'cash', amount: 2000 }] }, t);
    const cashHtml: string = (await call(app, 'sales.invoice', { id: cash.id }, t)).html;
    assert.ok(cashHtml.includes('Cash customer'));
    assert.ok(cashHtml.includes('paid in full'));
    assert.ok(!cashHtml.includes('Scan to pay'));
    assert.ok(!cashHtml.includes('Advance adjusted'));
  } finally {
    close();
  }
});

test('a business without GST gets a plain invoice; a cancelled bill is stamped', async () => {
  const { app, close } = makeApp();
  try {
    const t = await register(app, 'Corner Shop');
    const bill = await call(app, 'sales.create', { date: today, customerName: 'Anita', items: [{ itemName: 'Notebook', qty: 3, rate: 5000 }], payments: [{ mode: 'cash', amount: 15000 }] }, t);
    let html: string = (await call(app, 'sales.invoice', { id: bill.id }, t)).html;
    assert.ok(html.includes('>INVOICE<'));
    assert.ok(!html.includes('TAX INVOICE') && !html.includes('GSTIN'));
    assert.ok(html.includes('Anita') && html.includes('Notebook'));
    await call(app, 'sales.cancel', { id: bill.id, reason: 'Wrong bill' }, t);
    html = (await call(app, 'sales.invoice', { id: bill.id }, t)).html;
    assert.ok(html.includes('CANCELLED'));
  } finally {
    close();
  }
});
