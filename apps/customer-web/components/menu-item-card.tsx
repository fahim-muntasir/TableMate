import type { MenuItemDto } from '@tablemate/contracts';
import { formatMoney } from '../lib/format/money';
import { ALLERGEN_LABELS, DIETARY_TAG_LABELS } from '../lib/menu/labels';

const BADGE_BASE =
  'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium';

export function MenuItemCard({ item }: { readonly item: MenuItemDto }) {
  const headingId = `item-${item.id}`;
  const dietaryTags = item.dietaryTags.filter((tag) => tag !== 'vegetarian');
  const allergenLabel =
    item.allergens.length > 0
      ? item.allergens.map((allergen) => ALLERGEN_LABELS[allergen]).join(', ')
      : 'None listed';

  return (
    <article
      aria-labelledby={headingId}
      className="flex h-full flex-col rounded-xl border border-line bg-white p-4 shadow-sm"
    >
      <div className="flex items-start justify-between gap-4">
        <h3
          id={headingId}
          className="font-serif text-lg font-semibold leading-snug text-ink"
        >
          {item.name}
        </h3>
        <p className="shrink-0 text-right text-sm font-semibold text-ink">
          <span className="sr-only">Price </span>
          {formatMoney(item.priceCents)}
        </p>
      </div>

      <p className="mt-1 text-sm leading-relaxed text-ink-soft">
        {item.description}
      </p>

      <ul className="mt-3 flex flex-wrap gap-1.5">
        <li
          className={
            item.isAvailable
              ? `${BADGE_BASE} border-available/30 bg-available/10 text-available`
              : `${BADGE_BASE} border-unavailable/30 bg-unavailable/10 text-unavailable`
          }
        >
          {item.isAvailable ? 'Available' : 'Currently unavailable'}
        </li>
        {item.isVegetarian ? (
          <li className={`${BADGE_BASE} border-line bg-parchment text-ink-soft`}>
            Vegetarian
          </li>
        ) : null}
        {item.isSpicy ? (
          <li className={`${BADGE_BASE} border-line bg-parchment text-ink-soft`}>
            Spicy
          </li>
        ) : null}
        {dietaryTags.map((tag) => (
          <li
            key={tag}
            className={`${BADGE_BASE} border-line bg-parchment text-ink-soft`}
          >
            {DIETARY_TAG_LABELS[tag]}
          </li>
        ))}
      </ul>

      <details className="mt-auto pt-3">
        <summary className="cursor-pointer text-xs font-semibold text-ink-soft hover:text-brand">
          Ingredients and allergens
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink">Ingredients:</span>{' '}
          {item.ingredients.join(', ')}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink">Allergens:</span>{' '}
          {allergenLabel}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft">
          Allergen information is illustrative, not a safety guarantee. Please
          ask staff before ordering if you have a severe allergy.
        </p>
      </details>
    </article>
  );
}
