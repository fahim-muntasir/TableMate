const SKELETON_CARDS = [0, 1, 2, 3, 4, 5];

export default function Loading() {
  return (
    <main
      id="main"
      aria-busy="true"
      className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:pt-10"
    >
      <p className="sr-only">Loading the menu</p>

      <div className="h-3 w-24 rounded bg-sand" />
      <div className="mt-4 h-9 w-2/3 max-w-sm rounded bg-sand" />
      <div className="mt-3 h-4 w-full max-w-xl rounded bg-parchment" />
      <div className="mt-2 h-4 w-4/5 max-w-lg rounded bg-parchment" />

      <div className="mt-8 flex gap-2">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="h-8 w-20 rounded-full bg-parchment" />
        ))}
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SKELETON_CARDS.map((key) => (
          <div
            key={key}
            className="h-40 rounded-xl border border-line bg-white p-4"
          >
            <div className="h-5 w-3/4 rounded bg-parchment" />
            <div className="mt-3 h-3 w-full rounded bg-parchment" />
            <div className="mt-2 h-3 w-5/6 rounded bg-parchment" />
            <div className="mt-5 h-6 w-24 rounded-full bg-parchment" />
          </div>
        ))}
      </div>
    </main>
  );
}
