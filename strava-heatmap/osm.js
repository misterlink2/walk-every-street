const db = require('./db');

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const osmStatus = new Map();

async function loadRoads(city = 'Minneapolis') {
  const existing = db.getOsmStreetCount.get(city);
  if (existing && existing.count > 0) {
    osmStatus.set(city, { loading: false, count: existing.count });
    return existing.count;
  }

  osmStatus.set(city, { loading: true, count: 0 });

  const query = `[out:json][timeout:180];
area["name"="Minneapolis"]["admin_level"="8"]->.a;
way(area.a)["highway"~"^(residential|tertiary|secondary|primary|trunk|living_street|pedestrian|footway|cycleway|path|track|unclassified|service)$"];
out geom;`;

  try {
    console.log(`Fetching OSM roads for ${city}...`);
    const res = await fetch(OVERPASS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
      signal: AbortSignal.timeout(180000),
    });

    if (!res.ok) throw new Error(`Overpass API error: ${res.status}`);
    const data = await res.json();
    const elements = data.elements || [];
    console.log(`Got ${elements.length} way elements from Overpass`);

    const insertBatch = db.db.transaction((streets, nodes) => {
      for (const s of streets) db.insertOsmStreet.run(s);
      for (const n of nodes) db.insertOsmNode.run(n);
    });

    const streets = [];
    const nodes = [];

    for (const el of elements) {
      if (!el.geometry || el.geometry.length < 2) continue;
      const geometry = el.geometry.map(p => [p.lat, p.lon]);
      streets.push({
        city,
        way_id: el.id,
        name: el.tags?.name || '',
        highway_type: el.tags?.highway || '',
        node_count: geometry.length,
        geometry: JSON.stringify(geometry),
      });
      for (const p of el.geometry) {
        nodes.push({ city, way_id: el.id, lat: p.lat, lng: p.lon });
      }
    }

    // Insert in chunks of 5000
    for (let i = 0; i < streets.length; i += 5000) {
      const streetChunk = streets.slice(i, i + 5000);
      // Gather corresponding nodes
      const nodeChunk = [];
      for (const s of streetChunk) {
        const streetNodes = nodes.filter(n => n.way_id === s.way_id);
        nodeChunk.push(...streetNodes);
      }
      insertBatch(streetChunk, nodeChunk);
      osmStatus.set(city, { loading: true, count: Math.min(i + 5000, streets.length) });
    }

    console.log(`Stored ${streets.length} streets with ${nodes.length} nodes for ${city}`);
    osmStatus.set(city, { loading: false, count: streets.length });
    return streets.length;
  } catch (err) {
    console.error('OSM load error:', err);
    osmStatus.set(city, { loading: false, count: 0, error: err.message });
    throw err;
  }
}

function getLoadStatus(city = 'Minneapolis') {
  return osmStatus.get(city) || { loading: false, count: 0 };
}

module.exports = { loadRoads, getLoadStatus };
