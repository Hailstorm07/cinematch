const express = require('express');
const axios = require('axios');
const OpenAI = require('openai');
const router = express.Router();

// OpenAI is optional: without a key the recommendations endpoint
// falls back to a curated genre-based list, so the public demo works
// for free and nobody's API credits get spent by visitors.
const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

const FALLBACK_RECOMMENDATIONS = {
  action: ['Mad Max: Fury Road', 'John Wick', 'The Dark Knight', 'Die Hard', 'Mission: Impossible - Fallout', 'Gladiator', 'Top Gun: Maverick', 'The Raid', 'Casino Royale', 'Speed'],
  comedy: ['Superbad', 'The Grand Budapest Hotel', 'Groundhog Day', 'Anchorman', 'Hot Fuzz', 'The Nice Guys', 'Booksmart', 'Palm Springs', 'Dumb and Dumber', 'Monty Python and the Holy Grail'],
  drama: ['The Shawshank Redemption', 'Forrest Gump', 'The Godfather', 'Parasite', 'Whiplash', 'The Green Mile', 'Schindler\'s List', '12 Angry Men', 'Good Will Hunting', 'The Pursuit of Happyness'],
  'sci-fi': ['Inception', 'Interstellar', 'The Matrix', 'Blade Runner 2049', 'Arrival', 'Dune', 'Ex Machina', 'The Martian', 'Alien', 'Eternal Sunshine of the Spotless Mind'],
  horror: ['Get Out', 'The Conjuring', 'A Quiet Place', 'Hereditary', 'It Follows', 'The Babadook', 'Halloween', 'The Shining', 'Us', 'Train to Busan'],
  romance: ['Pride & Prejudice', 'La La Land', 'Before Sunrise', 'Titanic', 'The Notebook', 'Amelie', 'Crazy Rich Asians', '500 Days of Summer', 'Casablanca', 'Call Me by Your Name'],
  thriller: ['Se7en', 'Gone Girl', 'Shutter Island', 'Prisoners', 'Zodiac', 'The Silence of the Lambs', 'Knives Out', 'Nightcrawler', 'Heat', 'Oldboy'],
  animation: ['Spider-Man: Into the Spider-Verse', 'Coco', 'Toy Story', 'Spirited Away', 'The Lion King', 'Up', 'Inside Out', 'Your Name', 'Finding Nemo', 'The Incredibles'],
  crime: ['Pulp Fiction', 'The Godfather', 'Goodfellas', 'Heat', 'The Departed', 'Se7en', 'L.A. Confidential', 'Chinatown', 'The Usual Suspects', 'City of God'],
  default: ['The Shawshank Redemption', 'The Dark Knight', 'Inception', 'Parasite', 'Interstellar', 'Pulp Fiction', 'Spirited Away', 'Whiplash', 'Mad Max: Fury Road', 'Coco'],
};

function fallbackTitles(preferences = '') {
  const text = preferences.toLowerCase();
  const aliases = { science: 'sci-fi', scifi: 'sci-fi', space: 'sci-fi', funny: 'comedy', laugh: 'comedy', scary: 'horror', romantic: 'romance', love: 'romance', animated: 'animation', cartoon: 'animation', gangster: 'crime', mafia: 'crime', suspense: 'thriller', psychological: 'thriller' };
  for (const genre of Object.keys(FALLBACK_RECOMMENDATIONS)) {
    if (genre !== 'default' && text.includes(genre)) return FALLBACK_RECOMMENDATIONS[genre];
  }
  for (const [word, genre] of Object.entries(aliases)) {
    if (new RegExp('\\b' + word + '\\b').test(text)) return FALLBACK_RECOMMENDATIONS[genre];
  }
  return FALLBACK_RECOMMENDATIONS.default;
}

function titleOnly(title) {
  return { id: title, title, overview: '', release_date: '', poster_path: null, imdb_id: null };
}

// When TMDB is unavailable (no key, invalid key, outage), search the
// curated catalogue so the demo still returns sensible results.
function fallbackSearch(query = '') {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const all = [...new Set(Object.values(FALLBACK_RECOMMENDATIONS).flat())];
  return all.filter(t => t.toLowerCase().includes(q)).map(titleOnly);
}

