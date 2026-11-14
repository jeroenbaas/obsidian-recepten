import React, { useState, useMemo } from 'react';
import { Search, ChefHat, RotateCw } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import Fuse from 'fuse.js';
import RecipeCard from '../components/RecipeCard';
import { formatBuildTime } from '../utils/pwa';

export default function SearchPage({ recipes, onRefresh, isRefreshing, buildTime }) {
  const [query, setQuery] = useState('');
  const location = useLocation();

  // Extract active recipe ID from current URL
  const activeRecipeId = useMemo(() => {
    const raw = location.pathname || '';
    const decoded = decodeURIComponent(raw);
    return decoded
      .replace(/^\/?(recipe\/|recipes\/)?/, '')
      .replace(/\.md$/, '')
      .trim();
  }, [location.pathname]);

  // Initialize Fuse.js
  const fuse = useMemo(() => {
    return new Fuse(recipes, {
      keys: ['title', 'tags', 'ingredients', 'category', 'cuisine', 'content'],
      threshold: 0.4,
      includeScore: true,
      ignoreLocation: true,
      minMatchCharLength: 2,
    });
  }, [recipes]);

  // Derive search results directly
  const results = useMemo(() => {
    if (!query.trim()) {
      return recipes;
    }
    return fuse.search(query).map(result => result.item);
  }, [query, fuse, recipes]);

  const formattedBuildTime = useMemo(() => {
    return formatBuildTime(buildTime);
  }, [buildTime]);

  return (
    <div className="sidebar-pane">
      <div className="search-header">
        <div className="search-row">
          <div className="search-input-wrapper">
            <Search className="search-icon" size={20} />
            <input
              type="text"
              className="search-input"
              placeholder="Zoek recepten of ingrediënten..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            className="btn-refresh-header"
            onClick={onRefresh}
            disabled={isRefreshing}
            title="App vernieuwen"
            aria-label="App vernieuwen"
          >
            <RotateCw size={18} className={isRefreshing ? 'spin' : ''} />
          </button>
        </div>
      </div>
      
      <div className="recipe-list">
        {results.length > 0 ? (
          results.map(recipe => {
            const cleanId = (recipe.id || '').replace(/^\/?(recipe\/|recipes\/)?/, '').replace(/\.md$/, '').trim();
            const isActive = !!activeRecipeId && cleanId === activeRecipeId;
            return (
              <RecipeCard 
                key={recipe.id} 
                recipe={recipe} 
                isActive={isActive}
              />
            );
          })
        ) : (
          <div className="empty-state">
            <ChefHat size={48} />
            <p style={{ marginTop: '1rem' }}>Geen recepten gevonden voor "{query}"</p>
          </div>
        )}
      </div>

      <footer className="sidebar-footer">
        <div className="footer-info">
          <span className="footer-label">Laatste build</span>
          <span className="footer-time" title={buildTime || ''}>{formattedBuildTime}</span>
        </div>
        <button
          className="btn-refresh-footer"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="App vernieuwen"
          aria-label="App vernieuwen"
        >
          <RotateCw size={14} className={isRefreshing ? 'spin' : ''} />
          <span>{isRefreshing ? 'Laden...' : 'Vernieuwen'}</span>
        </button>
      </footer>
    </div>
  );
}
