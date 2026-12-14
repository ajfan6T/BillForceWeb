import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CalendarDays, ChevronLeft, Copy, Eraser, Plus, Power, UtensilsCrossed, X } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, ErrorBox, IconButton, Loading, Page, PageHeader, Toolbar } from '../../components/ui';
import { Field, FormGrid, MoneyInput, NumberInput, SegmentedControl, Select, TextArea, TextInput } from '../../components/forms';
import { DataTable, type Column } from '../../components/table';
import { useHotkeys, useMutation, useQuery } from '../../hooks';
import { useAuth, useFeatures } from '../../auth';
import { useToast, useUnsavedWarning } from '../../feedback';
import { call, type ApiOutput } from '../../api';
import { formatINR, formatQty } from '../../../shared/money';
import { GST_RATES, formatRate, hsnProblem } from '../../../shared/gst';

type Plan = ApiOutput<'subscriptions.plans'>[number];
type Dish = ApiOutput<'menu.list'>[number];
type MenuBy = Plan['menuBy'];
type OrderType = Plan['orderType'];

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DURATIONS = [5, 7, 14, 15, 30];
const MEAL_SUGGESTIONS = ['Breakfast', 'Lunch', 'Snacks', 'Dinner', 'Morning juice', 'Evening juice'];

export function planSlots(menuBy: MenuBy, days: number, skip: number[]): number[] {
  if (menuBy === 'weekday') return [1, 2, 3, 4, 5, 6, 0].filter((d) => !skip.includes(d));
  return Array.from({ length: Math.max(0, Math.min(days, 366)) }, (_, i) => i + 1);
}

export function slotLabel(menuBy: MenuBy, slot: number): string {
  return menuBy === 'weekday' ? WEEKDAYS[slot] : `Day ${slot}`;
}

export function durationText(p: { durationDays: number; skipWeekdays: number[] }): string {
  const off = p.skipWeekdays.length ? `, ${p.skipWeekdays.map((d) => WEEKDAYS_SHORT[d]).join(' & ')} off` : '';
  return `${p.durationDays} day${p.durationDays === 1 ? '' : 's'}${off}`;
}

