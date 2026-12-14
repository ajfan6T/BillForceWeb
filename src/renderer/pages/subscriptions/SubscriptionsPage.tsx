import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Ban, Check, ChefHat, CircleSlash, FileText, IndianRupee, Pencil, Plus, Receipt, RotateCcw, Ticket, UtensilsCrossed } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, ErrorBox, IconButton, KeyValues, Loading, Money, Page, PageHeader, Stat, StatGrid, Tabs, Toolbar } from '../../components/ui';
import { Checkbox, DateInput, Field, FormGrid, MoneyInput, NumberInput, SearchInput, Select, TextArea, TextInput } from '../../components/forms';
import { DataTable, type Column } from '../../components/table';
import { Modal } from '../../components/modal';
import { CustomerPicker, PaymentModePicker, SettlementPicker, type CustomerOption, type PaymentChoice } from '../../components/pickers';
import { useDebounced, useMutation, useQuery } from '../../hooks';
import { useAuth } from '../../auth';
import { useDialogs, useToast } from '../../feedback';
import { call, type ApiOutput } from '../../api';
import { formatINR, formatQty } from '../../../shared/money';
import { addDays, dayOfWeek, formatDate, formatDateTime, todayISO, weekdayShort } from '../../../shared/dates';
import { WEEKDAYS_SHORT, durationText } from './PlansPage';

type Row = ApiOutput<'subscriptions.list'>[number];
type Sub = ApiOutput<'subscriptions.get'>;
type Meal = Sub['days'][number]['meals'][number];
type Plan = ApiOutput<'subscriptions.plans'>[number];
type State = Row['state'];

