import React, { useState, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ChevronLeft, Moon, Sun, Share, ChefHat, Clock, Users, RotateCw, Utensils, Table2, ListOrdered } from 'lucide-react';
import MarkdownRenderer from '../components/MarkdownRenderer';
import CookRenderer from '../components/CookRenderer';
import RecipeTable from '../components/RecipeTable';
import { formatBuildTime } from '../utils/pwa';

const VIEW_KEY = 'recepten:table-view';

export default function RecipePage({ recipes, onRefresh, isRefreshing, buildTime }) {
  const params = useParams();
  const navigate = useNavigate();
  const [wakeLock, setWakeLock] = useState(null);
  const [isAwake, setIsAwake] = useState(false);
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem(VIEW_KEY) || 'table';
    } catch {
      return 'table';
    }
  });

  const chooseView = (next) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // private modus: keus geldt alleen voor deze pagina
    }
  };

  const pathParam = params["*"] || "";

  const recipe = useMemo(() => {
    if (!recipes || recipes.length === 0 || !pathParam) return null;

    const stripExt = (s) => s.replace(/\.(md|cook)$/, '');
    const decoded = decodeURIComponent(pathParam);
    const normalized = stripExt(
      decoded.replace(/^\/?(recipe\/|recipes\/)?/, '').trim()
    );

    return recipes.find(r => {
      const cleanId = stripExt((r.id || '').replace(/^\/?(recipe\/|recipes\/)?/, '')).trim();
      const cleanSlug = stripExt((r.slug || '').replace(/^\/?(recipe\/|recipes\/)?/, '')).trim();
      const cleanUrl = stripExt((r.url || '').replace(/^\/?(recipe\/|recipes\/)?/, '')).trim();

      return (
        cleanId === normalized ||
        cleanSlug === normalized ||
        cleanUrl === normalized ||
        r.id === decoded ||
        r.id === pathParam ||
        r.title.toLowerCase() === normalized.toLowerCase()
      );
    });
  }, [recipes, pathParam]);

  // Screen Wake Lock API for "Keep screen awake" feature
  const toggleWakeLock = async () => {
    if ('wakeLock' in navigator) {
      try {
        if (wakeLock) {
          await wakeLock.release();
          setWakeLock(null);
          setIsAwake(false);
        } else {
          const wl = await navigator.wakeLock.request('screen');
          setWakeLock(wl);
          setIsAwake(true);
          
          wl.addEventListener('release', () => {
            setIsAwake(false);
            setWakeLock(null);
          });
        }
      } catch (err) {
        console.error(`${err.name}, ${err.message}`);
      }
    } else {
      alert('Screen Wake Lock API not supported in this browser.');
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: recipe?.title || 'Recept',
          url: window.location.href
        });
      } catch (err) {
        console.error('Error sharing:', err);
      }
    } else {
      // Fallback
      navigator.clipboard.writeText(window.location.href);
      alert('Link gekopieerd!');
    }
  };

  if (!recipe) {
    return (
      <div className="recipe-detail open">
        <div className="empty-state">
          <ChefHat size={64} />
          <h2>Recept niet gevonden</h2>
          <p className="text-muted" style={{ margin: '1rem 0' }}>
            Het geselecteerde recept kon niet worden gevonden.
          </p>
          <button className="btn-action" onClick={() => navigate('/')}>
            <ChevronLeft size={20} /> Terug naar zoeken
          </button>
        </div>
      </div>
    );
  }

  const formatPortions = (portions) => {
    if (!portions) return '';
    const str = String(portions).trim();
    if (/personen|persoon|stuks|cookies|koekjes|porties|portie/i.test(str)) {
      return str;
    }
    return `${str} personen`;
  };

  const isCook = recipe.format === 'cook' && recipe.cook;
  const useTable = isCook && Boolean(recipe.table) && view === 'table';

  // Beschrijving boven de tabel: de notities vóór de eerste sectie.
  const introSection = isCook
    ? recipe.cook.sections.find(
        (s) => s.name == null && !s.ingredients.length && !s.steps.length && s.notes.length
      ) || null
    : null;
  // Tips onder de tabel: secties met notities, maaltijdlog buiten houden.
  const tipSections = isCook
    ? recipe.cook.sections.filter(
        (s) => s !== introSection && s.notes.length && !/maaltijdlog/i.test(s.name || '')
      )
    : [];

  return (
    <div className="recipe-detail open">
      <div className="recipe-detail-content">
        <button className="mobile-back-btn" onClick={() => navigate('/')}>
          <ChevronLeft size={20} /> Terug naar zoeken
        </button>
        
        <div className="recipe-header">
          <h1>{recipe.title}</h1>
          
          <div className="recipe-meta" style={{ fontSize: '1rem', gap: '1rem' }}>
            {recipe.time && (
              <span className="flex items-center gap-2">
                <Clock size={16} /> {recipe.time}
              </span>
            )}
            {recipe.portions && (
              <span className="flex items-center gap-2">
                <Users size={16} /> {formatPortions(recipe.portions)}
              </span>
            )}
            {recipe.difficulty && (
              <span className="flex items-center gap-2">
                <ChefHat size={16} /> {recipe.difficulty}
              </span>
            )}
            {recipe.category && (
              <span className="tag" style={{ fontSize: '0.9rem', padding: '0.2rem 0.6rem' }}>
                {recipe.category}
              </span>
            )}
          </div>
          
          <div className="recipe-actions">
            <button 
              className={`btn-action ${isAwake ? 'active' : ''}`}
              onClick={toggleWakeLock}
              title="Houd het scherm aan tijdens het koken"
            >
              {isAwake ? <Sun size={18} /> : <Moon size={18} />}
              Scherm aanhouden
            </button>
            <button className="btn-action" onClick={handleShare}>
              <Share size={18} />
              Delen
            </button>
            {onRefresh && (
              <button
                className="btn-action"
                onClick={onRefresh}
                disabled={isRefreshing}
                title="App vernieuwen"
              >
                <RotateCw size={18} className={isRefreshing ? 'spin' : ''} />
                {isRefreshing ? 'Laden...' : 'Vernieuwen'}
              </button>
            )}
          </div>
        </div>

        {isCook && (
          <div className="recipe-toolbar">
            {recipe.table && (
              <div className="view-switch" role="group" aria-label="Weergave">
                <button
                  type="button"
                  className={useTable ? 'active' : ''}
                  onClick={() => chooseView('table')}
                >
                  <Table2 size={15} /> Tabel
                </button>
                <button
                  type="button"
                  className={useTable ? '' : 'active'}
                  onClick={() => chooseView('steps')}
                >
                  <ListOrdered size={15} /> Stappen
                </button>
              </div>
            )}
            {useTable && recipe.cook.cookware.length > 0 && (
              <p className="kit-chips">
                <span className="kit-chips-label">
                  <Utensils size={14} /> Benodigd:
                </span>{' '}
                {recipe.cook.cookware.map((cw) => (
                  <span key={cw.name} className="chip">
                    {cw.name}
                  </span>
                ))}
              </p>
            )}
          </div>
        )}

        {useTable ? (
          <div className="recipe-table-view">
            {introSection && (
              <div className="cook-description">
                {introSection.notes.map((note, i) => (
                  <p key={i}>{note}</p>
                ))}
              </div>
            )}
            <RecipeTable key={recipe.id} grid={recipe.table} slug={recipe.id} title={recipe.title} />
            {tipSections.length > 0 && (
              <div className="table-tips">
                {tipSections.map((s) => (
                  <div key={s.name || 'notities'} className="table-tips-group">
                    <h2 className="cook-section-name">{s.name || 'Notities'}</h2>
                    {s.notes.map((note, i) => (
                      <p key={i}>{note}</p>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : recipe.format === 'cook' && recipe.cook ? (
          <CookRenderer cook={recipe.cook} />
        ) : (
          <MarkdownRenderer content={recipe.content} />
        )}

        <footer className="recipe-footer">
          <span className="footer-label">Laatste build:</span>
          <span className="footer-time" title={buildTime || ''}>{formatBuildTime(buildTime)}</span>
        </footer>
      </div>
    </div>
  );
}
