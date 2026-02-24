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

// Activar alarma
router.post('/activar', async (req, res) => {
  try {
    await pool.query(
      'UPDATE configuraciones SET estado = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      ['activada', req.user.id]
    );

    // Aquí mandarías el comando al Arduino (lo haremos en server.js)
    res.json({ success: true, estado: 'activada' });
  } catch (error) {
    console.error('Error al activar:', error);
    res.status(500).json({ error: 'Error al activar alarma' });
  }
});

// Desactivar alarma
router.post('/desactivar', async (req, res) => {
  try {
    await pool.query(
      'UPDATE configuraciones SET estado = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      ['desactivada', req.user.id]
    );

    res.json({ success: true, estado: 'desactivada' });
  } catch (error) {
    console.error('Error al desactivar:', error);
    res.status(500).json({ error: 'Error al desactivar alarma' });
  }
});

// Cambiar umbral
router.post('/umbral', async (req, res) => {
  const { umbral } = req.body;

  try {
    await pool.query(
      'UPDATE configuraciones SET umbral = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
      [umbral, req.user.id]
    );

    res.json({ success: true, umbral });
  } catch (error) {
    console.error('Error al actualizar umbral:', error);
    res.status(500).json({ error: 'Error al actualizar umbral' });
  }
});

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

// Registrar un evento (llamado cuando Arduino detecta movimiento)
router.post('/eventos', async (req, res) => {
  const { distancia } = req.body;

  try {
    const result = await pool.query(
      'INSERT INTO eventos (user_id, distancia) VALUES ($1, $2) RETURNING *',
      [req.user.id, distancia]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error al registrar evento:', error);
    res.status(500).json({ error: 'Error al registrar evento' });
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