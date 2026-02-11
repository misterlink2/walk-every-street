const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'data.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    strava_id INTEGER UNIQUE NOT NULL,
    access_token TEXT,
    refresh_token TEXT,
    token_expires_at INTEGER,
    firstname TEXT,
    lastname TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY,
    strava_id INTEGER UNIQUE NOT NULL,
    user_id INTEGER NOT NULL,
    name TEXT,
    type TEXT,
    distance REAL,
    moving_time INTEGER,
    start_date TEXT,
    summary_polyline TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_activities_user ON activities(user_id);

  CREATE TABLE IF NOT EXISTS osm_streets (
    id INTEGER PRIMARY KEY,
    city TEXT NOT NULL,
    way_id INTEGER NOT NULL,
    name TEXT,
    highway_type TEXT,
    node_count INTEGER DEFAULT 0,
    geometry TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(city, way_id)
  );
  CREATE INDEX IF NOT EXISTS idx_osm_streets_city ON osm_streets(city);

  CREATE TABLE IF NOT EXISTS osm_nodes (
    id INTEGER PRIMARY KEY,
    city TEXT NOT NULL,
    way_id INTEGER NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_osm_nodes_way ON osm_nodes(way_id);
  CREATE INDEX IF NOT EXISTS idx_osm_nodes_city ON osm_nodes(city);

  CREATE TABLE IF NOT EXISTS node_completion (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    node_id INTEGER NOT NULL,
    completed_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, node_id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (node_id) REFERENCES osm_nodes(id)
  );

  CREATE TABLE IF NOT EXISTS street_completion (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    way_id INTEGER NOT NULL,
    city TEXT NOT NULL,
    completed INTEGER DEFAULT 0,
    completed_nodes INTEGER DEFAULT 0,
    total_nodes INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, city, way_id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_street_completion_user_city ON street_completion(user_id, city);
`);

const upsertUser = db.prepare(`
  INSERT INTO users (strava_id, access_token, refresh_token, token_expires_at, firstname, lastname)
  VALUES (@strava_id, @access_token, @refresh_token, @token_expires_at, @firstname, @lastname)
  ON CONFLICT(strava_id) DO UPDATE SET
    access_token=@access_token, refresh_token=@refresh_token,
    token_expires_at=@token_expires_at, firstname=@firstname, lastname=@lastname
  RETURNING id
`);

const getUser = db.prepare('SELECT * FROM users WHERE id = ?');
const getUserByStrava = db.prepare('SELECT * FROM users WHERE strava_id = ?');

const upsertActivity = db.prepare(`
  INSERT INTO activities (strava_id, user_id, name, type, distance, moving_time, start_date, summary_polyline)
  VALUES (@strava_id, @user_id, @name, @type, @distance, @moving_time, @start_date, @summary_polyline)
  ON CONFLICT(strava_id) DO UPDATE SET
    name=@name, type=@type, distance=@distance, moving_time=@moving_time,
    start_date=@start_date, summary_polyline=@summary_polyline
`);

const getActivities = db.prepare('SELECT * FROM activities WHERE user_id = ?');
const getActivityCount = db.prepare('SELECT COUNT(*) as count FROM activities WHERE user_id = ?');
const getLatestActivity = db.prepare('SELECT start_date FROM activities WHERE user_id = ? ORDER BY start_date DESC LIMIT 1');

// OSM streets
const insertOsmStreet = db.prepare(`
  INSERT OR IGNORE INTO osm_streets (city, way_id, name, highway_type, node_count, geometry)
  VALUES (@city, @way_id, @name, @highway_type, @node_count, @geometry)
`);
const insertOsmNode = db.prepare(`
  INSERT INTO osm_nodes (city, way_id, lat, lng) VALUES (@city, @way_id, @lat, @lng)
`);
const getOsmStreets = db.prepare('SELECT * FROM osm_streets WHERE city = ?');
const getOsmStreetCount = db.prepare('SELECT COUNT(*) as count FROM osm_streets WHERE city = ?');
const getOsmNodes = db.prepare('SELECT * FROM osm_nodes WHERE city = ?');

// Node completion
const upsertNodeCompletion = db.prepare(`
  INSERT OR IGNORE INTO node_completion (user_id, node_id) VALUES (?, ?)
`);
const clearNodeCompletion = db.prepare('DELETE FROM node_completion WHERE user_id = ?');

// Street completion
const upsertStreetCompletion = db.prepare(`
  INSERT INTO street_completion (user_id, way_id, city, completed, completed_nodes, total_nodes)
  VALUES (@user_id, @way_id, @city, @completed, @completed_nodes, @total_nodes)
  ON CONFLICT(user_id, city, way_id) DO UPDATE SET
    completed=@completed, completed_nodes=@completed_nodes, total_nodes=@total_nodes, updated_at=datetime('now')
`);
const clearStreetCompletion = db.prepare('DELETE FROM street_completion WHERE user_id = ? AND city = ?');

const getStreetCompletionStats = db.prepare(`
  SELECT COUNT(*) as total_streets,
         SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) as completed_streets
  FROM street_completion WHERE user_id = ? AND city = ?
`);

const getStreetCompletions = db.prepare(`
  SELECT sc.way_id, sc.completed, sc.completed_nodes, sc.total_nodes,
         os.name, os.highway_type, os.geometry
  FROM street_completion sc
  JOIN osm_streets os ON sc.way_id = os.way_id AND sc.city = os.city
  WHERE sc.user_id = ? AND sc.city = ?
`);

module.exports = {
  db, upsertUser, getUser, getUserByStrava, upsertActivity, getActivities, getActivityCount, getLatestActivity,
  insertOsmStreet, insertOsmNode, getOsmStreets, getOsmStreetCount, getOsmNodes,
  upsertNodeCompletion, clearNodeCompletion,
  upsertStreetCompletion, clearStreetCompletion, getStreetCompletionStats, getStreetCompletions
};
