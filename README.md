# Lumière Cinema — DBMS Final Project

A full-stack movie catalogue and cinema activity demo built on the original Lumière Cinema student website. The app uses Node.js + Express, PostgreSQL, and TMDB's API. Users can register/sign in, explore the database-backed catalogue, save films, write reviews, and create/manage reservations.

## Requirements

- Docker Desktop with Docker Compose, or PostgreSQL 16+ and Node.js 20+
- A TMDB API Read Access Token for importing movie metadata and YouTube trailer keys

## Quick start with Docker

1. Copy `.env.example` to `.env`.
2. Set `APP_DB_PASSWORD`, `POSTGRES_ADMIN_PASSWORD`, and a random `SESSION_SECRET` of at least 32 characters. Use simple letters and digits in the database password because it is included in a connection URL.
3. Put your TMDB API Read Access Token in `TMDB_ACCESS_TOKEN`.
4. Start the PostgreSQL service and the web server:

   ```powershell
   docker compose up --build -d
   ```

   PostgreSQL creates the schema and the limited `lumiere_app` login on its first start. The application connects as `lumiere_app`, not as the `postgres` superuser.

5. Import movie data and generate the synthetic project/demo records:

   ```powershell
   docker compose exec app npm run db:import:tmdb
   docker compose exec app npm run db:seed
   ```

6. Open `http://localhost:3000`. Check the service at `http://localhost:3000/api/health`.

The TMDB importer defaults to ten pages (up to 200 popular movies). The import can take a few minutes because each movie's credits and trailer data are fetched. The first import is required before the seed command because sample reviews, watchlist items, and bookings refer to movies in the catalogue.

## Without Docker

Create an empty database and apply `database/schema.sql` as an administrator. Create `lumiere_app` and grant its table/sequence privileges using `database/security.sql` (replace the password placeholder locally). Copy `.env.example` to `.env` and set `DATABASE_URL` to the dedicated project user. Then run:

```powershell
npm install
npm run db:import:tmdb
npm run db:seed
npm start
```

The `DATABASE_URL` used by the app must belong to `lumiere_app`; do not use the PostgreSQL superuser in the web application.

## Project files and execution order

1. `database/schema.sql` — 12 relational tables, constraints, indexes, and three SQL functions.
2. `database/02-create-app-role.sh` — Docker first-run script creating the restricted runtime DB login.
3. `npm run db:import:tmdb` — imports the external movie catalogue and credits.
4. `npm run db:seed` — creates 120 synthetic user profiles, user reviews, watchlist entries, and cinema bookings/seats.
5. `database/queries.sql` — table inventory, joins, aggregate reports, subqueries, and function calls.

## Application features

- Account registration and login by email/password. Passwords are stored using Node's scrypt key derivation; a signed, HTTP-only session cookie is used.
- Movie catalogue read from PostgreSQL, with search, database-backed watchlist, reviews, TMDB poster/synopsis metadata, and an in-page YouTube trailer player where a trailer is supplied by TMDB.
- Account page with create/read/update/delete operations on reviews, watchlist items, and bookings.
- Booking seats use a composite key and are deleted with their parent booking.
- If served from GitHub Pages without the Express server, the old static catalogue remains available, but database accounts and CRUD are unavailable. Run the full application through Docker or Node to demonstrate the live database connection.

## SQL report material

- `database/queries.sql` contains three aggregate queries, three subquery examples, a multi-table join, and calls to all three functions.
- `database/schema.sql` contains the complete DDL and function definitions.
- `database/security.sql` contains manual-role setup for a non-Docker PostgreSQL installation.
- `docs/ER_DIAGRAM.md` contains the ER diagram source.
- `docs/FINAL_PROJECT_REPORT.md` contains the project report draft and defense outline.

TMDB attribution is provided on `credits.html`. See [TMDB's API FAQ](https://developer.themoviedb.org/docs/faq) for attribution requirements.
