import React from 'react';

// Simple renderer for the parsed .cook structure (see pwa/cook-parser.js).
// Advanced features (portions scaling, shopping lists, timers) will build on
// this structure later.

function quantityText(ing) {
  if (!ing.amount) return '';
  return ing.unit ? `${ing.amount} ${ing.unit}` : `${ing.amount}`;
}

function StepTokens({ tokens, cook }) {
  return tokens.map((token, i) => {
    if (token.type === 'text') return <React.Fragment key={i}>{token.value}</React.Fragment>;
    if (token.type === 'ingredient') {
      const ing = cook.ingredients[token.index];
      if (!ing) return null;
      const qty = quantityText(ing);
      return (
        <span key={i} className="cook-ingredient-ref" title={ing.note || undefined}>
          {ing.name}
          {qty && <span className="cook-ingredient-qty">{qty}</span>}
        </span>
      );
    }
    if (token.type === 'cookware') {
      const cw = cook.cookware[token.index];
      return cw ? <span key={i} className="cook-cookware-ref">{cw.name}</span> : null;
    }
    if (token.type === 'ref') {
      // @&(…) stapverwijzing: lees de naam van het tussenresultaat.
      return (
        <span key={i} className="cook-ref-ref" title={`verwijst naar stap ${token.ref}`}>
          {token.name || 'het voorgaande'}
        </span>
      );
    }
    if (token.type === 'timer') {
      const timer = cook.timers[token.index];
      if (!timer) return null;
      return (
        <span key={i} className="cook-timer-ref">
          {timer.name ? `${timer.name}: ` : ''}{quantityText(timer) || 'timer'}
        </span>
      );
    }
    return null;
  });
}

export default function CookRenderer({ cook }) {
  if (!cook) return null;

  const introSection = cook.sections.find(
    (s) => s.name == null && !s.ingredients.length && !s.steps.length && s.notes.length
  );

  return (
    <div className="cook-body">
      {introSection && (
        <div className="cook-description">
          {introSection.notes.map((note, i) => <p key={i}>{note}</p>)}
        </div>
      )}

      {cook.sections.filter((s) => s !== introSection).map((section, si) => (
        <section key={si} className="cook-section">
          {(section.name || section.ingredients.length > 0 || section.steps.length > 0) && (
            <h2 className="cook-section-name">
              {section.name || (section.ingredients.length ? 'Ingrediënten' : 'Bereiding')}
            </h2>
          )}

          {section.ingredients.length > 0 && (
            <ul className="cook-ingredients">
              {section.ingredients.map((idx) => {
                const ing = cook.ingredients[idx];
                return (
                  <li key={idx} className="cook-ingredient">
                    <span className="cook-ingredient-amount">{quantityText(ing) || '—'}</span>
                    <span className="cook-ingredient-name">{ing.name}</span>
                    {ing.note && <span className="cook-ingredient-note">{ing.note}</span>}
                  </li>
                );
              })}
            </ul>
          )}

          {section.steps.length > 0 && (
            <ol className="cook-steps">
              {section.steps.map((step) => (
                <li key={step.number} className="cook-step">
                  <StepTokens tokens={step.tokens} cook={cook} />
                </li>
              ))}
            </ol>
          )}

          {section.notes.length > 0 && section !== introSection && (
            <div className="cook-notes">
              {section.notes.map((note, i) => <p key={i}>{note}</p>)}
            </div>
          )}
        </section>
      ))}

      {cook.cookware.length > 0 && (
        <section className="cook-section">
          <h2 className="cook-section-name">Keukenspullen</h2>
          <ul className="cook-cookware">
            {cook.cookware.map((cw, i) => <li key={i}>{cw.name}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
