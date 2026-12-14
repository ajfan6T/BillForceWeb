import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Download, FolderOpen, MonitorDown, RotateCcw, Upload } from 'lucide-react';
import { Alert, Button, Card, ErrorBox, KeyValues, Loading, Page, PageHeader, Tabs } from '../../components/ui';
import { Field, FormGrid, NumberInput, SegmentedControl, Select, Switch, TextArea, TextInput } from '../../components/forms';
import { useHotkeys, useQuery } from '../../hooks';
import { useDialogs, useToast, useUnsavedWarning } from '../../feedback';
import { useAuth } from '../../auth';
import { BROWSER_EDITION, DESKTOP, call, errorMessage, rememberBusinessName, setSessionToken, uploadFile } from '../../api';
import { Modal } from '../../components/modal';
import { PAYMENT_MODE_LABELS, PAYMENT_MODES, SEQUENCE_KEYS, SEQUENCE_LABELS, type PaymentMode, type SequenceKey } from '../../../shared/constants';
import { formatDate, formatDateTime, fyOf, todayISO } from '../../../shared/dates';
import { BACKUP_FREQUENCIES, BACKUP_FREQUENCY_LABELS, BILL_HEADINGS, BILL_HEADING_LABELS, type AppSettings, type BackupFrequency, type BillHeading } from '../../../shared/settings';
import { WINDOWS_APP_URL } from '../../../shared/version';
import { useSectionForm } from './useSectionForm';
import { LivePreview, ReceiptTab } from './ReceiptTab';
import { LogoField } from './LogoField';
import { GstTab } from './GstTab';
import { StockTab } from './StockTab';
import { InvoiceTab } from './InvoiceTab';
import { BoxField, SaveBar, SwitchRow, formatBytes } from './common';
import { ThemeSettingsCards } from '../../theme';
import './admin.css';

type TabKey = 'business' | 'theme' | 'gst' | 'stock' | 'receipt' | 'invoice' | 'billing' | 'security' | 'backup' | 'about';
const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'business', label: 'Business' },
  { key: 'theme', label: 'Color theme' },
  { key: 'gst', label: 'GST' },
  { key: 'stock', label: 'Stock & menu' },
  { key: 'receipt', label: 'Receipt & printer' },
  { key: 'invoice', label: 'A4 invoice' },
  { key: 'billing', label: 'Billing' },
  { key: 'security', label: 'Security' },
  { key: 'backup', label: 'Backup & recovery' },
  { key: 'about', label: 'About' },
];

interface TabProps<K extends keyof AppSettings> {
  settings: AppSettings;
  onSaved: (v: AppSettings[K]) => void;
  onDirty: (d: boolean) => void;
}

const UPI_RE = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$/;