const STATE: Record<State, { label: string; tone: 'blue' | 'green' | 'neutral' | 'red' | 'amber' }> = {
  upcoming: { label: 'Starts soon', tone: 'blue' },
  active: { label: 'Running', tone: 'green' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

export function StateBadge({ state }: { state: State }) {
  return <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>;
}

const itemsText = (items: Meal['items']) => (items.length ? items.map((i) => (i.qty === 1 ? i.itemName : `${i.itemName} × ${formatQty(i.qty)}`)).join(', ') : 'No dish planned');

function MealProgress({ c }: { c: Row['counts'] }) {
  const pct = c.total ? Math.round(((c.served + c.skipped) / c.total) * 100) : 0;
  return (
    <span className="sb-progress" title={`${c.served} served, ${c.skipped} skipped, ${c.pending} remaining${c.cancelled ? `, ${c.cancelled} cancelled` : ''}`}>
      <span className="sb-bar">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="small">
        {c.served}/{c.total - c.cancelled}
      </span>
    </span>
  );
}

/* ------------------------------ List ------------------------------ */

export function SubscriptionsPage() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const [state, setState] = useState<State | ''>('active');
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 200);
  const all = useQuery('subscriptions.list', { q: dq || null });
  const rows = useMemo(() => (all.data ?? []).filter((r) => !state || r.state === state), [all.data, state]);
  const count = (s: State) => (all.data ?? []).filter((r) => r.state === s).length;
  const due = (all.data ?? []).filter((r) => r.state !== 'cancelled').reduce((n, r) => n + r.due, 0);
  const columns: Array<Column<Row>> = [
    { key: 'subNo', label: 'Number', render: (r) => <span className="bold">{r.subNo}</span> },
    {
      key: 'customerName',
      label: 'Customer',
      render: (r) => (
        <span>
          <span className="sl-cell-main">{r.customerName}</span>
          {r.customerPhone && <span className="sl-cell-sub">{r.customerPhone}</span>}
        </span>
      ),
    },
    {
      key: 'planName',
      label: 'Plan',
      render: (r) => (
        <span>
          <span className="sl-cell-main">{r.planName}</span>
          <span className="sl-cell-sub">{r.category}</span>
        </span>
      ),
    },
    { key: 'startDate', label: 'From', type: 'date', width: 100 },
    { key: 'endDate', label: 'To', type: 'date', width: 100 },
    { key: 'meals', label: 'Meals served', value: (r) => r.counts.served, render: (r) => <MealProgress c={r.counts} /> },
    { key: 'remaining', label: 'Remaining', type: 'number', value: (r) => r.counts.pending },
    { key: 'price', label: 'Price', type: 'money' },
    { key: 'due', label: 'Due', type: 'money', render: (r) => (r.due ? <span className="text-red">{formatINR(r.due)}</span> : <span className="faint">Paid</span>) },
    { key: 'state', label: 'Status', render: (r) => <StateBadge state={r.state} /> },
  ];
  return (
    <Page wide>
      <PageHeader
        title="Subscriptions"
        subtitle="Passes sold to customers: meals served and remaining, payments due"
        actions={
          <>
            <Button icon={<ChefHat size={16} />} onClick={() => navigate('/subscriptions/today')}>
              Today's meals
            </Button>
            {can('billing.create') && (
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => navigate('/subscriptions/new')}>
                Sell subscription
              </Button>
            )}
          </>
        }
      />
      <StatGrid>
        <Stat label="Running" value={count('active')} tone="green" onClick={() => setState('active')} />
        <Stat label="Starting soon" value={count('upcoming')} onClick={() => setState('upcoming')} />
        <Stat label="Completed" value={count('completed')} onClick={() => setState('completed')} />
        <Stat label="Payments due" value={formatINR(due)} tone={due ? 'red' : undefined} />
      </StatGrid>
      <Card padded={false} className="list-card">
        <div className="tab-toolbar">
          <Toolbar>
            <SearchInput value={q} onChange={setQ} placeholder="Number, customer, phone, plan…" />
            <Select<State | ''>
              value={state}
              onChange={setState}
              aria-label="Status"
              style={{ width: 160 }}
              options={[{ value: '', label: 'All' }, ...(Object.keys(STATE) as State[]).map((s) => ({ value: s, label: STATE[s].label }))]}
            />
            <span className="spacer" />
            <Link to="/subscriptions/plans" className="small">
              Subscription menu →
            </Link>
          </Toolbar>
        </div>
        {all.error ? (
          <div className="card-body">
            <ErrorBox error={all.error} onRetry={all.reload} />
          </div>
        ) : (
          <DataTable<Row>
            columns={columns}
            rows={all.data ? rows : undefined}
            loading={all.loading}
            rowKey={(r) => r.id}
            onRowClick={(r) => navigate(`/subscriptions/${r.id}`)}
            rowClassName={(r) => (r.state === 'cancelled' ? 'cancelled' : '')}
            empty={
              all.data?.length ? (
                'No subscriptions match your filters'
              ) : (
                <EmptyState
                  icon={<Ticket size={32} />}
                  title="No subscriptions sold yet"
                  message={
                    <>
                      Make a plan in the <Link to="/subscriptions/plans">subscription menu</Link>, then sell it to a customer.
                    </>
                  }
                />
              )
            }
          />
        )}
      </Card>
    </Page>
  );
}

/* ------------------------------ Sell ------------------------------ */

function previewDates(start: string, plan: Plan | undefined): { end: string; count: number } | null {
  if (!plan || !start) return null;
  let d = start;
  let n = 0;
  let end = start;
  for (let guard = 0; n < plan.durationDays && guard < 3000; guard++) {
    if (!plan.skipWeekdays.includes(dayOfWeek(d))) {
      n++;
      end = d;
    }
    d = addDays(d, 1);
  }
  return { end, count: n * plan.meals.length };
}

