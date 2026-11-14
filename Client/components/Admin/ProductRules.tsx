"use client"
import { useEffect, useState } from 'react';
import { fetchBrands } from '@/app/api/catalog';
import { inputCls } from './ui';

export type Rules = { brandID: string; returnWindow: string; finalSale: boolean; taxClass: string };
export const NO_RULES: Rules = { brandID: '', returnWindow: '', finalSale: false, taxClass: 'standard' };
export const rulesOf = (p: any): Rules => ({ brandID: p.brandid ? String(p.brandid) : '', returnWindow: p.return_window_days === null || p.return_window_days === undefined ? '' : String(p.return_window_days), finalSale: !!p.final_sale, taxClass: p.tax_class ?? 'standard' });
/** What the product APIs take. `taxClass` is left out for sellers, who cannot set it. */
export const rulesBody = (r: Rules, withTax: boolean) => ({
  brandID: r.brandID ? Number(r.brandID) : null,
  returnWindowDays: r.returnWindow.trim() === '' ? null : Number(r.returnWindow),
  finalSale: r.finalSale,
  ...(withTax ? { taxClass: r.taxClass } : {}),
});

/** Brand, return rules and (for admins) tax class: the same fields on the admin and seller product screens. */
export default function ProductRules({ value, onChange, showTax }: { value: Rules; onChange: (r: Rules) => void; showTax: boolean }) {
  const [brands, setBrands] = useState<{ brandid: number; name: string }[]>([]);
  useEffect(() => { fetchBrands().then(r => r.status === 200 && setBrands(r.data.brands)); }, []);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm text-gray-700">Brand
        <select className={`${inputCls} mt-1 w-full`} value={value.brandID} onChange={e => onChange({ ...value, brandID: e.target.value })}>
          <option value="">(none)</option>
          {brands.map(b => <option key={b.brandid} value={b.brandid}>{b.name}</option>)}
        </select></label>
      <label className="text-sm text-gray-700">Return window (days)
        <input type="number" min={0} max={365} step={1} disabled={value.finalSale} className={`${inputCls} mt-1 w-full`} value={value.finalSale ? '' : value.returnWindow} placeholder="Store default" onChange={e => onChange({ ...value, returnWindow: e.target.value })} />
        <span className="text-xs text-gray-500">Blank uses the store’s window. 0 means no returns.</span></label>
      <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={value.finalSale} onChange={e => onChange({ ...value, finalSale: e.target.checked })} /> Final sale (cannot be returned)</label>
      {showTax && (
        <label className="text-sm text-gray-700">Tax class
          <select className={`${inputCls} mt-1 w-full`} value={value.taxClass} onChange={e => onChange({ ...value, taxClass: e.target.value })}>
            <option value="standard">Standard rate</option><option value="reduced">Reduced rate</option><option value="zero">Zero-rated (no tax)</option><option value="exempt">Exempt (outside the tax system)</option>
          </select></label>
      )}
    </div>
  );
}