/** A form field around a group of buttons (a <label> would press the first button when its text is clicked). */
export function GroupField({ label, hint, error, required, children }: { label: ReactNode; hint?: ReactNode; error?: string | null; required?: boolean; children: ReactNode }) {
  return (
    <div className={`field${error ? ' has-error' : ''}`} role="group" aria-label={typeof label === 'string' ? label : undefined}>
      <span className="field-label">
        {label}
        {required && <span className="req">*</span>}
      </span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

/* ------------------------------ Plan list ------------------------------ */

export function PlansPage() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const toast = useToast();
  const list = useQuery('subscriptions.plans', undefined);
  const manage = can('items.manage');
  const toggle = async (p: Plan) => {
    try {
      await call('subscriptions.setPlanActive', { id: p.id, active: !p.isActive });
      toast.success(p.isActive ? `${p.name} is no longer sold` : `${p.name} is on sale again`);
      void list.reload();
    } catch (e) {
      toast.error(e);
    }
  };
  const columns: Array<Column<Plan>> = [
    {
      key: 'name',
      label: 'Plan',
      render: (p) => (
        <span className="sb-plan-cell">
          <span className="sl-cell-main">{p.name}</span>
          <span className="sl-cell-sub">{p.meals.join(' · ')}</span>
        </span>
      ),
    },
    { key: 'category', label: 'Category', render: (p) => <Badge tone="purple">{p.category}</Badge> },
    { key: 'durationDays', label: 'Duration', type: 'number', render: (p) => durationText(p) },
    { key: 'menuBy', label: 'Menu', render: (p) => (p.menuBy === 'weekday' ? 'Same every week' : 'Day by day') },
    {
      key: 'unplanned',
      label: 'Planned',
      type: 'number',
      render: (p) => (p.unplanned ? <Badge tone="amber">{p.unplanned} meal{p.unplanned === 1 ? '' : 's'} empty</Badge> : <Badge tone="green">Complete</Badge>),
    },
    { key: 'price', label: 'Price', type: 'money' },
    { key: 'running', label: 'Running now', type: 'number' },
    { key: 'isActive', label: 'Status', render: (p) => (p.isActive ? <Badge tone="green">On sale</Badge> : <Badge>Not sold</Badge>) },
    ...(manage
      ? [
          {
            key: 'actions',
            label: '',
            sortable: false,
            render: (p: Plan) => (
              <IconButton
                label={p.isActive ? 'Stop selling' : 'Sell again'}
                icon={<Power size={15} />}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggle(p);
                }}
              />
            ),
          } satisfies Column<Plan>,
        ]
      : []),
  ];
  return (
    <Page>
      <PageHeader
        title="Subscription menu"
        subtitle="Passes you sell (Meal Pass, Juice Pass, Chicken Pass …), how long they last, and the dishes of every meal"
        back="/subscriptions"
        actions={
          manage && (
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => navigate('/subscriptions/plans/new')}>
              New plan
            </Button>
          )
        }
      />
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      <Card padded={false} className="list-card">
        <DataTable<Plan>
          columns={columns}
          rows={list.data}
          loading={list.loading}
          rowKey={(p) => p.id}
          onRowClick={(p) => navigate(`/subscriptions/plans/${p.id}`)}
          rowClassName={(p) => (p.isActive ? '' : 'sl-inactive')}
          empty={
            <EmptyState
              icon={<UtensilsCrossed size={32} />}
              title="No subscription plans yet"
              message="Make a plan such as “Meal Pass – 30 days, Lunch & Dinner” and plan its menu for every day."
              action={
                manage && (
                  <Button variant="primary" icon={<Plus size={16} />} onClick={() => navigate('/subscriptions/plans/new')}>
                    Make your first plan
                  </Button>
                )
              }
            />
          }
        />
      </Card>
    </Page>
  );
}

/* ------------------------------ Plan editor ------------------------------ */

type MenuCells = Record<string, Array<{ itemId: number; qty: number }>>;

interface PlanForm {
  name: string;
  category: string;
  durationDays: number | null;
  price: number | null;
  gstRate: number | null;
  hsn: string;
  meals: string[];
  menuBy: MenuBy;
  skipWeekdays: number[];
  orderType: OrderType;
  description: string;
  menu: MenuCells;
}

const cellKey = (slot: number, meal: string) => `${slot}|${meal}`;

function formFromPlan(p: Plan): PlanForm {
  const menu: MenuCells = {};
  for (const l of p.menu) (menu[cellKey(l.slot, l.meal)] ??= []).push({ itemId: l.itemId, qty: l.qty });
  return {
    name: p.name,
    category: p.category,
    durationDays: p.durationDays,
    price: p.price,
    gstRate: p.gstRate,
    hsn: p.hsn ?? '',
    meals: p.meals,
    menuBy: p.menuBy,
    skipWeekdays: p.skipWeekdays,
    orderType: p.orderType,
    description: p.description ?? '',
    menu,
  };
}

const BLANK: PlanForm = {
  name: '',
  category: 'Meal Pass',
  durationDays: 30,
  price: null,
  gstRate: null,
  hsn: '',
  meals: ['Lunch'],
  menuBy: 'weekday',
  skipWeekdays: [0],
  orderType: 'parcel',
  description: '',
  menu: {},
};

