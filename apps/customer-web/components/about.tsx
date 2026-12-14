import type { RestaurantData } from '@tablemate/contracts';

export function About({
  restaurant,
}: {
  readonly restaurant: RestaurantData;
}) {
  if (restaurant.introduction === null && restaurant.generalInfo === null) {
    return null;
  }

  return (
    <section
      aria-labelledby="about-heading"
      className="mt-10 border-t border-line pt-8"
    >
      <h2 id="about-heading" className="font-serif text-2xl font-semibold text-ink">
        About {restaurant.name}
      </h2>
      {restaurant.introduction !== null ? (
        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-soft">
          {restaurant.introduction}
        </p>
      ) : null}
      {restaurant.generalInfo !== null ? (
        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-soft">
          {restaurant.generalInfo}
        </p>
      ) : null}
    </section>
  );
}
