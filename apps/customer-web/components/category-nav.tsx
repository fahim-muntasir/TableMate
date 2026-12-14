import type { MenuGroup } from '../lib/menu/categories';

export function CategoryNav({
  groups,
}: {
  readonly groups: readonly MenuGroup[];
}) {
  if (groups.length === 0) {
    return null;
  }

  return (
    <nav
      aria-label="Menu categories"
      className="sticky top-14 z-10 -mx-4 border-b border-line bg-cream/95 px-4 backdrop-blur sm:mx-0 sm:rounded-lg sm:border"
    >
      <ul className="flex gap-1.5 overflow-x-auto py-2">
        {groups.map((group) => (
          <li key={group.id}>
            <a
              href={`#category-${group.id}`}
              aria-label={`Jump to ${group.label}`}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-white px-3 py-1.5 text-sm font-medium text-ink hover:border-brand hover:text-brand"
            >
              {group.label}
              <span aria-hidden="true" className="text-xs text-ink-soft">
                {group.items.length}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
