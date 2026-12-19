'use client';

import type {
  Allergen,
  DietaryTag,
  FoodCardData,
  PresentationImage,
} from '@tablemate/contracts';
import { useEffect, useState } from 'react';
import { formatMoney } from '../../lib/format/money';
import { ALLERGEN_LABELS, DIETARY_TAG_LABELS } from '../../lib/menu/labels';

const BADGE_BASE =
  'inline-flex items-center rounded-full border px-2 py-0.5 text-[0.65rem] font-medium';

export interface FoodActionProps {
  readonly onViewDetails?: ((item: FoodCardData) => void) | undefined;
  readonly onAddToCart?: ((menuItemId: string) => void) | undefined;
  readonly addingItemId?: string | null | undefined;
}

export function FoodImage({
  image,
  name,
}: {
  readonly image?: PresentationImage | null | undefined;
  readonly name: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [image?.src]);

  if (image === null || image === undefined || failed) {
    return (
      <div
        role="img"
        aria-label={`${name} image unavailable`}
        className="flex h-24 w-full items-center justify-center bg-parchment text-2xl font-semibold text-ink-soft/60"
      >
        <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
      </div>
    );
  }

  return (
    <img
      src={image.src}
      alt={image.alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-24 w-full bg-parchment object-cover"
    />
  );
}

export function FoodBadges({
  available,
  isVegetarian,
  isSpicy,
  dietaryTags = [],
}: {
  readonly available: boolean;
  readonly isVegetarian: boolean;
  readonly isSpicy: boolean;
  readonly dietaryTags?: readonly DietaryTag[] | undefined;
}) {
  const extraTags = dietaryTags.filter((tag) => tag !== 'vegetarian');

  return (
    <ul className="flex flex-wrap gap-1">
      <li
        className={
          available
            ? `${BADGE_BASE} border-available/30 bg-available/10 text-available`
            : `${BADGE_BASE} border-unavailable/30 bg-unavailable/10 text-unavailable`
        }
      >
        {available ? 'Available' : 'Currently unavailable'}
      </li>
      {isVegetarian ? (
        <li className={`${BADGE_BASE} border-line bg-parchment text-ink-soft`}>
          Vegetarian
        </li>
      ) : null}
      {isSpicy ? (
        <li className={`${BADGE_BASE} border-line bg-parchment text-ink-soft`}>
          Spicy
        </li>
      ) : null}
      {extraTags.map((tag) => (
        <li
          key={tag}
          className={`${BADGE_BASE} border-line bg-parchment text-ink-soft`}
        >
          {DIETARY_TAG_LABELS[tag]}
        </li>
      ))}
    </ul>
  );
}

export function allergenSummary(allergens: readonly Allergen[]): string {
  return allergens.length > 0
    ? allergens.map((allergen) => ALLERGEN_LABELS[allergen]).join(', ')
    : 'None listed';
}

export function FoodCardTile({
  item,
  onViewDetails,
  onAddToCart,
  addingItemId,
}: {
  readonly item: FoodCardData;
} & FoodActionProps) {
  const headingId = `chat-food-${item.menuItemId}`;
  const adding = addingItemId === item.menuItemId;

  return (
    <article
      aria-labelledby={headingId}
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-white"
    >
      <FoodImage image={item.image} name={item.name} />
      <div className="flex flex-1 flex-col p-2.5">
        <div className="flex items-start justify-between gap-2">
          <h4
            id={headingId}
            className="min-w-0 break-words font-serif text-sm font-semibold leading-snug text-ink"
          >
            {item.name}
          </h4>
          <p className="shrink-0 text-right text-xs font-semibold text-ink">
            <span className="sr-only">Price </span>
            {formatMoney(item.priceCents)}
          </p>
        </div>
        <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-ink-soft">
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
        <div className="mt-auto flex flex-wrap gap-1.5 pt-2.5">
          {onViewDetails !== undefined ? (
            <button
              type="button"
              onClick={() => onViewDetails(item)}
              aria-label={`View details for ${item.name}`}
              className="rounded-md border border-line bg-white px-2 py-1 text-[0.7rem] font-semibold text-ink hover:border-brand hover:text-brand"
            >
              Details
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onAddToCart?.(item.menuItemId)}
            disabled={!item.available || adding || onAddToCart === undefined}
            aria-label={
              item.available
                ? `Add ${item.name} to cart`
                : `${item.name} is unavailable`
            }
            className="rounded-md bg-brand px-2 py-1 text-[0.7rem] font-semibold text-white hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            {adding
              ? 'Adding...'
              : item.available
                ? 'Add to cart'
                : 'Unavailable'}
          </button>
        </div>
      </div>
    </article>
  );
}

export function FoodGrid({
  items,
  onViewDetails,
  onAddToCart,
  addingItemId,
}: {
  readonly items: readonly FoodCardData[];
} & FoodActionProps) {
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.map((item) => (
        <li key={item.menuItemId} className="min-w-0">
          <FoodCardTile
            item={item}
            onViewDetails={onViewDetails}
            onAddToCart={onAddToCart}
            addingItemId={addingItemId}
          />
        </li>
      ))}
    </ul>
  );
}
