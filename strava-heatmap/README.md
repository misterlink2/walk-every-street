# Strava Heatmap

A personal Strava activity heatmap with street coverage tracking for Minneapolis. See which streets you've run/biked and track your progress toward covering every street in the city.

![Node.js](https://img.shields.io/badge/Node.js-22+-green) ![SQLite](https://img.shields.io/badge/SQLite-via%20better--sqlite3-blue)

## Features

- 🗺️ **Activity Heatmap** — Visualize all your Strava activities on an interactive map
- 🏙️ **Street Coverage** — Track which Minneapolis streets you've completed
- 📊 **Coverage Stats** — See your completion percentage in real time
- 🔄 **Auto-sync** — Pull activities from Strava and recalculate coverage automatically

## Prerequisites

- [Node.js](https://nodejs.org/) v18+
- A [Strava API Application](https://www.strava.com/settings/api) (for Client ID & Secret)

## Setup

### 1. Clone the repo

```bash
git clone git@github.com:misterlink2/strava-heatmap.git
cd strava-heatmap
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment

```bash
cp .env.example .env
```

Edit `.env` with your values:

```
STRAVA_CLIENT_ID=your_client_id
STRAVA_CLIENT_SECRET=your_client_secret
SESSION_SECRET=some-random-secret-string
BASE_URL=http://localhost:3000
PORT=3000
```

> **Getting Strava API credentials:**
> 1. Go to [strava.com/settings/api](https://www.strava.com/settings/api)
> 2. Create an application (set the Authorization Callback Domain to `localhost`)
> 3. Copy the Client ID and Client Secret into your `.env`

### 4. Start the server

```bash
npm start
```

The app will:
1. Start on `http://localhost:3000`
2. **Automatically download Minneapolis street data** from OpenStreetMap (~64k streets) on first run
3. This initial load takes a minute or two — watch the console for progress

### 5. Connect your Strava account

1. Open `http://localhost:3000` in your browser
2. Click the Strava login button
3. Authorize the app
4. Your activities will sync automatically, and coverage will be calculated

## How It Works

- **Activities** are fetched from the Strava API and stored locally in SQLite (`data.db`)
- **Street data** is pulled from OpenStreetMap via the Overpass API for Minneapolis city boundaries
- **Coverage** is calculated by matching your activity GPS traces against OSM street nodes
- Everything is stored locally — no external database needed

## Project Structure

```
├── server.js        # Express app, routes, and API endpoints
├── strava.js        # Strava OAuth and activity sync
├── osm.js           # OpenStreetMap road data fetching via Overpass
├── coverage.js      # Street coverage calculation engine
├── db.js            # SQLite schema and prepared statements
├── public/          # Frontend (HTML/JS/CSS)
├── .env.example     # Environment variable template
└── data.db          # SQLite database (auto-created, gitignored)
```

## License

MIT
