export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[50vh] w-full items-center justify-center">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-gray-200 border-t-primary-600" />
      <span className="sr-only">Loading&hellip;</span>
    </div>
  );
}
