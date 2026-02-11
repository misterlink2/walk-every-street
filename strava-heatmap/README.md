# Strava Heatmap

Visualize all your Strava activities as a heatmap on Leaflet.

## Setup

1. Create a Strava API app at https://www.strava.com/settings/api
   - Set callback URL to `http://localhost:3000/auth/strava/callback`
2. Copy `.env.example` to `.env` and fill in your credentials
3. `npm install`
4. `npm start`
5. Open http://localhost:3000

## Features

- Strava OAuth2 login
- Syncs all activities (paginated, handles rate limits)
- Stores data in SQLite (no re-fetching)
- Auto token refresh
- Full-screen heatmap with Leaflet + leaflet-heat
- Background sync with progress polling
