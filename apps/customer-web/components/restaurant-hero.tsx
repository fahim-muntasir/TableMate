import type { RestaurantData } from '@tablemate/contracts';
import { groupOpeningHours, isOpenAt } from '../lib/format/hours';

function formatAddress(restaurant: RestaurantData): string | null {
  const parts = [
    restaurant.addressLine1,
    restaurant.addressLine2,
    restaurant.city,
    restaurant.postalCode,
    restaurant.country,
  ].filter((part): part is string => part !== null && part.trim() !== '');

  return parts.length > 0 ? parts.join(', ') : null;
}

function telHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, '');
  return digits.length > 0 ? `tel:${digits}` : null;
}

function websiteHref(website: string | null): string | null {
  if (website === null) {
    return null;
  }

  try {
    const parsed = new URL(website);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

interface ContactLink {
  readonly label: string;
  readonly href: string;
  readonly external: boolean;
}

export function RestaurantHero({
  restaurant,
  now,
}: {
  readonly restaurant: RestaurantData;
  readonly now: Date;
}) {
  const address = formatAddress(restaurant);
  const hours = groupOpeningHours(restaurant.openingHours);
  const openState = isOpenAt(restaurant.openingHours, restaurant.timezone, now);
  const phoneHref =
    restaurant.phone === null ? null : telHref(restaurant.phone);
  const siteHref = websiteHref(restaurant.website);

  const contacts: ContactLink[] = [];
  if (phoneHref !== null) {
    contacts.push({ label: 'Call', href: phoneHref, external: false });
  }
  if (restaurant.email !== null) {
    contacts.push({
      label: 'Email',
      href: `mailto:${restaurant.email}`,
      external: false,
    });
  }
  if (siteHref !== null) {
    contacts.push({ label: 'Website', href: siteHref, external: true });
  }

  return (
    <section aria-labelledby="restaurant-name" className="pb-8 pt-6 sm:pt-10">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand">
        TableMate
      </p>
      <h1
        id="restaurant-name"
        className="mt-2 font-serif text-3xl font-semibold leading-tight text-ink sm:text-4xl"
      >
        {restaurant.name}
      </h1>
      {restaurant.description !== null ? (
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink-soft sm:text-lg">
          {restaurant.description}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-3">
        <a
          href="/chat"
          className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
        >
          Chat with the waiter
        </a>
        <a
          href="/cart"
          className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
        >
          View cart
        </a>
      </div>

      <dl className="mt-5 grid gap-4 border-t border-line pt-5 text-sm sm:grid-cols-2">
        {address !== null ? (
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Address
            </dt>
            <dd className="mt-1 text-ink">{address}</dd>
          </div>
        ) : null}

        {openState !== null ? (
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Hours
            </dt>
            <dd className="mt-1">
              <p
                className={
                  openState
                    ? 'font-semibold text-available'
                    : 'font-semibold text-unavailable'
                }
              >
                {openState ? 'Open now' : 'Closed now'}
              </p>
              {hours.length > 0 ? (
                <details className="mt-1">
                  <summary className="cursor-pointer text-sm font-medium text-ink-soft hover:text-brand">
                    See all hours
                  </summary>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                    {hours.map((day) => (
                      <div key={day.day} className="contents">
                        <dt className="text-ink-soft">{day.label}</dt>
                        <dd className="text-ink">
                          {day.intervals.length > 0
                            ? day.intervals.join(', ')
                            : 'Closed'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ) : null}
            </dd>
          </div>
        ) : null}

        {contacts.length > 0 ? (
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Contact
            </dt>
            <dd className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {contacts.map((contact) => (
                <a
                  key={contact.label}
                  href={contact.href}
                  {...(contact.external
                    ? { target: '_blank', rel: 'noreferrer' }
                    : {})}
                  className="font-medium text-brand underline decoration-brand/30 underline-offset-2 hover:decoration-brand"
                >
                  {contact.label}
                </a>
              ))}
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
