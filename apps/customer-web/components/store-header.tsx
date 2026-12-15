export function StoreHeader({
  title,
  showCart = true,
}: {
  readonly title: string;
  readonly showCart?: boolean;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-cream/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
        <a
          href="/"
          className="shrink-0 rounded-md border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
        >
          Menu
        </a>
        <h1 className="truncate font-serif text-lg font-semibold text-ink">
          {title}
        </h1>
        <div className="flex shrink-0 items-center gap-2">
          {showCart ? (
            <a
              href="/cart"
              className="rounded-md border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
            >
              Cart
            </a>
          ) : null}
          <a
            href="/chat"
            className="rounded-md bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-strong"
          >
            Chat
          </a>
        </div>
      </div>
    </header>
  );
}
