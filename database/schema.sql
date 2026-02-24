-- Tabla de usuarios
CREATE TABLE usuarios (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tabla de eventos de detección
CREATE TABLE eventos (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
    distancia INTEGER NOT NULL,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tabla de configuración del sistema por usuario
CREATE TABLE configuraciones (
    id SERIAL PRIMARY KEY,
    user_id INTEGER UNIQUE REFERENCES usuarios(id) ON DELETE CASCADE,
    estado VARCHAR(20) DEFAULT 'desactivada', -- 'activada' o 'desactivada'
    umbral INTEGER DEFAULT 50,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Índices para mejorar rendimiento
CREATE INDEX idx_eventos_user_id ON eventos(user_id);
CREATE INDEX idx_eventos_timestamp ON eventos(timestamp);
CREATE INDEX idx_configuraciones_user_id ON configuraciones(user_id);