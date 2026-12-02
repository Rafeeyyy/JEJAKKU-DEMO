const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const dotenv = require('dotenv');
const path = require('path');
const os = require('os');
const { initDatabase } = require('./config/database');
const requestLogger = require('./middleware/logger');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));
app.use(requestLogger);

// Serve JEJAKKU (DEMO) Mobile & Desktop Web App + Logo
app.use('/demo', express.static(path.join(__dirname, '../public')));
app.use('/assets', express.static(path.join(__dirname, '../../assets')));

const authRoutes = require('./routes/auth');
const vehicleRoutes = require('./routes/vehicles');
const positionRoutes = require('./routes/positions');

app.get('/', (req, res) => {
  res.redirect('/demo');
});

app.get('/api/info', (req, res) => {
  res.json({
    name: 'JEJAKKU (DEMO) GPS Tracker API',
    version: '1.1.0-demo',
    status: 'online',
    endpoints: {
      auth: ['POST /api/auth/login', 'POST /api/auth/register'],
      vehicles: [
        'GET /api/vehicles',
        'POST /api/vehicles',
        'GET /api/vehicles/:id',
        'POST /api/vehicles/:id/buzzer-off',
        'POST /api/vehicles/:id/buzzer-test',
        'POST /api/vehicles/:id/reset-oil',
        'POST /api/vehicles/:id/reset-odo',
        'POST /api/vehicles/:id/simulate-oil'
      ],
      positions: [
        'POST /api/positions',
        'GET /api/positions/:vehicleId',
        'GET /api/positions/:vehicleId/history'
      ],
      health: 'GET /api/health'
    }
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    app: 'JEJAKKU (DEMO)',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/positions', positionRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan`
  });
});

app.use((err, req, res, next) => {
  console.error('Server Error:', err);
  const status = err.status || 500;
  res.status(status).json({
    success: false,
    message: err.message || 'Terjadi kesalahan pada server internal'
  });
});

function getLanIps() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

async function startServer() {
  try {
    await initDatabase();

    app.listen(PORT, '0.0.0.0', () => {
      const lanIps = getLanIps();
      console.log('====================================================');
      console.log(` JEJAKKU (DEMO) Backend running on port ${PORT}`);
      console.log(` Laptop URL : http://localhost:${PORT}/demo`);
      lanIps.forEach((ip) => {
        console.log(` WiFi/HP URL: http://${ip}:${PORT}/demo`);
        console.log(` ESP32 POST : http://${ip}:${PORT}/api/positions`);
      });
      console.log('====================================================');
    });
  } catch (error) {
    console.error('❌ Gagal menjalankan server:', error);
    process.exit(1);
  }
}

startServer();

module.exports = app;
