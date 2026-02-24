const express = require('express');
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const Database = require('better-sqlite3');
const cors = require('cors');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const PORT = 3000;

// Configurar base de datos
const db = new Database('alarma.db');
db.exec(`
  CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    distancia INTEGER,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  
  CREATE TABLE IF NOT EXISTS config (
    clave TEXT PRIMARY KEY,
    valor TEXT
  );
`);

// Insertar configuración inicial si no existe
const initConfig = db.prepare('INSERT OR IGNORE INTO config (clave, valor) VALUES (?, ?)');
initConfig.run('estado', 'desactivada');
initConfig.run('umbral', '50');

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// WebSocket para actualizaciones en tiempo real
const wss = new WebSocket.Server({ port: 3001 });
const clientes = new Set();

wss.on('connection', (ws) => {
  clientes.add(ws);
  console.log('Cliente WebSocket conectado');
  
  ws.on('close', () => {
    clientes.delete(ws);
  });
});

function notificarClientes(tipo, datos) {
  const mensaje = JSON.stringify({ tipo, datos });
  clientes.forEach(cliente => {
    if (cliente.readyState === WebSocket.OPEN) {
      cliente.send(mensaje);
    }
  });
}

// Configurar Arduino - CAMBIA 'COM3' por tu puerto
// En Windows: 'COM3', 'COM4', etc.
// En Mac: '/dev/tty.usbmodem14101' o similar
// En Linux: '/dev/ttyACM0' o '/dev/ttyUSB0'
const arduino = new SerialPort({
  path: '/dev/ttyACM0', // ⚠️ CAMBIA ESTO
  baudRate: 9600
});

const parser = arduino.pipe(new ReadlineParser({ delimiter: '\n' }));

parser.on('data', (data) => {
  console.log('Arduino:', data);
  
  if (data.startsWith('EVENTO:')) {
    const distancia = parseInt(data.split(':')[1]);
    
    // Guardar en base de datos
    const stmt = db.prepare('INSERT INTO eventos (distancia) VALUES (?)');
    const info = stmt.run(distancia);
    
    // Obtener el evento completo con timestamp
    const evento = db.prepare('SELECT * FROM eventos WHERE id = ?').get(info.lastInsertRowid);
    
    // Notificar a todos los clientes conectados
    notificarClientes('nuevoEvento', evento);
    
    console.log(`¡ALERTA! Detección a ${distancia}cm`);
  }
});

// API Endpoints

// Obtener estado actual
app.get('/api/estado', (req, res) => {
  const estado = db.prepare('SELECT valor FROM config WHERE clave = ?').get('estado');
  const umbral = db.prepare('SELECT valor FROM config WHERE clave = ?').get('umbral');
  
  res.json({
    estado: estado.valor,
    umbral: parseInt(umbral.valor)
  });
});

// Activar alarma
app.post('/api/activar', (req, res) => {
  arduino.write('ACTIVAR\n');
  db.prepare('UPDATE config SET valor = ? WHERE clave = ?').run('activada', 'estado');
  
  notificarClientes('cambioEstado', { estado: 'activada' });
  
  res.json({ success: true, estado: 'activada' });
});

// Desactivar alarma
app.post('/api/desactivar', (req, res) => {
  arduino.write('DESACTIVAR\n');
  db.prepare('UPDATE config SET valor = ? WHERE clave = ?').run('desactivada', 'estado');
  
  notificarClientes('cambioEstado', { estado: 'desactivada' });
  
  res.json({ success: true, estado: 'desactivada' });
});

// Cambiar umbral de distancia
app.post('/api/umbral', (req, res) => {
  const { umbral } = req.body;
  
  arduino.write(`UMBRAL:${umbral}\n`);
  db.prepare('UPDATE config SET valor = ? WHERE clave = ?').run(umbral.toString(), 'umbral');
  
  notificarClientes('cambioUmbral', { umbral });
  
  res.json({ success: true, umbral });
});

// Obtener historial de eventos
app.get('/api/eventos', (req, res) => {
  const limite = parseInt(req.query.limite) || 50;
  const eventos = db.prepare('SELECT * FROM eventos ORDER BY timestamp DESC LIMIT ?').all(limite);
  
  res.json(eventos);
});

// Obtener estadísticas
app.get('/api/estadisticas', (req, res) => {
  const total = db.prepare('SELECT COUNT(*) as count FROM eventos').get();
  const hoy = db.prepare("SELECT COUNT(*) as count FROM eventos WHERE DATE(timestamp) = DATE('now')").get();
  const ultimaSemana = db.prepare("SELECT COUNT(*) as count FROM eventos WHERE timestamp >= datetime('now', '-7 days')").get();
  
  res.json({
    total: total.count,
    hoy: hoy.count,
    ultimaSemana: ultimaSemana.count
  });
});

// Limpiar historial
app.delete('/api/eventos', (req, res) => {
  db.prepare('DELETE FROM eventos').run();
  notificarClientes('historialLimpiado', {});
  res.json({ success: true });
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
  console.log(`📡 WebSocket en ws://localhost:3001`);
});