export function SellSubscriptionPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const plans = useQuery('subscriptions.plans', undefined);
  const active = useMemo(() => (plans.data ?? []).filter((p) => p.isActive), [plans.data]);
  const [planId, setPlanId] = useState<number | null>(Number(params.get('plan')) || null);
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [start, setStart] = useState(addDays(todayISO(), 1));
  const [pay, setPay] = useState<PaymentChoice>({ mode: 'cash', accountId: null });
  const [amount, setAmount] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const m = useMutation('subscriptions.sell');
  const plan = active.find((p) => p.id === planId);
  useEffect(() => {
    if (!planId && active.length === 1) setPlanId(active[0].id);
  }, [active, planId]);
  useEffect(() => {
    if (plan) setAmount(plan.price);
  }, [plan]);
  const prev = previewDates(start, plan);
  const credit = pay.mode === 'credit';
  const sell = async () => {
    if (!plan || !customer || m.loading) return;
    try {
      const paid = credit ? 0 : (amount ?? 0);
      const s = await m.run({
        planId: plan.id,
        customerId: customer.id,
        startDate: start,
        payments: paid > 0 ? [{ mode: pay.mode as 'cash' | 'upi' | 'bank', amount: paid, accountId: pay.accountId }] : [],
        notes: notes || null,
      });
      toast.success(`Subscription ${s.subNo} sold to ${s.customer.name}`);
      for (const w of s.warnings ?? []) toast.warning(w);
      navigate(`/subscriptions/${s.id}`, { replace: true });
    } catch {
      /* shown below */
    }
  };
  return (
    <Page>
      <PageHeader title="Sell subscription" subtitle="Makes a bill for the pass and plans every meal from the plan's menu" back="/subscriptions" />
      {plans.data && !active.length ? (
        <EmptyState
          icon={<UtensilsCrossed size={32} />}
          title="No plans on sale"
          message="Make a plan first: what the pass costs, how long it lasts and what is served."
          action={
            <Button variant="primary" onClick={() => navigate('/subscriptions/plans/new')}>
              New plan
            </Button>
          }
        />
      ) : (
        <div className="stack">
          <Card title="Plan">
            <div className="sb-plan-pick" role="radiogroup" aria-label="Plan">
              {active.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={p.id === planId} className={`sb-plan-card ${p.id === planId ? 'active' : ''}`} onClick={() => setPlanId(p.id)}>
                  <span className="sb-plan-cat">{p.category}</span>
                  <b>{p.name}</b>
                  <span className="small muted">
                    {durationText(p)} · {p.meals.join(', ')}
                  </span>
                  <span className="sb-plan-price">{formatINR(p.price)}</span>
                  {p.unplanned > 0 && <span className="small text-amber">{p.unplanned} meals not planned yet</span>}
                </button>
              ))}
            </div>
          </Card>
          <Card title="Customer">
            <CustomerPicker value={customer} onChange={setCustomer} />
            {m.fields.customerId && <p className="field-error">{m.fields.customerId}</p>}
          </Card>
          <Card title="Dates and payment">
            <FormGrid cols={2}>
              <Field label="First day" required error={m.fields.startDate}>
                <DateInput value={start} onChange={setStart} />
              </Field>
              <Field label="Last day">
                <div className="sb-readonly">{prev ? `${formatDate(prev.end)} (${weekdayShort(prev.end)}) · ${prev.count} meals` : '—'}</div>
              </Field>
            </FormGrid>
            <div className="stack-sm mt-1">
              <span className="field-label">Payment now</span>
              <PaymentModePicker value={pay} onChange={setPay} creditLabel="Pay later" />
              {!credit && (
                <Field label="Amount received" hint={plan && amount !== null && amount < plan.price ? `${formatINR(plan.price - amount)} goes on the customer's account, to be paid later` : undefined}>
                  <MoneyInput value={amount} onChange={setAmount} aria-label="Amount received" style={{ maxWidth: 220 }} />
                </Field>
              )}
            </div>
            <Field label="Notes" hint="Optional: delivery address, food preferences …" className="mt-1">
              <TextArea value={notes} rows={2} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </Card>
          {m.error && <Alert tone="red">{m.error}</Alert>}
          <div className="row">
            <span className="spacer" />
            <Button variant="primary" size="lg" icon={<Receipt size={18} />} disabled={!plan || !customer} loading={m.loading} onClick={() => void sell()}>
              {plan ? `Sell for ${formatINR(plan.price)}` : 'Sell'}
            </Button>
          </div>
        </div>
      )}
    </Page>
  );
}

