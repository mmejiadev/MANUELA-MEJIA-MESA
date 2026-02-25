const express = require('express');
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const Database = require('better-sqlite3');
const cors = require('cors');
const WebSocket = require('ws');
const path = require('path');
const bcrypt = require('bcrypt');
const session = require('express-session');

const app = express();
const PORT = 3000;

const db = new Database('alarma.db');
db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS eventos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    distancia INTEGER,
    alarma INTEGER DEFAULT 0,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS config (
    clave TEXT PRIMARY KEY,
    valor TEXT
  );
`);

const initConfig = db.prepare('INSERT OR IGNORE INTO config (clave, valor) VALUES (?, ?)');
initConfig.run('estado', 'desactivada');
initConfig.run('umbral', '50');

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: 'alarma_secret_2026',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

function requireAuth(req, res, next) {
  if (req.session.userId) return next();
  res.status(401).json({ error: 'No autenticado' });
}

const wss = new WebSocket.Server({ port: 3001 });
const clientes = new Set();

wss.on('connection', (ws) => {
  clientes.add(ws);
  const estado = db.prepare('SELECT valor FROM config WHERE clave = ?').get('estado');
  const umbral = db.prepare('SELECT valor FROM config WHERE clave = ?').get('umbral');
  ws.send(JSON.stringify({ tipo: 'estadoInicial', datos: { estado: estado.valor, umbral: parseInt(umbral.valor) } }));

  ws.on('close', () => clientes.delete(ws));
});

function notificarClientes(tipo, datos) {
  const mensaje = JSON.stringify({ tipo, datos });
  clientes.forEach(cliente => {
    if (cliente.readyState === WebSocket.OPEN) cliente.send(mensaje);
  });
}

let arduinoConectado = false;
let ultimaDistancia = null;
let ultimaAlarma = false;

function conectarArduino() {
  try {
    const arduino = new SerialPort({ path: 'COM7', baudRate: 9600, autoOpen: false });
    const parser = arduino.pipe(new ReadlineParser({ delimiter: '\n' }));

    arduino.open((err) => {
      if (err) {
        console.error('❌ Arduino no disponible, reintentando...');
        setTimeout(conectarArduino, 5000);
        return;
      }
      arduinoConectado = true;
      console.log('✅ Arduino conectado');
      notificarClientes('arduinoStatus', { conectado: true });
    });

    parser.on('data', (data) => {
      const linea = data.toString().trim();
      console.log('Arduino:', linea);

      const matchDist = linea.match(/Distancia=(\d+)/);
      const matchAlarma = linea.match(/Alarma=(\w+)/);

      if (matchDist) {
        const distancia = parseInt(matchDist[1]);
        const alarma = matchAlarma ? matchAlarma[1] === 'ACTIVA' : false;

        ultimaDistancia = distancia;
        ultimaAlarma = alarma;

        if (alarma) {
          db.prepare('INSERT INTO eventos (distancia, alarma) VALUES (?, ?)').run(distancia, 1);
        }

        notificarClientes('lectura', { distancia, alarma, timestamp: new Date().toISOString() });
      }

      if (linea.startsWith('EVENTO:')) {
        const distancia = parseInt(linea.split(':')[1]);
        const info = db.prepare('INSERT INTO eventos (distancia, alarma) VALUES (?, ?)').run(distancia, 1);
        const evento = db.prepare('SELECT * FROM eventos WHERE id = ?').get(info.lastInsertRowid);
        notificarClientes('nuevoEvento', evento);
      }
    });

    arduino.on('close', () => {
      arduinoConectado = false;
      notificarClientes('arduinoStatus', { conectado: false });
      setTimeout(conectarArduino, 3000);
    });

    arduino.on('error', () => {
      arduinoConectado = false;
      setTimeout(conectarArduino, 5000);
    });

    app.locals.arduino = arduino;

  } catch (err) {
    console.error('Error Arduino:', err.message);
    setTimeout(conectarArduino, 5000);
  }
}

conectarArduino();


app.post('/api/register', async (req, res) => {
  const { username, email, password } = req.body;
  if (!username || !email || !password)
    return res.status(400).json({ error: 'Todos los campos son requeridos' });
  if (password.length < 6)
    return res.status(400).json({ error: 'La contraseña debe tener mínimo 6 caracteres' });

  try {
    const hash = await bcrypt.hash(password, 10);
    const stmt = db.prepare('INSERT INTO usuarios (username, email, password_hash) VALUES (?, ?, ?)');
    stmt.run(username, email, hash);
    res.json({ ok: true, mensaje: 'Usuario creado exitosamente' });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      res.status(409).json({ error: 'El usuario o email ya existe' });
    } else {
      res.status(500).json({ error: err.message });
    }
  }
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const user = db.prepare('SELECT * FROM usuarios WHERE username = ? OR email = ?').get(username, username);
    if (!user) return res.status(401).json({ error: 'Usuario no encontrado' });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Contraseña incorrecta' });

    req.session.userId = user.id;
    req.session.username = user.username;
    res.json({ ok: true, username: user.username });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  if (req.session.userId) {
    res.json({ autenticado: true, username: req.session.username });
  } else {
    res.json({ autenticado: false });
  }
});


app.get('/api/estado', requireAuth, (req, res) => {
  const estado = db.prepare('SELECT valor FROM config WHERE clave = ?').get('estado');
  const umbral = db.prepare('SELECT valor FROM config WHERE clave = ?').get('umbral');
  res.json({
    estado: estado.valor,
    umbral: parseInt(umbral.valor),
    arduino: arduinoConectado,
    distancia: ultimaDistancia,
    alarma: ultimaAlarma
  });
});

app.post('/api/activar', requireAuth, (req, res) => {
  if (app.locals.arduino) app.locals.arduino.write('ACTIVAR\n');
  db.prepare('UPDATE config SET valor = ? WHERE clave = ?').run('activada', 'estado');
  notificarClientes('cambioEstado', { estado: 'activada' });
  res.json({ success: true, estado: 'activada' });
});

app.post('/api/desactivar', requireAuth, (req, res) => {
  if (app.locals.arduino) app.locals.arduino.write('DESACTIVAR\n');
  db.prepare('UPDATE config SET valor = ? WHERE clave = ?').run('desactivada', 'estado');
  notificarClientes('cambioEstado', { estado: 'desactivada' });
  res.json({ success: true, estado: 'desactivada' });
});

app.post('/api/umbral', requireAuth, (req, res) => {
  const { umbral } = req.body;
  if (app.locals.arduino) app.locals.arduino.write(`UMBRAL:${umbral}\n`);
  db.prepare('UPDATE config SET valor = ? WHERE clave = ?').run(umbral.toString(), 'umbral');
  notificarClientes('cambioUmbral', { umbral });
  res.json({ success: true, umbral });
});

app.get('/api/eventos', requireAuth, (req, res) => {
  const limite = parseInt(req.query.limite) || 50;
  const eventos = db.prepare('SELECT * FROM eventos ORDER BY timestamp DESC LIMIT ?').all(limite);
  res.json(eventos);
});

app.get('/api/estadisticas', requireAuth, (req, res) => {
  const total = db.prepare('SELECT COUNT(*) as count FROM eventos').get();
  const hoy = db.prepare("SELECT COUNT(*) as count FROM eventos WHERE DATE(timestamp) = DATE('now')").get();
  res.json({ total: total.count, hoy: hoy.count });
});

app.delete('/api/eventos', requireAuth, (req, res) => {
  db.prepare('DELETE FROM eventos').run();
  notificarClientes('historialLimpiado', {});
  res.json({ success: true });
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
  console.log(`📡 WebSocket en ws://localhost:3001`);
  console.log(`✅ Sistema iniciado\n`);
});
