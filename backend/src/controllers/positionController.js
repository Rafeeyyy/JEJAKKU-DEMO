const { dbAsync } = require('../config/database');

// POST /api/positions - Update posisi GPS & telemetri ESP32 + ambil perintah kontrol (buzzer/oli)
async function updatePosition(req, res, next) {
  try {
    const {
      vehicleId,
      lat,
      lng,
      address,
      timestamp,
      speedKmh,
      speed,
      maxSpeedKmh,
      avgSpeedKmh,
      tripDistanceM,
      odometerKm,
      oilKm,
      oilLimitKm,
      satellites,
      hdop,
      courseDeg,
      altitudeM,
      fix,
      moving,
      oilAlert,
      buzzerOn,
      buzzerSilenced
    } = req.body;

    if (!vehicleId) {
      return res.status(400).json({
        success: false,
        message: 'vehicleId wajib diisi'
      });
    }

    const vehicle = await dbAsync.get(
      `SELECT id, name, cmd_buzzer_off, cmd_buzzer_test, cmd_reset_oil, cmd_reset_odo, cmd_reset_trip, cmd_set_oil_km
       FROM vehicles WHERE id = ?`,
      [vehicleId]
    );

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: `Kendaraan dengan ID ${vehicleId} tidak ditemukan`
      });
    }

    const posTimestamp = timestamp || new Date().toISOString();
    const numSpeed = parseFloat(speedKmh ?? speed ?? 0) || 0;
    const numMaxSpeed = parseFloat(maxSpeedKmh ?? 0) || 0;
    const numAvgSpeed = parseFloat(avgSpeedKmh ?? 0) || 0;
    const numTripM = parseFloat(tripDistanceM ?? 0) || 0;
    const numOdoKm = parseFloat(odometerKm ?? 0) || 0;
    const numOilKm = parseFloat(oilKm ?? 0) || 0;
    const numOilLimit = parseFloat(oilLimitKm ?? 2000) || 2000;
    const numSats = parseInt(satellites ?? 0, 10) || 0;
    const numHdop = parseFloat(hdop ?? 0) || 0;
    const numCourse = parseFloat(courseDeg ?? 0) || 0;
    const numAlt = parseFloat(altitudeM ?? 0) || 0;

    const hasValidCoord =
      lat !== undefined &&
      lng !== undefined &&
      !Number.isNaN(parseFloat(lat)) &&
      !Number.isNaN(parseFloat(lng)) &&
      (parseFloat(lat) !== 0 || parseFloat(lng) !== 0);

    const isFix = fix !== undefined ? Boolean(fix) && hasValidCoord : hasValidCoord;
    const isMoving = moving !== undefined ? Boolean(moving) : numSpeed >= 1.5;
    const isOilAlert = oilAlert !== undefined ? Boolean(oilAlert) : numOilKm >= numOilLimit;
    const isBuzzerOn = Boolean(buzzerOn);
    const isBuzzerSilenced = Boolean(buzzerSilenced);

    // Simpan snapshot telemetri terbaru ke tabel vehicles (selalu update meski GPS masih mencari satelit)
    await dbAsync.run(
      `UPDATE vehicles SET
         status = 'connected',
         speed_kmh = ?,
         max_speed_kmh = ?,
         avg_speed_kmh = ?,
         trip_distance_m = ?,
         odometer_km = ?,
         oil_km = ?,
         oil_limit_km = ?,
         satellites = ?,
         hdop = ?,
         course_deg = ?,
         altitude_m = ?,
         gps_fix = ?,
         moving = ?,
         oil_alert = ?,
         buzzer_on = ?,
         buzzer_silenced = ?,
         last_telemetry_at = ?
       WHERE id = ?`,
      [
        numSpeed,
        numMaxSpeed,
        numAvgSpeed,
        numTripM,
        numOdoKm,
        numOilKm,
        numOilLimit,
        numSats,
        numHdop,
        numCourse,
        numAlt,
        isFix ? 1 : 0,
        isMoving ? 1 : 0,
        isOilAlert ? 1 : 0,
        isBuzzerOn ? 1 : 0,
        isBuzzerSilenced ? 1 : 0,
        posTimestamp,
        vehicleId
      ]
    );

    // Masukkan ke tabel positions hanya jika koordinat GPS valid (hindari titik 0,0 di tengah laut)
    let insertedId = null;
    const posAddress =
      address ||
      `Kecepatan: ${numSpeed.toFixed(1)} km/jam | Odo: ${numOdoKm.toFixed(2)} km | Sat: ${numSats}`;

    if (isFix) {
      const result = await dbAsync.run(
        `INSERT INTO positions (vehicle_id, lat, lng, address, timestamp, speed_kmh, odometer_km, oil_km, satellites, hdop, course_deg, altitude_m)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          vehicleId,
          parseFloat(lat),
          parseFloat(lng),
          posAddress,
          posTimestamp,
          numSpeed,
          numOdoKm,
          numOilKm,
          numSats,
          numHdop,
          numCourse,
          numAlt
        ]
      );
      insertedId = result.lastID;
    }

    // Ambil perintah tertunda dari aplikasi (Matikan Buzzer / Reset Oli / Tes Buzzer / Simulasi 2000km)
    const commands = {
      buzzerOff: Boolean(vehicle.cmd_buzzer_off),
      buzzerTest: Boolean(vehicle.cmd_buzzer_test),
      resetOil: Boolean(vehicle.cmd_reset_oil),
      resetOdo: Boolean(vehicle.cmd_reset_odo),
      resetTrip: Boolean(vehicle.cmd_reset_trip),
      setOilKm: vehicle.cmd_set_oil_km !== null && vehicle.cmd_set_oil_km !== undefined
        ? Number(vehicle.cmd_set_oil_km)
        : null
    };

    const hasPendingCmd =
      commands.buzzerOff ||
      commands.buzzerTest ||
      commands.resetOil ||
      commands.resetOdo ||
      commands.resetTrip ||
      commands.setOilKm !== null;

    if (hasPendingCmd) {
      await dbAsync.run(
        `UPDATE vehicles SET
           cmd_buzzer_off = 0,
           cmd_buzzer_test = 0,
           cmd_reset_oil = 0,
           cmd_reset_odo = 0,
           cmd_reset_trip = 0,
           cmd_set_oil_km = NULL
         WHERE id = ?`,
        [vehicleId]
      );
    }

    return res.status(201).json({
      success: true,
      message: isFix ? 'Position & telemetry updated' : 'Telemetry updated (waiting GPS fix)',
      position: isFix
        ? {
            id: insertedId,
            vehicleId: parseInt(vehicleId, 10),
            lat: parseFloat(lat),
            lng: parseFloat(lng),
            address: posAddress,
            speedKmh: numSpeed,
            odometerKm: numOdoKm,
            oilKm: numOilKm,
            satellites: numSats,
            timestamp: posTimestamp
          }
        : null,
      commands
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/positions/:vehicleId - Get posisi terakhir + telemetri live
async function getLatestPosition(req, res, next) {
  try {
    const { vehicleId } = req.params;

    const vehicle = await dbAsync.get(
      `SELECT id, name, speed_kmh, max_speed_kmh, avg_speed_kmh, trip_distance_m,
              odometer_km, oil_km, oil_limit_km, satellites, hdop, course_deg, altitude_m,
              gps_fix, moving, oil_alert, buzzer_on, buzzer_silenced, last_telemetry_at
       FROM vehicles WHERE id = ?`,
      [vehicleId]
    );

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: `Kendaraan dengan ID ${vehicleId} tidak ditemukan`
      });
    }

    const position = await dbAsync.get(
      `SELECT id, vehicle_id, lat, lng, address, timestamp, speed_kmh, odometer_km, oil_km, satellites, hdop, course_deg, altitude_m
       FROM positions
       WHERE vehicle_id = ?
       ORDER BY id DESC
       LIMIT 1`,
      [vehicleId]
    );

    return res.status(200).json({
      success: true,
      position: position
        ? {
            id: position.id,
            vehicleId: position.vehicle_id,
            lat: position.lat,
            lng: position.lng,
            address: position.address || '',
            speedKmh: position.speed_kmh || 0,
            odometerKm: position.odometer_km || 0,
            oilKm: position.oil_km || 0,
            satellites: position.satellites || 0,
            timestamp: position.timestamp
          }
        : null,
      telemetry: {
        speedKmh: vehicle.speed_kmh || 0,
        maxSpeedKmh: vehicle.max_speed_kmh || 0,
        avgSpeedKmh: vehicle.avg_speed_kmh || 0,
        tripDistanceM: vehicle.trip_distance_m || 0,
        odometerKm: vehicle.odometer_km || 0,
        oilKm: vehicle.oil_km || 0,
        oilLimitKm: vehicle.oil_limit_km || 2000,
        satellites: vehicle.satellites || 0,
        hdop: vehicle.hdop || 0,
        courseDeg: vehicle.course_deg || 0,
        altitudeM: vehicle.altitude_m || 0,
        gpsFix: Boolean(vehicle.gps_fix),
        moving: Boolean(vehicle.moving),
        oilAlert: Boolean(vehicle.oil_alert),
        buzzerOn: Boolean(vehicle.buzzer_on),
        buzzerSilenced: Boolean(vehicle.buzzer_silenced),
        lastTelemetryAt: vehicle.last_telemetry_at || null
      }
    });
  } catch (error) {
    next(error);
  }
}

// GET /api/positions/:vehicleId/history - Get riwayat perjalanan kendaraan
async function getPositionHistory(req, res, next) {
  try {
    const { vehicleId } = req.params;
    const limit = parseInt(req.query.limit, 10) || 200;

    const vehicle = await dbAsync.get(
      `SELECT id, name, speed_kmh, max_speed_kmh, avg_speed_kmh, trip_distance_m,
              odometer_km, oil_km, oil_limit_km, satellites, hdop, course_deg, altitude_m,
              gps_fix, moving, oil_alert, buzzer_on, buzzer_silenced, last_telemetry_at
       FROM vehicles WHERE id = ?`,
      [vehicleId]
    );

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: `Kendaraan dengan ID ${vehicleId} tidak ditemukan`
      });
    }

    // Ambil N titik terbaru lalu urutkan ASC supaya polyline berurutan
    const history = await dbAsync.all(
      `SELECT * FROM (
         SELECT id, vehicle_id, lat, lng, address, timestamp, speed_kmh, odometer_km, oil_km, satellites, hdop, course_deg, altitude_m
         FROM positions
         WHERE vehicle_id = ?
         ORDER BY id DESC
         LIMIT ?
       ) ORDER BY id ASC`,
      [vehicleId, limit]
    );

    const formattedHistory = history.map((pos) => ({
      id: pos.id,
      vehicleId: pos.vehicle_id,
      lat: pos.lat,
      lng: pos.lng,
      address: pos.address || '',
      speedKmh: pos.speed_kmh || 0,
      odometerKm: pos.odometer_km || 0,
      oilKm: pos.oil_km || 0,
      satellites: pos.satellites || 0,
      timestamp: pos.timestamp
    }));

    return res.status(200).json({
      success: true,
      vehicle: {
        id: vehicle.id,
        name: vehicle.name
      },
      telemetry: {
        speedKmh: vehicle.speed_kmh || 0,
        maxSpeedKmh: vehicle.max_speed_kmh || 0,
        avgSpeedKmh: vehicle.avg_speed_kmh || 0,
        tripDistanceM: vehicle.trip_distance_m || 0,
        odometerKm: vehicle.odometer_km || 0,
        oilKm: vehicle.oil_km || 0,
        oilLimitKm: vehicle.oil_limit_km || 2000,
        satellites: vehicle.satellites || 0,
        hdop: vehicle.hdop || 0,
        courseDeg: vehicle.course_deg || 0,
        altitudeM: vehicle.altitude_m || 0,
        gpsFix: Boolean(vehicle.gps_fix),
        moving: Boolean(vehicle.moving),
        oilAlert: Boolean(vehicle.oil_alert),
        buzzerOn: Boolean(vehicle.buzzer_on),
        buzzerSilenced: Boolean(vehicle.buzzer_silenced),
        lastTelemetryAt: vehicle.last_telemetry_at || null
      },
      count: formattedHistory.length,
      history: formattedHistory
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  updatePosition,
  getLatestPosition,
  getPositionHistory
};
