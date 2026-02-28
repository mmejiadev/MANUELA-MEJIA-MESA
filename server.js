const express = require('express');
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const cors = require('cors');
const WebSocket = require('ws');
const path = require('path');
const session = require('express-session');
require('dotenv').config();

// Importar módulos propios
const pool = require('./database/db');
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');

const app = express();
const PORT = process.env.PORT || 3000;

// Configurar sesiones
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { 
    secure: false,
    maxAge: 24 * 60 * 60 * 1000
  }
}));

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Rutas
app.use('/auth', authRoutes);
app.use('/api', apiRoutes);

// WebSocket
const wss = new WebSocket.Server({ port: 3001 });
const clientes = new Map();

wss.on('connection', (ws) => {
  console.log('Cliente WebSocket conectado');
  
  let userId = null;
  
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      
      if (data.type === 'auth' && data.token) {
        const jwt = require('jsonwebtoken');
        const decoded = jwt.verify(data.token, process.env.JWT_SECRET);
        userId = decoded.id;
        
        if (!clientes.has(userId)) {
          clientes.set(userId, new Set());
        }
        clientes.get(userId).add(ws);
        
        console.log(`Usuario ${userId} autenticado en WebSocket`);
      }
    } catch (error) {
      console.error('Error en mensaje WebSocket:', error);
    }
  });
  
  ws.on('close', () => {
    if (userId && clientes.has(userId)) {
      clientes.get(userId).delete(ws);
      if (clientes.get(userId).size === 0) {
        clientes.delete(userId);
      }
    }
    console.log('Cliente WebSocket desconectado');
  });
});

function notificarUsuario(userId, tipo, datos) {
  if (clientes.has(userId)) {
    const mensaje = JSON.stringify({ tipo, datos });
    clientes.get(userId).forEach(cliente => {
      if (cliente.readyState === WebSocket.OPEN) {
        cliente.send(mensaje);
      }
    });
  }
}

// Arduino
let arduino;
let parser;
let arduinoConectado = false;

try {
  arduino = new SerialPort({
    path: '/dev/ttyACM1', // ⚠️ CAMBIA: Windows='COM7', Linux='/dev/ttyACM0'
    baudRate: 9600
  });

  parser = arduino.pipe(new ReadlineParser({ delimiter: '\n' }));

  arduino.on('open', () => {
    console.log('✅ Arduino conectado');
    arduinoConectado = true;
  });

  arduino.on('error', (err) => {
    console.error('❌ Error de Arduino:', err.message);
    arduinoConectado = false;
  });

  parser.on('data', async (data) => {
    console.log('Arduino:', data);
    if (data.includes('Distancia=')) {
      const match = data.match(/Distancia=(\d+)/);
      if (match) {
          const distanciaActual = parseInt(match[1]);
          // Notificamos a todos los usuarios conectados la lectura actual
          clientes.forEach((v, userId) => {
              notificarUsuario(userId, 'lecturaReal', { distancia: distanciaActual });
          });
      }
  }
    
    if (data.startsWith('EVENTO:')) {
      const distancia = parseInt(data.split(':')[1]);
      
      try {
        const result = await pool.query(
          "SELECT user_id FROM configuraciones WHERE estado = 'activada'"
        );
        
        for (const config of result.rows) {
          const userId = config.user_id;
          
          const eventoResult = await pool.query(
            'INSERT INTO eventos (user_id, distancia) VALUES ($1, $2) RETURNING *',
            [userId, distancia]
          );
          
          const evento = eventoResult.rows[0];
          notificarUsuario(userId, 'nuevoEvento', evento);
          
          console.log(`¡ALERTA! Usuario ${userId} - Detección a ${distancia}cm`);
        }
      } catch (error) {
        console.error('Error al procesar evento:', error);
      }
    }
  });
} catch (error) {
  console.error('❌ No se pudo conectar al Arduino:', error.message);
  console.log('⚠️  El sistema funcionará sin Arduino');
}

function enviarComandoArduino(comando) {
  if (arduinoConectado && arduino) {
    arduino.write(comando + '\n');
    return true;
  }
  return false;
}

// Endpoints de control con autenticación
const { authenticateToken } = require('./middleware/auth');

app.post('/api/activar', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  
  try {
    await pool.query(
      'UPDATE configuraciones SET estado = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      ['activada', userId]
    );
    
    enviarComandoArduino('ACTIVAR');
    notificarUsuario(userId, 'cambioEstado', { estado: 'activada' });
    
    res.json({ success: true, estado: 'activada' });
  } catch (error) {
    console.error('Error al activar:', error);
    res.status(500).json({ error: 'Error al activar alarma' });
  }
});

app.post('/api/desactivar', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  
  try {
    await pool.query(
      'UPDATE configuraciones SET estado = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      ['desactivada', userId]
    );
    
    const otrosActivos = await pool.query(
      "SELECT COUNT(*) as count FROM configuraciones WHERE estado = 'activada' AND user_id != $1",
      [userId]
    );
    
    if (otrosActivos.rows[0].count == 0) {
      enviarComandoArduino('DESACTIVAR');
    }
    
    notificarUsuario(userId, 'cambioEstado', { estado: 'desactivada' });
    
    res.json({ success: true, estado: 'desactivada' });
  } catch (error) {
    console.error('Error al desactivar:', error);
    res.status(500).json({ error: 'Error al desactivar alarma' });
  }
});

app.post('/api/umbral', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const { umbral } = req.body;
  
  try {
    await pool.query(
      'UPDATE configuraciones SET umbral = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      [umbral, userId]
    );
    
    enviarComandoArduino(`UMBRAL:${umbral}`);
    notificarUsuario(userId, 'cambioUmbral', { umbral });
    
    res.json({ success: true, umbral });
  } catch (error) {
    console.error('Error al actualizar umbral:', error);
    res.status(500).json({ error: 'Error al actualizar umbral' });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
  console.log(`📡 WebSocket en ws://localhost:3001`);
  console.log(`🗄️  Base de datos: PostgreSQL`);
  console.log(`🔐 Autenticación: Habilitada`);
  
  if (arduinoConectado) {
    console.log(`🔌 Arduino: Conectado`);
  } else {
    console.log(`⚠️  Arduino: No conectado`);
  }
});

process.on('SIGINT', async () => {
  console.log('\n🛑 Cerrando servidor...');
  
  if (arduino && arduinoConectado) {
    arduino.close();
  }
  
  await pool.end();
  wss.close();
  process.exit(0);
});