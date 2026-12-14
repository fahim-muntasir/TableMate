import Link from 'next/link';

export default function NotFound() {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-[70dvh] max-w-xl flex-col items-start justify-center gap-4 px-4"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand">
        TableMate
      </p>
      <h1 className="font-serif text-2xl font-semibold text-ink">
        Page not found
      </h1>
      <p className="text-sm leading-relaxed text-ink-soft">
        The page you are looking for does not exist.
      </p>
      <Link
        href="/"
        className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
      >
        Back to the menu
      </Link>
    </main>
  );
}
