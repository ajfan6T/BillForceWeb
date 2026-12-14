/** Settings → A4 invoice: bank details, UPI QR, terms and the signature line of the A4 invoice. */
import { useEffect } from 'react';
import { Link } from 'react-router';
import { Alert, Card } from '../../components/ui';
import { Field, FormGrid, Switch, TextArea, TextInput } from '../../components/forms';
import { useHotkeys } from '../../hooks';
import type { AppSettings } from '../../../shared/settings';
import { useSectionForm } from './useSectionForm';
import { SaveBar, SwitchRow } from './common';

const IFSC_RE = /^([A-Z]{4}0[A-Z0-9]{6})?$/;

export function InvoiceTab({ settings, onSaved, onDirty }: { settings: AppSettings; onSaved: (v: AppSettings['invoice']) => void; onDirty: (d: boolean) => void }) {
  const f = useSectionForm('invoice', settings.invoice, onSaved);
  useEffect(() => onDirty(f.dirty), [f.dirty, onDirty]);
  const save = () => void f.save('A4 invoice settings saved');
  useHotkeys({ 'ctrl+s': save }, [f.save]);
  const d = f.draft;
  if (!d) return null;
  const ifscBad = !IFSC_RE.test(d.ifsc.trim().toUpperCase());
  const hasUpi = !!settings.business.upiId.trim();
  return (
    <form
      className="stack settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ifscBad) save();
      }}
    >
      <Alert tone="blue">
        Every bill can be opened as an A4 invoice (open a bill → <b>A4 invoice</b>, or <b>Invoice</b> on the billing screen) and downloaded as PDF or PNG. It uses your
        business name, logo, address, phone, email and GSTIN from the <b>Business</b> and <b>GST</b> tabs, and shows what the customer paid, any advance used and the balance due.
      </Alert>
      <Card title="Bank details" subtitle="Printed on the invoice for payment by bank transfer. Leave the account number empty to leave them out.">
        <FormGrid cols={2}>
          <Field label="Bank name" error={f.err('bankName')}>
            <TextInput value={d.bankName} onChange={(e) => f.set('bankName', e.target.value)} placeholder="e.g. State Bank of India" />
          </Field>
          <Field label="Account name" hint="Empty = your business name" error={f.err('accountName')}>
            <TextInput value={d.accountName} onChange={(e) => f.set('accountName', e.target.value)} placeholder={settings.business.name} />
          </Field>
          <Field label="Account number" error={f.err('accountNumber')}>
            <TextInput value={d.accountNumber} inputMode="numeric" onChange={(e) => f.set('accountNumber', e.target.value)} />
          </Field>
          <Field label="IFSC" error={f.err('ifsc') ?? (ifscBad ? 'An IFSC has 11 characters, like SBIN0001234' : null)}>
            <TextInput value={d.ifsc} onChange={(e) => f.set('ifsc', e.target.value.toUpperCase())} placeholder="SBIN0001234" maxLength={11} />
          </Field>
          <Field label="Branch" error={f.err('branch')}>
            <TextInput value={d.branch} onChange={(e) => f.set('branch', e.target.value)} />
          </Field>
        </FormGrid>
      </Card>
      <Card title="UPI payment">
        <SwitchRow
          title="UPI QR code for the balance due"
          hint={
            hasUpi ? (
              'When something is still due, the invoice carries a QR code for exactly that amount.'
            ) : (
              <>
                Add your UPI ID in <Link to="/settings?tab=business">Settings → Business</Link> first.
              </>
            )
          }
        >
          <Switch checked={d.showUpiQr} onChange={(v) => f.set('showUpiQr', v)} />
        </SwitchRow>
      </Card>
      <Card title="Terms and signature">
        <div className="stack">
          <Field label="Terms and conditions" hint="Printed at the bottom of every invoice" error={f.err('terms')}>
            <TextArea rows={4} value={d.terms} onChange={(e) => f.set('terms', e.target.value)} placeholder="e.g. Payment within 15 days. Goods once sold will not be taken back." />
          </Field>
          <FormGrid cols={2}>
            <Field label="Under the signature line" error={f.err('signatory')}>
              <TextInput value={d.signatory} onChange={(e) => f.set('signatory', e.target.value)} placeholder="Authorised Signatory" />
            </Field>
          </FormGrid>
        </div>
      </Card>
      {f.error && <Alert tone="red">{f.error}</Alert>}
      <SaveBar dirty={f.dirty} saving={f.saving} onUndo={f.reset} disabled={ifscBad} />
    </form>
  );
}