function BusinessTab({ settings, onSaved, onDirty }: TabProps<'business'>) {
  const { refresh } = useAuth();
  const f = useSectionForm('business', settings.business, onSaved);
  useEffect(() => onDirty(f.dirty), [f.dirty, onDirty]);
  const save = async () => {
    if (await f.save('Business details saved')) await refresh();
  };
  useHotkeys({ 'ctrl+s': () => void save() }, [f.save]);
  const d = f.draft;
  // The preview is asked for as you type: send the logo only when it differs from the saved one.
  const preview = useMemo(() => (d && d.logo === settings.business.logo ? { ...d, logo: undefined } : d), [d, settings.business.logo]);
  if (!d) return null;
  const upiProblem = d.upiId.trim() && !UPI_RE.test(d.upiId.trim()) ? 'Enter a valid UPI ID, e.g. sharmastore@okaxis' : null;
  const logoOnly = !!d.logo && d.billHeading === 'logo_only';
  return (
    <div className="settings-layout">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Card title="Your business">
          <div className="stack">
            <Field
              label="Business name"
              required
              hint={logoOnly ? 'Not printed on bills (your logo is printed instead); still used to sign in and shown in BILLFORCE' : 'Printed at the top of every bill'}
              error={f.err('name') ?? (!d.name.trim() ? 'Enter the business name' : null)}
            >
              <TextInput value={d.name} maxLength={120} onChange={(e) => f.set('name', e.target.value)} autoFocus />
            </Field>
            <LogoField value={d.logo} onChange={(v) => f.set('logo', v)} error={f.err('logo')} />
            {d.logo && (
              <BoxField label="Top of the bill" hint="If your logo already shows the business name, choose “Logo only” so the name is not printed twice.">
                <SegmentedControl<BillHeading>
                  size="sm"
                  value={d.billHeading}
                  onChange={(v) => f.set('billHeading', v)}
                  options={BILL_HEADINGS.map((v) => ({ value: v, label: BILL_HEADING_LABELS[v] }))}
                />
                {f.err('billHeading') && <span className="field-error">{f.err('billHeading')}</span>}
              </BoxField>
            )}
            <Field label="Address" error={f.err('address')}>
              <TextArea rows={3} value={d.address} maxLength={500} onChange={(e) => f.set('address', e.target.value)} placeholder="Shop no, street, city, PIN" />
            </Field>
            <FormGrid>
              <Field label="Phone" error={f.err('phone')}>
                <TextInput value={d.phone} maxLength={40} inputMode="tel" onChange={(e) => f.set('phone', e.target.value)} placeholder="98xxxxxxxx" />
              </Field>
              <Field label="Email" error={f.err('email')}>
                <TextInput value={d.email} maxLength={120} type="email" onChange={(e) => f.set('email', e.target.value)} />
              </Field>
            </FormGrid>
          </div>
        </Card>
        <Card title="UPI payments">
          <div className="stack">
            <p className="muted mt-0 mb-0">With a UPI ID, bills can carry a QR code that customers scan with GPay, PhonePe, Paytm or BHIM to pay the exact amount.</p>
            <FormGrid>
              <Field label="UPI ID" hint="As shown in your UPI app, e.g. sharmastore@okaxis" error={f.err('upiId') ?? upiProblem}>
                <TextInput value={d.upiId} maxLength={100} onChange={(e) => f.set('upiId', e.target.value.trim())} placeholder="name@bank" />
              </Field>
              <Field label="Payee name" hint="Name customers see when they pay (blank = business name)" error={f.err('upiName')}>
                <TextInput value={d.upiName} maxLength={60} onChange={(e) => f.set('upiName', e.target.value)} placeholder={d.name} />
              </Field>
            </FormGrid>
            {d.upiId && settings.receipt.upiQr === 'never' && (
              <Alert tone="blue">To print the QR code on bills, turn it on in the Receipt &amp; printer tab.</Alert>
            )}
          </div>
        </Card>
        {f.error && <Alert tone="red">{f.error}</Alert>}
        <SaveBar dirty={f.dirty} saving={f.saving} onUndo={f.reset} disabled={!d.name.trim() || !!upiProblem} />
      </form>
      <div className="preview-col">
        <LivePreview business={preview} showDuplicateToggle={false} />
      </div>
    </div>
  );
}

const PREFIX_RE = /^[A-Z0-9]{1,8}$/;

