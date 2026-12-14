import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Carrot, Package, Pencil, Plus, Power } from 'lucide-react';
import { call, type ApiOutput } from '../../api';
import { useDebounced, useHotkeys, useMutation, useQuery } from '../../hooks';
import { useAuth, useCanSeeCosts, useFeatures } from '../../auth';
import { useDialogs, useToast } from '../../feedback';
import { Alert, Badge, Button, EmptyState, ErrorBox, IconButton, Page, PageHeader, Toolbar } from '../../components/ui';
import { Checkbox, Field, FormGrid, NumberInput, SearchInput, Select, TextInput } from '../../components/forms';
import { DataTable, type Column } from '../../components/table';
import { Modal } from '../../components/modal';
import { formatINR, formatQty } from '../../../shared/money';
import { ItemModal } from '../sales/ItemsPage';
import { PackagingLinesTable, blankPack, usePackagingLines } from './RecipeEditor';
import './menu.css';

type Ingredient = ApiOutput<'menu.ingredients'>[number];

const INGREDIENT_UNITS = ['kg', 'g', 'ltr', 'ml', 'pcs', 'dozen', 'pack', 'bottle', 'bag', 'box'];

/** Add an ingredient: kept in stock, not sold on bills. */
export function IngredientModal({
  open,
  initialName = '',
  packaging = false,
  onClose,
  onSaved,
}: {
  open: boolean;
  initialName?: string;
  /** Add a packaging material (container, carry bag …) instead of a food ingredient. */
  packaging?: boolean;
  onClose: () => void;
  onSaved: (i: Ingredient) => void;
}) {
  const features = useFeatures();
  const m = useMutation('menu.createIngredient');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [low, setLow] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    m.reset();
    setName(initialName);
    setUnit(packaging ? 'pcs' : 'kg');
    setLow(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = async () => {
    if (!name.trim() || m.loading) return;
    try {
      onSaved(await m.run({ name: name.trim(), unit, reorderLevel: features.stock ? low : null, packaging }));
    } catch {
      /* shown below */
    }
  };
  return (
    <Modal
      open={open}
      title={packaging ? 'Add packaging' : 'Add ingredient'}
      onClose={onClose}
      width={460}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={m.loading} disabled={!name.trim()} onClick={() => void save()}>
            {packaging ? 'Add packaging' : 'Add ingredient'}
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <FormGrid cols={2}>
          <Field label="Name" required error={m.fields.name} className="span-2">
            <TextInput autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={packaging ? 'e.g. 500 ml container, Lid, Carry bag' : 'e.g. Chicken, Paneer, Cream'} />
          </Field>
          <Field label="Kept in" hint="The unit you buy and count it in">
            <Select<string> value={unit} onChange={setUnit} options={INGREDIENT_UNITS.map((u) => ({ value: u, label: u }))} aria-label="Unit" />
          </Field>
          {features.stock ? (
            <Field label="Low stock at" hint={`Alert when stock falls to this (${unit})`} error={m.fields.reorderLevel}>
              <NumberInput value={low} onChange={setLow} placeholder="e.g. 2" aria-label="Low stock at" />
            </Field>
          ) : (
            <span />
          )}
        </FormGrid>
        <p className="small muted mt-0 mb-0">
          {packaging ? 'Packaging is not offered on bills.' : 'Ingredients are not offered on bills.'} {features.stock ? 'Buy it in purchase bills to bring it into stock.' : ''}
        </p>
        {m.error && !m.fields.name && <Alert tone="red">{m.error}</Alert>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Brands and pack sizes bought under their own names that are stock of one ingredient ("Amul Butter 500 g" = 0.5 kg of Butter). */
function BrandsModal({ ingredient, onClose, onChanged }: { ingredient: Ingredient | null; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const m = useMutation('menu.saveVariant');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('pack');
  const [factor, setFactor] = useState<number | null>(null);
  useEffect(() => {
    m.reset();
    setName('');
    setUnit('pack');
    setFactor(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ingredient?.id]);
  if (!ingredient) return null;
  const add = async () => {
    if (!name.trim() || !factor || m.loading) return;
    try {
      const v = await m.run({ ingredientId: ingredient.id, name: name.trim(), unit, factor });
      toast.success(`${v.name} now adds to ${ingredient.name}`);
      setName('');
      setFactor(null);
      onChanged();
    } catch {
      /* shown below */
    }
  };
  const remove = async (id: number, vName: string) => {
    try {
      await call('menu.removeVariant', { id });
      toast.success(`${vName} no longer adds to ${ingredient.name}`);
      onChanged();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <Modal open title={`Brands and packs of ${ingredient.name}`} onClose={onClose} width={620} footer={<Button onClick={onClose}>Done</Button>}>
      <div className="stack">
        <p className="muted mt-0 mb-0">
          Buy under the brand or pack name on purchase bills; the stock goes to <b>{ingredient.name}</b> ({ingredient.unit}), so recipes, stock and costs stay in one place.
        </p>
        {ingredient.variants.length ? (
          <table className="mn-variants">
            <tbody>
              {ingredient.variants.map((v) => (
                <tr key={v.id}>
                  <td>
                    <b>{v.name}</b>
                  </td>
                  <td>
                    1 {v.unit} = {formatQty(v.factor)} {ingredient.unit}
                  </td>
                  <td className="r">
                    <Button size="sm" variant="ghost" onClick={() => void remove(v.id, v.name)}>
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Alert tone="blue">No brands yet: purchases of {ingredient.name} are entered under its own name.</Alert>
        )}
        <form
          className="mn-variant-form"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Field label="Bought as" error={m.fields.name}>
            <TextInput value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={`e.g. Amul ${ingredient.name} 500 g`} />
          </Field>
          <Field label="Counted in">
            <Select<string> value={unit} onChange={setUnit} options={['pack', 'pcs', 'bottle', 'box', 'bag', 'tin', 'kg', 'ltr'].map((u) => ({ value: u, label: u }))} aria-label="Counted in" />
          </Field>
          <Field label={`1 ${unit} = how many ${ingredient.unit}`} error={m.fields.factor}>
            <NumberInput value={factor} decimals={3} onChange={setFactor} placeholder="e.g. 0.5" aria-label="Quantity of the ingredient in one unit" />
          </Field>
          <Button type="submit" variant="primary" icon={<Plus size={15} />} loading={m.loading} disabled={!name.trim() || !factor}>
            Add
          </Button>
        </form>
        {m.error && !m.fields.name && !m.fields.factor && <Alert tone="red">{m.error}</Alert>}
      </div>
    </Modal>
  );
}

/** Packaging used once per order: one carry bag for every parcel … */
function OrderPackagingCard({ packaging, manage }: { packaging: Ingredient[]; manage: boolean }) {
  const toast = useToast();
  const saved = useQuery('menu.orderPackaging', undefined);
  const m = useMutation('menu.saveOrderPackaging');
  const pack = usePackagingLines([]);
  useEffect(() => {
    if (saved.data) pack.setLines(saved.data.map((l) => ({ ...blankPack(l.applies), itemId: l.itemId, qty: l.qty })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.data]);
  const save = async () => {
    if (pack.problem || m.loading) return;
    try {
      await m.run({ lines: pack.payload() });
      toast.success('Packaging for every order saved');
      void saved.reload();
    } catch {
      /* shown below */
    }
  };
  return (
    <div className="card mn-order-pack">
      <div className="mn-recipe-head">
        <b>Packaging for every order</b>
        <span className="small muted">Used once per bill, whatever the dishes: for example one carry bag for every parcel order.</span>
      </div>
      {packaging.length ? (
        <>
          <PackagingLinesTable pack={pack} packaging={packaging} perLabel="per order" />
          {manage && (
            <div className="sl-row-actions">
              <Button size="sm" icon={<Plus size={14} />} onClick={() => pack.setLines((ls) => [...ls, blankPack('parcel')])}>
                Add line
              </Button>
              <Button size="sm" variant="primary" loading={m.loading} disabled={!!pack.problem} onClick={() => void save()}>
                Save
              </Button>
            </div>
          )}
          {(m.error || pack.problem) && <Alert tone="red">{m.error ?? pack.problem}</Alert>}
        </>
      ) : (
        <p className="small muted mb-0">Add your packaging materials above first.</p>
      )}
    </div>
  );
}

export function PackagingPage() {
  return <IngredientsPage kind="packaging" />;
}

export function IngredientsPage({ kind = 'ingredient' }: { kind?: 'ingredient' | 'packaging' }) {
  const isPack = kind === 'packaging';
  const { can } = useAuth();
  const features = useFeatures();
  const showCost = useCanSeeCosts();
  const manage = can('items.manage');
  const toast = useToast();
  const dialogs = useDialogs();
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const dq = useDebounced(q, 150);
  const list = useQuery('menu.ingredients', undefined);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [brandsOf, setBrandsOf] = useState<number | null>(null);
  useHotkeys({ 'ctrl+n': () => manage && setAdding(true) });

  const rows = useMemo(() => {
    const t = dq.trim().toLowerCase();
    return (list.data ?? []).filter((i) => i.kind === kind && (showInactive || i.isActive) && (!t || i.name.toLowerCase().includes(t)));
  }, [list.data, dq, showInactive]);

  const toggleActive = async (i: Ingredient) => {
    if (i.isActive && i.usedIn > 0) {
      const ok = await dialogs.confirm({
        title: `Deactivate ${i.name}?`,
        message: `${i.name} is in the recipe of ${i.usedIn} dish${i.usedIn === 1 ? '' : 'es'}. Selling those dishes still takes it out of stock.`,
        confirmText: 'Deactivate',
      });
      if (!ok) return;
    }
    try {
      await call('items.setActive', { id: i.id, active: !i.isActive });
      toast.success(`${i.name} ${i.isActive ? 'deactivated' : 're-activated'}`);
      void list.reload();
    } catch (e) {
      toast.error(e);
    }
  };

  const columns: Array<Column<Ingredient>> = [
    { key: 'name', label: isPack ? 'Packaging' : 'Ingredient', render: (i) => <span className="sl-cell-main">{i.name}</span> },
    { key: 'unit', label: 'Kept in' },
    ...(features.stock
      ? [
          {
            key: 'stock',
            label: 'In stock',
            align: 'right' as const,
            value: (i: Ingredient) => i.stock ?? -Infinity,
            render: (i: Ingredient) =>
              i.stock === null ? (
                <span className="faint">not tracked</span>
              ) : (
                <Link to={`/stock/items/${i.id}`} className={i.stock <= 0 ? 'neg' : i.reorderLevel && i.stock <= i.reorderLevel ? 'warn-text' : ''} onClick={(e) => e.stopPropagation()}>
                  <b>{formatQty(i.stock)}</b> {i.unit}
                </Link>
              ),
          } satisfies Column<Ingredient>,
          { key: 'reorderLevel', label: 'Low at', align: 'right' as const, render: (i: Ingredient) => (i.reorderLevel ? `${formatQty(i.reorderLevel)} ${i.unit}` : <span className="faint">—</span>) } satisfies Column<Ingredient>,
        ]
      : []),
    ...(showCost
      ? [
          {
            key: 'avgCost',
            label: 'Average cost',
            align: 'right' as const,
            value: (i: Ingredient) => i.avgCost ?? -1,
            render: (i: Ingredient) => (i.avgCost === null ? <span className="faint">not bought yet</span> : <span className="money">{`${formatINR(i.avgCost)}/${i.unit}`}</span>),
          } satisfies Column<Ingredient>,
        ]
      : []),
    { key: 'usedIn', label: 'Used in', type: 'number', render: (i) => (i.usedIn ? `${i.usedIn} dish${i.usedIn === 1 ? '' : 'es'}` : <span className="faint">{isPack ? 'no dish' : 'no recipe'}</span>) },
    ...(!isPack
      ? [
          {
            key: 'brands',
            label: 'Brands / packs',
            value: (i: Ingredient) => i.variants.length,
            render: (i: Ingredient) => (
              <button
                type="button"
                className="link-btn small"
                onClick={(e) => {
                  e.stopPropagation();
                  setBrandsOf(i.id);
                }}
                disabled={!manage}
              >
                {i.variants.length ? i.variants.map((v) => v.name).join(', ') : manage ? '+ Add brand' : '—'}
              </button>
            ),
          } satisfies Column<Ingredient>,
        ]
      : []),
    {
      key: 'status',
      label: 'Status',
      value: (i) => (i.isActive ? 1 : 0),
      render: (i) => (!i.isActive ? <Badge>Inactive</Badge> : i.sellable ? <Badge tone="blue">Also sold</Badge> : <Badge tone="green">Active</Badge>),
    },
    ...(manage
      ? [
          {
            key: 'actions',
            label: '',
            sortable: false,
            render: (i: Ingredient) => (
              <div className="sl-row-actions" onClick={(e) => e.stopPropagation()}>
                <IconButton label={`Edit ${i.name}`} icon={<Pencil size={15} />} onClick={() => setEditing(i)} />
                <IconButton label={i.isActive ? `Deactivate ${i.name}` : `Re-activate ${i.name}`} icon={<Power size={15} />} onClick={() => void toggleActive(i)} />
              </div>
            ),
          } satisfies Column<Ingredient>,
        ]
      : []),
  ];

  return (
    <Page>
      <PageHeader
        title={isPack ? 'Packaging' : 'Ingredients'}
        subtitle={
          isPack
            ? 'Containers, lids, napkins, carry bags …: bought in purchase bills, taken out of stock with the dishes that use them'
            : features.stock
              ? 'What your dishes are made of: bought in purchase bills (under brand names too), taken out of stock when a dish is sold'
              : 'What your dishes are made of'
        }
        back="/menu"
        actions={
          manage && (
            <Button variant="primary" icon={<Plus size={16} />} kbd="Ctrl+N" onClick={() => setAdding(true)}>
              {isPack ? 'Add packaging' : 'Add ingredient'}
            </Button>
          )
        }
      />
      <Toolbar className="mt-1">
        <SearchInput value={q} onChange={setQ} placeholder={isPack ? 'Search packaging…' : 'Search ingredients…'} />
        <Checkbox checked={showInactive} onChange={setShowInactive} label="Show inactive" />
        <span className="spacer" />
        {isPack && features.stock && can('reports.financial') && (
          <Link to="/reports/packaging" className="small">
            Packaging used →
          </Link>
        )}
        {features.stock && can('stock.manage') && (
          <Link to="/stock/adjustments/new?kind=count" className="small">
            Count the kitchen stock →
          </Link>
        )}
      </Toolbar>
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      <div className="card sl-list-card">
        <DataTable<Ingredient>
          columns={columns}
          rows={list.data ? rows : undefined}
          rowKey={(i) => i.id}
          loading={list.loading}
          onRowClick={manage ? (i) => setEditing(i) : undefined}
          rowClassName={(i) => (i.isActive ? '' : 'sl-inactive')}
          initialSort={{ key: 'name', dir: 'asc' }}
          empty={
            <EmptyState
              icon={isPack ? <Package size={32} /> : <Carrot size={32} />}
              title={dq ? 'Nothing matches your search' : isPack ? 'No packaging yet' : 'No ingredients yet'}
              message={
                dq
                  ? 'Try another name.'
                  : isPack
                    ? 'Add the containers, lids and carry bags you use, then add them to dishes (for every order or only parcel).'
                    : 'Add the raw materials of your kitchen (chicken, paneer, oil, cream …), then use them in the recipes of your dishes.'
              }
              action={
                manage && !dq ? (
                  <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>
                    {isPack ? 'Add your first packaging' : 'Add your first ingredient'}
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </div>
      {isPack && <OrderPackagingCard packaging={(list.data ?? []).filter((i) => i.kind === 'packaging')} manage={manage} />}
      <BrandsModal ingredient={(list.data ?? []).find((i) => i.id === brandsOf) ?? null} onClose={() => setBrandsOf(null)} onChanged={() => void list.reload()} />
      <IngredientModal
        open={adding}
        packaging={isPack}
        onClose={() => setAdding(false)}
        onSaved={(i) => {
          toast.success(`Added ${i.name}`);
          setAdding(false);
          void list.reload();
        }}
      />
      <ItemModal
        open={!!editing}
        item={editing}
        categories={[]}
        onClose={() => setEditing(null)}
        onSaved={(i) => {
          toast.success(`Saved ${i.name}`);
          setEditing(null);
          void list.reload();
        }}
      />
    </Page>
  );
}
