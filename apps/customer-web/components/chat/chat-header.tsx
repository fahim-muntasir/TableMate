export function ChatHeader({
  onNewChat,
  newChatDisabled,
}: {
  readonly onNewChat: () => void;
  readonly newChatDisabled: boolean;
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
          TableMate waiter
        </h1>
        <button
          type="button"
          onClick={onNewChat}
          disabled={newChatDisabled}
          className="shrink-0 rounded-md border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
        >
          New chat
        </button>
      </div>
    </header>
  );
}
