const db = require('./db');
const polyline = require('@mapbox/polyline');

const GRID_SIZE = 0.0003; // ~30m
const MATCH_DISTANCE = 25; // meters

function toRad(deg) { return deg * Math.PI / 180; }

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function gridKey(lat, lon) {
  return `${Math.floor(lat / GRID_SIZE)},${Math.floor(lon / GRID_SIZE)}`;
}

function buildPointGrid(userId) {
  const activities = db.getActivities.all(userId);
  const grid = new Map();
  for (const a of activities) {
    if (!a.summary_polyline) continue;
    try {
      const decoded = polyline.decode(a.summary_polyline);
      for (const [lat, lon] of decoded) {
        const key = gridKey(lat, lon);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push([lat, lon]);
      }
    } catch (e) { /* skip */ }
  }
  return grid;
}

function isNodeCovered(lat, lon, grid) {
  const cellLat = Math.floor(lat / GRID_SIZE);
  const cellLon = Math.floor(lon / GRID_SIZE);
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      const key = `${cellLat + di},${cellLon + dj}`;
      const points = grid.get(key);
      if (!points) continue;
      for (const [plat, plon] of points) {
        if (haversine(lat, lon, plat, plon) <= MATCH_DISTANCE) return true;
      }
    }
  }
  return false;
}

function calculateCoverage(userId, city = 'Minneapolis') {
  const t0 = Date.now();
  console.log('Building GPS point grid...');
  const grid = buildPointGrid(userId);
  console.log(`Grid: ${grid.size} cells (${Date.now() - t0}ms)`);

  const nodes = db.getOsmNodes.all(city);
  console.log(`Checking ${nodes.length} nodes against GPS grid...`);

  // Clear old data
  db.clearNodeCompletion.run(userId);
  db.clearStreetCompletion.run(userId, city);

  // Check each node
  const matchedNodeIds = new Set();
  const wayNodeCounts = new Map(); // way_id -> { total, matched }

  for (const node of nodes) {
    if (!wayNodeCounts.has(node.way_id)) {
      wayNodeCounts.set(node.way_id, { total: 0, matched: 0 });
    }
    const wc = wayNodeCounts.get(node.way_id);
    wc.total++;
    if (isNodeCovered(node.lat, node.lng, grid)) {
      matchedNodeIds.add(node.id);
      wc.matched++;
    }
  }

  console.log(`Node matching done (${Date.now() - t0}ms). Matched ${matchedNodeIds.size}/${nodes.length} nodes`);

  // Batch insert node completions
  const insertNodes = db.db.transaction((ids) => {
    for (const id of ids) db.upsertNodeCompletion.run(userId, id);
  });
  const matchedArr = [...matchedNodeIds];
  for (let i = 0; i < matchedArr.length; i += 5000) {
    insertNodes(matchedArr.slice(i, i + 5000));
  }

  // Update street completions
  let completedStreets = 0;
  let totalStreets = 0;
  const insertStreets = db.db.transaction((entries) => {
    for (const e of entries) db.upsertStreetCompletion.run(e);
  });

  const batch = [];
  for (const [wayId, counts] of wayNodeCounts) {
    const completed = counts.matched === counts.total ? 1 : 0;
    if (completed) completedStreets++;
    totalStreets++;
    batch.push({
      user_id: userId, way_id: wayId, city,
      completed, completed_nodes: counts.matched, total_nodes: counts.total
    });
  }
  for (let i = 0; i < batch.length; i += 5000) {
    insertStreets(batch.slice(i, i + 5000));
  }

  const pct = totalStreets > 0 ? ((completedStreets / totalStreets) * 100).toFixed(1) : 0;
  console.log(`Coverage: ${completedStreets}/${totalStreets} streets (${pct}%) in ${Date.now() - t0}ms`);

  return { total_streets: totalStreets, completed_streets: completedStreets, percentage: parseFloat(pct) };
}

function getCoverageGeoJSON(userId, city = 'Minneapolis') {
  const rows = db.getStreetCompletions.all(userId, city);
  const features = [];
  for (const r of rows) {
    const geometry = JSON.parse(r.geometry);
    const coords = geometry.map(([lat, lon]) => [lon, lat]);
    let status = 'uncovered';
    if (r.completed) status = 'completed';
    else if (r.completed_nodes > 0) status = 'partial';

    features.push({
      type: 'Feature',
      properties: {
        name: r.name || 'Unnamed',
        highway: r.highway_type,
        status,
        completed_nodes: r.completed_nodes,
        total_nodes: r.total_nodes,
      },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }
  return { type: 'FeatureCollection', features };
}

module.exports = { calculateCoverage, getCoverageGeoJSON };
