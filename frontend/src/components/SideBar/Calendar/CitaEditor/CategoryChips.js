// The cita editor's category picker: a single row of chips. It measures
// the chips (an invisible copy of the row) and shows only as many as fit
// the width; the rest go behind a "+N" button that opens a list. The
// selected category always stays visible: if it's one of the hidden ones,
// it goes first in the row and the last visible chip moves into the list. Re-measures when the width changes.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LuCheck } from 'react-icons/lu';

const GAP = 8;
const MORE_WIDTH = 64; // room kept for the "+N" button

function Chip({ cat, checked, onClick }) {
  return (
    <button type="button" role="radio" aria-checked={checked} style={{ '--cat': cat.color }} onClick={onClick}>
      <i aria-hidden="true" />
      {cat.label}
    </button>
  );
}

function CategoryChips({ categories, value, onChange }) {
  const rowRef = useRef(null);
  const measureRef = useRef(null);
  const moreRef = useRef(null);
  const [fit, setFit] = useState(categories.length);
  const [open, setOpen] = useState(null); // { top, left } of the list

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return undefined;
    const calc = () => {
      const widths = [...measure.children].map((el) => el.offsetWidth);
      const available = row.clientWidth;
      const total = widths.reduce((sum, w) => sum + w, 0) + GAP * Math.max(0, widths.length - 1);
      if (total <= available) {
        setFit(widths.length);
        return;
      }
      let used = 0;
      let n = 0;
      for (const w of widths) {
        const next = used + (n ? GAP : 0) + w;
        if (next + GAP + MORE_WIDTH > available) break;
        used = next;
        n += 1;
      }
      setFit(Math.max(1, n));
    };
    calc();
    const observer = new ResizeObserver(calc);
    observer.observe(row);
    return () => observer.disconnect();
  }, [categories]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!moreRef.current?.contains(e.target) && !e.target.closest?.('.cita-ed-cats-list')) setOpen(null);
    };
    // Escape closes only this list, not the editor around it.
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  let visible = categories.slice(0, fit);
  const selected = categories.find((c) => c.id === value);
  if (selected && !visible.includes(selected)) visible = [selected, ...categories.slice(0, Math.max(0, fit - 1))];
  const hidden = categories.filter((c) => !visible.includes(c));

  return (
    <div className="cita-ed-cats-wrap">
      <div className="cita-ed-cats" role="radiogroup" aria-label="Categoría" ref={rowRef}>
        {visible.map((c) => (
          <Chip key={c.id} cat={c} checked={value === c.id} onClick={() => onChange(c.id)} />
        ))}
        {hidden.length > 0 && (
          <button
            type="button"
            ref={moreRef}
            className={`cita-ed-cats-more${open ? ' is-open' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={Boolean(open)}
            title="Más categorías"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setOpen((v) => (v ? null : { top: r.bottom + 6, left: Math.max(12, r.right - 230) }));
            }}
          >
            +{hidden.length}
          </button>
        )}
      </div>

      {/* Invisible copy of every chip, only to measure their widths. */}
      <div className="cita-ed-cats cita-ed-cats-measure" ref={measureRef} aria-hidden="true">
        {categories.map((c) => (
          <Chip key={c.id} cat={c} checked={false} onClick={() => {}} />
        ))}
      </div>

      {open && (
        <div className="cita-ed-cats-list" role="listbox" aria-label="Más categorías" style={{ top: open.top, left: open.left }}>
          {hidden.map((c) => (
            <button
              type="button"
              key={c.id}
              role="option"
              aria-selected={value === c.id}
              style={{ '--cat': c.color }}
              onClick={() => {
                onChange(c.id);
                setOpen(null);
              }}
            >
              <i aria-hidden="true" />
              <span>{c.label}</span>
              {value === c.id && <LuCheck aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default CategoryChips;
