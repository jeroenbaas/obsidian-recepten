import React, { useState, useEffect } from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import SearchPage from './pages/SearchPage';
import RecipePage from './pages/RecipePage';
import { ChefHat, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { refreshApp, formatBuildTime } from './utils/pwa';

function AppContent() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const buildTime = import.meta.env.BUILD_TIME;

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    await refreshApp();
  };

  useEffect(() => {
    // Fetch the generated recipes index
    fetch(`${import.meta.env.BASE_URL}recipes_index.json`)
      .then(res => res.json())
      .then(data => {
        setRecipes(data);
        setLoading(false);
      })
      .catch(err => {
        console.error("Failed to load recipes index", err);
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <div className="app-container" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <ChefHat size={48} className="text-muted" style={{ animation: 'pulse 2s infinite' }} />
        <p className="text-muted" style={{ marginTop: '1rem' }}>Recepten laden...</p>
      </div>
    );
  }

  return (
    <div className="app-container">
      <div className="main-content">
        {/* Left Sidebar: Search & List */}
        <div className={`sidebar${sidebarOpen ? '' : ' sidebar-collapsed'}`}>
          <div className="sidebar-inner">
            <SearchPage
              recipes={recipes}
              onRefresh={handleRefresh}
              isRefreshing={isRefreshing}
            />
          </div>
          <button
            className="sidebar-toggle"
            onClick={() => setSidebarOpen(prev => !prev)}
            title={sidebarOpen ? 'Zijbalk verbergen' : 'Zijbalk tonen'}
          >
            {sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>
        </div>

        {/* Right Area: Detail View */}
        <Routes>
          <Route path="/" element={
            <div className="recipe-detail hidden-mobile">
              <div className="empty-state">
                <ChefHat size={64} />
                <h2>Selecteer een recept</h2>
                <p>Kies een recept uit de lijst of zoek naar ingrediënten.</p>
                {buildTime && (
                  <p className="text-muted" style={{ marginTop: '2rem', fontSize: '0.8rem' }}>
                    Laatste build: {formatBuildTime(buildTime)}
                  </p>
                )}
              </div>
            </div>
          } />
          <Route path="/recipe/*" element={
            <RecipePage
              recipes={recipes}
              onRefresh={handleRefresh}
              isRefreshing={isRefreshing}
              buildTime={buildTime}
            />
          } />
          <Route path="/recipes/*" element={
            <RecipePage
              recipes={recipes}
              onRefresh={handleRefresh}
              isRefreshing={isRefreshing}
              buildTime={buildTime}
            />
          } />
          <Route path="/*" element={
            <RecipePage
              recipes={recipes}
              onRefresh={handleRefresh}
              isRefreshing={isRefreshing}
              buildTime={buildTime}
            />
          } />
        </Routes>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Router>
      <AppContent />
    </Router>
  );
}
