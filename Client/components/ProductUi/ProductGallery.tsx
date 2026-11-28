"use client"
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, MagnifyingGlassPlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { imgProps } from '@/Helpers/images';

export type GalleryImage = { imglink: string; imgalt: string };

/**
 * Product pictures: a large image that zooms under the pointer, a thumbnail strip, and a full-screen viewer
 * (button or click) with previous/next, arrow keys and Esc. `selected` is the picture currently shown.
 */
export default function ProductGallery({ images, selected, onSelect }: { images: GalleryImage[]; selected: GalleryImage; onSelect: (i: GalleryImage) => void }) {
  // The chosen picture first, then the rest, without repeating it.
  const all = images.some(i => i.imglink === selected.imglink) ? images : [selected, ...images];
  const index = Math.max(0, all.findIndex(i => i.imglink === selected.imglink));
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const go = useCallback((d: number) => { if (all.length > 1) onSelect(all[(index + d + all.length) % all.length]); }, [all, index, onSelect]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = prev; };
  }, [open, go]);

  const track = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
  };

  return (
    <div className='flex w-[90%] flex-col items-center gap-4 px-2 md:w-[60%] lg:w-[600px]'>
      <div
        className='relative w-full overflow-hidden rounded-xl border bg-white lg:h-[600px] lg:w-[600px]'
        onMouseMove={track} onMouseLeave={() => setZoom(null)}
      >
        <button type='button' onClick={() => setOpen(true)} aria-label='Open picture full screen' className='block h-full w-full cursor-zoom-in'>
          <img
            className='h-full w-full object-contain transition-transform duration-150 ease-out'
            style={zoom ? { transform: 'scale(2)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
            {...imgProps(selected.imglink, '(min-width:1024px) 600px, 90vw', { eager: true })} alt={selected.imgalt}
          />
        </button>
        <span className='pointer-events-none absolute right-3 top-3 rounded-full bg-white/90 p-1.5 text-gray-700 shadow-sm' aria-hidden><MagnifyingGlassPlusIcon width={20} /></span>
        {all.length > 1 && <>
          <button type='button' onClick={() => go(-1)} aria-label='Previous picture' className='absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-1.5 shadow-sm hover:bg-white'><ChevronLeftIcon width={20} /></button>
          <button type='button' onClick={() => go(1)} aria-label='Next picture' className='absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-1.5 shadow-sm hover:bg-white'><ChevronRightIcon width={20} /></button>
        </>}
      </div>

      {all.length > 1 && (
        <div className='flex flex-wrap justify-center gap-3' role='group' aria-label='Product pictures'>
          {all.map((img, i) => (
            <button type='button' key={img.imglink + i} aria-label={`Show picture ${i + 1}`} aria-current={i === index} onClick={() => onSelect(img)} className='rounded-md bg-transparent p-0'>
              <img {...imgProps(img.imglink, '75px')} alt='' height={75} width={75} className={`h-[75px] w-[75px] rounded-md border object-contain bg-white ${i === index ? 'ring-2 ring-primary-600' : 'hover:shadow-sm'}`} />
            </button>
          ))}
        </div>
      )}

      {open && (
        <div role='dialog' aria-modal='true' aria-label='Product pictures' className='fixed inset-0 z-[1000] flex items-center justify-center bg-black/90' onClick={() => setOpen(false)}>
          <button ref={closeRef} type='button' onClick={() => setOpen(false)} aria-label='Close' className='absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20'><XMarkIcon width={28} /></button>
          {all.length > 1 && <button type='button' onClick={e => { e.stopPropagation(); go(-1); }} aria-label='Previous picture' className='absolute left-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20'><ChevronLeftIcon width={28} /></button>}
          <img src={selected.imglink} alt={selected.imgalt} onClick={e => e.stopPropagation()} className='max-h-[90vh] max-w-[90vw] object-contain' />
          {all.length > 1 && <button type='button' onClick={e => { e.stopPropagation(); go(1); }} aria-label='Next picture' className='absolute right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20'><ChevronRightIcon width={28} /></button>}
          <p className='absolute bottom-4 text-sm text-white/80' aria-live='polite'>{index + 1} / {all.length}</p>
        </div>
      )}
    </div>
  );
}
