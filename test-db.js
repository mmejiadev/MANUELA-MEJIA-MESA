require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function testConnection() {
  try {
    const result = await pool.query('SELECT NOW()');
    console.log('✅ Conexión exitosa a PostgreSQL');
    console.log('Timestamp:', result.rows[0].now);
    
    // Verificar tablas
    const tables = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
    `);
    
    console.log('\n📋 Tablas en la base de datos:');
    tables.rows.forEach(row => {
      console.log('  -', row.table_name);
    });
    
    await pool.end();
  } catch (error) {
    console.error('❌ Error de conexión:', error.message);
  }
}

testConnection();