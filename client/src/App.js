import React, { useState } from 'react';
import Header from './components/Header';
import MovieSearch from './components/MovieSearch';
import Recommendations from './components/Recommendations';
import Watchlist from './components/Watchlist';
import './App.css';

function App() {
  const [activeTab, setActiveTab] = useState('search');

  const renderContent = () => {
    switch (activeTab) {
      case 'search':
        return <MovieSearch />;
      case 'recommendations':
        return <Recommendations />;
      case 'watchlist':
        return <Watchlist />;
      default:
        return <MovieSearch />;
    }
  };

  return (
    <div className="App">
      <Header activeTab={activeTab} setActiveTab={setActiveTab} />
      <main className="main-content">
        <div className="container">
          {renderContent()}
        </div>
      </main>
      <footer className="app-footer">
        <p>Movie data and posters from <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      </footer>
    </div>
  );
}

export default App;