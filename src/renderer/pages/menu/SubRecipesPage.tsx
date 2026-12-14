/**
 * Sub-recipes (Menu → Sub-recipes): prepared items such as a chicken marination, a salad dressing or a gravy
 * base, with the recipe of one batch and how much it makes. Dishes use them like an ingredient; selling the
 * dish takes the sub-recipe's own ingredients out of stock.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ChefHat, Pencil, Plus } from 'lucide-react';
import { type ApiOutput } from '../../api';
import { useDebounced, useHotkeys, useMutation, useQuery } from '../../hooks';
import { useAuth, useCanSeeCosts, useFeatures } from '../../auth';
import { useToast } from '../../feedback';
import { Alert, Badge, Button, EmptyState, ErrorBox, IconButton, Page, PageHeader, Toolbar } from '../../components/ui';
import { Field, FormGrid, NumberInput, SearchInput, Select, TextInput } from '../../components/forms';
import { DataTable, type Column } from '../../components/table';
import { Modal } from '../../components/modal';
import { formatINR, formatQty } from '../../../shared/money';
import { IngredientModal } from './IngredientsPage';
import { RecipeLinesTable, linesFrom, recipeTotal, recipeUnits, useRecipeLines } from './RecipeEditor';
import './menu.css';

type SubRecipe = ApiOutput<'menu.subRecipes'>[number];

const SUB_UNITS = ['kg', 'g', 'ltr', 'ml', 'pcs', 'portion'];

function SubRecipeModal({ open, sub, onClose, onSaved }: { open: boolean; sub: SubRecipe | null; onClose: () => void; onSaved: (s: SubRecipe, created: boolean) => void }) {
  const m = useMutation('menu.saveSubRecipe');
  const ingredients = useQuery('menu.ingredients', open ? undefined : null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [yieldQty, setYieldQty] = useState<number | null>(1);
  const rec = useRecipeLines();
  const [newIngredient, setNewIngredient] = useState<{ open: boolean; name: string; lineKey: number | null }>({ open: false, name: '', lineKey: null });
  useEffect(() => {
    if (!open) return;
    m.reset();
    setName(sub?.item.name ?? '');
    setUnit(sub?.item.unit ?? 'kg');
    setYieldQty(sub?.yieldQty ?? 1);
    rec.setLines(linesFrom(sub?.recipe ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sub]);
  const total = recipeTotal(rec, ingredients.data);
  const problem = !name.trim()
    ? 'Enter the name of the sub-recipe'
    : !yieldQty || yieldQty <= 0
      ? 'Enter how much one batch makes'
      : !rec.filled.length
        ? 'Add at least one ingredient'
        : rec.problem;
  const save = async () => {
    if (problem || m.loading) return;
    try {
      onSaved(await m.run({ id: sub?.item.id ?? null, name: name.trim(), unit, yieldQty: yieldQty!, recipe: rec.payload() }), !sub);
    } catch {
      /* shown below */
    }
  };
  const units = SUB_UNITS.includes(unit) ? SUB_UNITS : [unit, ...SUB_UNITS];
  return (
    <Modal
      open={open}
      title={sub ? `Edit ${sub.item.name}` : 'Add a sub-recipe'}
      onClose={onClose}
      width={860}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={m.loading} disabled={!!problem} onClick={() => void save()} title={problem ?? undefined}>
            {sub ? 'Save sub-recipe' : 'Add sub-recipe'}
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
        <FormGrid cols={3}>
          <Field label="Name" required error={m.fields.name} className="span-3">
            <TextInput autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chicken marination, Salad dressing, Makhani gravy" />
          </Field>
          <Field label="One batch makes" required error={m.fields.yieldQty}>
            <NumberInput value={yieldQty} decimals={3} onChange={setYieldQty} aria-label="One batch makes" />
          </Field>
          <Field label="Unit" hint="Dishes use it in this unit (or g / ml)" error={m.fields.unit}>
            <Select<string> value={unit} onChange={setUnit} options={units.map((u) => ({ value: u, label: u }))} aria-label="Unit" />
          </Field>
        </FormGrid>
        <div className="mn-recipe">
          <div className="mn-recipe-head">
            <b>
              Recipe for one batch ({formatQty(yieldQty ?? 0)} {unit})
            </b>
            <span className="small muted">Ingredients, or other sub-recipes. A dish that uses part of the batch takes that part of each ingredient.</span>
          </div>
          <RecipeLinesTable rec={rec} ingredients={ingredients.data} excludeId={sub?.item.id} onNewIngredient={(n, key) => setNewIngredient({ open: true, name: n, lineKey: key })} />
          {total !== null && yieldQty ? (
            <p className="small mb-0 mn-recipe-total">
              Batch cost <b>{formatINR(total)}</b> · <b>{formatINR(Math.round(total / yieldQty))}</b> per {unit}
            </p>
          ) : null}
        </div>
        {m.error && !m.fields.name && <Alert tone="red">{m.error}</Alert>}
        <button type="submit" hidden />
      </form>
      <IngredientModal
        open={newIngredient.open}
        initialName={newIngredient.name}
        onClose={() => setNewIngredient({ open: false, name: '', lineKey: null })}
        onSaved={(ing) => {
          void ingredients.reload();
          if (newIngredient.lineKey !== null) rec.setLine(newIngredient.lineKey, { ingredient: ing, text: ing.name, unit: recipeUnits(ing.unit)[0] ?? ing.unit });
          setNewIngredient({ open: false, name: '', lineKey: null });
        }}
      />
    </Modal>
  );
}

