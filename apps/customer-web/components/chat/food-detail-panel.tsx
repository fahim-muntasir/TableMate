'use client';

import type { FoodDetailData } from '@tablemate/contracts';
import { formatMoney } from '../../lib/format/money';
import { PREFERENCE_TAG_LABELS } from '../../lib/menu/labels';
import {
  allergenSummary,
  FoodBadges,
  FoodImage,
  type FoodActionProps,
} from './food-card';

/** Inline detailed dish panel authored from an authoritative menu item result. */
export function FoodDetailPanel({
  item,
  onAddToCart,
  addingItemId,
}: {
  readonly item: FoodDetailData;
} & Pick<FoodActionProps, 'onAddToCart' | 'addingItemId'>) {
  const headingId = `chat-detail-${item.menuItemId}`;
  const adding = addingItemId === item.menuItemId;

  return (
    <section
      aria-labelledby={headingId}
      className="overflow-hidden rounded-xl border border-line bg-white"
    >
      <div className="sm:flex">
        <div className="sm:w-44 sm:shrink-0">
          <FoodImage image={item.image} name={item.name} />
        </div>
        <div className="min-w-0 flex-1 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h4
              id={headingId}
              className="font-serif text-base font-semibold leading-snug text-ink"
            >
              {item.name}
            </h4>
            <p className="text-sm font-semibold text-ink">
              {formatMoney(item.priceCents)}
            </p>
          </div>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            {item.description}
          </p>
          <div className="mt-2">
            <FoodBadges
              available={item.available}
              isVegetarian={item.isVegetarian}
              isSpicy={item.isSpicy}
              dietaryTags={item.dietaryTags}
            />
          </div>

          <p className="mt-3 text-xs leading-relaxed text-ink-soft">
            <span className="font-semibold text-ink">Ingredients:</span>{' '}
            {item.ingredients.join(', ')}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
            <span className="font-semibold text-ink">Allergens:</span>{' '}
            {allergenSummary(item.allergens)}
          </p>
          {item.preferenceTags.length > 0 ? (
            <p className="mt-1 text-xs leading-relaxed text-ink-soft">
              <span className="font-semibold text-ink">Notes:</span>{' '}
              {item.preferenceTags
                .map((tag) => PREFERENCE_TAG_LABELS[tag])
                .join(', ')}
            </p>
          ) : null}
          <p className="mt-2 text-xs leading-relaxed text-ink-soft">
            Allergen information is illustrative, not a safety guarantee. Please
            ask staff before ordering if you have a severe allergy.
          </p>

          <button
            type="button"
            onClick={() => onAddToCart?.(item.menuItemId)}
            disabled={!item.available || adding || onAddToCart === undefined}
            aria-label={
              item.available
                ? `Add ${item.name} to cart`
                : `${item.name} is unavailable`
            }
            className="mt-3 rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            {adding
              ? 'Adding...'
              : item.available
                ? 'Add to cart'
                : 'Unavailable'}
          </button>
        </div>
      </div>
    </section>
  );
}
