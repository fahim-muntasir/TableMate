import type { RestaurantData } from '@tablemate/contracts';

function telHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, '');
  return digits.length > 0 ? `tel:${digits}` : null;
}

export function SiteHeader({
  restaurant,
}: {
  readonly restaurant: RestaurantData;
}) {
  const phoneHref =
    restaurant.phone === null ? null : telHref(restaurant.phone);

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-cream/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
        <a
          href="#main"
          className="truncate font-serif text-lg font-semibold text-ink"
        >
          {restaurant.name}
        </a>
        <div className="flex shrink-0 items-center gap-2">
          <a
            href="/cart"
            className="rounded-md border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
          >
            Cart
          </a>
          <a
            href="/chat"
            className="rounded-md bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-strong"
          >
            Chat
          </a>
          {phoneHref === null ? null : (
            <a
              href={phoneHref}
              aria-label={`Call ${restaurant.name}`}
              className="rounded-md border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
            >
              Call
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