/* ------------------------------ Detail ------------------------------ */

function MealChip({ meal, canChange, onServe, onSkip, onUndo, onEdit }: { meal: Meal; canChange: boolean; onServe: () => void; onSkip: () => void; onUndo: () => void; onEdit: () => void }) {
  const td = todayISO();
  return (
    <div className={`sb-meal sb-meal-${meal.status}`}>
      <div className="sb-meal-head">
        <b>{meal.meal}</b>
        {meal.status === 'served' && <Badge tone="green">Served</Badge>}
        {meal.status === 'skipped' && <Badge tone="amber">Skipped</Badge>}
        {meal.status === 'cancelled' && <Badge>Cancelled</Badge>}
      </div>
      <div className="sb-meal-items">{itemsText(meal.items)}</div>
      {meal.note && <div className="small muted">{meal.note}</div>}
      {canChange && meal.status !== 'cancelled' && (
        <div className="sb-meal-actions">
          {meal.status === 'pending' ? (
            <>
              <IconButton label={`Served: ${meal.meal} of ${formatDate(meal.date)}`} icon={<Check size={15} />} className="success" onClick={onServe} disabled={meal.date > td} />
              <IconButton label={`Skip: ${meal.meal} of ${formatDate(meal.date)}`} icon={<CircleSlash size={15} />} onClick={onSkip} />
              <IconButton label={`Change dishes: ${meal.meal} of ${formatDate(meal.date)}`} icon={<Pencil size={14} />} onClick={onEdit} />
            </>
          ) : (
            <IconButton label={`Undo: ${meal.meal} of ${formatDate(meal.date)}`} icon={<RotateCcw size={14} />} onClick={onUndo} />
          )}
        </div>
      )}
    </div>
  );
}

function MealItemsModal({ meal, onClose, onSaved }: { meal: Meal | null; onClose: () => void; onSaved: () => void }) {
  const dishes = useQuery('menu.list', undefined);
  const toast = useToast();
  const m = useMutation('subscriptions.mealItems');
  const [lines, setLines] = useState<Array<{ itemId: number | null; qty: number | null }>>([]);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (meal) {
      setLines(meal.items.filter((i) => i.itemId).map((i) => ({ itemId: i.itemId, qty: i.qty })));
      setNote(meal.note ?? '');
      m.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meal?.id]);
  if (!meal) return null;
  const options = [{ value: '', label: 'Choose dish…' }, ...(dishes.data ?? []).filter((d) => d.item.isActive).map((d) => ({ value: String(d.item.id), label: d.item.name }))];
  const save = async () => {
    try {
      await m.run({ mealId: meal.id, items: lines.filter((l) => l.itemId && l.qty).map((l) => ({ itemId: l.itemId!, qty: l.qty! })), note: note || null });
      toast.success(`${meal.meal} of ${formatDate(meal.date)} changed`);
      onSaved();
      onClose();
    } catch {
      /* shown below */
    }
  };
  return (
    <Modal
      open
      title={`${meal.meal} · ${formatDate(meal.date)} (day ${meal.dayNo})`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={m.loading} onClick={() => void save()}>
            Save meal
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted mt-0 mb-0">Only this customer's meal changes; the plan stays as it is.</p>
        {lines.map((l, i) => (
          <div className="sb-edit-line" key={i}>
            <Select<string> value={l.itemId ? String(l.itemId) : ''} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, itemId: v ? Number(v) : null } : x)))} options={options} aria-label={`Dish ${i + 1}`} />
            <NumberInput value={l.qty} decimals={3} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: v } : x)))} aria-label={`Quantity of dish ${i + 1}`} />
            <IconButton label="Remove dish" icon={<Ban size={14} />} onClick={() => setLines(lines.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div>
          <Button size="sm" icon={<Plus size={14} />} onClick={() => setLines([...lines, { itemId: null, qty: 1 }])}>
            Add dish
          </Button>
        </div>
        <Field label="Note" hint="e.g. less spicy, no onion">
          <TextInput value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {m.error && <Alert tone="red">{m.error}</Alert>}
      </div>
    </Modal>
  );
}

