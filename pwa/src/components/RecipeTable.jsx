import React, { useCallback, useEffect, useRef, useState } from 'react';

// Tabular-weergave van een recept: ingrediënten linksonder, handelingen naar
// rechts (zie cook-table.js voor het rooster). De bediening (aftikken per cel,
// lokaal onthouden, scroll-randhint) is overgenomen uit RecipeTable.astro van
// johnhkchen/tabular-recipes.

const STORAGE_PREFIX = 'recepten:table:';

function loadDone(slug) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + slug);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

export default function RecipeTable({ grid, slug, title }) {
  // Renderaar scheidt instanties per recept af via key={slug} (RecipePage),
  // dus hier bij mount de laatste staat voor dit recept oppakken is genoeg.
  const [done, setDone] = useState(() => loadDone(slug));
  const [moreRight, setMoreRight] = useState(false);
  const scrollerRef = useRef(null);

  const toggle = useCallback(
    (id) => {
      setDone((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        try {
          localStorage.setItem(STORAGE_PREFIX + slug, JSON.stringify([...next]));
        } catch {
          // private modus: de vinkjes overleven alleen deze pagina
        }
        return next;
      });
    },
    [slug]
  );

  // "Schuif op" pas tonen als de tabel echt niet past (en verdwijnen als hij
  // helemaal opgeschoven is) — meten, niet gokken.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    const measure = () => {
      const scrollable = el.scrollWidth - el.clientWidth;
      setMoreRight(scrollable - el.scrollLeft > 8);
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      el.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [grid]);

  const reset = () => {
    try {
      localStorage.removeItem(STORAGE_PREFIX + slug);
    } catch {
      // ignoreren
    }
    setDone(new Set());
  };

  return (
    <figure className="table-well" data-more={moreRight ? '' : undefined}>
      <div className="table-view">
        <div className="table-scroll" ref={scrollerRef}>
          <table className="recipe-table">
            <caption className="visually-hidden">
              {title}: grondstoffen linksonder, de handelingen eroverheen. Tik een cel
              af om bij te houden wat je gedaan hebt.
            </caption>
            <tbody>
              {grid.rows.map((row, ri) =>
                row.type === 'prep' ? (
                  <tr key={`p${row.prep.id}`}>
                    <td
                      className={`cell cell--${row.prep.kind === 'section' ? 'section' : 'prep'}`}
                      colSpan={grid.colCount}
                    >
                      {row.prep.text}
                    </td>
                  </tr>
                ) : (
                  <tr key={ri}>
                    {row.cells.map((cell) => {
                      const isDone = cell.kind !== 'blank' && done.has(cell.id);
                      if (cell.kind === 'ingredient') {
                        return (
                          <td
                            key={cell.id}
                            className="cell cell--ingredient"
                            rowSpan={cell.rowSpan}
                            colSpan={cell.colSpan}
                            data-cell={cell.id}
                            data-done={isDone ? '' : undefined}
                            role="button"
                            tabIndex={0}
                            aria-pressed={isDone}
                            onClick={() => toggle(cell.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggle(cell.id);
                              }
                            }}
                          >
                            <span className="qty">{cell.parts.quantity}</span>
                            {cell.parts.note && <span className="note">({cell.parts.note})</span>}
                            <span className="name">{cell.parts.name}</span>
                          </td>
                        );
                      }
                      if (cell.kind === 'blank') {
                        return <td key={cell.id} className="cell cell--blank" rowSpan={cell.rowSpan} colSpan={cell.colSpan} />;
                      }
                      return (
                        <td
                          key={`${cell.id}-${cell.row}`}
                          className="cell cell--op"
                          rowSpan={cell.rowSpan}
                          colSpan={cell.colSpan}
                          data-cell={cell.id}
                          data-done={isDone ? '' : undefined}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isDone}
                          title={cell.text || undefined}
                          onClick={() => toggle(cell.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggle(cell.id);
                            }
                          }}
                        >
                          {cell.text}
                        </td>
                      );
                    })}
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      </div>
      <figcaption className="table-foot">
        <span className="hint">
          Tik aan om af te strepen.
          {moreRight && <span className="table-more">Meer naar rechts — schuif de tabel op.</span>}
        </span>
        {done.size > 0 && (
          <button className="btn-action table-reset" type="button" onClick={reset}>
            Vinkjes wissen
          </button>
        )}
      </figcaption>
    </figure>
  );
}
