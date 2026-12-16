import "dotenv/config";
import express from "express";
import pg from "pg";
import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual
} from "node:crypto";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scrypt = promisify(scryptCallback);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const { Pool } = pg;

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required. Copy .env.example to .env first.");
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET must contain at least 32 characters.");
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
const isProduction = process.env.NODE_ENV === "production";
const cookieName = "lumiere_session";
const sessionLifetimeSeconds = 60 * 60 * 24 * 7;

app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));

function sign(value) {
  return createHmac("sha256", process.env.SESSION_SECRET).update(value).digest("base64url");
}

function makeSession(userId) {
  const payload = Buffer.from(JSON.stringify({
    userId,
    expiresAt: Math.floor(Date.now() / 1000) + sessionLifetimeSeconds
  })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function readSession(token) {
  if (!token || typeof token !== "string") return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!Number.isInteger(value.userId) || value.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    return value;
  } catch {
    return null;
  }
}

function setSessionCookie(res, userId) {
  res.cookie(cookieName, makeSession(userId), {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: sessionLifetimeSeconds * 1000
  });
}

function clearSessionCookie(res) {
  res.clearCookie(cookieName, { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/" });
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((part) => {
    const index = part.indexOf("=");
    if (index < 0) return ["", ""];
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
}

async function currentUser(req) {
  const token = parseCookies(req.headers.cookie)[cookieName];
  const session = readSession(token);
  if (!session) return null;
  const { rows } = await pool.query(
    `SELECT u.user_id, u.username, u.email, CONCAT_WS(' ',p.given_name,p.family_name) AS display_name, p.preferred_language
       FROM user_accounts u JOIN user_profiles p USING (user_id)
      WHERE u.user_id = $1 AND u.is_active = TRUE`,
    [session.userId]
  );
  return rows[0] ?? null;
}

async function requireUser(req, res, next) {
  try {
    req.user = await currentUser(req);
    if (!req.user) return res.status(401).json({ error: "Sign in to continue." });
    next();
  } catch (error) { next(error); }
}

function publicUser(user) {
  return {
    id: user.user_id,
    username: user.username,
    email: user.email,
    displayName: user.display_name,
    preferredLanguage: user.preferred_language
  };
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${Buffer.from(derived).toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const [algorithm, saltHex, hashHex] = String(stored).split("$");
  if (algorithm !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = Buffer.from(await scrypt(password, Buffer.from(saltHex, "hex"), expected.length));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function validId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

app.get("/api/health", async (_req, res, next) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch (error) { next(error); }
});

app.get("/api/auth/me", async (req, res, next) => {
  try {
    const user = await currentUser(req);
    res.json({ user: user ? publicUser(user) : null });
  } catch (error) { next(error); }
});

app.post("/api/auth/signup", async (req, res, next) => {
  const username = String(req.body?.username ?? "").trim();
    const displayName = String(req.body?.displayName ?? username).trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const [givenName, ...familyParts] = displayName.split(/\s+/);
  const familyName = familyParts.join(" ") || givenName;
  if (!/^[\p{L}\p{N}_.-]{3,32}$/u.test(username)) return res.status(400).json({ error: "Username must be 3–32 letters, digits, dots, underscores, or hyphens." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: "Enter a valid email address." });
  if (password.length < 10 || password.length > 200) return res.status(400).json({ error: "Password must contain 10–200 characters." });
  if (displayName.length < 1 || displayName.length > 100) return res.status(400).json({ error: "Display name must contain 1–100 characters." });
  if (givenName.length > 50 || familyName.length > 50) return res.status(400).json({ error: "Each name part must be 50 characters or fewer." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const passwordHash = await hashPassword(password);
    const { rows } = await client.query(
      `INSERT INTO user_accounts (username, email, password_hash)
       VALUES ($1, $2, $3) RETURNING user_id, username, email`,
      [username, email, passwordHash]
    );
    const account = rows[0];
    await client.query("INSERT INTO user_profiles (user_id, given_name, family_name) VALUES ($1, $2, $3)", [account.user_id, givenName, familyName]);
    await client.query("COMMIT");
    setSessionCookie(res, account.user_id);
    res.status(201).json({ user: { id: account.user_id, username: account.username, email: account.email, displayName, preferredLanguage: "en" } });
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") return res.status(409).json({ error: "That username or email is already registered." });
    next(error);
  } finally { client.release(); }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    const { rows } = await pool.query(
      `SELECT u.user_id, u.username, u.email, u.password_hash, CONCAT_WS(' ',p.given_name,p.family_name) AS display_name, p.preferred_language
         FROM user_accounts u JOIN user_profiles p USING (user_id)
        WHERE LOWER(u.email) = $1 AND u.is_active = TRUE`, [email]
    );
    const user = rows[0];
    if (!user || !(await verifyPassword(password, user.password_hash))) return res.status(401).json({ error: "Email or password is incorrect." });
    setSessionCookie(res, user.user_id);
    res.json({ user: publicUser(user) });
  } catch (error) { next(error); }
});

app.post("/api/auth/logout", (_req, res) => { clearSessionCookie(res); res.json({ ok: true }); });

app.get("/api/movies", async (req, res, next) => {
  try {
    const query = String(req.query.q ?? "").trim().slice(0, 120);
    const genre = String(req.query.genre ?? "").trim().slice(0, 60);
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 250);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const { rows } = await pool.query(
      `SELECT m.movie_id AS id, m.title AS name, m.release_date, EXTRACT(YEAR FROM m.release_date)::INTEGER AS year,
              m.overview AS description, m.runtime_minutes AS duration_minutes, m.vote_average::FLOAT AS rating,
              m.vote_count, m.popularity::FLOAT AS popularity, m.poster_path, m.backdrop_path, m.trailer_key,
              d.full_name AS director,
              COALESCE(array_agg(DISTINCT g.name) FILTER (WHERE g.name IS NOT NULL), '{}') AS genres
         FROM movies m
         LEFT JOIN directors d ON d.director_id = m.director_id
         LEFT JOIN movie_genres mg ON mg.movie_id = m.movie_id
         LEFT JOIN genres g ON g.genre_id = mg.genre_id
        WHERE ($1 = '' OR m.title ILIKE '%' || $1 || '%' OR d.full_name ILIKE '%' || $1 || '%')
          AND ($2 = '' OR EXISTS (SELECT 1 FROM movie_genres mg2 JOIN genres g2 USING (genre_id) WHERE mg2.movie_id=m.movie_id AND LOWER(g2.name)=LOWER($2)))
        GROUP BY m.movie_id, d.full_name
        ORDER BY m.popularity DESC, m.title
        LIMIT $3 OFFSET $4`, [query, genre, limit, offset]
    );
    res.json({ movies: rows, limit, offset });
  } catch (error) { next(error); }
});

app.get("/api/movies/:id", async (req, res, next) => {
  try {
    const id = validId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid movie id." });
    const { rows } = await pool.query(
      `SELECT m.movie_id AS id, m.title, m.original_title, m.overview, m.release_date, m.runtime_minutes,
              m.vote_average, m.vote_count, m.poster_path, m.backdrop_path, m.trailer_key, d.full_name AS director,
              COALESCE(array_agg(DISTINCT g.name) FILTER (WHERE g.name IS NOT NULL), '{}') AS genres,
              COALESCE(json_agg(DISTINCT jsonb_build_object('name',a.full_name,'character',ma.character_name)) FILTER (WHERE a.actor_id IS NOT NULL), '[]') AS cast_members
         FROM movies m LEFT JOIN directors d USING (director_id)
         LEFT JOIN movie_genres mg USING (movie_id) LEFT JOIN genres g USING (genre_id)
         LEFT JOIN movie_actors ma USING (movie_id) LEFT JOIN actors a USING (actor_id)
        WHERE m.movie_id=$1 GROUP BY m.movie_id,d.full_name`, [id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Movie not found." });
    res.json({ movie: rows[0] });
  } catch (error) { next(error); }
});

app.get("/api/movies/:id/reviews", async (req, res, next) => {
  try {
    const id = validId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid movie id." });
    const { rows } = await pool.query(
      `SELECT r.review_id, r.rating, r.review_text, r.created_at, u.username, u.user_id
         FROM reviews r JOIN user_accounts u USING (user_id)
        WHERE r.movie_id=$1 ORDER BY r.created_at DESC`, [id]
    );
    res.json({ reviews: rows });
  } catch (error) { next(error); }
});

app.post("/api/movies/:id/reviews", requireUser, async (req, res, next) => {
  try {
    const movieId = validId(req.params.id);
    const rating = Number(req.body?.rating);
    const reviewText = String(req.body?.reviewText ?? "").trim();
    if (!movieId) return res.status(400).json({ error: "Invalid movie id." });
    if (!Number.isInteger(rating) || rating < 1 || rating > 10) return res.status(400).json({ error: "Rating must be an integer from 1 to 10." });
    if (!reviewText || reviewText.length > 2000) return res.status(400).json({ error: "Review text must contain 1–2000 characters." });
    const { rows } = await pool.query(
      `INSERT INTO reviews (user_id,movie_id,rating,review_text) VALUES ($1,$2,$3,$4)
       RETURNING review_id,rating,review_text,created_at`, [req.user.user_id,movieId,rating,reviewText]
    );
    res.status(201).json({ review: { ...rows[0], username: req.user.username, user_id: req.user.user_id } });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "You have already reviewed this movie. Edit your existing review." });
    if (error.code === "23503") return res.status(404).json({ error: "Movie not found." });
    next(error);
  }
});

app.get("/api/account/reviews", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.review_id,r.movie_id,m.title,r.rating,r.review_text,r.created_at,r.updated_at
         FROM reviews r JOIN movies m USING (movie_id) WHERE r.user_id=$1 ORDER BY r.updated_at DESC`, [req.user.user_id]
    );
    res.json({ reviews: rows });
  } catch (error) { next(error); }
});

app.put("/api/account/reviews/:id", requireUser, async (req, res, next) => {
  try {
    const id = validId(req.params.id), rating = Number(req.body?.rating), text = String(req.body?.reviewText ?? "").trim();
    if (!id || !Number.isInteger(rating) || rating < 1 || rating > 10 || !text || text.length > 2000) return res.status(400).json({ error: "Provide a rating from 1 to 10 and review text up to 2000 characters." });
    const { rows } = await pool.query(
      `UPDATE reviews SET rating=$1,review_text=$2,updated_at=NOW() WHERE review_id=$3 AND user_id=$4
       RETURNING review_id,rating,review_text,updated_at`, [rating,text,id,req.user.user_id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Review not found." });
    res.json({ review: rows[0] });
  } catch (error) { next(error); }
});

app.delete("/api/account/reviews/:id", requireUser, async (req, res, next) => {
  try {
    const id = validId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid review id." });
    const result = await pool.query("DELETE FROM reviews WHERE review_id=$1 AND user_id=$2", [id,req.user.user_id]);
    if (!result.rowCount) return res.status(404).json({ error: "Review not found." });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get("/api/account/watchlist", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT w.movie_id,m.title,w.watch_status,w.added_at,w.updated_at
         FROM watchlist_items w JOIN movies m USING (movie_id) WHERE w.user_id=$1 ORDER BY w.updated_at DESC`, [req.user.user_id]
    );
    res.json({ watchlist: rows });
  } catch (error) { next(error); }
});

app.post("/api/account/watchlist", requireUser, async (req, res, next) => {
  try {
    const movieId = validId(req.body?.movieId);
    const status = String(req.body?.status ?? "planned");
    if (!movieId || !["planned","watching","watched"].includes(status)) return res.status(400).json({ error: "Choose a valid movie and status." });
    const { rows } = await pool.query(
      `INSERT INTO watchlist_items (user_id,movie_id,watch_status) VALUES ($1,$2,$3)
       ON CONFLICT (user_id,movie_id) DO UPDATE SET watch_status=EXCLUDED.watch_status,updated_at=NOW()
       RETURNING user_id,movie_id,watch_status,added_at,updated_at`, [req.user.user_id,movieId,status]
    );
    res.status(201).json({ item: rows[0] });
  } catch (error) {
    if (error.code === "23503") return res.status(404).json({ error: "Movie not found." });
    next(error);
  }
});

app.put("/api/account/watchlist/:movieId", requireUser, async (req, res, next) => {
  try {
    const movieId = validId(req.params.movieId), status = String(req.body?.status ?? "");
    if (!movieId || !["planned","watching","watched"].includes(status)) return res.status(400).json({ error: "Choose a valid status." });
    const { rows } = await pool.query(
      `UPDATE watchlist_items SET watch_status=$1,updated_at=NOW() WHERE movie_id=$2 AND user_id=$3 RETURNING movie_id,watch_status,updated_at`,
      [status,movieId,req.user.user_id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Watchlist item not found." });
    res.json({ item: rows[0] });
  } catch (error) { next(error); }
});

app.delete("/api/account/watchlist/:movieId", requireUser, async (req, res, next) => {
  try {
    const movieId = validId(req.params.movieId);
    if (!movieId) return res.status(400).json({ error: "Invalid movie id." });
    const result = await pool.query("DELETE FROM watchlist_items WHERE movie_id=$1 AND user_id=$2", [movieId,req.user.user_id]);
    if (!result.rowCount) return res.status(404).json({ error: "Watchlist item not found." });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get("/api/account/bookings", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT b.booking_id,b.movie_id,m.title,b.screening_at,b.hall_name,b.status,b.total_amount,b.created_at,
              COALESCE(json_agg(jsonb_build_object('seatNumber',s.seat_number,'seatType',s.seat_type,'seatPrice',s.seat_price)) FILTER (WHERE s.seat_number IS NOT NULL),'[]') AS seats
         FROM bookings b JOIN movies m USING (movie_id) LEFT JOIN booking_seats s USING (booking_id)
        WHERE b.user_id=$1 GROUP BY b.booking_id,m.title ORDER BY b.screening_at DESC`, [req.user.user_id]
    );
    res.json({ bookings: rows });
  } catch (error) { next(error); }
});

app.post("/api/account/bookings", requireUser, async (req, res, next) => {
  const movieId = validId(req.body?.movieId);
  const screeningAt = new Date(req.body?.screeningAt);
  const hallName = String(req.body?.hallName ?? "Main Hall").trim();
  const seats = Array.isArray(req.body?.seats) ? req.body.seats : [];
  if (!movieId || !Number.isFinite(screeningAt.getTime()) || screeningAt <= new Date() || !hallName || hallName.length > 80 || seats.length < 1 || seats.length > 10) {
    return res.status(400).json({ error: "Choose a movie, future screening, hall, and 1–10 seats." });
  }
  const normalizedSeats = seats.map((seat) => ({
    number: String(seat?.number ?? "").trim().toUpperCase(),
    type: String(seat?.type ?? "standard"),
    price: Number(seat?.price ?? 2500)
  }));
  if (normalizedSeats.some((seat) => !/^[A-Z]{1,2}[0-9]{1,2}$/.test(seat.number) || !["standard","vip","accessible"].includes(seat.type) || !Number.isFinite(seat.price) || seat.price < 0) || new Set(normalizedSeats.map((seat) => seat.number)).size !== normalizedSeats.length) {
    return res.status(400).json({ error: "Seat numbers must be unique (for example A1); each seat must have a valid type and non-negative price." });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const total = normalizedSeats.reduce((sum, seat) => sum + seat.price, 0);
    const { rows } = await client.query(
      `INSERT INTO bookings(user_id,movie_id,screening_at,hall_name,total_amount)
       VALUES($1,$2,$3,$4,$5) RETURNING booking_id`, [req.user.user_id,movieId,screeningAt,hallName,total]
    );
    for (const seat of normalizedSeats) await client.query(
      "INSERT INTO booking_seats(booking_id,seat_number,seat_type,seat_price) VALUES($1,$2,$3,$4)",
      [rows[0].booking_id,seat.number,seat.type,seat.price]
    );
    await client.query("COMMIT");
    res.status(201).json({ bookingId: rows[0].booking_id, totalAmount: total });
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23503") return res.status(404).json({ error: "Movie not found." });
    next(error);
  } finally { client.release(); }
});

app.put("/api/account/bookings/:id", requireUser, async (req, res, next) => {
  try {
    const id = validId(req.params.id), status = String(req.body?.status ?? "");
    if (!id || !["reserved","confirmed","cancelled"].includes(status)) return res.status(400).json({ error: "Invalid booking status." });
    const { rows } = await pool.query(
      `UPDATE bookings SET status=$1,updated_at=NOW() WHERE booking_id=$2 AND user_id=$3 RETURNING booking_id,status,updated_at`,
      [status,id,req.user.user_id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Booking not found." });
    res.json({ booking: rows[0] });
  } catch (error) { next(error); }
});

app.delete("/api/account/bookings/:id", requireUser, async (req, res, next) => {
  try {
    const id = validId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid booking id." });
    const result = await pool.query("DELETE FROM bookings WHERE booking_id=$1 AND user_id=$2", [id,req.user.user_id]);
    if (!result.rowCount) return res.status(404).json({ error: "Booking not found." });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.use(express.static(projectRoot, { extensions: ["html"] }));

app.use((error, _req, res, _next) => {
  console.error(error);
  if (res.headersSent) return;
  if (error.code === "23505") return res.status(409).json({ error: "This record already exists." });
  if (error.code === "23514" || error.code === "22P02") return res.status(400).json({ error: "The submitted values do not satisfy the database rules." });
  res.status(500).json({ error: "The server could not complete the request. Check the database and server log." });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Lumière Cinema is listening on http://localhost:${port}`));
