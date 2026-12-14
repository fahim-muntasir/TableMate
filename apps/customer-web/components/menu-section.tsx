import { MenuItemCard } from './menu-item-card';
import type { MenuGroup } from '../lib/menu/categories';

export function MenuSection({ group }: { readonly group: MenuGroup }) {
  const headingId = `category-${group.id}-heading`;
  const itemLabel = group.items.length === 1 ? 'item' : 'items';

  return (
    <section
      id={`category-${group.id}`}
      aria-labelledby={headingId}
      className="scroll-mt-28 border-t border-line pb-4 pt-8"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2
          id={headingId}
          className="font-serif text-2xl font-semibold text-ink"
        >
          {group.label}
        </h2>
        <span className="text-sm text-ink-soft">
          {group.items.length} {itemLabel}
        </span>
      </div>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {group.items.map((item) => (
          <li key={item.id}>
            <MenuItemCard item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}
