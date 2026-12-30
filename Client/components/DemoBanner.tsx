/** Shown on every page while signed in to the shared demo account. Clicks pass through, so it never hides a control. */
export default function DemoBanner() {
  return (
    <p role="status" className="pointer-events-none fixed inset-x-0 bottom-3 z-60 mx-auto w-fit max-w-[90%] rounded-full bg-primary-600 px-4 py-2 text-center text-xs font-medium text-white shadow-lg">
      Demo mode: look around freely, changes are not saved
    </p>
  );
}
