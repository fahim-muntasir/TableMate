'use client';

export default function ErrorPage({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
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
        Something went wrong
      </h1>
      <p className="text-sm leading-relaxed text-ink-soft">
        We could not load this page. Please try again.
      </p>
      <button
        type="button"
        onClick={reset}
        className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
      >
        Try again
      </button>
    </main>
  );
}