function BillingTab({ settings, onSaved, onDirty }: TabProps<'billing'>) {
  const f = useSectionForm('billing', settings.billing, onSaved);
  // The real next number of each series (bills already made this year count), not always 0001.
  const numbers = useQuery('settings.nextNumbers', undefined);
  useEffect(() => onDirty(f.dirty), [f.dirty, onDirty]);
  useHotkeys({ 'ctrl+s': () => void f.save('Billing settings saved') }, [f.save]);
  const d = f.draft;
  if (!d) return null;
  const fyShort = numbers.data?.fyShort ?? fyOf(todayISO()).short;
  const nextOf = (k: SequenceKey) => (numbers.data ? String(numbers.data.next[k]).padStart(4, '0') : '…');
  const problems: Record<string, string> = {};
  const seen = new Map<string, string>();
  for (const k of SEQUENCE_KEYS) {
    const p = d.prefixes[k] ?? '';
    if (!PREFIX_RE.test(p)) problems[k] = '1 to 8 letters or digits';
    else if (seen.has(p)) problems[k] = `Also used for ${seen.get(p)!.toLowerCase()}`;
    else seen.set(p, SEQUENCE_LABELS[k]);
  }
  const hasProblem = Object.keys(problems).length > 0;
  return (
    <form
      className="stack settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!hasProblem) void f.save('Billing settings saved');
      }}
    >
      <Card title="Bills">
        <div className="switch-list">
          <SwitchRow title="Round off bill totals" hint="Round each bill to the nearest rupee (₹1,332.75 → ₹1,333.00)">
            <Switch checked={d.roundOff} onChange={(v) => f.set('roundOff', v)} />
          </SwitchRow>
          <SwitchRow title="Default payment mode" hint="Selected when a new bill opens">
            <SegmentedControl<PaymentMode> size="sm" value={d.defaultPaymentMode} onChange={(v) => f.set('defaultPaymentMode', v)} options={PAYMENT_MODES.map((m) => ({ value: m, label: PAYMENT_MODE_LABELS[m] }))} />
          </SwitchRow>
          <SwitchRow title="Stop bills over the credit limit" hint="Refuse a credit bill that takes a customer over their credit limit. Customers without a credit limit can then buy on credit only after the owner (or a user allowed to set credit limits) gives them one.">
            <Switch checked={d.enforceCreditLimit} onChange={(v) => f.set('enforceCreditLimit', v)} />
          </SwitchRow>
        </div>
      </Card>
      <Card title="Document numbers" padded={false}>
        <div className="card-body" style={{ paddingBottom: 6 }}>
          <p className="muted mt-0 mb-0">
            Numbers restart every financial year (April to March). Each series needs its own short prefix; changing it affects only new documents.
          </p>
        </div>
        <div className="table-wrap">
          <table className="table prefix-table">
            <thead>
              <tr>
                <th>Series</th>
                <th>Prefix</th>
                <th>Next number</th>
              </tr>
            </thead>
            <tbody>
              {SEQUENCE_KEYS.filter((k) => k !== 'stock_adjustment' || settings.stock.enabled).map((k) => {
                const err = problems[k] ?? f.err(`prefixes.${k}`);
                return (
                  <tr key={k}>
                    <td>{SEQUENCE_LABELS[k]}</td>
                    <td>
                      <Field error={err}>
                        <TextInput
                          aria-label={`${SEQUENCE_LABELS[k]} prefix`}
                          value={d.prefixes[k] ?? ''}
                          maxLength={8}
                          onChange={(e) => f.set('prefixes', { ...d.prefixes, [k]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                        />
                      </Field>
                    </td>
                    <td className="prefix-example">{`${d.prefixes[k] || '???'}/${fyShort}/${nextOf(k)}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      {f.error && <Alert tone="red">{f.error}</Alert>}
      <SaveBar dirty={f.dirty} saving={f.saving} onUndo={f.reset} disabled={hasProblem} />
    </form>
  );
}

const LOCK_PRESETS = [0, 5, 10, 15, 30, 60];

function SecurityTab({ settings, onSaved, onDirty }: TabProps<'security'>) {
  const { refresh } = useAuth();
  const f = useSectionForm('security', settings.security, onSaved);
  useEffect(() => onDirty(f.dirty), [f.dirty, onDirty]);
  const save = async () => {
    if (await f.save('Security settings saved')) await refresh();
  };
  useHotkeys({ 'ctrl+s': () => void save() }, [f.save]);
  const d = f.draft;
  if (!d) return null;
  const bad = d.autoLockMinutes < 0 || d.autoLockMinutes > 240 || !Number.isInteger(d.autoLockMinutes);
  return (
    <form
      className="stack settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!bad) void save();
      }}
    >
      <Card title="Lock the screen when nobody is using it">
        <div className="stack">
          <p className="muted mt-0 mb-0">After this many minutes without a key press or mouse movement, BILLFORCE asks for the password again. Useful at a shared counter.</p>
          <div className="pill-list">
            {LOCK_PRESETS.map((m) => (
              <button type="button" key={m} className={`pill${d.autoLockMinutes === m ? ' active' : ''}`} onClick={() => f.set('autoLockMinutes', m)}>
                {m === 0 ? 'Never' : `${m} min`}
              </button>
            ))}
          </div>
          <FormGrid cols={3}>
            <Field label="Minutes (0 = never)" error={f.err('autoLockMinutes') ?? (bad ? 'Between 0 and 240 minutes' : null)}>
              <NumberInput value={d.autoLockMinutes} decimals={0} onChange={(v) => f.set('autoLockMinutes', v ?? 0)} />
            </Field>
          </FormGrid>
        </div>
      </Card>
      <Card title="Logins and passwords">
        <p className="muted mt-0 mb-0">
          Give every person their own login in <Link to="/admin/users">Users &amp; permissions</Link>, so the activity log shows who did what. After 5 wrong passwords a login is locked
          for a minute. The owner can reset anyone's password; the owner's own password can be reset with the recovery code.
        </p>
      </Card>
      {f.error && <Alert tone="red">{f.error}</Alert>}
      <SaveBar dirty={f.dirty} saving={f.saving} onUndo={f.reset} disabled={bad} />
    </form>
  );
}

/** Standard notes of automatic backups (already said by "Automatic"); other notes are shown. */
const PLAIN_AUTO_NOTE = /^Automatic (daily|weekly|monthly) backup$/;

function BackupTab({ settings, onSaved, onDirty }: TabProps<'backup'>) {
  const f = useSectionForm('backup', settings.backup, onSaved);
  const { can, session } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const list = useQuery('backup.list', can('data.backup') ? undefined : null);
  useEffect(() => onDirty(f.dirty), [f.dirty, onDirty]);
  const d = f.draft;
  if (!d) return null;
  const save = async () => {
    await f.save('Backup settings saved');
  };
  const backupNow = async () => {
    setBusy(true);
    try {
      const result = await call('backup.create');
      if (result.fellBackFrom) {
        toast.warning(`${result.fellBackFrom} could not be used (is the pen drive connected?), so the backup was saved in ${result.folder} instead.`);
      } else if (DESKTOP) {
        toast.success(`Backup saved in ${result.folder}`);
      } else {
        toast.success(BROWSER_EDITION ? `Backup downloaded (${result.fileName})` : `Backup saved on the server and downloaded (${result.fileName})`);
      }
      onSaved({ ...d, lastBackupAt: result.backupAt, lastBackupPath: result.fileName });
      list.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const download = async (id: number) => {
    try {
      const res = await call('backup.download', { id });
      if (res.savedTo) toast.success(`Copy saved: ${res.savedTo}`);
    } catch (e) {
      toast.error(e);
    }
  };
  const showFile = async (id: number) => {
    try {
      await call('backup.showInFolder', { id });
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <div className="stack settings-form">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Card title="Protect your business data" subtitle="Backups include your bills, customers, accounts, stock and user logins.">
          <div className="stack">
            {BROWSER_EDITION ? (
              <>
                <Alert tone="amber" title="Your data is saved in this browser only">
                  Download a backup regularly with “Back up now” and keep it safe (for example on a pen drive or in Google Drive). Clearing this browser's data, or using
                  another computer, starts empty: restore the backup there.
                </Alert>
                <p className="muted small mt-0 mb-0">
                  Want your data saved as a file on your PC, with automatic backups every day or week?{' '}
                  <a href={WINDOWS_APP_URL} target="_blank" rel="noopener noreferrer">
                    Download the BILLFORCE Windows app
                  </a>{' '}
                  and restore your backup in it.
                </p>
              </>
            ) : (
              <>
                <SwitchRow
                  title="Automatic backup"
                  hint={DESKTOP ? 'Keep a copy in the backup folder after your data has changed.' : 'Keep a copy on the server after your data has changed.'}
                >
                  <Switch checked={d.autoBackup} onChange={(v) => f.set('autoBackup', v)} />
                </SwitchRow>
                <FormGrid cols={3}>
                  <Field label="How often" hint="A backup is made the first time you change something after this time" error={f.err('frequency')}>
                    <Select<BackupFrequency>
                      value={d.frequency}
                      onChange={(v) => f.set('frequency', v)}
                      options={BACKUP_FREQUENCIES.map((v) => ({ value: v, label: BACKUP_FREQUENCY_LABELS[v] }))}
                      disabled={!d.autoBackup}
                      aria-label="How often"
                    />
                  </Field>
                  <Field label="Automatic backups to keep" hint="Older automatic backups are deleted" error={f.err('keepCount')}>
                    <NumberInput value={d.keepCount} decimals={0} onChange={(v) => f.set('keepCount', v ?? 30)} />
                  </Field>
                </FormGrid>
              </>
            )}
            {d.lastBackupAt && <div className="muted small">Last backup: {formatDateTime(d.lastBackupAt)}</div>}
            {!can('data.backup') && <Alert tone="amber">Only the owner or a user with “Backup data” permission can create a backup.</Alert>}
          </div>
        </Card>
        {f.error && <Alert tone="red">{f.error}</Alert>}
        <div className="auth-actions">
          <SaveBar dirty={f.dirty} saving={f.saving} onUndo={f.reset} />
          {can('data.backup') && (
            <Button type="button" variant="primary" icon={<Download size={15} />} loading={busy} onClick={() => void backupNow()}>
              Back up now
            </Button>
          )}
        </div>
      </form>
      {DESKTOP && can('data.backup') && <BackupFolderCard />}
      {can('data.backup') && (
        <Card
          title={DESKTOP ? 'Backups on this computer' : BROWSER_EDITION ? 'Backups made in this browser' : 'Backups on the server'}
          subtitle={DESKTOP ? 'Save a copy on a pen drive or another disk to keep it safe if this computer fails.' : 'Download a copy to keep it safe on your own computer or pen drive.'}
        >
          {list.error ? (
            <ErrorBox error={list.error} onRetry={list.reload} />
          ) : !list.data ? (
            <Loading />
          ) : !list.data.length ? (
            <p className="muted mt-0 mb-0">No backups yet.</p>
          ) : (
            <div className="stack">
              {list.data.map((b) => (
                <div className="setting-line" key={b.id}>
                  <div>
                    <div className="label">{formatDateTime(b.at)}</div>
                    <div className="muted small">
                      {b.kind === 'auto' ? 'Automatic' : b.kind === 'safety' ? 'Safety copy (before a restore)' : 'Manual'} · {formatBytes(b.size_bytes)}
                    </div>
                    {b.note && !PLAIN_AUTO_NOTE.test(b.note) && <div className="muted small">{b.note}</div>}
                  </div>
                  <div className="row">
                    {DESKTOP && (
                      <Button size="sm" variant="ghost" icon={<FolderOpen size={15} />} onClick={() => void showFile(b.id)}>
                        Show
                      </Button>
                    )}
                    <Button size="sm" icon={<Download size={15} />} onClick={() => void download(b.id)}>
                      {DESKTOP ? 'Save a copy…' : 'Download'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
      {can('data.restore') && <RestoreCard />}
      {session?.role === 'owner' && <ResetCard businessName={settings.business.name} />}
    </div>
  );
}

/** Windows app: the folder backups are saved in (Billforce's own folder in Documents, a pen drive, OneDrive ...). */
function BackupFolderCard() {
  const toast = useToast();
  const q = useQuery('backup.folder', undefined);
  const [busy, setBusy] = useState<'choose' | 'default' | 'open' | null>(null);
  const run = async (what: 'choose' | 'default' | 'open') => {
    setBusy(what);
    try {
      if (what === 'open') {
        await call('backup.openFolder');
      } else if (what === 'default') {
        q.setData(await call('backup.useDefaultFolder'));
        toast.success("Backups will be saved in BILLFORCE's own folder");
      } else {
        const r = await call('backup.chooseFolder');
        if (r.changed) {
          q.setData({ folder: r.folder, isDefault: r.isDefault, canChoose: r.canChoose });
          toast.success(`Backups will be saved in ${r.folder}`);
        }
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card
      title="Backup folder"
      subtitle="Where backups are saved. Choose a pen drive, an external disk or a OneDrive / Google Drive folder to keep copies away from this computer."
    >
      {q.error ? (
        <ErrorBox error={q.error} onRetry={q.reload} />
      ) : !q.data ? (
        <Loading />
      ) : (
        <div className="stack">
          <div>
            <div className="label" style={{ wordBreak: 'break-all' }}>
              {q.data.folder}
            </div>
            <div className="muted small">{q.data.isDefault ? "BILLFORCE's own folder (in Documents)" : 'The folder you chose'}</div>
          </div>
          <div className="row">
            <Button icon={<FolderOpen size={15} />} loading={busy === 'choose'} onClick={() => void run('choose')}>
              Change folder…
            </Button>
            <Button variant="ghost" loading={busy === 'open'} onClick={() => void run('open')}>
              Open folder
            </Button>
            {!q.data.isDefault && (
              <Button variant="ghost" loading={busy === 'default'} onClick={() => void run('default')}>
                Use BILLFORCE's own folder
              </Button>
            )}
          </div>
          <p className="muted small mt-0 mb-0">If the chosen folder cannot be used (for example the pen drive is not connected), the backup is saved in BILLFORCE's own folder instead.</p>
        </div>
      )}
    </Card>
  );
}

/** Replace this business's data with a backup file chosen on this computer. */
function RestoreCard() {
  const toast = useToast();
  const dialogs = useDialogs();
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const restore = async (file: File) => {
    setBusy(true);
    try {
      const uploadId = await uploadFile(file);
      const info = await call('backup.inspectUpload', { uploadId });
      const ok = await dialogs.confirm({
        title: 'Restore this backup?',
        message: `${info.businessName}: ${info.counts.bills} bills, ${info.counts.customers} customers, ${info.counts.items} items, ${info.counts.users} users${
          info.lastBillDate ? `, last bill on ${formatDate(info.lastBillDate)}` : ''
        }. All current data of this business will be replaced (a safety backup is kept). Everyone will be logged out; sign in again with a login from the backup.`,
        confirmText: 'Replace my data',
        danger: true,
      });
      if (!ok) return;
      const result = await call('backup.restoreUpload', { uploadId });
      rememberBusinessName(result.signInName);
      toast.success(`Backup restored. Sign in again with business name “${result.signInName}” and a login from the backup.`);
      await logout();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };
  return (
    <Card title="Restore from a backup" subtitle="Bring back your data from a BILLFORCE backup file (.bfbackup).">
      <div className="row">
        <input
          ref={inputRef}
          type="file"
          accept=".bfbackup"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void restore(file);
          }}
        />
        <Button icon={<Upload size={15} />} loading={busy} onClick={() => inputRef.current?.click()}>
          Choose backup file…
        </Button>
      </div>
    </Card>
  );
}

type ResetKeep = 'lists' | 'nothing';

const RESET_CHOICES: Array<{ value: ResetKeep; title: string; text: string }> = [
  {
    value: 'lists',
    title: 'Delete bills and accounts, keep my lists',
    text: 'Deletes every bill, quotation, return, purchase, payment, expense, salary, loan, stock movement and accounts entry, so cash, bank, stock and every balance start at zero. Keeps your items and rates, menu, customers, suppliers and employees.',
  },
  {
    value: 'nothing',
    title: 'Delete everything',
    text: 'Also deletes your items, menu, customers, suppliers and employees, as if the business had just been registered.',
  },
];

/** Owner only: delete the business's data and start again, with the owner's password (a safety backup is made first). */
function ResetCard({ businessName }: { businessName: string }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [open, setOpen] = useState(false);
  const [keep, setKeep] = useState<ResetKeep>('lists');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setOpen(false);
    setPassword('');
    setError(null);
    setKeep('lists');
  };
  const reset = async () => {
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await call('data.reset', { password, keep });
      // Every login of the business ended; carry on with the new one.
      setSessionToken(r.token);
      setOpen(false);
      setPassword('');
      toast.success(
        keep === 'lists'
          ? `Data reset. Your lists were kept. A safety backup was saved first (${r.safetyBackup}).`
          : `All data reset. A safety backup was saved first (${r.safetyBackup}).`,
      );
      await refresh();
      navigate('/');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Reset data" subtitle="Start again with empty books, for example after trying BILLFORCE out. Only the owner can do this, with their password.">
      <div className="row">
        <Button variant="danger" icon={<RotateCcw size={15} />} onClick={() => setOpen(true)}>
          Reset data…
        </Button>
      </div>
      <Modal
        open={open}
        title={`Reset the data of ${businessName}?`}
        onClose={close}
        locked={busy}
        width={600}
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} disabled={!password} onClick={() => void reset()}>
              {keep === 'lists' ? 'Reset data' : 'Delete everything'}
            </Button>
          </>
        }
      >
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void reset();
          }}
        >
          <div className="reset-choices" role="radiogroup" aria-label="What to delete">
            {RESET_CHOICES.map((c) => (
              <label key={c.value} className={`reset-choice${keep === c.value ? ' active' : ''}`}>
                <input type="radio" name="reset-keep" value={c.value} checked={keep === c.value} onChange={() => setKeep(c.value)} />
                <span>
                  <span className="reset-choice-title">{c.title}</span>
                  <span className="reset-choice-text">{c.text}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="muted small mt-0 mb-0">
            Always kept: the business settings (name, logo, GST, receipt and bill number prefixes), the users and their passwords, and the chart of accounts. Bill
            numbers start again from 0001. Everyone else is signed out.
          </p>
          <Alert tone="amber">A safety backup of the current data is saved first. To undo the reset, restore it in Backup &amp; recovery.</Alert>
          <Field label="Your password" error={error}>
            <TextInput type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </Field>
        </form>
      </Modal>
    </Card>
  );
}

function AboutTab() {
  const q = useQuery('settings.about', undefined);
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} />;
  if (!q.data) return <Loading />;
  const a = q.data;
  return (
    <div className="stack settings-form">
      <Card title="BILLFORCE">
        <KeyValues
          items={[
            ['Version', a.version],
            ['Business ID (can be used to sign in)', a.businessId ?? '—'],
            ['Set up on', a.setupAt ? formatDateTime(a.setupAt) : '—'],
            ['Books start', formatDate(a.booksStartDate)],
            ['Size of your data', formatBytes(a.dbSizeBytes)],
            ...(a.dataFile ? ([['Data file', a.dataFile]] as Array<[string, string]>) : []),
          ]}
        />
      </Card>
      <Card title="Where your data is kept">
        <p className="muted mt-0 mb-0">
          {DESKTOP
            ? 'Everything is saved on this computer (the data file above); nothing is sent anywhere unless you turn on Supabase Cloud Sync. The data stays when BILLFORCE is updated or uninstalled. Backups are saved in the folder shown in Backup & recovery.'
            : BROWSER_EDITION
              ? 'Everything is saved in this browser on this computer; nothing is sent to a server. Use Backup & recovery to download copies regularly.'
              : 'Your business has its own database on the BILLFORCE server, separate from every other business. Use Backup & recovery to download copies to your own computer.'}
        </p>
        {BROWSER_EDITION && (
          <p className="mt-2 mb-0">
            <a href={WINDOWS_APP_URL} target="_blank" rel="noopener noreferrer" className="row" style={{ display: 'inline-flex', gap: 6 }}>
              <MonitorDown size={15} /> Download the BILLFORCE Windows app
            </a>
          </p>
        )}
      </Card>
    </div>
  );
}

export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') as TabKey | null;
  const tab: TabKey = TABS.some((t) => t.key === tabParam) ? tabParam! : 'business';
  const q = useQuery('settings.get', undefined);
  const dialogs = useDialogs();
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  useUnsavedWarning(dirty);
  const onDirty = useCallback((d: boolean) => setDirty(d), []);

  const change = async (k: string) => {
    if (k === tab) return;
    if (dirtyRef.current) {
      const ok = await dialogs.confirm({ title: 'Leave without saving?', message: 'Your changes on this tab have not been saved.', confirmText: 'Discard changes', danger: true });
      if (!ok) return;
    }
    setDirty(false);
    setParams({ tab: k }, { replace: true });
  };

  // Functional update: one tab may save two sections in a row (Stock & menu).
  const saved = <K extends keyof AppSettings>(section: K) => (v: AppSettings[K]) => q.setData((d) => d && { ...d, [section]: v });

  return (
    <Page wide>
      <PageHeader title="Business settings" subtitle="Your business details, GST, stock, menu, receipts, bill numbers and security" />
      <Tabs tabs={TABS} value={tab} onChange={(k) => void change(k)} />
      {q.error ? (
        <ErrorBox error={q.error} onRetry={q.reload} />
      ) : !q.data ? (
        <Loading />
      ) : tab === 'business' ? (
        <BusinessTab settings={q.data} onSaved={saved('business')} onDirty={onDirty} />
      ) : tab === 'theme' ? (
        <Card title="App Color Theme" subtitle="Choose your preferred color theme for BILLFORCE ERP. Changes apply instantly across the whole app.">
          <ThemeSettingsCards />
        </Card>
      ) : tab === 'gst' ? (
        <GstTab settings={q.data} onSaved={saved('gst')} onDirty={onDirty} />
      ) : tab === 'stock' ? (
        <StockTab settings={q.data} onSaved={saved('stock')} onMenuSaved={saved('menu')} onDirty={onDirty} />
      ) : tab === 'receipt' ? (
        <ReceiptTab settings={q.data} onSaved={saved('receipt')} onDirty={onDirty} />
      ) : tab === 'invoice' ? (
        <InvoiceTab settings={q.data} onSaved={saved('invoice')} onDirty={onDirty} />
      ) : tab === 'billing' ? (
        <BillingTab settings={q.data} onSaved={saved('billing')} onDirty={onDirty} />
      ) : tab === 'security' ? (
        <SecurityTab settings={q.data} onSaved={saved('security')} onDirty={onDirty} />
      ) : tab === 'backup' ? (
        <BackupTab settings={q.data} onSaved={saved('backup')} onDirty={onDirty} />
      ) : (
        <AboutTab />
      )}
    </Page>
  );
}
