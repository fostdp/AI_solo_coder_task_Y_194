const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'bearing_simulation.db');

let db;

async function initDatabase() {
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    try {
      const fileBuffer = fs.readFileSync(DB_PATH);
      db = new SQL.Database(fileBuffer);
      migrateDatabase();
    } catch (e) {
      console.log('Old database corrupted, creating new...');
      fs.unlinkSync(DB_PATH);
      db = new SQL.Database();
      createTables();
    }
  } else {
    db = new SQL.Database();
    createTables();
  }

  saveDatabase();
  console.log('Database initialized');
}

function createTables() {
  db.run(`
    CREATE TABLE operating_conditions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      speed REAL NOT NULL,
      load REAL NOT NULL,
      viscosity REAL NOT NULL,
      clearance REAL NOT NULL,
      radius REAL NOT NULL,
      length REAL NOT NULL,
      roughness_journal REAL DEFAULT 0.5e-6,
      roughness_bearing REAL DEFAULT 0.8e-6,
      roughness_pattern TEXT DEFAULT 'isotropic',
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE lubrication_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      condition_id INTEGER,
      min_film_thickness REAL NOT NULL,
      max_pressure REAL NOT NULL,
      friction_coefficient REAL,
      temperature_rise REAL,
      pressure_distribution TEXT,
      orbit_x REAL,
      orbit_y REAL,
      orbit_history TEXT,
      contact_pressure REAL,
      contact_ratio REAL,
      eccentricity REAL,
      attitude_angle REAL,
      combined_roughness REAL,
      lambda_ratio REAL,
      lubrication_regime TEXT DEFAULT 'full_film',
      converged INTEGER DEFAULT 0,
      iterations INTEGER DEFAULT 1,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (condition_id) REFERENCES operating_conditions(id)
    )
  `);
}

function migrateDatabase() {
  try {
    const result = db.exec("PRAGMA table_info(operating_conditions)");
    const columns = result[0] ? result[0].values.map(v => v[1]) : [];

    if (!columns.includes('roughness_journal')) {
      db.run("ALTER TABLE operating_conditions ADD COLUMN roughness_journal REAL DEFAULT 0.5e-6");
      db.run("ALTER TABLE operating_conditions ADD COLUMN roughness_bearing REAL DEFAULT 0.8e-6");
      db.run("ALTER TABLE operating_conditions ADD COLUMN roughness_pattern TEXT DEFAULT 'isotropic'");
    }
  } catch (e) {
    console.log('Operating conditions table migration:', e.message);
  }

  try {
    const result = db.exec("PRAGMA table_info(lubrication_snapshots)");
    const columns = result[0] ? result[0].values.map(v => v[1]) : [];

    const newColumns = [
      { name: 'orbit_history', type: 'TEXT' },
      { name: 'contact_pressure', type: 'REAL' },
      { name: 'contact_ratio', type: 'REAL' },
      { name: 'eccentricity', type: 'REAL' },
      { name: 'attitude_angle', type: 'REAL' },
      { name: 'combined_roughness', type: 'REAL' },
      { name: 'lambda_ratio', type: 'REAL' },
      { name: 'lubrication_regime', type: "TEXT DEFAULT 'full_film'" },
      { name: 'converged', type: 'INTEGER DEFAULT 0' },
      { name: 'iterations', type: 'INTEGER DEFAULT 1' }
    ];

    newColumns.forEach(col => {
      if (!columns.includes(col.name)) {
        db.run(`ALTER TABLE lubrication_snapshots ADD COLUMN ${col.name} ${col.type}`);
      }
    });
  } catch (e) {
    console.log('Snapshots table migration:', e.message);
  }
}

function saveDatabase() {
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

function saveOperatingCondition(params) {
  const stmt = db.prepare(`
    INSERT INTO operating_conditions
    (speed, load, viscosity, clearance, radius, length, roughness_journal, roughness_bearing, roughness_pattern)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run([
    params.speed,
    params.load,
    params.viscosity,
    params.clearance,
    params.radius,
    params.length,
    params.roughness_journal || 0.5e-6,
    params.roughness_bearing || 0.8e-6,
    params.roughness_pattern || 'isotropic'
  ]);
  const result = db.exec('SELECT last_insert_rowid() as id');
  saveDatabase();
  return result[0].values[0][0];
}

function saveLubricationSnapshot(snapshot) {
  const stmt = db.prepare(`
    INSERT INTO lubrication_snapshots
    (condition_id, min_film_thickness, max_pressure, friction_coefficient,
     temperature_rise, pressure_distribution, orbit_x, orbit_y, orbit_history,
     contact_pressure, contact_ratio, eccentricity, attitude_angle,
     combined_roughness, lambda_ratio, lubrication_regime, converged, iterations)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run([
    snapshot.condition_id,
    snapshot.min_film_thickness,
    snapshot.max_pressure,
    snapshot.friction_coefficient,
    snapshot.temperature_rise,
    JSON.stringify(snapshot.pressure_distribution),
    snapshot.orbit_x,
    snapshot.orbit_y,
    JSON.stringify(snapshot.orbit_history || []),
    snapshot.contact_pressure || 0,
    snapshot.contact_ratio || 0,
    snapshot.eccentricity || 0,
    snapshot.attitude_angle || 0,
    snapshot.combined_roughness || 0,
    snapshot.lambda_ratio || 0,
    snapshot.lubrication_regime || 'full_film',
    snapshot.converged ? 1 : 0,
    snapshot.iterations || 1
  ]);
  saveDatabase();
}

function getOperatingHistory(limit = 50) {
  const result = db.exec(`
    SELECT oc.*, ls.min_film_thickness, ls.max_pressure, ls.contact_ratio,
           ls.lambda_ratio, ls.lubrication_regime
    FROM operating_conditions oc
    LEFT JOIN lubrication_snapshots ls ON oc.id = ls.condition_id
    ORDER BY oc.timestamp DESC
    LIMIT ?
  `, [limit]);

  if (result.length === 0) return [];

  return result[0].values.map(row => ({
    id: row[0],
    speed: row[1],
    load: row[2],
    viscosity: row[3],
    clearance: row[4],
    radius: row[5],
    length: row[6],
    roughness_journal: row[7],
    roughness_bearing: row[8],
    roughness_pattern: row[9],
    timestamp: row[10],
    min_film_thickness: row[11],
    max_pressure: row[12],
    contact_ratio: row[13],
    lambda_ratio: row[14],
    lubrication_regime: row[15]
  }));
}

function getSnapshotById(id) {
  const result = db.exec(`
    SELECT * FROM lubrication_snapshots WHERE id = ?
  `, [id]);

  if (result.length === 0) return null;

  const row = result[0].values[0];
  const colNames = result[0].columns;

  const snapshot = {};
  colNames.forEach((name, i) => {
    snapshot[name] = row[i];
  });

  snapshot.pressure_distribution = JSON.parse(snapshot.pressure_distribution || '[]');
  snapshot.orbit_history = JSON.parse(snapshot.orbit_history || '[]');

  return snapshot;
}

module.exports = {
  initDatabase,
  saveOperatingCondition,
  saveLubricationSnapshot,
  getOperatingHistory,
  getSnapshotById
};
