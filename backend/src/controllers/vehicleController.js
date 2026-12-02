const { dbAsync } = require('../config/database');

function formatTelemetry(v) {
  return {
    speedKmh: v.speed_kmh || 0,
    maxSpeedKmh: v.max_speed_kmh || 0,
    avgSpeedKmh: v.avg_speed_kmh || 0,
    tripDistanceM: v.trip_distance_m || 0,
    odometerKm: v.odometer_km || 0,
    oilKm: v.oil_km || 0,
    oilLimitKm: v.oil_limit_km || 2000,
    satellites: v.satellites || 0,
    hdop: v.hdop || 0,
    courseDeg: v.course_deg || 0,
    altitudeM: v.altitude_m || 0,
    gpsFix: Boolean(v.gps_fix),
    moving: Boolean(v.moving),
    oilAlert: Boolean(v.oil_alert),
    buzzerOn: Boolean(v.buzzer_on),
    buzzerSilenced: Boolean(v.buzzer_silenced),
    lastTelemetryAt: v.last_telemetry_at || null
  };
}

// GET /api/vehicles - Get semua kendaraan
async function getVehicles(req, res, next) {
  try {
    const userId = req.user ? req.user.id : 1;

    const vehicles = await dbAsync.all(
      `SELECT v.*,
              p.lat as last_lat, p.lng as last_lng, p.address as last_address, p.timestamp as last_seen
       FROM vehicles v
       LEFT JOIN (
         SELECT p1.*
         FROM positions p1
         INNER JOIN (
           SELECT vehicle_id, MAX(id) as max_id
           FROM positions
           GROUP BY vehicle_id
         ) p2 ON p1.id = p2.max_id
       ) p ON v.id = p.vehicle_id
       WHERE v.user_id = ?
       ORDER BY v.id ASC`,
      [userId]
    );

    const formatted = vehicles.map((v) => ({
      id: v.id,
      userId: v.user_id,
      name: v.name,
      plate: v.plate,
      isMotor: Boolean(v.is_motor),
      status: v.status || 'connected',
      createdAt: v.created_at,
      telemetry: formatTelemetry(v),
      lastPosition: v.last_lat !== null ? {
        lat: v.last_lat,
        lng: v.last_lng,
        address: v.last_address,
        timestamp: v.last_seen,
        speedKmh: v.speed_kmh || 0,
        odometerKm: v.odometer_km || 0,
        oilKm: v.oil_km || 0,
        satellites: v.satellites || 0,
        buzzerOn: Boolean(v.buzzer_on)
      } : null
    }));

    return res.status(200).json({
      success: true,
      vehicles: formatted
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/vehicles/:id - Get detail kendaraan
async function getVehicleById(req, res, next) {
  try {
    const { id } = req.params;

    const vehicle = await dbAsync.get('SELECT * FROM vehicles WHERE id = ?', [id]);
    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: `Kendaraan dengan ID ${id} tidak ditemukan`
      });
    }

    const latestPosition = await dbAsync.get(
      `SELECT lat, lng, address, timestamp, speed_kmh, odometer_km, oil_km, satellites
       FROM positions
       WHERE vehicle_id = ?
       ORDER BY id DESC
       LIMIT 1`,
      [id]
    );

    return res.status(200).json({
      success: true,
      vehicle: {
        id: vehicle.id,
        userId: vehicle.user_id,
        name: vehicle.name,
        plate: vehicle.plate,
        isMotor: Boolean(vehicle.is_motor),
        status: vehicle.status,
        createdAt: vehicle.created_at,
        telemetry: formatTelemetry(vehicle),
        lastPosition: latestPosition || null
      }
    });
  } catch (error) {
    next(error);
  }
}

// POST /api/vehicles - Tambah kendaraan baru
async function createVehicle(req, res, next) {
  try {
    const userId = req.user ? req.user.id : 1;
    const { name, plate, isMotor, status } = req.body;

    if (!name || !plate) {
      return res.status(400).json({
        success: false,
        message: 'Nama kendaraan dan plat nomor wajib diisi'
      });
    }

    const existing = await dbAsync.get(
      'SELECT id FROM vehicles WHERE plate = ?',
      [plate.trim().toUpperCase()]
    );

    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'Kendaraan dengan plat nomor tersebut sudah terdaftar'
      });
    }

    const isMotorVal = isMotor !== undefined ? (isMotor ? 1 : 0) : 1;
    const vehicleStatus = status ? status.trim() : 'connected';

    const result = await dbAsync.run(
      `INSERT INTO vehicles (user_id, name, plate, is_motor, status) VALUES (?, ?, ?, ?, ?)`,
      [userId, name.trim(), plate.trim().toUpperCase(), isMotorVal, vehicleStatus]
    );

    return res.status(201).json({
      success: true,
      message: 'Kendaraan berhasil ditambahkan',
      vehicle: {
        id: result.lastID,
        userId,
        name: name.trim(),
        plate: plate.trim().toUpperCase(),
        isMotor: Boolean(isMotorVal),
        status: vehicleStatus
      }
    });
  } catch (error) {
    next(error);
  }
}

