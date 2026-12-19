'use client';

import type { FoodCardData } from '@tablemate/contracts';
import { useEffect, useRef } from 'react';
import { formatMoney } from '../../lib/format/money';
import {
  allergenSummary,
  FoodBadges,
  FoodImage,
  type FoodActionProps,
} from './food-card';

/**
 * Accessible detail dialog for a food card. It renders only contract-validated
 * text and site-relative image paths; nothing is interpreted as markup.
 */
export function FoodDetailDialog({
  item,
  onClose,
  onAddToCart,
  addingItemId,
}: {
  readonly item: FoodCardData;
  readonly onClose: () => void;
} & Pick<FoodActionProps, 'onAddToCart' | 'addingItemId'>) {
  const headingId = `food-dialog-${item.menuItemId}`;
  const closeRef = useRef<HTMLButtonElement>(null);
  const adding = addingItemId === item.menuItemId;

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <h2
            id={headingId}
            className="font-serif text-xl font-semibold text-ink"
          >
            {item.name}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="rounded-md border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink hover:border-brand hover:text-brand"
          >
            Close
          </button>
        </div>

        <div className="px-5 py-4">
          <div className="overflow-hidden rounded-xl border border-line">
            <FoodImage image={item.image} name={item.name} />
          </div>

          <p className="mt-3 text-base font-semibold text-ink">
            {formatMoney(item.priceCents)}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            {item.description}
          </p>

          <div className="mt-3">
            <FoodBadges
              available={item.available}
              isVegetarian={item.isVegetarian}
              isSpicy={item.isSpicy}
              dietaryTags={item.dietaryTags}
            />
          </div>

          <p className="mt-4 text-sm text-ink-soft">
            <span className="font-semibold text-ink">Allergens:</span>{' '}
            {allergenSummary(item.allergens)}
          </p>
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
            className="mt-4 w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            {adding
              ? 'Adding...'
              : item.available
                ? 'Add to cart'
                : 'Unavailable'}
          </button>
        </div>
      </div>
    </div>
  );
}
