/**
 * Recipe and packaging editors shared by dishes and sub-recipes: ingredient (or sub-recipe) lines with
 * quantity, unit, note and cost; packaging lines with quantity and when they are used.
 */
import { useMemo, useState } from 'react';
import { ChefHat, Plus, Trash2 } from 'lucide-react';
import { call, type ApiOutput } from '../../api';
import { useCanSeeCosts } from '../../auth';
import { Badge, IconButton } from '../../components/ui';
import { Combobox, NumberInput, Select, TextInput } from '../../components/forms';
import { formatINR, formatQty } from '../../../shared/money';
import { compatibleUnits, convertQty } from '../../../shared/units';

export type Ingredient = ApiOutput<'menu.ingredients'>[number];

export interface RecipeEditorLine {
  key: number;
  ingredient: Pick<Ingredient, 'id' | 'name' | 'unit'> & { kind?: Ingredient['kind'] } | null;
  text: string;
  qty: number | null;
  unit: string;
  note: string;
}

let nextKey = 1;
export const blankLine = (): RecipeEditorLine => ({ key: nextKey++, ingredient: null, text: '', qty: null, unit: '', note: '' });

/** Units a recipe may use for an ingredient: g for kg, ml for ltr ... (the smaller unit first). */
export function recipeUnits(stockUnit: string): string[] {
  const units = compatibleUnits(stockUnit);
  return units.length > 1 ? [...units].sort((a, b) => (convertQty(1, a, stockUnit) ?? 1) - (convertQty(1, b, stockUnit) ?? 1)) : units;
}

/** Lines of a saved recipe (dish or sub-recipe), plus an empty one to type into. */
export function linesFrom(recipe: Array<{ ingredientId: number; ingredientName: string; ingredientUnit: string; prep?: boolean; qty: number; unit: string; note: string | null }>): RecipeEditorLine[] {
  return [
    ...recipe.map((l) => ({
      key: nextKey++,
      ingredient: { id: l.ingredientId, name: l.ingredientName, unit: l.ingredientUnit, kind: l.prep ? ('prep' as const) : ('ingredient' as const) },
      text: l.ingredientName,
      qty: l.qty,
      unit: l.unit,
      note: l.note ?? '',
    })),
    blankLine(),
  ];
}

export function useRecipeLines(initial: RecipeEditorLine[] = [blankLine()]) {
  const [lines, setLines] = useState<RecipeEditorLine[]>(initial);
  const setLine = (key: number, patch: Partial<RecipeEditorLine>) =>
    setLines((ls) => {
      const next = ls.map((l) => (l.key === key ? { ...l, ...patch } : l));
      return next[next.length - 1].ingredient ? [...next, blankLine()] : next;
    });
  const filled = lines.filter((l) => l.ingredient);
  const ids = filled.map((l) => l.ingredient!.id);
  const problem = filled.some((l) => !l.qty || l.qty <= 0)
    ? 'Enter the quantity of every ingredient'
    : new Set(ids).size !== ids.length
      ? 'An ingredient is listed twice: enter its total quantity once'
      : null;
  const payload = () => filled.map((l) => ({ ingredientId: l.ingredient!.id, qty: l.qty!, unit: l.unit || l.ingredient!.unit, note: l.note.trim() || null }));
  return { lines, setLines, setLine, filled, problem, payload };
}

