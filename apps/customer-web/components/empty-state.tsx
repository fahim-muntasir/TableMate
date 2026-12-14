export function EmptyState() {
  return (
    <section
      aria-labelledby="empty-menu-heading"
      className="rounded-xl border border-dashed border-line bg-parchment/60 px-5 py-10 text-center"
    >
      <h2
        id="empty-menu-heading"
        className="font-serif text-xl font-semibold text-ink"
      >
        No menu items right now
      </h2>
      <p className="mt-2 text-sm text-ink-soft">
        The restaurant has not published any dishes yet. Please check back soon.
      </p>
    </section>
  );
}
