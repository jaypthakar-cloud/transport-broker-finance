export default function FinanceLoading() {
  return (
    <div aria-busy="true" aria-live="polite" className="animate-pulse">
      <span className="sr-only">Loading…</span>
      <div className="h-8 w-56 rounded-lg bg-slate-200" />
      <div className="mt-5 grid grid-cols-2 gap-3">
        <div className="h-28 rounded-2xl bg-slate-200" />
        <div className="h-28 rounded-2xl bg-slate-200" />
        <div className="h-28 rounded-2xl bg-slate-200" />
        <div className="h-28 rounded-2xl bg-slate-200" />
      </div>
      <div className="mt-6 h-16 rounded-2xl bg-slate-200" />
      <div className="mt-3 h-16 rounded-2xl bg-slate-200" />
    </div>
  );
}
