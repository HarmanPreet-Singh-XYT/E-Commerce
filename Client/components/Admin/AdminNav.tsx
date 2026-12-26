"use client"
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { STORE_NAME } from '@/Helpers/store';
import { adminAttention, adminFind } from '@/app/api/admin';

type Item = readonly [href: string, label: string];
export type NavGroup = { title: string; items: readonly Item[] };

/** Longest matching link wins, so /admin/products/new highlights "Add product" and not "Products & stock". */
const activeHref = (path: string, groups: NavGroup[]) => {
  let best = '';
  for (const g of groups) for (const [href] of g.items) {
    const hit = href === '/admin' ? path === '/admin' : path === href || path.startsWith(href + '/');
    if (hit && href.length > best.length) best = href;
  }
  return best;
};

/** Grouped, collapsible admin navigation. Sticky on wide screens with its own scroll, a scrolling strip on narrow ones. */
export function AdminNav({ groups, title }: { groups: NavGroup[]; title: string }) {
  const path = usePathname() ?? '';
  const active = useMemo(() => activeHref(path, groups), [path, groups]);
  const activeGroup = groups.find(g => g.items.some(([h]) => h === active))?.title;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const label = groups.flatMap(g => [...g.items]).find(([h]) => h === active)?.[1];

  // Every page gets its own browser title (the pages are client components, so they cannot export metadata).
  // Next also writes the layout's own title when it finishes a navigation, which can land after this runs, so keep it ours.
  useEffect(() => {
    const want = `${label ?? 'Admin'} | Admin | ${STORE_NAME}`;
    const apply = () => { if (document.title !== want) document.title = want; };
    apply();
    const el = document.querySelector('title');
    if (!el) return;
    const mo = new MutationObserver(apply);
    mo.observe(el, { childList: true, characterData: true, subtree: true });
    return () => mo.disconnect();
  }, [label]);

  const isOpen = (t: string) => open[t] ?? t === activeGroup;
  return (
    <nav aria-label="Admin" className="border-b border-gray-200 bg-white md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:overflow-y-auto md:border-b-0 md:border-r">
      <div className="px-4 py-4 text-lg font-semibold text-gray-900">{title}</div>
      <div className="px-2 pb-4">
        {groups.map(g => (
          <div key={g.title} className="mb-1">
            {groups.length > 1 && g.items.length > 1 ? (
              <button type="button" onClick={() => setOpen(o => ({ ...o, [g.title]: !isOpen(g.title) }))} aria-expanded={isOpen(g.title)}
                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:bg-gray-50">
                {g.title}<span aria-hidden className={`transition-transform ${isOpen(g.title) ? 'rotate-90' : ''}`}>&rsaquo;</span>
              </button>
            ) : null}
            {(isOpen(g.title) || g.items.length === 1) && (
              <ul className="space-y-0.5">
                {g.items.map(([href, text]) => (
                  <li key={href}>
                    <Link href={href} aria-current={href === active ? 'page' : undefined}
                      className={`block whitespace-nowrap rounded-md px-3 py-2 text-sm ${href === active ? 'bg-primary-50 font-semibold text-primary-800' : 'text-gray-700 hover:bg-gray-100'}`}>{text}</Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </nav>
  );
}

/** ⌘K / Ctrl+K: type a few letters of a page name, arrow keys to pick, Enter to go. */
function PageSwitcher({ groups }: { groups: NavGroup[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const all = useMemo(() => groups.flatMap(g => g.items.map(([href, label]) => ({ href, label, group: g.title }))), [groups]);
  const pages = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? all.filter(i => i.label.toLowerCase().includes(t) || i.group.toLowerCase().includes(t)) : all).slice(0, 8);
  }, [all, q]);
  // Orders, customers and products come from the server once there are a couple of letters. A role that may not search just gets pages.
  const [found, setFound] = useState<{ href: string; label: string; group: string }[]>([]);
  useEffect(() => {
    const t = q.trim();
    if (!open || (t.length < 2 && !/^\d$/.test(t))) { setFound([]); return; }
    let live = true;
    const timer = setTimeout(() => {
      adminFind(t).then(r => {
        if (!live || r.status !== 200) { if (live) setFound([]); return; }
        setFound([
          ...r.data.orders.map((o: any) => ({ href: `/admin/orders/${o.orderid}`, label: `Order #${o.orderid} · ${o.username} · ${o.orderstatus}`, group: 'Order' })),
          ...r.data.customers.map((c: any) => ({ href: `/admin/customers/${c.userid}`, label: `${c.username} · ${c.email}`, group: 'Customer' })),
          ...r.data.products.map((p: any) => ({ href: `/admin/products/${p.productid}`, label: p.title, group: 'Product' })),
        ]);
      });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [q, open]);
  const hits = useMemo(() => [...pages, ...found], [pages, found]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o); }
      else if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => { if (open) { setQ(''); setPick(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  const go = (href: string) => { setOpen(false); router.push(href); };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Search the admin" aria-keyshortcuts="Control+K Meta+K"
        className="flex items-center gap-2 rounded-md border border-gray-300 px-3 py-1 text-gray-500 hover:bg-gray-50">
        Search <kbd className="rounded bg-gray-100 px-1.5 text-xs text-gray-600">&#8984;K</kbd>
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="Go to page" className="fixed inset-0 z-[1000] flex items-start justify-center bg-black/40 pt-[15vh]" onClick={() => setOpen(false)}>
          <div className="w-[92%] max-w-lg overflow-hidden rounded-xl bg-white shadow-xl" onClick={e => e.stopPropagation()}>
            <input ref={input} value={q} onChange={e => { setQ(e.target.value); setPick(0); }} placeholder="Go to a page, or find an order, customer or product" aria-label="Page name"
              onKeyDown={e => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setPick(p => Math.min(hits.length - 1, p + 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setPick(p => Math.max(0, p - 1)); }
                else if (e.key === 'Enter' && hits[pick]) go(hits[pick].href);
              }}
              className="w-full border-b border-gray-200 px-4 py-3 text-sm outline-hidden" />
            <ul role="listbox" aria-label="Pages" className="max-h-72 overflow-y-auto py-1">
              {hits.length === 0 && <li className="px-4 py-3 text-sm text-gray-500">No page matches &ldquo;{q}&rdquo;.</li>}
              {hits.map((h, i) => (
                <li key={h.href} role="option" aria-selected={i === pick}>
                  <button type="button" onMouseEnter={() => setPick(i)} onClick={() => go(h.href)}
                    className={`flex w-full items-center justify-between px-4 py-2 text-left text-sm ${i === pick ? 'bg-primary-50 text-primary-800' : 'text-gray-800'}`}>
                    {h.label}<span className="text-xs text-gray-500">{h.group}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}


/** The header bell: how many things are waiting for a person, and where to go for each. */
function AttentionBell() {
  const [data, setData] = useState<{ total: number; items: { key: string; label: string; count: number; href: string }[] } | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const path = usePathname();
  // Refreshed on every page change, so it never lags far behind what the owner just did.
  useEffect(() => { let live = true; adminAttention().then(r => { if (live && r.status === 200) setData(r.data); }); return () => { live = false; }; }, [path]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!data) return null; // not available to this role, or not loaded yet
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="true" aria-expanded={open}
        aria-label={data.total > 0 ? `Notifications: ${data.total} waiting` : 'Notifications: nothing waiting'}
        className="relative rounded-md border border-gray-300 p-1.5 text-gray-600 hover:bg-gray-50">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {data.total > 0 && <span className="absolute -right-1.5 -top-1.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold leading-4 text-white">{data.total > 99 ? '99+' : data.total}</span>}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-72 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {data.items.length === 0 ? <p className="px-4 py-3 text-sm text-gray-500">Nothing is waiting for you.</p> : data.items.map(i => (
            <Link key={i.key} role="menuitem" href={i.href} onClick={() => setOpen(false)} className="flex items-center justify-between px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
              {i.label}<span className="rounded-full bg-gray-100 px-2 text-xs font-medium text-gray-700">{i.count}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Slim bar above every admin page: where you are, and a way back to the store. */
export function AdminTopBar({ groups }: { groups: NavGroup[] }) {
  const path = usePathname() ?? '';
  const active = activeHref(path, groups);
  const group = groups.find(g => g.items.some(([h]) => h === active));
  const label = group?.items.find(([h]) => h === active)?.[1];
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-white px-4 py-2 text-sm md:px-8">
      <p className="text-gray-500" aria-label="You are here">
        {group && group.title !== 'Overview' && <>{group.title} <span aria-hidden>&rsaquo;</span> </>}
        <span className="font-medium text-gray-900">{label ?? 'Admin'}</span>
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <PageSwitcher groups={groups} />
        <AttentionBell />
        <Link href="/orders" className="text-gray-600 hover:underline">My orders</Link>
        <Link href="/" className="font-medium text-primary-700 hover:underline">View store &rarr;</Link>
      </div>
    </div>
  );
}
