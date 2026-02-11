const db = require('./db');

const STRAVA_AUTH_URL = 'https://www.strava.com/oauth/authorize';
const STRAVA_TOKEN_URL = 'https://www.strava.com/oauth/token';
const STRAVA_API = 'https://www.strava.com/api/v3';

function getAuthUrl(baseUrl, clientId) {
  const redirect = `${baseUrl}/auth/strava/callback`;
  return `${STRAVA_AUTH_URL}?client_id=${clientId}&response_type=code&redirect_uri=${encodeURIComponent(redirect)}&scope=activity:read_all&approval_prompt=auto`;
}

async function exchangeToken(code, clientId, clientSecret) {
  const res = await fetch(STRAVA_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, grant_type: 'authorization_code' })
  });
  if (!res.ok) throw new Error(`Token exchange failed: ${res.status}`);
  return res.json();
}

async function refreshToken(user, clientId, clientSecret) {
  const res = await fetch(STRAVA_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, refresh_token: user.refresh_token, grant_type: 'refresh_token' })
  });
  if (!res.ok) throw new Error(`Token refresh failed: ${res.status}`);
  const data = await res.json();
  db.db.prepare('UPDATE users SET access_token=?, refresh_token=?, token_expires_at=? WHERE id=?')
    .run(data.access_token, data.refresh_token, data.expires_at, user.id);
  return data.access_token;
}

async function getValidToken(user, clientId, clientSecret) {
  if (user.token_expires_at > Math.floor(Date.now() / 1000) + 60) return user.access_token;
  return refreshToken(user, clientId, clientSecret);
}

// Sync status tracking per user
const syncStatus = new Map();

async function syncActivities(userId, clientId, clientSecret) {
  const user = db.getUser.get(userId);
  if (!user) throw new Error('User not found');

  syncStatus.set(userId, { syncing: true, fetched: 0, total: null });

  try {
    const token = await getValidToken(user, clientId, clientSecret);
    let page = 1;
    let totalFetched = 0;

    while (true) {
      const res = await fetch(`${STRAVA_API}/athlete/activities?page=${page}&per_page=200`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (res.status === 429) {
        const retryAfter = parseInt(res.headers.get('retry-after') || '60', 10);
        console.log(`Rate limited, waiting ${retryAfter}s...`);
        await new Promise(r => setTimeout(r, retryAfter * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Activities fetch failed: ${res.status}`);

      const activities = await res.json();
      if (!activities.length) break;

      for (const a of activities) {
        db.upsertActivity.run({
          strava_id: a.id,
          user_id: userId,
          name: a.name || '',
          type: a.type || a.sport_type || '',
          distance: a.distance || 0,
          moving_time: a.moving_time || 0,
          start_date: a.start_date || '',
          summary_polyline: a.map?.summary_polyline || ''
        });
      }

      totalFetched += activities.length;
      syncStatus.set(userId, { syncing: true, fetched: totalFetched });
      console.log(`Synced page ${page}, ${totalFetched} activities so far`);
      page++;
    }

    syncStatus.set(userId, { syncing: false, fetched: totalFetched });
  } catch (err) {
    syncStatus.set(userId, { syncing: false, error: err.message });
    console.error('Sync error:', err);
  }
}

function getSyncStatus(userId) {
  return syncStatus.get(userId) || { syncing: false };
}

module.exports = { getAuthUrl, exchangeToken, syncActivities, getSyncStatus };