/** The recipe lines table: ingredients and sub-recipes (never `excludeId`, never packaging). */
export function RecipeLinesTable({
  rec,
  ingredients,
  excludeId,
  onNewIngredient,
}: {
  rec: ReturnType<typeof useRecipeLines>;
  ingredients: Ingredient[] | undefined;
  excludeId?: number | null;
  onNewIngredient: (name: string, lineKey: number) => void;
}) {
  const showCost = useCanSeeCosts();
  const costOf = useMemo(() => new Map((ingredients ?? []).map((i) => [i.id, i.avgCost])), [ingredients]);
  const lineCost = (l: RecipeEditorLine) => {
    if (!l.ingredient || !l.qty) return undefined;
    const per = costOf.get(l.ingredient.id);
    const inUnit = convertQty(l.qty, l.unit, l.ingredient.unit);
    return per === undefined || per === null || inUnit === null ? undefined : Math.round(per * inUnit);
  };
  const pick = (key: number, ing: Ingredient) => rec.setLine(key, { ingredient: ing, text: ing.name, unit: recipeUnits(ing.unit)[0] ?? ing.unit });
  return (
    <>
      <div className="mn-grid mn-grid-head">
        <span>Ingredient or sub-recipe</span>
        <span className="r">Quantity</span>
        <span>Unit</span>
        <span>Note</span>
        <span className="r">{showCost ? 'Cost' : ''}</span>
        <span />
      </div>
      <div className="mn-lines">
        {rec.lines.map((l, i) => {
          const cost = lineCost(l);
          return (
            <div className="mn-grid" key={l.key}>
              <Combobox<Ingredient>
                value={l.text}
                onInputChange={(text) => rec.setLine(l.key, { text, ingredient: null })}
                loadOptions={async (q) => {
                  const list = ingredients ?? (await call('menu.ingredients'));
                  const t = q.trim().toLowerCase();
                  return list.filter((x) => x.isActive && x.kind !== 'packaging' && x.id !== excludeId && x.name.toLowerCase().includes(t)).slice(0, 14);
                }}
                getKey={(x) => x.id}
                renderOption={(x) => (
                  <div className="combo-option">
                    <div>
                      {x.name} {x.kind === 'prep' && <Badge tone="purple">sub-recipe</Badge>}
                    </div>
                    <span className="small muted">{x.kind === 'prep' ? `made in ${x.unit}` : x.stock === null ? x.unit : `${formatQty(x.stock)} ${x.unit} in stock`}</span>
                  </div>
                )}
                onSelect={(x) => pick(l.key, x)}
                footer={(close) => (
                  <button
                    type="button"
                    className="combo-add"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      close();
                      onNewIngredient(l.text.trim(), l.key);
                    }}
                  >
                    <Plus size={14} /> New ingredient{l.text.trim() ? ` "${l.text.trim()}"` : ''}
                  </button>
                )}
                placeholder={i === 0 ? 'Choose an ingredient or sub-recipe…' : 'Add another…'}
                openOnFocus
                aria-label={`Ingredient ${i + 1}`}
              />
              <NumberInput value={l.qty} decimals={3} onChange={(v) => rec.setLine(l.key, { qty: v })} aria-label={`Ingredient ${i + 1} quantity`} disabled={!l.ingredient} />
              {l.ingredient ? (
                <Select<string> value={l.unit} onChange={(u) => rec.setLine(l.key, { unit: u })} options={recipeUnits(l.ingredient.unit).map((u) => ({ value: u, label: u }))} aria-label={`Ingredient ${i + 1} unit`} />
              ) : (
                <span />
              )}
              <TextInput value={l.note} maxLength={200} onChange={(e) => rec.setLine(l.key, { note: e.target.value })} disabled={!l.ingredient} placeholder={l.ingredient?.kind === 'prep' ? 'sub-recipe' : 'optional'} aria-label={`Ingredient ${i + 1} note`} />
              <span className="r small muted">{cost === undefined ? (l.ingredient?.kind === 'prep' ? <ChefHat size={14} aria-label="Sub-recipe" /> : '') : formatINR(cost)}</span>
              {l.ingredient ? <IconButton label="Remove ingredient" icon={<Trash2 size={15} />} className="danger" onClick={() => rec.setLines((ls) => ls.filter((x) => x.key !== l.key))} /> : <span />}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Recipe cost of the filled lines, when every line has a cost. */
export function recipeTotal(rec: ReturnType<typeof useRecipeLines>, ingredients: Ingredient[] | undefined): number | null {
  const costOf = new Map((ingredients ?? []).map((i) => [i.id, i.avgCost]));
  let total = 0;
  for (const l of rec.filled) {
    const per = costOf.get(l.ingredient!.id);
    const inUnit = l.qty ? convertQty(l.qty, l.unit, l.ingredient!.unit) : null;
    if (per === undefined || per === null || inUnit === null) return null;
    total += Math.round(per * inUnit);
  }
  return rec.filled.length ? total : null;
}

/* ------------------------------ Packaging ------------------------------ */

export type Applies = 'always' | 'parcel' | 'dine_in';
export const APPLIES_OPTIONS: Array<{ value: Applies; label: string }> = [
  { value: 'always', label: 'Every order' },
  { value: 'parcel', label: 'Parcel only' },
  { value: 'dine_in', label: 'Dine-in only' },
];

export interface PackagingEditorLine {
  key: number;
  itemId: number | null;
  qty: number | null;
  applies: Applies;
}

export const blankPack = (applies: Applies = 'always'): PackagingEditorLine => ({ key: nextKey++, itemId: null, qty: 1, applies });

export function usePackagingLines(initial: PackagingEditorLine[]) {
  const [lines, setLines] = useState<PackagingEditorLine[]>(initial);
  const setLine = (key: number, patch: Partial<PackagingEditorLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const filled = lines.filter((l) => l.itemId);
  const keys = filled.map((l) => `${l.itemId}:${l.applies}`);
  const problem = filled.some((l) => !l.qty || l.qty <= 0)
    ? 'Enter the quantity of every packaging line'
    : new Set(keys).size !== keys.length
      ? 'A packaging line is listed twice'
      : null;
  const payload = () => filled.map((l) => ({ itemId: l.itemId!, qty: l.qty!, applies: l.applies }));
  return { lines, setLines, setLine, filled, problem, payload };
}

/** Packaging lines: packaging item, quantity, and for which orders. */
export function PackagingLinesTable({ pack, packaging, perLabel }: { pack: ReturnType<typeof usePackagingLines>; packaging: Ingredient[]; perLabel: string }) {
  const showCost = useCanSeeCosts();
  const byId = new Map(packaging.map((p) => [p.id, p]));
  return (
    <div className="stack-sm">
      {pack.lines.map((l, i) => {
        const it = l.itemId ? byId.get(l.itemId) : undefined;
        const cost = it && it.avgCost !== null && l.qty ? Math.round(it.avgCost * l.qty) : null;
        return (
          <div className="mn-pack-grid" key={l.key}>
            <Select<string>
              value={l.itemId ? String(l.itemId) : ''}
              onChange={(v) => pack.setLine(l.key, { itemId: v ? Number(v) : null })}
              aria-label={`Packaging ${i + 1}`}
              options={[{ value: '', label: 'Choose packaging…' }, ...packaging.filter((p) => p.isActive || p.id === l.itemId).map((p) => ({ value: String(p.id), label: `${p.name} (${p.unit})` }))]}
            />
            <NumberInput value={l.qty} decimals={3} onChange={(v) => pack.setLine(l.key, { qty: v })} aria-label={`Packaging ${i + 1} quantity ${perLabel}`} />
            <Select<Applies> value={l.applies} onChange={(v) => pack.setLine(l.key, { applies: v })} options={APPLIES_OPTIONS} aria-label={`Packaging ${i + 1} used for`} />
            <span className="r small muted">{showCost && cost !== null ? formatINR(cost) : ''}</span>
            <IconButton label="Remove packaging" icon={<Trash2 size={15} />} className="danger" onClick={() => pack.setLines((ls) => ls.filter((x) => x.key !== l.key))} />
          </div>
        );
      })}
    </div>
  );
}