export function SubRecipesPage() {
  const { can } = useAuth();
  const features = useFeatures();
  const showCost = useCanSeeCosts();
  const manage = can('items.manage');
  const toast = useToast();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 150);
  const list = useQuery('menu.subRecipes', undefined);
  const [modal, setModal] = useState<{ open: boolean; sub: SubRecipe | null }>({ open: false, sub: null });
  useHotkeys({ 'ctrl+n': () => manage && setModal({ open: true, sub: null }) });
  const rows = useMemo(() => {
    const t = dq.trim().toLowerCase();
    return (list.data ?? []).filter((s) => !t || s.item.name.toLowerCase().includes(t));
  }, [list.data, dq]);

  const columns: Array<Column<SubRecipe>> = [
    { key: 'name', label: 'Sub-recipe', value: (s) => s.item.name, render: (s) => <span className="sl-cell-main">{s.item.name}</span> },
    { key: 'yield', label: 'One batch makes', value: (s) => s.yieldQty, render: (s) => `${formatQty(s.yieldQty)} ${s.item.unit}` },
    {
      key: 'recipe',
      label: 'Recipe',
      sortable: false,
      render: (s) => <span className="small">{s.recipe.map((l) => `${l.ingredientName} ${formatQty(l.qty)} ${l.unit}`).join(', ')}</span>,
    },
    ...(showCost
      ? [
          {
            key: 'unitCost',
            label: 'Cost',
            align: 'right' as const,
            value: (s: SubRecipe) => s.unitCost ?? -1,
            render: (s: SubRecipe) => (s.unitCost === null ? <span className="faint">no cost yet</span> : <span className="money">{`${formatINR(s.unitCost)}/${s.item.unit}`}</span>),
          } satisfies Column<SubRecipe>,
        ]
      : []),
    {
      key: 'usedIn',
      label: 'Used in',
      value: (s) => s.usedIn.length,
      render: (s) => (s.usedIn.length ? <span className="small">{s.usedIn.join(', ')}</span> : <Badge>Not used yet</Badge>),
    },
    ...(manage
      ? [
          {
            key: 'actions',
            label: '',
            sortable: false,
            render: (s: SubRecipe) => (
              <div className="sl-row-actions" onClick={(e) => e.stopPropagation()}>
                <IconButton label={`Edit ${s.item.name}`} icon={<Pencil size={15} />} onClick={() => setModal({ open: true, sub: s })} />
              </div>
            ),
          } satisfies Column<SubRecipe>,
        ]
      : []),
  ];

  return (
    <Page>
      <PageHeader
        title="Sub-recipes"
        back="/menu"
        subtitle={
          features.stock
            ? 'Prepared items used inside dishes (marination, dressing, gravy …): selling a dish takes their ingredients out of stock'
            : 'Prepared items used inside dishes (marination, dressing, gravy …)'
        }
        actions={
          manage && (
            <Button variant="primary" icon={<Plus size={16} />} kbd="Ctrl+N" onClick={() => setModal({ open: true, sub: null })}>
              Add sub-recipe
            </Button>
          )
        }
      />
      <Toolbar className="mt-1">
        <SearchInput value={q} onChange={setQ} placeholder="Search sub-recipes…" />
        <span className="spacer" />
        <Link to="/menu" className="small">
          Use them in dishes →
        </Link>
      </Toolbar>
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      <div className="card sl-list-card">
        <DataTable<SubRecipe>
          columns={columns}
          rows={list.data ? rows : undefined}
          rowKey={(s) => s.item.id}
          loading={list.loading}
          onRowClick={manage ? (s) => setModal({ open: true, sub: s }) : undefined}
          initialSort={{ key: 'name', dir: 'asc' }}
          empty={
            <EmptyState
              icon={<ChefHat size={32} />}
              title={dq ? 'No sub-recipe matches your search' : 'No sub-recipes yet'}
              message={dq ? 'Try another name.' : 'Make a sub-recipe for anything you prepare in batches (chicken marination, salad dressing, gravy base), then use it in the recipes of your dishes.'}
              action={
                manage && !dq ? (
                  <Button variant="primary" icon={<Plus size={16} />} onClick={() => setModal({ open: true, sub: null })}>
                    Add your first sub-recipe
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </div>
      <SubRecipeModal
        open={modal.open}
        sub={modal.sub}
        onClose={() => setModal({ open: false, sub: null })}
        onSaved={(s, created) => {
          toast.success(`${created ? 'Added' : 'Saved'} ${s.item.name}`);
          setModal({ open: false, sub: null });
          void list.reload();
        }}
      />
    </Page>
  );
}
