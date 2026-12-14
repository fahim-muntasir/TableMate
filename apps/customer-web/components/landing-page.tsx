import type { MenuListData, RestaurantData } from '@tablemate/contracts';
import { groupMenuItems } from '../lib/menu/categories';
import { About } from './about';
import { CategoryNav } from './category-nav';
import { EmptyState } from './empty-state';
import { MenuSection } from './menu-section';
import { RestaurantHero } from './restaurant-hero';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';

export function LandingPage({
  restaurant,
  menu,
  now,
}: {
  readonly restaurant: RestaurantData;
  readonly menu: MenuListData;
  readonly now: Date;
}) {
  const groups = groupMenuItems(menu.items);

  return (
    <>
      <SiteHeader restaurant={restaurant} />
      <main id="main" className="mx-auto max-w-5xl px-4 pb-4">
        <RestaurantHero restaurant={restaurant} now={now} />
        <CategoryNav groups={groups} />

        {menu.truncated ? (
          <p
            role="status"
            className="mt-4 rounded-md bg-parchment px-3 py-2 text-xs text-ink-soft"
          >
            Showing the first {menu.items.length} of {menu.count} menu items.
          </p>
        ) : null}

        {groups.length === 0 ? (
          <div className="mt-6">
            <EmptyState />
          </div>
        ) : (
          <div className="mt-6">
            {groups.map((group) => (
              <MenuSection key={group.id} group={group} />
            ))}
          </div>
        )}

        <About restaurant={restaurant} />
      </main>
      <SiteFooter />
    </>
  );
}