export function PlanEditorPage() {
  const id = Number(useParams().id) || null;
  const plan = useQuery('subscriptions.plan', id ? { id } : null);
  const [form, setForm] = useState<PlanForm | null>(id ? null : BLANK);
  useEffect(() => {
    if (id && plan.data && !form) setForm(formFromPlan(plan.data));
  }, [id, plan.data, form]);
  if (id && plan.error) {
    return (
      <Page>
        <PageHeader title="Subscription plan" back="/subscriptions/plans" />
        <ErrorBox error={plan.error} onRetry={plan.reload} />
      </Page>
    );
  }
  if (!form) return <Loading />;
  return <PlanEditor key={id ?? 'new'} id={id} initial={form} sold={plan.data?.sold ?? 0} />;
}

function PlanEditor({ id, initial, sold }: { id: number | null; initial: PlanForm; sold: number }) {
  const navigate = useNavigate();
  const toast = useToast();
  const features = useFeatures();
  const { can } = useAuth();
  const manage = can('items.manage');
  const [f, setF] = useState<PlanForm>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [newMeal, setNewMeal] = useState('');
  const dishes = useQuery('menu.list', undefined);
  const cats = useQuery('subscriptions.categories', undefined);
  const m = useMutation('subscriptions.savePlan');
  const dirty = JSON.stringify(f) !== saved;
  useUnsavedWarning(dirty);
  const set = (patch: Partial<PlanForm>) => setF((x) => ({ ...x, ...patch }));
  const days = f.durationDays ?? 0;
  const slots = useMemo(() => planSlots(f.menuBy, days, f.skipWeekdays), [f.menuBy, days, f.skipWeekdays]);
  const dishList: Dish[] = useMemo(() => (dishes.data ?? []).filter((d) => d.item.isActive), [dishes.data]);
  const dishById = useMemo(() => new Map((dishes.data ?? []).map((d) => [d.item.id, d])), [dishes.data]);
  const cellsFilled = slots.reduce((n, s) => n + f.meals.filter((meal) => f.menu[cellKey(s, meal)]?.length).length, 0);
  const cellsTotal = slots.length * f.meals.length;
  const hsnError = f.hsn ? hsnProblem(f.hsn) : null;

  const setCell = (slot: number, meal: string, lines: Array<{ itemId: number; qty: number }>) =>
    setF((x) => {
      const menu = { ...x.menu };
      if (lines.length) menu[cellKey(slot, meal)] = lines;
      else delete menu[cellKey(slot, meal)];
      return { ...x, menu };
    });
  const addMeal = (name: string) => {
    const n = name.trim();
    if (!n || f.meals.some((x) => x.toLowerCase() === n.toLowerCase()) || f.meals.length >= 6) return;
    set({ meals: [...f.meals, n] });
    setNewMeal('');
  };
  const removeMeal = (meal: string) =>
    setF((x) => ({ ...x, meals: x.meals.filter((y) => y !== meal), menu: Object.fromEntries(Object.entries(x.menu).filter(([k]) => !k.endsWith(`|${meal}`))) }));
  const toggleOff = (d: number) => set({ skipWeekdays: f.skipWeekdays.includes(d) ? f.skipWeekdays.filter((x) => x !== d) : [...f.skipWeekdays, d].sort() });
  /** Day-by-day menus: repeat the first `n` days over the rest of the pass. */
  const repeatFirst = (n: number) =>
    setF((x) => {
      const menu: MenuCells = {};
      for (const s of slots) {
        const src = ((s - 1) % n) + 1;
        for (const meal of x.meals) {
          const lines = x.menu[cellKey(src, meal)];
          if (lines?.length) menu[cellKey(s, meal)] = lines.map((l) => ({ ...l }));
        }
      }
      return { ...x, menu };
    });
  const copyPrevious = (index: number) => {
    if (index === 0) return;
    const from = slots[index - 1];
    const to = slots[index];
    setF((x) => {
      const menu = { ...x.menu };
      for (const meal of x.meals) {
        const lines = x.menu[cellKey(from, meal)];
        if (lines?.length) menu[cellKey(to, meal)] = lines.map((l) => ({ ...l }));
        else delete menu[cellKey(to, meal)];
      }
      return { ...x, menu };
    });
  };
  const clearRow = (slot: number) => setF((x) => ({ ...x, menu: Object.fromEntries(Object.entries(x.menu).filter(([k]) => !k.startsWith(`${slot}|`))) }));

  const save = async () => {
    if (m.loading) return;
    try {
      const menu = slots.flatMap((s) => f.meals.flatMap((meal) => (f.menu[cellKey(s, meal)] ?? []).map((l) => ({ slot: s, meal, itemId: l.itemId, qty: l.qty }))));
      const p = await m.run({
        id,
        name: f.name,
        category: f.category,
        durationDays: f.durationDays ?? 0,
        price: f.price ?? 0,
        gstRate: features.gstRegular ? f.gstRate : null,
        hsn: features.gstRegular ? f.hsn || null : null,
        meals: f.meals,
        menuBy: f.menuBy,
        skipWeekdays: f.skipWeekdays,
        orderType: f.orderType,
        description: f.description || null,
        menu,
      });
      setSaved(JSON.stringify(f));
      toast.success(`Plan ${p.name} saved`);
      if (!id) navigate(`/subscriptions/plans/${p.id}`, { replace: true });
    } catch {
      /* shown below */
    }
  };

  useHotkeys({ 'ctrl+s': () => manage && void save() });

  return (
    <Page wide>
      <PageHeader
        title={id ? initial.name : 'New subscription plan'}
        subtitle={id && sold ? `Sold ${sold} time${sold === 1 ? '' : 's'}. Changes apply to passes sold from now on; passes already sold keep their meals.` : 'What the customer buys and what they get to eat each day'}
        back="/subscriptions/plans"
        actions={
          manage && (
            <Button variant="primary" loading={m.loading} disabled={!dirty && !!id} onClick={() => void save()} kbd="Ctrl+S">
              Save plan
            </Button>
          )
        }
      />
      <div className="stack">
        <Card title="Plan">
          <FormGrid cols={3}>
            <Field label="Plan name" required error={m.fields.name}>
              <TextInput value={f.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Veg Meal Pass – 30 days" />
            </Field>
            <Field label="Category" required error={m.fields.category} hint="Juice Pass, Meal Pass, Chicken Pass … or your own">
              <TextInput value={f.category} list="sb-categories" maxLength={60} onChange={(e) => set({ category: e.target.value })} />
              <datalist id="sb-categories">
                {(cats.data ?? []).map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label={features.gstRegular && !features.gstInclusive ? 'Price of the pass (before GST)' : 'Price of the pass'} required error={m.fields.price}>
              <MoneyInput value={f.price} onChange={(price) => set({ price })} aria-label="Price of the pass" />
            </Field>
          </FormGrid>
          <div className="sb-form-row">
            <GroupField label="Service days" required error={m.fields.durationDays} hint="Days with meals; days off are not counted">
              <div className="row-wrap">
                <SegmentedControl<string>
                  size="sm"
                  value={DURATIONS.includes(days) ? String(days) : ''}
                  onChange={(v) => set({ durationDays: Number(v) })}
                  options={DURATIONS.map((d) => ({ value: String(d), label: `${d}` }))}
                  aria-label="Duration"
                />
                <NumberInput value={f.durationDays} decimals={0} onChange={(v) => set({ durationDays: v })} aria-label="Service days" style={{ width: 90 }} />
              </div>
            </GroupField>
            <GroupField label="Days off" hint="No meals on these weekdays: the pass runs longer">
              <div className="sb-weekdays" role="group" aria-label="Days off">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <button key={d} type="button" className={`sb-day ${f.skipWeekdays.includes(d) ? 'off' : ''}`} aria-pressed={f.skipWeekdays.includes(d)} onClick={() => toggleOff(d)} title={WEEKDAYS[d]}>
                    {WEEKDAYS_SHORT[d]}
                  </button>
                ))}
              </div>
            </GroupField>
            <GroupField label="Served as" hint="Parcel takes parcel packaging out of stock">
              <SegmentedControl<OrderType>
                size="sm"
                value={f.orderType}
                onChange={(orderType) => set({ orderType })}
                options={[
                  { value: 'parcel', label: 'Parcel / delivery' },
                  { value: 'dine_in', label: 'Dine-in' },
                ]}
              />
            </GroupField>
          </div>
          {features.gstRegular && (
            <FormGrid cols={3}>
              <Field label="GST rate">
                <Select<string>
                  value={f.gstRate === null ? '' : String(f.gstRate)}
                  onChange={(v) => set({ gstRate: v === '' ? null : Number(v) })}
                  aria-label="GST rate"
                  options={[{ value: '', label: `Usual rate (${formatRate(features.gstDefaultRate)})` }, ...GST_RATES.map((r) => ({ value: String(r), label: formatRate(r) }))]}
                />
              </Field>
              <Field label="HSN / SAC code" error={m.fields.hsn ?? hsnError}>
                <TextInput value={f.hsn} onChange={(e) => set({ hsn: e.target.value.replace(/[^0-9]/g, '') })} maxLength={8} inputMode="numeric" placeholder="e.g. 996331" />
              </Field>
            </FormGrid>
          )}
          <Field label="Description" hint="Optional: what the pass includes, printed nowhere">
            <TextArea value={f.description} rows={2} maxLength={500} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </Card>

        <Card title="Meals of a day" subtitle="In the order they are served">
          <div className="sb-meals">
            {f.meals.map((meal, i) => (
              <span className="sb-chip" key={meal}>
                {i > 0 && (
                  <button type="button" aria-label={`Serve ${meal} before ${f.meals[i - 1]}`} title="Move earlier" onClick={() => set({ meals: [...f.meals.slice(0, i - 1), meal, f.meals[i - 1], ...f.meals.slice(i + 1)] })}>
                    <ChevronLeft size={14} />
                  </button>
                )}
                {meal}
                {f.meals.length > 1 && (
                  <button type="button" aria-label={`Remove ${meal}`} onClick={() => removeMeal(meal)}>
                    <X size={13} />
                  </button>
                )}
              </span>
            ))}
            {f.meals.length < 6 && (
              <form
                className="sb-meal-add"
                onSubmit={(e) => {
                  e.preventDefault();
                  addMeal(newMeal);
                }}
              >
                <TextInput value={newMeal} list="sb-meal-names" maxLength={40} onChange={(e) => setNewMeal(e.target.value)} placeholder="Add a meal…" aria-label="Add a meal" />
                <datalist id="sb-meal-names">
                  {MEAL_SUGGESTIONS.filter((s) => !f.meals.includes(s)).map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                <Button type="submit" size="sm" icon={<Plus size={14} />} disabled={!newMeal.trim()}>
                  Add
                </Button>
              </form>
            )}
          </div>
          {m.fields.meals && <Alert tone="red">{m.fields.meals}</Alert>}
        </Card>

        <Card
          title="Menu"
          subtitle={`${cellsFilled} of ${cellsTotal} meals planned`}
          actions={
            <SegmentedControl<MenuBy>
              size="sm"
              value={f.menuBy}
              onChange={(menuBy) => set({ menuBy, menu: {} })}
              aria-label="Plan the menu"
              options={[
                { value: 'weekday', label: 'Same every week', title: 'One menu per weekday, repeated every week' },
                { value: 'day', label: 'Day by day', title: 'A menu for every day of the pass: different weeks or months' },
              ]}
            />
          }
        >
          {!dishList.length && !dishes.loading ? (
            <Alert tone="amber">
              There are no dishes on your menu yet. <Link to="/menu">Add dishes</Link> first, then plan the meals here.
            </Alert>
          ) : (
            <>
              {f.menuBy === 'day' && days > 7 && (
                <Toolbar className="sb-plan-tools">
                  <span className="small muted">Plan the first days, then:</span>
                  <Button size="sm" icon={<Copy size={14} />} onClick={() => repeatFirst(7)}>
                    Repeat week 1 over the pass
                  </Button>
                  {days > 14 && (
                    <Button size="sm" icon={<Copy size={14} />} onClick={() => repeatFirst(14)}>
                      Repeat 2 weeks
                    </Button>
                  )}
                </Toolbar>
              )}
              <div className="sb-planner" style={{ ['--meals' as string]: f.meals.length }}>
                <div className="sb-planner-row sb-planner-head">
                  <span>{f.menuBy === 'weekday' ? 'Weekday' : 'Day'}</span>
                  {f.meals.map((meal) => (
                    <span key={meal}>{meal}</span>
                  ))}
                  <span />
                </div>
                {slots.map((s, i) => (
                  <div className="sb-planner-row" key={s}>
                    <span className="sb-slot">
                      <CalendarDays size={14} /> {slotLabel(f.menuBy, s)}
                    </span>
                    {f.meals.map((meal) => (
                      <MenuCell key={meal} label={`${slotLabel(f.menuBy, s)} ${meal}`} lines={f.menu[cellKey(s, meal)] ?? []} dishes={dishList} dishById={dishById} onChange={(lines) => setCell(s, meal, lines)} />
                    ))}
                    <span className="sb-row-tools">
                      {i > 0 && <IconButton label={`Same as ${slotLabel(f.menuBy, slots[i - 1])}`} icon={<Copy size={14} />} onClick={() => copyPrevious(i)} />}
                      <IconButton label={`Clear ${slotLabel(f.menuBy, s)}`} icon={<Eraser size={14} />} onClick={() => clearRow(s)} />
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
        {m.error && <Alert tone="red">{m.error}</Alert>}
        {manage && (
          <div className="row">
            <span className="spacer" />
            <Button variant="primary" loading={m.loading} disabled={!dirty && !!id} onClick={() => void save()}>
              Save plan
            </Button>
          </div>
        )}
      </div>
    </Page>
  );
}

/** The dishes of one meal on one day: chips with quantity, and a list to add one. */
function MenuCell({
  label,
  lines,
  dishes,
  dishById,
  onChange,
}: {
  label: string;
  lines: Array<{ itemId: number; qty: number }>;
  dishes: Dish[];
  dishById: Map<number, Dish>;
  onChange: (lines: Array<{ itemId: number; qty: number }>) => void;
}) {
  return (
    <div className={`sb-cell ${lines.length ? '' : 'empty'}`}>
      {lines.map((l, i) => {
        const d = dishById.get(l.itemId);
        return (
          <span className="sb-dish" key={`${l.itemId}-${i}`}>
            <button
              type="button"
              className="sb-dish-qty"
              title="Change quantity"
              onClick={() => onChange(lines.map((x, j) => (j === i ? { ...x, qty: x.qty >= 5 ? 1 : x.qty + 1 } : x)))}
              aria-label={`Quantity of ${d?.item.name ?? 'dish'}: ${l.qty}. Click to add one`}
            >
              {formatQty(l.qty)}×
            </button>
            <span className="sb-dish-name">{d?.item.name ?? 'Removed dish'}</span>
            <button type="button" className="sb-dish-x" aria-label={`Remove ${d?.item.name ?? 'dish'} from ${label}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>
              <X size={12} />
            </button>
          </span>
        );
      })}
      <select
        className="sb-add-dish"
        value=""
        aria-label={`Add a dish to ${label}`}
        onChange={(e) => {
          const itemId = Number(e.target.value);
          if (itemId) onChange([...lines, { itemId, qty: 1 }]);
        }}
      >
        <option value="">{lines.length ? '+' : '+ Add dish'}</option>
        {dishes.map((d) => (
          <option key={d.item.id} value={d.item.id}>
            {d.item.name} ({formatINR(d.item.rate)})
          </option>
        ))}
      </select>
    </div>
  );
}
