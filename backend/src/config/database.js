const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const dotenv = require('dotenv');

dotenv.config();

const dbPath = process.env.DB_FILE
  ? path.resolve(process.cwd(), process.env.DB_FILE)
  : path.join(__dirname, '../../database.sqlite');

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('❌ Gagal membuka database SQLite:', err.message);
  } else {
    console.log(`Connected to SQLite database at: ${dbPath}`);
  }
});

const dbAsync = {
  db,

  run(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.run(sql, params, function (err) {
        if (err) return reject(err);
        resolve({ lastID: this.lastID, changes: this.changes });
      });
    });
  },

  get(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.get(sql, params, (err, row) => {
        if (err) return reject(err);
        resolve(row);
      });
    });
  },

  all(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => {
        if (err) return reject(err);
        resolve(rows);
      });
    });
  },

  exec(sql) {
    return new Promise((resolve, reject) => {
      db.exec(sql, (err) => {
        if (err) return reject(err);
        resolve();
      });
    });
  }
};

async function ensureColumns(table, columns) {
  const existing = await dbAsync.all(`PRAGMA table_info(${table});`);
  const names = new Set(existing.map((c) => c.name));
  for (const [col, def] of columns) {
    if (!names.has(col)) {
      await dbAsync.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  }
}

async function initDatabase() {
  try {
    await dbAsync.run('PRAGMA foreign_keys = ON;');

    await dbAsync.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        name TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await dbAsync.run(`
      CREATE TABLE IF NOT EXISTS vehicles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        plate TEXT UNIQUE NOT NULL,
        is_motor BOOLEAN DEFAULT 1,
        status TEXT DEFAULT 'connected',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    await dbAsync.run(`
      CREATE TABLE IF NOT EXISTS positions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_id INTEGER NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        address TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE
      );
    `);

    // Migrasi kolom telemetri ESP32 + Odometer 2000km + Kontrol Buzzer
    await ensureColumns('vehicles', [
      ['speed_kmh', 'REAL DEFAULT 0'],
      ['max_speed_kmh', 'REAL DEFAULT 0'],
      ['avg_speed_kmh', 'REAL DEFAULT 0'],
      ['trip_distance_m', 'REAL DEFAULT 0'],
      ['odometer_km', 'REAL DEFAULT 0'],
      ['oil_km', 'REAL DEFAULT 0'],
      ['oil_limit_km', 'REAL DEFAULT 2000'],
      ['satellites', 'INTEGER DEFAULT 0'],
      ['hdop', 'REAL DEFAULT 0'],
      ['course_deg', 'REAL DEFAULT 0'],
      ['altitude_m', 'REAL DEFAULT 0'],
      ['gps_fix', 'INTEGER DEFAULT 0'],
      ['moving', 'INTEGER DEFAULT 0'],
      ['oil_alert', 'INTEGER DEFAULT 0'],
      ['buzzer_on', 'INTEGER DEFAULT 0'],
      ['buzzer_silenced', 'INTEGER DEFAULT 0'],
      ['last_telemetry_at', 'DATETIME'],
      ['cmd_buzzer_off', 'INTEGER DEFAULT 0'],
      ['cmd_buzzer_test', 'INTEGER DEFAULT 0'],
      ['cmd_reset_oil', 'INTEGER DEFAULT 0'],
      ['cmd_reset_odo', 'INTEGER DEFAULT 0'],
      ['cmd_reset_trip', 'INTEGER DEFAULT 0'],
      ['cmd_set_oil_km', 'REAL']
    ]);

    await ensureColumns('positions', [
      ['speed_kmh', 'REAL DEFAULT 0'],
      ['odometer_km', 'REAL DEFAULT 0'],
      ['oil_km', 'REAL DEFAULT 0'],
      ['satellites', 'INTEGER DEFAULT 0'],
      ['hdop', 'REAL DEFAULT 0'],
      ['course_deg', 'REAL DEFAULT 0'],
      ['altitude_m', 'REAL DEFAULT 0']
    ]);

    console.log('Database tables verified/initialized (JEJAKKU DEMO Telemetry Edition).');

    const userCount = await dbAsync.get('SELECT COUNT(*) as count FROM users');
    if (userCount.count === 0) {
      console.log('Seeding database with initial data...');

      const userResult = await dbAsync.run(
        `INSERT INTO users (username, email, password, name) VALUES (?, ?, ?, ?)`,
        ['aryacahyo', 'arya@jejakku.com', 'password123', 'Arya Cahyo']
      );
      const userId = userResult.lastID;

      const v1Result = await dbAsync.run(
        `INSERT INTO vehicles (user_id, name, plate, is_motor, status, odometer_km, oil_km, oil_limit_km)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, 'Honda Vario 160 (ESP32)', 'AB 1234 XY', 1, 'connected', 0, 0, 2000]
      );
      const v1Id = v1Result.lastID;

      const v2Result = await dbAsync.run(
        `INSERT INTO vehicles (user_id, name, plate, is_motor, status, odometer_km, oil_km, oil_limit_km)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, 'Toyota Avanza', 'AB 5678 CD', 0, 'connected', 1420.5, 1420.5, 2000]
      );
      const v2Id = v2Result.lastID;

      const now = new Date();
      const fiveMinsAgo = new Date(now.getTime() - 5 * 60000).toISOString();
      const justNow = now.toISOString();

      await dbAsync.run(
        `INSERT INTO positions (vehicle_id, lat, lng, address, timestamp) VALUES (?, ?, ?, ?, ?)`,
        [v1Id, -7.743462, 110.354662, 'Yogyakarta (Menunggu sinyal ESP32)', justNow]
      );
      await dbAsync.run(
        `INSERT INTO positions (vehicle_id, lat, lng, address, timestamp) VALUES (?, ?, ?, ?, ?)`,
        [v2Id, -7.7569, 110.3784, 'Jl. Kaliurang KM 5, Sleman, Yogyakarta', fiveMinsAgo]
      );
      await dbAsync.run(
        `INSERT INTO positions (vehicle_id, lat, lng, address, timestamp) VALUES (?, ?, ?, ?, ?)`,
        [v2Id, -7.7492, 110.3855, 'Jl. Ring Road Utara, Depok, Sleman', justNow]
      );
    }
  } catch (error) {
    console.error('❌ Error initializing database:', error);
  }
}

module.exports = {
  db,
  dbAsync,
  initDatabase
};
