"use client"
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { fetchSuggestions } from '@/app/api/catalog';
import { money } from '@/components/Admin/format';

type Suggestion = { productid: number; title: string; discount: string; imglink: string | null; imgalt: string | null };

/** The header search: suggests matching products while typing, and Enter still opens the full results page. */
export default function SearchBox() {
  const router = useRouter();
  const listId = useId();
  const [text, setText] = useState('');
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLFormElement>(null);
  const latest = useRef(0);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) { latest.current++; setItems([]); setActive(-1); return; }
    const mine = ++latest.current;
    const t = setTimeout(async () => {
      const r = await fetchSuggestions(q);
      if (mine === latest.current) { setItems(r.status === 200 ? r.data.suggestions : []); setActive(-1); }
    }, 250);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => {
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);

  const showing = open && items.length > 0;
  const results = () => { const q = text.trim(); if (q) { setOpen(false); router.push(`/search/${encodeURIComponent(q.split(/\s+/).join('-'))}`); } };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setOpen(false);
    else if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); setOpen(true); setActive(a => (a + 1) % items.length); }
    else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); setActive(a => (a <= 0 ? items.length - 1 : a - 1)); }
  };
  return (
    <form ref={box} role="search" onSubmit={e => { e.preventDefault(); if (showing && active >= 0) { setOpen(false); router.push(`/product/${items[active].productid}`); } else results(); }}
      className="relative border-[1.5px] rounded-[10px] h-[42px] w-[90%] sm:w-[600px] mb-5 sm:mb-0 flex justify-between items-center">
      <input name="searchEntry" aria-label="Search products" placeholder="Enter your product name..." type="text" autoComplete="off" value={text}
        role="combobox" aria-expanded={showing} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
        onChange={e => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
        className="outline-0 ml-5 text-[20px] w-[90%] placeholder:text-base placeholder:text-silver bg-transparent" />
      <button type="submit" aria-label="Search" className="text-[16px] mr-2"><i aria-hidden className="fa-solid fa-magnifying-glass"></i></button>
      {showing && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-xl border bg-white shadow-lg">
          {items.map((s, i) => (
            <li key={s.productid} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <Link href={`/product/${s.productid}`} onClick={() => setOpen(false)} className={`flex items-center gap-3 px-3 py-2 text-sm hover:bg-gray-100 ${i === active ? 'bg-gray-100' : ''}`}>
                {s.imglink ? <img src={s.imglink} alt="" className="h-10 w-10 rounded object-cover" /> : <span className="h-10 w-10 rounded bg-gray-100" />}
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                <span className="font-medium">{money(s.discount)}</span>
              </Link>
            </li>
          ))}
          <li role="presentation"><button type="button" onClick={results} className="w-full border-t px-3 py-2 text-left text-sm text-primary-700 hover:bg-gray-100">See all results for “{text.trim()}”</button></li>
        </ul>
      )}
    </form>
  );
}
