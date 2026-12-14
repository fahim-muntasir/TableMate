'use client';

export function ChatResetDialog({
  onConfirm,
  onCancel,
  busy,
}: {
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly busy: boolean;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-chat-heading"
      className="mb-3 rounded-xl border border-line bg-parchment px-4 py-3"
    >
      <h2
        id="reset-chat-heading"
        className="font-serif text-base font-semibold text-ink"
      >
        Start a new conversation?
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">
        This clears the current chat and cart, then starts fresh.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="rounded-md bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
        >
          Start new chat
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded-md border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
