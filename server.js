const express = require('express');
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
    secure: process.env.NODE_ENV === 'production', // true en producción
    maxAge: 24 * 60 * 60 * 1000
  }
}));

// Middleware
app.use(cors({
  origin: true,
  credentials: true
}));
app.use(express.json());
app.use(express.static('public'));

// Rutas
app.use('/auth', authRoutes);
app.use('/api', apiRoutes);

// Crear servidor HTTP
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Servidor corriendo en puerto ${PORT}`);
  console.log(`🗄️  Base de datos: PostgreSQL`);
  console.log(`🔐 Autenticación: Habilitada`);
  console.log(`📡 WebSocket: Habilitado`);
  console.log(`🌐 Modo: ${process.env.NODE_ENV || 'development'}`);
});

// WebSocket en el mismo servidor HTTP (importante para Railway)
const wss = new WebSocket.Server({ server });
const clientes = new Map();

wss.on('connection', (ws) => {
  console.log('🔌 Cliente WebSocket conectado');
  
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
        
        console.log(`✅ Usuario ${userId} autenticado en WebSocket`);
      }
    } catch (error) {
      console.error('❌ Error en mensaje WebSocket:', error.message);
    }
  });
  
  ws.on('close', () => {
    if (userId && clientes.has(userId)) {
      clientes.get(userId).delete(ws);
      if (clientes.get(userId).size === 0) {
        clientes.delete(userId);
      }
    }
    console.log('🔌 Cliente WebSocket desconectado');
  });

  ws.on('error', (error) => {
    console.error('❌ Error en WebSocket:', error.message);
  });
});

// Función para notificar a usuarios específicos
function notificarUsuario(userId, tipo, datos) {
  if (clientes.has(userId)) {
    const mensaje = JSON.stringify({ tipo, datos });
    clientes.get(userId).forEach(cliente => {
      if (cliente.readyState === WebSocket.OPEN) {
        try {
          cliente.send(mensaje);
        } catch (error) {
          console.error('Error enviando mensaje a cliente:', error.message);
        }
      }
    });
  }
}

// ============================================
// ARDUINO SE CONECTA VÍA WEB SERIAL API
// No necesitamos SerialPort en el servidor
// ============================================

console.log('📱 Los Arduinos se conectan directamente desde el navegador del usuario (Web Serial API)');

// ============================================
// ENDPOINTS DE CONTROL CON AUTENTICACIÓN
// ============================================

const { authenticateToken } = require('./middleware/auth');

// Activar alarma
app.post('/api/activar', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  
  try {
    await pool.query(
      'UPDATE configuraciones SET estado = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      ['activada', userId]
    );
    
    notificarUsuario(userId, 'cambioEstado', { estado: 'activada' });
    
    res.json({ success: true, estado: 'activada' });
    console.log(`🔵 Usuario ${userId} activó la alarma`);
  } catch (error) {
    console.error('Error al activar:', error);
    res.status(500).json({ error: 'Error al activar alarma' });
  }
});

// Desactivar alarma
app.post('/api/desactivar', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  
  try {
    await pool.query(
      'UPDATE configuraciones SET estado = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      ['desactivada', userId]
    );
    
    notificarUsuario(userId, 'cambioEstado', { estado: 'desactivada' });
    
    res.json({ success: true, estado: 'desactivada' });
    console.log(`🟢 Usuario ${userId} desactivó la alarma`);
  } catch (error) {
    console.error('Error al desactivar:', error);
    res.status(500).json({ error: 'Error al desactivar alarma' });
  }
});

// Cambiar umbral
app.post('/api/umbral', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const { umbral } = req.body;
  
  try {
    await pool.query(
      'UPDATE configuraciones SET umbral = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      [umbral, userId]
    );
    
    notificarUsuario(userId, 'cambioUmbral', { umbral });
    
    res.json({ success: true, umbral });
    console.log(`📏 Usuario ${userId} cambió umbral a ${umbral}cm`);
  } catch (error) {
    console.error('Error al actualizar umbral:', error);
    res.status(500).json({ error: 'Error al actualizar umbral' });
  }
});

// Endpoint para recibir eventos desde Web Serial API (navegador del usuario)
app.post('/api/eventos/local', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const { distancia } = req.body;

  try {
    // Guardar evento en la base de datos
    const eventoResult = await pool.query(
      'INSERT INTO eventos (user_id, distancia) VALUES ($1, $2) RETURNING *',
      [userId, distancia]
    );

    const evento = eventoResult.rows[0];
    
    // Notificar al usuario vía WebSocket
    notificarUsuario(userId, 'nuevoEvento', evento);

    console.log(`🚨 Usuario ${userId} - Evento detectado a ${distancia}cm`);

    res.json({ success: true, evento });
  } catch (error) {
    console.error('Error guardando evento:', error);
    res.status(500).json({ error: 'Error al guardar evento' });
  }
});

// Ruta principal
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'register.html'));
});

// Health check para Railway
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Manejo de cierre graceful
process.on('SIGINT', async () => {
  console.log('\n🛑 Cerrando servidor...');
  
  // Cerrar conexiones WebSocket
  wss.clients.forEach(client => {
    client.close();
  });
  
  // Cerrar pool de base de datos
  await pool.end();
  
  // Cerrar servidor
  server.close(() => {
    console.log('✅ Servidor cerrado correctamente');
    process.exit(0);
  });
});

process.on('SIGTERM', async () => {
  console.log('🛑 SIGTERM recibido, cerrando servidor...');
  
  wss.clients.forEach(client => {
    client.close();
  });
  
  await pool.end();
  
  server.close(() => {
    console.log('✅ Servidor cerrado correctamente');
    process.exit(0);
  });
});

// Manejo de errores no capturados
process.on('uncaughtException', (error) => {
  console.error('❌ Excepción no capturada:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Promesa rechazada no manejada:', reason);
});