// DELETE /api/vehicles/:id - Hapus kendaraan
async function deleteVehicle(req, res, next) {
  try {
    const { id } = req.params;
    const existing = await dbAsync.get('SELECT id FROM vehicles WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: `Kendaraan dengan ID ${id} tidak ditemukan`
      });
    }

    await dbAsync.run('DELETE FROM positions WHERE vehicle_id = ?', [id]);
    await dbAsync.run('DELETE FROM vehicles WHERE id = ?', [id]);

    return res.status(200).json({
      success: true,
      message: 'Vehicle deleted successfully'
    });
  } catch (error) {
    next(error);
  }
}

// === KONTROL DARI APLIKASI KE ESP32 (BUZZER & ODOMETER 2000 KM) ===

async function queueBuzzerOff(req, res, next) {
  try {
    const { id } = req.params;
    await dbAsync.run(
      `UPDATE vehicles SET cmd_buzzer_off = 1, cmd_buzzer_test = 0, buzzer_on = 0, buzzer_silenced = 1 WHERE id = ?`,
      [id]
    );
    return res.json({ success: true, message: 'Perintah MATIKAN BUZZER dikirim ke ESP32' });
  } catch (error) {
    next(error);
  }
}

async function queueBuzzerTest(req, res, next) {
  try {
    const { id } = req.params;
    await dbAsync.run(
      `UPDATE vehicles SET cmd_buzzer_test = 1, cmd_buzzer_off = 0, buzzer_on = 1, buzzer_silenced = 0 WHERE id = ?`,
      [id]
    );
    return res.json({ success: true, message: 'Perintah TES BUZZER dikirim ke ESP32' });
  } catch (error) {
    next(error);
  }
}

async function queueResetOil(req, res, next) {
  try {
    const { id } = req.params;
    await dbAsync.run(
      `UPDATE vehicles SET cmd_reset_oil = 1, oil_km = 0, oil_alert = 0, buzzer_on = 0, buzzer_silenced = 0 WHERE id = ?`,
      [id]
    );
    return res.json({ success: true, message: 'Perintah RESET SERVIS OLI dikirim ke ESP32' });
  } catch (error) {
    next(error);
  }
}

async function queueResetOdo(req, res, next) {
  try {
    const { id } = req.params;
    await dbAsync.run(
      `UPDATE vehicles SET cmd_reset_odo = 1, odometer_km = 0, oil_km = 0, trip_distance_m = 0, oil_alert = 0, buzzer_on = 0, buzzer_silenced = 0 WHERE id = ?`,
      [id]
    );
    return res.json({ success: true, message: 'Perintah RESET ODOMETER ke 0 km dikirim ke ESP32' });
  } catch (error) {
    next(error);
  }
}

async function queueResetTrip(req, res, next) {
  try {
    const { id } = req.params;
    await dbAsync.run(
      `UPDATE vehicles SET cmd_reset_trip = 1, trip_distance_m = 0, max_speed_kmh = 0 WHERE id = ?`,
      [id]
    );
    return res.json({ success: true, message: 'Perintah RESET TRIP dikirim ke ESP32' });
  } catch (error) {
    next(error);
  }
}

async function queueSimulateOil(req, res, next) {
  try {
    const { id } = req.params;
    const km = parseFloat(req.body?.km ?? 2000) || 2000;
    await dbAsync.run(
      `UPDATE vehicles SET
         cmd_set_oil_km = ?,
         oil_km = ?,
         odometer_km = CASE WHEN odometer_km < ? THEN ? ELSE odometer_km END,
         oil_alert = CASE WHEN ? >= oil_limit_km THEN 1 ELSE 0 END,
         buzzer_on = CASE WHEN ? >= oil_limit_km THEN 1 ELSE 0 END,
         buzzer_silenced = 0
       WHERE id = ?`,
      [km, km, km, km, km, km, id]
    );
    return res.json({ success: true, message: `Simulasi ${km} km dikirim ke ESP32` });
  } catch (error) {
    next(error);
  }
}

async function clearHistory(req, res, next) {
  try {
    const { id } = req.params;
    await dbAsync.run('DELETE FROM positions WHERE vehicle_id = ?', [id]);
    return res.json({ success: true, message: 'Riwayat rute kendaraan dibersihkan' });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getVehicles,
  getVehicleById,
  createVehicle,
  deleteVehicle,
  queueBuzzerOff,
  queueBuzzerTest,
  queueResetOil,
  queueResetOdo,
  queueResetTrip,
  queueSimulateOil,
  clearHistory
};
