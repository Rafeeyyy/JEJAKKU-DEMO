const express = require('express');
const router = express.Router();
const vehicleController = require('../controllers/vehicleController');
const { verifyToken } = require('../middleware/auth');

router.use(verifyToken);

router.get('/', vehicleController.getVehicles);
router.post('/', vehicleController.createVehicle);
router.get('/:id', vehicleController.getVehicleById);
router.delete('/:id', vehicleController.deleteVehicle);

// Kontrol IoT ESP32 (Buzzer, Servis Oli 2000 km, Odometer, Trip)
router.post('/:id/buzzer-off', vehicleController.queueBuzzerOff);
router.post('/:id/buzzer-test', vehicleController.queueBuzzerTest);
router.post('/:id/reset-oil', vehicleController.queueResetOil);
router.post('/:id/reset-odo', vehicleController.queueResetOdo);
router.post('/:id/reset-trip', vehicleController.queueResetTrip);
router.post('/:id/simulate-oil', vehicleController.queueSimulateOil);
router.delete('/:id/history', vehicleController.clearHistory);

module.exports = router;
