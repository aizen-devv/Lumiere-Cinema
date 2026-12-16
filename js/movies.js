function initMoviesCatalog() {
  const grid = document.getElementById("movies-grid");
  const emptyState = document.getElementById("empty-state");
  const summary = document.getElementById("results-summary");
  const search = document.getElementById("movie-search");
  const sort = document.getElementById("movie-sort");
  const filters = document.querySelectorAll("#genre-filters .filter-btn");
  const reset = document.getElementById("reset-filters-btn");

  if (!grid || !emptyState || !summary || typeof getAllMovies !== "function") {
    return;
  }

  let category = "all";
  let query = "";
  let order = "default";
  let databaseMovies = null;

  let trailerDialog = document.getElementById("trailer-dialog");
  if (!trailerDialog) {
    trailerDialog = document.createElement("dialog");
    trailerDialog.id = "trailer-dialog";
    trailerDialog.className = "trailer-dialog";
    trailerDialog.innerHTML = '<div class="trailer-dialog-inner"><button type="button" class="auth-close" aria-label="Close trailer">×</button><iframe title="Movie trailer" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>';
    document.body.appendChild(trailerDialog);
    trailerDialog.querySelector("button").addEventListener("click", () => trailerDialog.close());
    trailerDialog.addEventListener("click", (event) => { if (event.target === trailerDialog) trailerDialog.close(); });
    trailerDialog.addEventListener("close", () => { trailerDialog.querySelector("iframe").src = "about:blank"; });
  }

  function getMovies() {
    let movies = databaseMovies || getAllMovies();

    // фильтр
    if (category === "watchlist") {
      const savedIds = getSavedMovieIds();
      movies = movies.filter((movie) => savedIds.includes(movie.id));
    } else if (category !== "all") {
      movies = movies.filter((movie) => movie.category === category);
    }

    // поиск
    const searchText = query.trim().toLowerCase();
    if (searchText !== "") {
      movies = movies.filter((movie) => {
        const movieText = (movie.name + " " + movie.director + " " + movie.description).toLowerCase();
        return movieText.includes(searchText);
      });
    }

    // сортировка
    if (order === "price-asc") {
      movies.sort((a, b) => a.price - b.price);
    } else if (order === "price-desc") {
      movies.sort((a, b) => b.price - a.price);
    } else if (order === "name-asc") {
      movies.sort((a, b) => a.name.localeCompare(b.name));
    } else if (order === "name-desc") {
      movies.sort((a, b) => b.name.localeCompare(a.name));
    }

    return movies;
  }

  async function toggleWatchlist(movie) {
    const savedIds = getSavedMovieIds();
    const isSaved = savedIds.includes(movie.id);
    if (window.lumiereApiAvailable && window.lumiereUser && window.LumiereAPI && Number.isInteger(Number(movie.id))) {
      try {
        if (isSaved) await LumiereAPI.delete(`/api/account/watchlist/${movie.id}`);
        else await LumiereAPI.post("/api/account/watchlist", { movieId: Number(movie.id), status: "planned" });
        const changed = isSaved ? savedIds.filter((id) => id !== movie.id) : [...savedIds, movie.id];
        localStorage.setItem(STORAGE_KEYS.savedMovies, JSON.stringify(changed));
        updateSavedBadge(); render();
      } catch (error) { alert(error.message); }
      return;
    }
    if (window.lumiereApiAvailable && window.LumiereAPI && !window.lumiereUser) {
      document.getElementById("auth-dialog")?.showModal();
      alert("Log in to save movies to your database-backed watchlist.");
      return;
    }
    let updatedSavedIds = savedIds;

    if (isSaved) {
      updatedSavedIds = savedIds.filter((id) => id !== movie.id);
    } else {
      updatedSavedIds.push(movie.id);
    }

    localStorage.setItem(STORAGE_KEYS.savedMovies, JSON.stringify(updatedSavedIds));
    updateSavedBadge();
    render();
  }

  function createCard(movie, savedIds) {
    const card = document.createElement("article");
    card.className = "movie-card";

    const media = document.createElement("div");
    media.className = "movie-card-media";

    const image = document.createElement("img");
    image.src = movie.image;
    image.alt = movie.name + " film still";
    image.loading = "lazy";

    const genre = document.createElement("span");
    genre.className = "movie-genre-pill";
    genre.textContent = movie.categoryLabel;

    const rating = document.createElement("span");
    rating.className = "movie-rating-pill";
    rating.textContent = movie.rating;

    media.appendChild(image);
    media.appendChild(genre);
    media.appendChild(rating);

    const body = document.createElement("div");
    body.className = "movie-card-body";

    const meta = document.createElement("div");
    meta.className = "movie-meta";

    const director = document.createElement("span");
    director.textContent = movie.director;

    const duration = document.createElement("span");
    duration.textContent = [movie.year, movie.duration].filter(Boolean).join(" · ");

    meta.appendChild(director);
    meta.appendChild(duration);

    const title = document.createElement("h2");
    title.className = "movie-title";
    title.textContent = movie.name;

    const description = document.createElement("p");
    description.className = "movie-description";
    description.textContent = movie.description;

    const footer = document.createElement("div");
    footer.className = "movie-card-footer";

    const price = document.createElement("span");
    price.className = "movie-price";
    price.textContent = formatPriceKzt(movie.price);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "fav-btn";

    const isSaved = savedIds.includes(movie.id);
    if (isSaved) {
      button.classList.add("is-saved");
      button.textContent = "✓ In Watchlist";
      button.setAttribute("aria-pressed", "true");
    } else {
      button.textContent = "+ Watchlist";
      button.setAttribute("aria-pressed", "false");
    }

    button.addEventListener("click", () => toggleWatchlist(movie));

    const details = document.createElement("div");
    details.className = "movie-extra-actions";
    if (movie.trailer_key) {
      const trailer = document.createElement("button");
      trailer.type = "button";
      trailer.className = "movie-trailer-link";
      trailer.textContent = "▶ Trailer";
      trailer.addEventListener("click", () => {
        const frame = trailerDialog.querySelector("iframe");
        frame.title = `Trailer: ${movie.name}`;
        frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(movie.trailer_key)}?autoplay=1&rel=0`;
        trailerDialog.showModal();
      });
      details.appendChild(trailer);
    }
    if (window.lumiereApiAvailable && window.LumiereAPI) {
      const reviewButton = document.createElement("button");
      reviewButton.type = "button";
      reviewButton.className = "movie-trailer-link";
      reviewButton.textContent = "Reviews";
      reviewButton.addEventListener("click", async () => {
        try {
          const { reviews } = await LumiereAPI.get(`/api/movies/${movie.id}/reviews`);
          const summary = reviews.length
            ? reviews.slice(0, 8).map((review) => `${review.username} — ${review.rating}/10\n${review.review_text}`).join("\n\n")
            : "No reviews yet.";
          const ratingText = prompt(`${summary}\n\nWrite your review (leave blank to only read):`);
          if (ratingText?.trim()) {
            const rating = Number(prompt("Give this movie a rating from 1 to 10:"));
            await LumiereAPI.post(`/api/movies/${movie.id}/reviews`, { rating, reviewText: ratingText.trim() });
            alert("Review saved to PostgreSQL.");
          }
        } catch (error) { alert(error.message); }
      });
      details.appendChild(reviewButton);
    }

    footer.appendChild(price);
    footer.appendChild(button);

    body.appendChild(meta);
    body.appendChild(title);
    body.appendChild(description);
    body.appendChild(footer);
    if (details.childElementCount) body.appendChild(details);

    card.appendChild(media);
    card.appendChild(body);

    return card;
  }

  function render() {
    const movies = getMovies();
    const savedIds = getSavedMovieIds();

    grid.replaceChildren();

    let movieWord = "movies";
    if (movies.length === 1) {
      movieWord = "movie";
    }
    summary.textContent = "Showing " + movies.length + " " + movieWord;

    if (movies.length === 0) {
      grid.classList.add("is-hidden");
      emptyState.classList.remove("is-hidden");
    } else {
      grid.classList.remove("is-hidden");
      emptyState.classList.add("is-hidden");
    }

    movies.forEach((movie) => {
      const card = createCard(movie, savedIds);
      grid.appendChild(card);
    });
  }

  // поиск при вводе
  if (search) {
    search.addEventListener("input", () => {
      query = search.value;
      render();
    });
  }

  // выбор сортировки
  if (sort) {
    sort.addEventListener("change", () => {
      order = sort.value;
      render();
    });
  }

  // выбор категории
  filters.forEach((button) => {
    button.addEventListener("click", () => {
      category = button.dataset.category;
      if (!category) {
        category = "all";
      }

      filters.forEach((item) => {
        if (item === button) {
          item.classList.add("active");
        } else {
          item.classList.remove("active");
        }
      });

      render();
    });
  });

  if (reset) {
    reset.addEventListener("click", () => {
      category = "all";
      query = "";
      order = "default";

      if (search) {
        search.value = "";
      }

      if (sort) {
        sort.value = "default";
      }

      filters.forEach((button) => {
        if (button.dataset.category === "all") {
          button.classList.add("active");
        } else {
          button.classList.remove("active");
        }
      });

      render();
    });
  }

  render();

  window.addEventListener("lumiere:auth-ready", async (event) => {
    if (!window.lumiereApiAvailable || !window.LumiereAPI) { render(); return; }
    try {
      const catalog = await LumiereAPI.get("/api/movies?limit=250");
      if (Array.isArray(catalog.movies) && catalog.movies.length) {
        databaseMovies = catalog.movies.map((movie, index) => {
          const genres = Array.isArray(movie.genres) ? movie.genres : [];
          const image = movie.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : "images/movie-interstellar-2014.jpg";
          return {
            id: Number(movie.id), name: movie.name, year: movie.year || "",
            category: (genres[0] || "other").toLowerCase().replace(/[^a-z0-9]+/g, "-"),
            categoryLabel: genres.join(" / ") || "Other", director: movie.director || "Director not listed",
            duration: movie.duration_minutes ? `${movie.duration_minutes} min` : "Runtime unknown",
            durationMinutes: Number(movie.duration_minutes) || 110, rating: Number(movie.rating || 0).toFixed(1),
            mood: "thrilling", style: "real", price: 2500 + (index % 4) * 300,
            image, description: movie.description || "No synopsis is available.", trailer_key: movie.trailer_key || ""
          };
        });
      }
      if (event.detail) {
        const { watchlist } = await LumiereAPI.get("/api/account/watchlist");
        localStorage.setItem(STORAGE_KEYS.savedMovies, JSON.stringify(watchlist.map((item) => Number(item.movie_id))));
      }
      updateSavedBadge(); render();
    } catch (error) { console.warn("Could not load the saved watchlist.", error); }
  });
  window.addEventListener("lumiere:auth-changed", (event) => {
    if (!event.detail) localStorage.setItem(STORAGE_KEYS.savedMovies, "[]");
    updateSavedBadge(); render();
  });

  if (typeof onMoviesReady === "function") {
    onMoviesReady((_movies, state) => {
      if (state.jsonLoaded) {
        render();
      }
    });
  }
}

initMoviesCatalog();