// Movie data comes from TMDB (The Movie Database), free for
// non-commercial use with attribution. Accepts either a v3 API key
// (TMDB_API_KEY) or a read access token (TMDB_ACCESS_TOKEN).
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';

function tmdbConfigured() {
  return Boolean(process.env.TMDB_API_KEY || process.env.TMDB_ACCESS_TOKEN);
}

async function tmdbGet(path, params = {}) {
  const headers = {};
  const query = { ...params };
  if (process.env.TMDB_ACCESS_TOKEN) {
    headers.Authorization = `Bearer ${process.env.TMDB_ACCESS_TOKEN}`;
  } else {
    query.api_key = process.env.TMDB_API_KEY;
  }
  const response = await axios.get(`${TMDB_BASE}${path}`, { timeout: 5000, params: query, headers });
  return response.data;
}

function tmdbMovie(movie) {
  return {
    id: movie.id,
    title: movie.title,
    overview: movie.overview || '',
    release_date: movie.release_date || '',
    year: movie.release_date ? movie.release_date.slice(0, 4) : '',
    poster_path: movie.poster_path ? `${TMDB_IMAGE_BASE}${movie.poster_path}` : null,
    imdb_rating: movie.vote_average ? Number(movie.vote_average).toFixed(1) : null,
    imdb_id: movie.imdb_id || null
  };
}

// Search movies using TMDB
router.get('/search', async (req, res) => {
  const { query } = req.query;
  if (!tmdbConfigured()) {
    return res.json({ results: fallbackSearch(query) });
  }
  try {
    const data = await tmdbGet('/search/movie', { query, include_adult: false });
    res.json({ results: (data.results || []).map(tmdbMovie) });
  } catch (error) {
    console.error('Movie search error:', error.message);
    res.json({ results: fallbackSearch(query) });
  }
});

// Get AI recommendations
router.post('/recommendations', async (req, res) => {
  try {
    const { preferences, watchedMovies = [] } = req.body;

    const prompt = `Based on these preferences: ${preferences}
    And considering these watched movies: ${watchedMovies.join(', ')}

    Recommend 10 movies that would be perfect for this user.
    Return only a JSON array with movie titles, no additional text.
    Format: ["Movie Title 1", "Movie Title 2", ...]`;

    let recommendations;
    if (!openai) {
      recommendations = fallbackTitles(preferences);
    } else {
      const completion = await openai.chat.completions.create({
        model: "gpt-3.5-turbo",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.7,
      });
      recommendations = JSON.parse(completion.choices[0].message.content);
    }

    // Enrich each title with TMDB details (poster, overview, rating).
    // Any failure falls back to a title-only card so the demo never breaks.
    const movieDetails = await Promise.all(
      recommendations.map(async (title) => {
        if (!tmdbConfigured()) return titleOnly(title);
        try {
          const data = await tmdbGet('/search/movie', { query: title, include_adult: false });
          const first = (data.results || [])[0];
          return first ? tmdbMovie(first) : titleOnly(title);
        } catch (error) {
          console.error(`Error fetching details for ${title}:`, error.message);
          return titleOnly(title);
        }
      })
    );

    res.json(movieDetails.filter(movie => movie !== null));
  } catch (error) {
    console.error('AI recommendation error:', error);
    res.status(500).json({ error: 'Failed to get recommendations' });
  }
});

// Get movie details by TMDB ID (registered after /search and
// /recommendations so those literal routes win over /:id)
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  if (!tmdbConfigured() || !/^\d+$/.test(id)) {
    return res.status(404).json({ error: 'Movie not found' });
  }
  try {
    const data = await tmdbGet(`/movie/${id}`, { append_to_response: 'credits' });
    const director = (data.credits?.crew || []).find(c => c.job === 'Director');
    const actors = (data.credits?.cast || []).slice(0, 5).map(c => c.name).join(', ');
    res.json({
      ...tmdbMovie(data),
      runtime: data.runtime ? `${data.runtime} min` : null,
      genre: (data.genres || []).map(g => g.name).join(', '),
      director: director ? director.name : null,
      actors,
      imdb_votes: data.vote_count || null,
      rated: null
    });
  } catch (error) {
    console.error('Movie details error:', error.message);
    res.status(404).json({ error: 'Movie not found' });
  }
});

module.exports = router;
