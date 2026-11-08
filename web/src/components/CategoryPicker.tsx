import { useEffect, useState } from 'react';
import { CATEGORIES, categoriesOf, isOwnCategory, joinCategories, MAX_CATEGORIES } from '../lib/directory';

/**
 * What the store sells: up to two categories, or, with Other, the seller's own words
 * (Other cannot be mixed with the list). The value is the store's one category field.
 */
export default function CategoryPicker({ value, onChange, disabled = false }: { value: string | null; onChange: (v: string | null) => void; disabled?: boolean }) {
  const parts = categoriesOf(value);
  const own = parts.find(isOwnCategory) ?? '';
  const [other, setOther] = useState(own !== '' || parts.includes('Other'));
  // A saved value that arrives after the page opens (Market & Pro): show the seller's own words as Other.
  useEffect(() => { if (own) setOther(true); }, [own]);
  const picked = other ? [] : parts;
  const full = picked.length >= MAX_CATEGORIES;

  function toggle(c: string) {
    if (c === 'Other') { setOther(true); onChange(null); return; }
    setOther(false);
    onChange(joinCategories(picked.includes(c) ? picked.filter((x) => x !== c) : [...picked, c]));
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="What you sell">
        {CATEGORIES.map((c) => {
          const on = c === 'Other' ? other : picked.includes(c);
          const off = disabled || (!on && c !== 'Other' && full);
          return (
            <button key={c} type="button" aria-pressed={on} disabled={off} onClick={() => (on && c === 'Other' ? (setOther(false), onChange(null)) : toggle(c))}
              className={`px-3 py-2 border-2 border-ink text-sm ${on ? 'bg-ink text-concrete' : off ? 'opacity-40 cursor-not-allowed' : 'hover:bg-paper'}`}>{c}</button>
          );
        })}
      </div>
      {other ? (
        <label className="grid gap-1"><span className="label text-[10px]">Type what you sell</span>
          <input autoFocus disabled={disabled} maxLength={40} defaultValue={own} placeholder="e.g. Car parts, Generators, Church wear"
            onChange={(e) => onChange(joinCategories([e.target.value]))} className="border-beam bg-paper px-4 py-3 font-tech text-sm w-full" /></label>
      ) : (
        <p className="font-tech text-[10px] uppercase opacity-60">{picked.length === 0 ? 'Pick up to two' : full ? 'Two picked: tap one to change it' : 'You can pick one more'}</p>
      )}
    </div>
  );
}
