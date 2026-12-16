const accountStatus = document.getElementById("account-status");
const reviewsList = document.getElementById("account-reviews");
const watchlistList = document.getElementById("account-watchlist");
const bookingsList = document.getElementById("account-bookings");

function showAccountMessage(message, isError = false) {
  if (!accountStatus) return;
  accountStatus.textContent = message;
  accountStatus.classList.toggle("is-error", isError);
}

function accountCard(title, description) {
  const article = document.createElement("article");
  article.className = "account-record";
  const heading = document.createElement("h3");
  heading.textContent = title;
  const text = document.createElement("p");
  text.textContent = description;
  article.append(heading, text);
  return article;
}

async function loadReviews() {
  const { reviews } = await LumiereAPI.get("/api/account/reviews");
  reviewsList.replaceChildren();
  reviews.forEach((review) => {
    const card = accountCard(`${review.title} · ${review.rating}/10`, review.review_text);
    const edit = document.createElement("button");
    edit.className = "btn btn-secondary";
    edit.textContent = "Edit";
    edit.addEventListener("click", async () => {
      const rating = Number(prompt("New rating (1–10):", review.rating));
      if (!Number.isInteger(rating) || rating < 1 || rating > 10) return;
      const reviewText = prompt("Edit your review:", review.review_text);
      if (!reviewText?.trim()) return;
      try { await LumiereAPI.put(`/api/account/reviews/${review.review_id}`, { rating, reviewText }); await loadReviews(); showAccountMessage("Review updated."); }
      catch (error) { showAccountMessage(error.message, true); }
    });
    const remove = document.createElement("button");
    remove.className = "btn btn-secondary";
    remove.textContent = "Delete";
    remove.addEventListener("click", async () => {
      if (!confirm(`Delete your review of ${review.title}?`)) return;
      try { await LumiereAPI.delete(`/api/account/reviews/${review.review_id}`); await loadReviews(); showAccountMessage("Review deleted."); }
      catch (error) { showAccountMessage(error.message, true); }
    });
    card.append(edit, remove);
    reviewsList.append(card);
  });
  if (!reviews.length) reviewsList.textContent = "You have not written any reviews yet.";
}

async function loadWatchlist() {
  const { watchlist } = await LumiereAPI.get("/api/account/watchlist");
  watchlistList.replaceChildren();
  watchlist.forEach((item) => {
    const card = accountCard(item.title, `Status: ${item.watch_status}`);
    const status = document.createElement("select");
    status.className = "select-field account-status-select";
    ["planned","watching","watched"].forEach((value) => {
      const option = document.createElement("option"); option.value = value; option.textContent = value;
      option.selected = value === item.watch_status; status.append(option);
    });
    status.addEventListener("change", async () => {
      try { await LumiereAPI.put(`/api/account/watchlist/${item.movie_id}`, { status: status.value }); await loadWatchlist(); showAccountMessage("Watchlist status updated."); }
      catch (error) { showAccountMessage(error.message, true); }
    });
    const remove = document.createElement("button"); remove.className="btn btn-secondary"; remove.textContent="Remove";
    remove.addEventListener("click", async () => {
      try { await LumiereAPI.delete(`/api/account/watchlist/${item.movie_id}`); await loadWatchlist(); showAccountMessage("Movie removed from watchlist."); }
      catch (error) { showAccountMessage(error.message, true); }
    });
    card.append(status,remove); watchlistList.append(card);
  });
  if (!watchlist.length) watchlistList.textContent = "Your watchlist is empty. Add a movie from the catalogue.";
}

async function loadBookings() {
  const { bookings } = await LumiereAPI.get("/api/account/bookings");
  bookingsList.replaceChildren();
  bookings.forEach((booking) => {
    const seatNames = booking.seats.map((seat) => seat.seatNumber).join(", ");
    const card = accountCard(`${booking.title} · ${new Date(booking.screening_at).toLocaleString()}`, `Hall: ${booking.hall_name} · Seats: ${seatNames} · ${booking.total_amount} KZT · ${booking.status}`);
    const status = document.createElement("select"); status.className="select-field account-status-select";
    ["reserved","confirmed","cancelled"].forEach((value) => { const option=document.createElement("option");option.value=value;option.textContent=value;option.selected=value===booking.status;status.append(option); });
    status.addEventListener("change", async () => {
      try { await LumiereAPI.put(`/api/account/bookings/${booking.booking_id}`, { status: status.value }); await loadBookings(); showAccountMessage("Booking status updated."); }
      catch (error) { showAccountMessage(error.message, true); }
    });
    const remove=document.createElement("button");remove.className="btn btn-secondary";remove.textContent="Delete";
    remove.addEventListener("click",async()=>{if(!confirm("Delete this booking?"))return;try{await LumiereAPI.delete(`/api/account/bookings/${booking.booking_id}`);await loadBookings();showAccountMessage("Booking deleted.");}catch(error){showAccountMessage(error.message,true);}});
    card.append(status,remove); bookingsList.append(card);
  });
  if (!bookings.length) bookingsList.textContent = "You have no bookings yet.";
}

async function setupBookingForm() {
  const form = document.getElementById("booking-create-form");
  const movieSelect = document.getElementById("booking-movie");
  if (!form || !movieSelect || form.dataset.ready === "true") return;
  const { movies } = await LumiereAPI.get("/api/movies?limit=250");
  movieSelect.replaceChildren();
  movies.forEach((movie) => {
    const option = document.createElement("option");
    option.value = movie.id;
    option.textContent = `${movie.name}${movie.year ? ` (${movie.year})` : ""}`;
    movieSelect.append(option);
  });
  form.dataset.ready = "true";
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const screening = document.getElementById("booking-screening").value;
      const screeningAt = new Date(screening);
      if (!Number.isFinite(screeningAt.getTime())) throw new Error("Choose a valid screening time.");
      await LumiereAPI.post("/api/account/bookings", {
        movieId: Number(movieSelect.value), screeningAt: screeningAt.toISOString(),
        hallName: document.getElementById("booking-hall").value.trim(),
        seats: [{ number: document.getElementById("booking-seat").value.trim().toUpperCase(), type: "standard", price: 2500 }]
      });
      form.reset();
      document.getElementById("booking-hall").value = "Main Hall";
      document.getElementById("booking-seat").value = "A1";
      await loadBookings();
      showAccountMessage("Booking created and saved to PostgreSQL.");
    } catch (error) { showAccountMessage(error.message, true); }
  });
}

async function loadAccount() {
  if (!window.lumiereApiAvailable) {
    showAccountMessage("Database server is offline. Start the project using Docker Compose to load account data.", true);
    document.getElementById("account-login")?.classList.add("is-hidden");
    return;
  }
  if (!window.lumiereUser) {
    showAccountMessage("Please log in to view and manage your account.", true);
    document.getElementById("account-login")?.classList.remove("is-hidden");
    return;
  }
  document.getElementById("account-login")?.classList.add("is-hidden");
  document.getElementById("account-welcome").textContent = `Welcome, ${window.lumiereUser.displayName}.`;
  try { await Promise.all([loadReviews(),loadWatchlist(),loadBookings(),setupBookingForm()]); showAccountMessage("Your account data is loaded from PostgreSQL."); }
  catch (error) { showAccountMessage(error.message, true); }
}

window.addEventListener("lumiere:auth-ready", loadAccount);
window.addEventListener("lumiere:auth-changed", loadAccount);
