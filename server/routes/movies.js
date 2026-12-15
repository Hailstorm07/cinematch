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

// When OMDb is unavailable (no key, invalid key, outage), search the
// curated catalogue so the demo still returns sensible results.
function fallbackSearch(query = '') {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const all = [...new Set(Object.values(FALLBACK_RECOMMENDATIONS).flat())];
  return all.filter(t => t.toLowerCase().includes(q)).map(titleOnly);
}

// Search movies using OMDb API (IMDb data)
router.get('/search', async (req, res) => {
  try {
    const { query } = req.query;
    const response = await axios.get(`https://www.omdbapi.com/`, { timeout: 5000,
      params: {
        apikey: process.env.OMDB_API_KEY,
        s: query,
        type: 'movie'
      }
    });
    
    if (response.data.Response === 'True') {
      // Transform OMDb format to match our frontend expectations
      const movies = response.data.Search.map(movie => ({
        id: movie.imdbID,
        title: movie.Title,
        release_date: movie.Year,
        poster_path: movie.Poster !== 'N/A' ? movie.Poster : null,
        overview: '', // OMDb search doesn't include plot
        imdb_id: movie.imdbID
      }));
      
      res.json({ results: movies });
    } else if (response.data.Error && response.data.Error.includes('Invalid API key')) {
      res.json({ results: fallbackSearch(query) });
    } else {
      res.json({ results: [] });
    }
  } catch (error) {
    console.error('Movie search error:', error.message);
    res.json({ results: fallbackSearch(req.query.query) });
  }
});

// Get movie details by IMDb ID
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const response = await axios.get(`https://www.omdbapi.com/`, { timeout: 5000,
      params: {
        apikey: process.env.OMDB_API_KEY,
        i: id,
        plot: 'full'
      }
    });
    
    if (response.data.Response === 'True') {
      // Transform OMDb format to match our frontend expectations
      const movie = {
        id: response.data.imdbID,
        title: response.data.Title,
        overview: response.data.Plot,
        release_date: response.data.Released,
        poster_path: response.data.Poster !== 'N/A' ? response.data.Poster : null,
        runtime: response.data.Runtime,
        genre: response.data.Genre,
        director: response.data.Director,
        actors: response.data.Actors,
        imdb_rating: response.data.imdbRating,
        imdb_votes: response.data.imdbVotes,
        year: response.data.Year,
        rated: response.data.Rated,
        imdb_id: response.data.imdbID
      };
      
      res.json(movie);
    } else {
      res.status(404).json({ error: 'Movie not found' });
    }
  } catch (error) {
    console.error('Movie details error:', error);
    res.status(500).json({ error: 'Failed to get movie details' });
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
    
    // Get movie details for each recommendation using OMDb
    const movieDetails = await Promise.all(
      recommendations.map(async (title) => {
        if (!process.env.OMDB_API_KEY) {
          return titleOnly(title);
        }
        try {
          const searchResponse = await axios.get(`https://www.omdbapi.com/`, { timeout: 5000,
            params: {
              apikey: process.env.OMDB_API_KEY,
              t: title,
              type: 'movie',
              plot: 'short'
            }
          });
          
          if (searchResponse.data.Response === 'True') {
            return {
              id: searchResponse.data.imdbID,
              title: searchResponse.data.Title,
              overview: searchResponse.data.Plot,
              release_date: searchResponse.data.Year,
              poster_path: searchResponse.data.Poster !== 'N/A' ? searchResponse.data.Poster : null,
              imdb_rating: searchResponse.data.imdbRating,
              imdb_id: searchResponse.data.imdbID
            };
          }
          return titleOnly(title);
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

module.exports = router;