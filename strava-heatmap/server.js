require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const polyline = require('@mapbox/polyline');
const db = require('./db');
const strava = require('./strava');
const osm = require('./osm');
const coverage = require('./coverage');

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const CLIENT_ID = process.env.STRAVA_CLIENT_ID;
const CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET;
const SESSION_SECRET = process.env.SESSION_SECRET || 'change-me-in-production';

app.use(express.json());
app.use(session({ secret: SESSION_SECRET, resave: false, saveUninitialized: false, cookie: { maxAge: 30 * 24 * 60 * 60 * 1000 } }));
app.use(express.static(path.join(__dirname, 'public')));

// Auth routes
app.get('/auth/strava', (req, res) => {
  if (!CLIENT_ID) return res.status(500).send('STRAVA_CLIENT_ID not configured');
  res.redirect(strava.getAuthUrl(BASE_URL, CLIENT_ID));
});

app.get('/auth/strava/callback', async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) return res.status(400).send('Missing code');
    const data = await strava.exchangeToken(code, CLIENT_ID, CLIENT_SECRET);
    const athlete = data.athlete;
    const row = db.upsertUser.get({
      strava_id: athlete.id,
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      token_expires_at: data.expires_at,
      firstname: athlete.firstname || '',
      lastname: athlete.lastname || ''
    });
    req.session.userId = row.id;
    strava.syncActivities(row.id, CLIENT_ID, CLIENT_SECRET);
    res.redirect('/');
  } catch (err) {
    console.error('Auth callback error:', err);
    res.status(500).send('Authentication failed');
  }
});

app.get('/auth/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/');
});

// API routes
app.get('/api/me', (req, res) => {
  if (!req.session.userId) return res.json({ loggedIn: false });
  const user = db.getUser.get(req.session.userId);
  if (!user) return res.json({ loggedIn: false });
  const count = db.getActivityCount.get(user.id);
  const sync = strava.getSyncStatus(user.id);
  res.json({ loggedIn: true, firstname: user.firstname, lastname: user.lastname, activityCount: count.count, sync });
});

app.post('/api/sync', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
  res.json({ started: true });
  await strava.syncActivities(req.session.userId, CLIENT_ID, CLIENT_SECRET);
  // Auto-trigger coverage recalculation after sync if roads are loaded
  const city = 'Minneapolis';
  const streetCount = db.getOsmStreetCount.get(city);
  if (streetCount && streetCount.count > 0) {
    console.log('Auto-recalculating coverage after sync...');
    coverage.calculateCoverage(req.session.userId, city);
  }
});

app.get('/api/heatmap', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
  const activities = db.getActivities.all(req.session.userId);
  const lines = [];
  for (const a of activities) {
    if (!a.summary_polyline) continue;
    try {
      const decoded = polyline.decode(a.summary_polyline);
      if (decoded.length > 1) lines.push(decoded);
    } catch (e) { /* skip bad polylines */ }
  }
  res.json(lines);
});

// Coverage endpoints
app.get('/api/coverage/status', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
  const city = 'Minneapolis';
  const loadStatus = osm.getLoadStatus(city);
  const streetCount = db.getOsmStreetCount.get(city);
  const stats = db.getStreetCompletionStats.get(req.session.userId, city);
  const roadsLoaded = (streetCount?.count || 0) > 0;
  res.json({
    city,
    roads_loaded: roadsLoaded,
    total_streets: streetCount?.count || 0,
    completed_streets: stats?.completed_streets || 0,
    percentage: roadsLoaded && stats?.total_streets > 0
      ? parseFloat(((stats.completed_streets || 0) / stats.total_streets * 100).toFixed(1))
      : 0,
    loading: loadStatus.loading,
    loadError: loadStatus.error || null,
  });
});

app.post('/api/coverage/load', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
  const city = 'Minneapolis';
  const status = osm.getLoadStatus(city);
  if (status.loading) return res.json({ started: false, message: 'Already loading' });
  res.json({ started: true });
  try {
    await osm.loadRoads(city);
    coverage.calculateCoverage(req.session.userId, city);
  } catch (err) {
    console.error('Coverage load error:', err);
  }
});

app.post('/api/coverage/calculate', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
  const city = 'Minneapolis';
  const result = coverage.calculateCoverage(req.session.userId, city);
  res.json(result);
});

app.get('/api/coverage/geojson', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
  const city = 'Minneapolis';
  res.json(coverage.getCoverageGeoJSON(req.session.userId, city));
});

app.listen(PORT, async () => {
  console.log(`Strava Heatmap running on ${BASE_URL}`);
  // Pre-load Minneapolis roads if not already in DB
  const city = 'Minneapolis';
  const streetCount = db.getOsmStreetCount.get(city);
  if (!streetCount || streetCount.count === 0) {
    console.log('Pre-loading Minneapolis road data...');
    try {
      await osm.loadRoads(city);
      console.log('Minneapolis roads pre-loaded.');
    } catch (err) {
      console.error('Failed to pre-load Minneapolis roads:', err.message);
    }
  } else {
    console.log(`Minneapolis roads already loaded (${streetCount.count} streets).`);
  }
});