function PaymentModal({ sub, open, onClose, onSaved }: { sub: Sub; open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const m = useMutation('subscriptions.pay');
  const [pay, setPay] = useState<{ mode: 'cash' | 'upi' | 'bank'; accountId: number | null }>({ mode: 'cash', accountId: null });
  const [amount, setAmount] = useState<number | null>(sub.due);
  const [reference, setReference] = useState('');
  useEffect(() => {
    if (open) {
      setAmount(sub.due);
      setReference('');
      m.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = async () => {
    if (!amount) return;
    try {
      await m.run({ id: sub.id, amount, mode: pay.mode, accountId: pay.accountId, reference: reference || null });
      toast.success(`${formatINR(amount)} received for ${sub.subNo}`);
      onSaved();
      onClose();
    } catch {
      /* shown below */
    }
  };
  return (
    <Modal
      open={open}
      title={`Payment for ${sub.subNo}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={m.loading} disabled={!amount} onClick={() => void save()}>
            Save payment
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="muted mt-0 mb-0">
          {formatINR(sub.due)} is due of {formatINR(sub.price)}. The payment is saved as a receipt from {sub.customer.name}.
        </p>
        <SettlementPicker value={pay} onChange={setPay} />
        <FormGrid cols={2}>
          <Field label="Amount" error={m.fields.amount}>
            <MoneyInput value={amount} onChange={setAmount} aria-label="Amount" />
          </Field>
          {pay.mode !== 'cash' && (
            <Field label="Reference" hint="UPI transaction id, cheque no …">
              <TextInput value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
            </Field>
          )}
        </FormGrid>
        {m.error && !m.fields.amount && <Alert tone="red">{m.error}</Alert>}
      </div>
    </Modal>
  );
}

export function SubscriptionDetailPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const toast = useToast();
  const dialogs = useDialogs();
  const { can } = useAuth();
  const q = useQuery('subscriptions.get', { id });
  const [tab, setTab] = useState<'upcoming' | 'all'>('upcoming');
  const [editing, setEditing] = useState<Meal | null>(null);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const s = q.data;
  if (q.error) {
    return (
      <Page>
        <PageHeader title="Subscription" back="/subscriptions" />
        <ErrorBox error={q.error} onRetry={q.reload} />
      </Page>
    );
  }
  if (!s) return <Loading />;
  const td = todayISO();
  const canChange = can('billing.create') && s.status === 'active';
  const setMeals = async (mealIds: number[], status: 'served' | 'skipped' | 'pending', note?: string | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await call('subscriptions.setMeals', { mealIds, status, ...(note !== undefined ? { note } : {}) });
      for (const w of r.warnings) toast.warning(w);
      void q.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const skip = async (meal: Meal) => {
    const note = await dialogs.prompt({ title: `Skip ${meal.meal} of ${formatDate(meal.date)}?`, label: 'Reason (optional)', placeholder: 'e.g. out of town', confirmText: 'Skip meal' });
    if (note === null) return;
    void setMeals([meal.id], 'skipped', note || null);
  };
  const dueToday = s.days.flatMap((d) => d.meals).filter((m) => m.status === 'pending' && m.date <= td);
  const cancel = async () => {
    const reason = await dialogs.prompt({
      title: `Cancel subscription ${s.subNo}?`,
      message:
        s.counts.served === 0 && s.bill?.status === 'active'
          ? `No meal was served yet: bill ${s.bill.billNo} is cancelled too, and money received is to be refunded.`
          : `The ${s.counts.pending} meals left are cancelled. Bill ${s.bill?.billNo ?? ''} stays; refund the rest with a sales return if needed.`,
      label: 'Reason',
      required: true,
      confirmText: 'Cancel subscription',
      danger: true,
    });
    if (!reason) return;
    try {
      await call('subscriptions.cancel', { id: s.id, reason, cancelBill: s.counts.served === 0 && s.bill?.status === 'active' });
      toast.success(`Subscription ${s.subNo} cancelled`);
      void q.reload();
    } catch (e) {
      toast.error(e);
    }
  };
  const days = tab === 'upcoming' ? s.days.filter((d) => d.date >= td || d.meals.some((m) => m.status === 'pending')) : s.days;
  return (
    <Page wide>
      <PageHeader
        title={
          <>
            {s.subNo} <StateBadge state={s.state} />
          </>
        }
        subtitle={`${s.planName} · ${s.category} · sold ${formatDateTime(s.createdAt)}${s.createdByName ? ` by ${s.createdByName}` : ''}`}
        back="/subscriptions"
        actions={
          <>
            {s.due > 0 && s.status === 'active' && can('billing.create') && (
              <Button variant="primary" icon={<IndianRupee size={16} />} onClick={() => setPaying(true)}>
                Receive payment
              </Button>
            )}
            {s.bill && (
              <Button icon={<FileText size={16} />} onClick={() => navigate(`/sales/bills/${s.bill!.id}/invoice`)}>
                Invoice
              </Button>
            )}
            {s.status === 'active' && can('billing.cancel') && (
              <Button variant="danger" icon={<Ban size={16} />} onClick={() => void cancel()}>
                Cancel
              </Button>
            )}
          </>
        }
      />
      {s.status === 'cancelled' && (
        <Alert tone="red">
          Cancelled on {formatDateTime(s.cancelledAt)}. Reason: {s.cancelReason}
        </Alert>
      )}
      <StatGrid>
        <Stat label="Meals served" value={`${s.counts.served} of ${s.counts.total - s.counts.cancelled}`} tone="green" />
        <Stat label="Remaining" value={s.counts.pending} hint={s.counts.skipped ? `${s.counts.skipped} skipped` : undefined} />
        <Stat label="Paid" value={formatINR(s.paid)} hint={`of ${formatINR(s.price)}`} />
        <Stat label="Due" value={formatINR(s.due)} tone={s.due ? 'red' : undefined} />
      </StatGrid>
      <div className="sl-detail-grid">
        <div className="stack">
          <Card
            title="Meals"
            actions={
              <div className="row-wrap">
                {canChange && dueToday.length > 0 && (
                  <Button size="sm" variant="success" icon={<Check size={14} />} loading={busy} onClick={() => void setMeals(dueToday.map((m) => m.id), 'served')}>
                    Mark {dueToday.length} meal{dueToday.length === 1 ? '' : 's'} up to today served
                  </Button>
                )}
                <Tabs
                  value={tab}
                  onChange={(k) => setTab(k as 'upcoming' | 'all')}
                  tabs={[
                    { key: 'upcoming', label: 'Coming up' },
                    { key: 'all', label: `All ${s.days.length} days` },
                  ]}
                />
              </div>
            }
          >
            {days.length ? (
              <div className="sb-days">
                {days.map((d) => (
                  <div className={`sb-day-row ${d.date === td ? 'today' : ''}`} key={d.date}>
                    <div className="sb-day-date">
                      <b>{formatDate(d.date)}</b>
                      <span className="small muted">
                        {WEEKDAYS_SHORT[dayOfWeek(d.date)]} · day {d.dayNo}
                        {d.date === td ? ' · today' : ''}
                      </span>
                    </div>
                    <div className="sb-day-meals">
                      {d.meals.map((meal) => (
                        <MealChip
                          key={meal.id}
                          meal={meal}
                          canChange={canChange}
                          onServe={() => void setMeals([meal.id], 'served')}
                          onSkip={() => void skip(meal)}
                          onUndo={() => void setMeals([meal.id], 'pending')}
                          onEdit={() => setEditing(meal)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">All meals are done.</p>
            )}
          </Card>
        </div>
        <div className="sl-detail-side stack">
          <Card title="Customer">
            <KeyValues
              columns={1}
              items={[
                ['Name', <Link key="c" to={`/customers/${s.customer.id}`}>{s.customer.name}</Link>],
                s.customer.phone ? ['Phone', s.customer.phone] : null,
                s.customer.address ? ['Address', s.customer.address] : null,
                s.notes ? ['Notes', s.notes] : null,
              ]}
            />
          </Card>
          <Card title="Pass">
            <KeyValues
              columns={1}
              items={[
                ['Dates', `${formatDate(s.startDate)} to ${formatDate(s.endDate)}`],
                ['Service days', `${s.durationDays}${s.skipWeekdays.length ? ` (${s.skipWeekdays.map((d) => WEEKDAYS_SHORT[d]).join(', ')} off)` : ''}`],
                ['Meals', s.meals.join(', ')],
                ['Served as', s.orderType === 'parcel' ? 'Parcel / delivery' : 'Dine-in'],
                s.planId ? ['Plan', <Link key="p" to={`/subscriptions/plans/${s.planId}`}>{s.planName}</Link>] : ['Plan', s.planName],
              ]}
            />
          </Card>
          <Card title="Payments">
            {s.payments.length ? (
              <table className="sb-pay-table">
                <tbody>
                  {s.payments.map((p) => (
                    <tr key={`${p.kind}-${p.id}-${p.mode}-${p.amount}`}>
                      <td>
                        <Link to={p.kind === 'bill' ? `/sales/bills/${p.id}` : `/customers/receipts/${p.id}`}>{p.no}</Link>
                        <div className="small muted">
                          {formatDate(p.date)} · {p.mode.toUpperCase()}
                        </div>
                      </td>
                      <td className="r">
                        <Money value={p.amount} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted mt-0">Nothing paid yet.</p>
            )}
            {s.bill && (
              <p className="small mb-0">
                Bill <Link to={`/sales/bills/${s.bill.id}`}>{s.bill.billNo}</Link>
                {s.bill.status === 'cancelled' && <Badge tone="red">Cancelled</Badge>}
              </p>
            )}
          </Card>
        </div>
      </div>
      <MealItemsModal meal={editing} onClose={() => setEditing(null)} onSaved={() => void q.reload()} />
      <PaymentModal sub={s} open={paying} onClose={() => setPaying(false)} onSaved={() => void q.reload()} />
    </Page>
  );
}

/* ------------------------------ Kitchen list ------------------------------ */

export function SubscriptionDayPage() {
  const toast = useToast();
  const { can } = useAuth();
  const [date, setDate] = useState(todayISO());
  const q = useQuery('subscriptions.day', { date });
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => setPicked(new Set()), [date]);
  const meals = q.data?.meals ?? [];
  const mealNames = [...new Set(meals.map((m) => m.meal))];
  const pending = meals.filter((m) => m.status === 'pending');
  const canServe = can('billing.create') && date <= todayISO();
  const mark = async (ids: number[], status: 'served' | 'skipped' | 'pending') => {
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const r = await call('subscriptions.setMeals', { mealIds: ids, status });
      toast.success(`${r.changed} meal${r.changed === 1 ? '' : 's'} ${status === 'served' ? 'served' : status === 'skipped' ? 'skipped' : 'reopened'}`);
      for (const w of r.warnings) toast.warning(w);
      setPicked(new Set());
      void q.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page wide>
      <PageHeader title="Subscription meals" subtitle="What to cook and who gets what, for one day" back="/subscriptions" />
      <Toolbar>
        <Button size="sm" variant="ghost" onClick={() => setDate(addDays(date, -1))}>
          ← Previous day
        </Button>
        <DateInput value={date} onChange={setDate} style={{ width: 170 }} aria-label="Day" />
        <Button size="sm" variant="ghost" onClick={() => setDate(addDays(date, 1))}>
          Next day →
        </Button>
        <span className="spacer" />
        {canServe && pending.length > 0 && (
          <Button variant="success" icon={<Check size={15} />} loading={busy} onClick={() => void mark(picked.size ? [...picked] : pending.map((m) => m.id), 'served')}>
            {picked.size ? `Mark ${picked.size} served` : `Mark all ${pending.length} served`}
          </Button>
        )}
      </Toolbar>
      {q.error && <ErrorBox error={q.error} onRetry={q.reload} />}
      {q.loading && !q.data ? (
        <Loading />
      ) : !meals.length ? (
        <EmptyState icon={<ChefHat size={32} />} title={`No subscription meals on ${formatDate(date)}`} message="Meals of running subscriptions show here, day by day." />
      ) : (
        <div className="sl-detail-grid">
          <Card title={`Meals (${meals.length})`} padded={false}>
            <table className="sb-day-table">
              <thead>
                <tr>
                  {canServe && <th aria-label="Pick" />}
                  <th>Meal</th>
                  <th>Customer</th>
                  <th>Dishes</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {meals.map((m) => (
                  <tr key={m.id} className={m.status !== 'pending' ? 'done' : ''}>
                    {canServe && (
                      <td>
                        {m.status === 'pending' && (
                          <Checkbox
                            checked={picked.has(m.id)}
                            onChange={(v) => {
                              const n = new Set(picked);
                              if (v) n.add(m.id);
                              else n.delete(m.id);
                              setPicked(n);
                            }}
                            label=""
                          />
                        )}
                      </td>
                    )}
                    <td>
                      <b>{m.meal}</b>
                    </td>
                    <td>
                      <Link to={`/subscriptions/${m.subscriptionId}`}>{m.customerName}</Link>
                      <div className="small muted">
                        {m.subNo}
                        {m.customerPhone ? ` · ${m.customerPhone}` : ''}
                        {m.orderType === 'parcel' ? ' · parcel' : ''}
                      </div>
                    </td>
                    <td>
                      {itemsText(m.items)}
                      {m.note && <div className="small muted">{m.note}</div>}
                    </td>
                    <td>{m.status === 'served' ? <Badge tone="green">Served</Badge> : m.status === 'skipped' ? <Badge tone="amber">Skipped</Badge> : <Badge tone="blue">To serve</Badge>}</td>
                    <td className="r">
                      {canServe &&
                        (m.status === 'pending' ? (
                          <span className="row">
                            <IconButton label={`Served: ${m.customerName} ${m.meal}`} icon={<Check size={15} />} className="success" onClick={() => void mark([m.id], 'served')} />
                            <IconButton label={`Skip: ${m.customerName} ${m.meal}`} icon={<CircleSlash size={15} />} onClick={() => void mark([m.id], 'skipped')} />
                          </span>
                        ) : (
                          <IconButton label={`Undo: ${m.customerName} ${m.meal}`} icon={<RotateCcw size={14} />} onClick={() => void mark([m.id], 'pending')} />
                        ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="sl-detail-side">
            <Card title="To cook">
              {mealNames.map((meal) => {
                const list = (q.data?.dishes ?? []).filter((d) => d.meal === meal);
                return (
                  <div key={meal} className="sb-cook">
                    <b>{meal}</b>
                    {list.length ? (
                      <ul>
                        {list.map((d) => (
                          <li key={d.itemName}>
                            <span>{d.itemName}</span>
                            <b>{formatQty(d.qty)}</b>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="small muted mt-0">Nothing (skipped or not planned)</p>
                    )}
                  </div>
                );
              })}
            </Card>
          </div>
        </div>
      )}
    </Page>
  );
}
