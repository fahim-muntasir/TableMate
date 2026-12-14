export function PageError({
  message,
  retryable,
}: {
  readonly message: string;
  readonly retryable: boolean;
}) {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-[70dvh] max-w-xl flex-col items-start justify-center gap-4 px-4"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand">
        TableMate
      </p>
      <h1 className="font-serif text-2xl font-semibold text-ink">
        The menu is unavailable
      </h1>
      <p className="text-sm leading-relaxed text-ink-soft">{message}</p>
      {retryable ? (
        <a
          href="/"
          className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
        >
          Try again
        </a>
      ) : null}
      <p className="text-xs leading-relaxed text-ink-soft">
        If this keeps happening, please call the restaurant.
      </p>
    </main>
  );
}
