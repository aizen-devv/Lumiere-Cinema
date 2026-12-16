/*
   Loads movies from data.js (primary, priority 1) and data/movies.json (secondary, priority 2)
   and merges them without duplicates while keeping data.js first.
*/

const DEFAULT_MOVIES_JSON_PATH = "data/movies.json";

function getConfiguredMoviesJsonPath() {
  if (typeof document !== "undefined" && document.currentScript && document.currentScript.dataset.jsonSrc) {
    return document.currentScript.dataset.jsonSrc;
  }
  return DEFAULT_MOVIES_JSON_PATH;
}

const MOVIES_JSON_PATH = getConfiguredMoviesJsonPath();

function normalizeMovieRecord(rawMovie) {
  if (!rawMovie || typeof rawMovie !== "object") {
    return null;
  }

  const name = typeof rawMovie.name === "string" ? rawMovie.name.trim() : "";
  if (name === "") {
    return null;
  }

  const hasValidNumericId = rawMovie.id !== "" && rawMovie.id !== null && rawMovie.id !== undefined && Number.isFinite(Number(rawMovie.id));
  const id = hasValidNumericId ? Number(rawMovie.id) : rawMovie.id;
  if (id === undefined || id === null || id === "") {
    return null;
  }

  const category = typeof rawMovie.category === "string" && rawMovie.category.trim() !== ""
    ? rawMovie.category.trim().toLowerCase()
    : "other";
  const categoryLabel = typeof rawMovie.categoryLabel === "string" && rawMovie.categoryLabel.trim() !== ""
    ? rawMovie.categoryLabel.trim()
    : category;
  const durationMinutes = Number.isFinite(Number(rawMovie.durationMinutes))
    ? Number(rawMovie.durationMinutes)
    : 110;
  const duration = typeof rawMovie.duration === "string" && rawMovie.duration.trim() !== ""
    ? rawMovie.duration.trim()
    : `${durationMinutes} min`;
  const price = Number.isFinite(Number(rawMovie.price)) ? Number(rawMovie.price) : 0;

  return {
    id,
    name,
    year: rawMovie.year ?? "",
    category,
    categoryLabel,
    director: typeof rawMovie.director === "string" ? rawMovie.director.trim() : "",
    duration,
    durationMinutes,
    rating: typeof rawMovie.rating === "string" && rawMovie.rating.trim() !== "" ? rawMovie.rating.trim() : "NR",
    mood: typeof rawMovie.mood === "string" && rawMovie.mood.trim() !== "" ? rawMovie.mood.trim() : "thrilling",
    style: typeof rawMovie.style === "string" && rawMovie.style.trim() !== "" ? rawMovie.style.trim() : "real",
    price,
    image: typeof rawMovie.image === "string" ? rawMovie.image.trim() : "",
    description: typeof rawMovie.description === "string" ? rawMovie.description.trim() : ""
  };
}

// Merges primaryList (data.js) before secondaryList (movies.json); primaryList wins on ID or title conflicts.
function mergeMoviesWithPriority(primaryList, secondaryList) {
  const merged = [];
  const seenIds = new Set();
  const seenNames = new Set();

  function appendUniqueMovies(list) {
    if (!Array.isArray(list)) {
      return;
    }

    list.forEach((rawItem) => {
      const movie = normalizeMovieRecord(rawItem);
      if (!movie) {
        return;
      }

      const normalizedName = movie.name.toLowerCase();
      if (seenIds.has(movie.id) || seenNames.has(normalizedName)) {
        return;
      }

      seenIds.add(movie.id);
      seenNames.add(normalizedName);
      merged.push(movie);
    });
  }

  appendUniqueMovies(primaryList);
  appendUniqueMovies(secondaryList);

  return merged;
}

const primaryMoviesSource = typeof MOVIES_DATA !== "undefined" && Array.isArray(MOVIES_DATA)
  ? MOVIES_DATA
  : [];

let mergedMoviesCatalog = mergeMoviesWithPriority(primaryMoviesSource, []);
let moviesLoadState = { settled: false, jsonLoaded: false };
let moviesLoadPromise = null;
const moviesReadyListeners = [];

function getAllMovies() {
  return mergedMoviesCatalog.slice();
}

function getMoviesLoadState() {
  return { ...moviesLoadState };
}

function loadAllMovies() {
  if (moviesLoadPromise) {
    return moviesLoadPromise;
  }

  if (typeof fetch !== "function") {
    moviesLoadState = { settled: true, jsonLoaded: false };
    moviesLoadPromise = Promise.resolve(getAllMovies());
    return moviesLoadPromise;
  }

  moviesLoadPromise = fetch(MOVIES_JSON_PATH)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Failed to load ${MOVIES_JSON_PATH}: HTTP ${response.status}`);
      }
      return response.json();
    })
    .then((jsonMovies) => {
      if (!Array.isArray(jsonMovies)) {
        throw new Error(`${MOVIES_JSON_PATH} must contain a JSON array`);
      }
      mergedMoviesCatalog = mergeMoviesWithPriority(primaryMoviesSource, jsonMovies);
      moviesLoadState = { settled: true, jsonLoaded: true };
      return getAllMovies();
    })
    .catch((error) => {
      if (typeof console !== "undefined" && typeof console.warn === "function") {
        console.warn("Could not load movies.json; using data.js only.", error);
      }
      mergedMoviesCatalog = mergeMoviesWithPriority(primaryMoviesSource, []);
      moviesLoadState = { settled: true, jsonLoaded: false };
      return getAllMovies();
    })
    .finally(() => {
      if (!moviesLoadState.settled) {
        moviesLoadState = { settled: true, jsonLoaded: false };
      }
      const snapshot = getAllMovies();
      const stateSnapshot = getMoviesLoadState();
      while (moviesReadyListeners.length > 0) {
        const listener = moviesReadyListeners.shift();
        listener(snapshot, stateSnapshot);
      }
    });

  return moviesLoadPromise;
}

function onMoviesReady(callback) {
  if (typeof callback !== "function") {
    return;
  }

  if (moviesLoadState.settled) {
    callback(getAllMovies(), getMoviesLoadState());
    return;
  }

  moviesReadyListeners.push(callback);
  loadAllMovies();
}

if (typeof window !== "undefined") {
  loadAllMovies();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    normalizeMovieRecord,
    mergeMoviesWithPriority
  };
}
