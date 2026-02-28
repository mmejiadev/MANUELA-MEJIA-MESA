const express = require('express');
const pool = require('../database/db');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

// Todas las rutas requieren autenticación
router.use(authenticateToken);

// Obtener estado actual del usuario
router.get('/estado', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT estado, umbral FROM configuraciones WHERE user_id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0) {
      // Crear configuración si no existe
      await pool.query(
        'INSERT INTO configuraciones (user_id) VALUES ($1)',
        [req.user.id]
      );
      return res.json({ estado: 'desactivada', umbral: 50 });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error al obtener estado:', error);
    res.status(500).json({ error: 'Error al obtener estado' });
  }
});

// NOTA: Las rutas /activar, /desactivar y /umbral están definidas en server.js
// porque necesitan acceso directo al objeto Arduino para enviar comandos

// Obtener eventos del usuario
router.get('/eventos', async (req, res) => {
  const limite = parseInt(req.query.limite) || 50;

  try {
    const result = await pool.query(
      'SELECT * FROM eventos WHERE user_id = $1 ORDER BY timestamp DESC LIMIT $2',
      [req.user.id, limite]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Error al obtener eventos:', error);
    res.status(500).json({ error: 'Error al obtener eventos' });
  }
});

// Estadísticas
router.get('/estadisticas', async (req, res) => {
  try {
    const total = await pool.query(
      'SELECT COUNT(*) as count FROM eventos WHERE user_id = $1',
      [req.user.id]
    );

    const hoy = await pool.query(
      "SELECT COUNT(*) as count FROM eventos WHERE user_id = $1 AND DATE(timestamp) = CURRENT_DATE",
      [req.user.id]
    );

    const ultimaSemana = await pool.query(
      "SELECT COUNT(*) as count FROM eventos WHERE user_id = $1 AND timestamp >= CURRENT_DATE - INTERVAL '7 days'",
      [req.user.id]
    );

    res.json({
      total: parseInt(total.rows[0].count),
      hoy: parseInt(hoy.rows[0].count),
      ultimaSemana: parseInt(ultimaSemana.rows[0].count)
    });
  } catch (error) {
    console.error('Error al obtener estadísticas:', error);
    res.status(500).json({ error: 'Error al obtener estadísticas' });
  }
});

// Limpiar historial
router.delete('/eventos', async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM eventos WHERE user_id = $1',
      [req.user.id]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Error al limpiar historial:', error);
    res.status(500).json({ error: 'Error al limpiar historial' });
  }
});

module.exports = router;