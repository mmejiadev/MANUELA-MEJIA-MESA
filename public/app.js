const API_URL = '/api';
const AUTH_URL = '/auth';
const WS_URL = 'ws://localhost:3001';

let ws;
let estadoActual = 'desactivada';
let token = localStorage.getItem('token');

// Elementos del DOM
const statusBadge = document.getElementById('statusBadge');
const statusText = statusBadge.querySelector('.status-text');
const btnActivar = document.getElementById('btnActivar');
const btnDesactivar = document.getElementById('btnDesactivar');
const btnUmbral = document.getElementById('btnUmbral');
const btnLimpiar = document.getElementById('btnLimpiar');
const btnLogout = document.getElementById('btnLogout');
const umbralRange = document.getElementById('umbralRange');
const umbralInput = document.getElementById('umbralInput');
const eventosContainer = document.getElementById('eventosContainer');
const statHoy = document.getElementById('statHoy');
const statSemana = document.getElementById('statSemana');
const statTotal = document.getElementById('statTotal');
const welcomeMessage = document.getElementById('welcomeMessage');

// Verificar autenticación
async function verificarAutenticacion() {
    if (!token) {
        window.location.href = '/login.html';
        return false;
    }

    try {
        const response = await fetch(`${AUTH_URL}/me`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) {
            throw new Error('Token inválido');
        }

        const data = await response.json();
        welcomeMessage.textContent = `Bienvenido, ${data.user.username}`;
        return true;
    } catch (error) {
        console.error('Error de autenticación:', error);
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login.html';
        return false;
    }
}

// Headers con autenticación
function getHeaders() {
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
    };
}

// Inicializar
document.addEventListener('DOMContentLoaded', async () => {
    const autenticado = await verificarAutenticacion();
    if (!autenticado) return;

    conectarWebSocket();
    cargarEstado();
    cargarEventos();
    cargarEstadisticas();
    
    // Sincronizar range e input
    umbralRange.addEventListener('input', (e) => {
        umbralInput.value = e.target.value;
    });
    
    umbralInput.addEventListener('input', (e) => {
        umbralRange.value = e.target.value;
    });
});

// Logout
btnLogout.addEventListener('click', async () => {
    try {
        await fetch(`${AUTH_URL}/logout`, {
            method: 'POST',
            headers: getHeaders()
        });
    } catch (error) {
        console.error('Error al cerrar sesión:', error);
    }
    
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login.html';
});

// WebSocket para actualizaciones en tiempo real
function conectarWebSocket() {
    ws = new WebSocket(WS_URL);
    
    ws.onopen = () => {
        console.log('✅ Conectado al servidor WebSocket');
        // Enviar token para autenticación
        ws.send(JSON.stringify({ type: 'auth', token }));
    };
    
    ws.onmessage = (event) => {
        const mensaje = JSON.parse(event.data);
        
        switch(mensaje.tipo) {
            case 'nuevoEvento':
                agregarEventoAlDOM(mensaje.datos);
                cargarEstadisticas();
                reproducirSonidoAlerta();
                break;
            case 'cambioEstado':
                actualizarEstado(mensaje.datos.estado);
                break;
            case 'cambioUmbral':
                umbralRange.value = mensaje.datos.umbral;
                umbralInput.value = mensaje.datos.umbral;
                break;
            case 'historialLimpiado':
                eventosContainer.innerHTML = '<p class="placeholder">No hay eventos registrados</p>';
                cargarEstadisticas();
                break;
        }
    };
    
    ws.onclose = () => {
        console.log('❌ Desconectado del WebSocket. Reconectando...');
        setTimeout(conectarWebSocket, 3000);
    };
}

// Cargar estado inicial
async function cargarEstado() {
    try {
        const response = await fetch(`${API_URL}/estado`, {
            headers: getHeaders()
        });
        
        if (!response.ok) throw new Error('Error al cargar estado');
        
        const data = await response.json();
        
        actualizarEstado(data.estado);
        umbralRange.value = data.umbral;
        umbralInput.value = data.umbral;
    } catch (error) {
        console.error('Error al cargar estado:', error);
        mostrarError('No se pudo conectar con el servidor');
    }
}

// Actualizar interfaz según estado
function actualizarEstado(estado) {
    estadoActual = estado;
    statusBadge.className = `status-badge ${estado}`;
    statusText.textContent = estado === 'activada' ? 'Alarma Activa' : 'Alarma Desactivada';
    
    btnActivar.disabled = estado === 'activada';
    btnDesactivar.disabled = estado === 'desactivada';
}

// Activar alarma
btnActivar.addEventListener('click', async () => {
    try {
        const response = await fetch(`${API_URL}/activar`, { 
            method: 'POST',
            headers: getHeaders()
        });
        
        if (!response.ok) throw new Error('Error al activar');
        
        mostrarNotificacion('✓ Alarma activada', 'success');
    } catch (error) {
        mostrarError('Error al activar alarma');
    }
});

// Desactivar alarma
btnDesactivar.addEventListener('click', async () => {
    try {
        const response = await fetch(`${API_URL}/desactivar`, { 
            method: 'POST',
            headers: getHeaders()
        });
        
        if (!response.ok) throw new Error('Error al desactivar');
        
        mostrarNotificacion('✓ Alarma desactivada', 'success');
    } catch (error) {
        mostrarError('Error al desactivar alarma');
    }
});

// Cambiar umbral
btnUmbral.addEventListener('click', async () => {
    const umbral = umbralInput.value;
    try {
        const response = await fetch(`${API_URL}/umbral`, {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({ umbral: parseInt(umbral) })
        });
        
        if (!response.ok) throw new Error('Error al actualizar umbral');
        
        mostrarNotificacion(`✓ Umbral actualizado a ${umbral}cm`, 'success');
    } catch (error) {
        mostrarError('Error al actualizar umbral');
    }
});

// Cargar eventos
async function cargarEventos() {
    try {
        const response = await fetch(`${API_URL}/eventos?limite=50`, {
            headers: getHeaders()
        });
        
        if (!response.ok) throw new Error('Error al cargar eventos');
        
        const eventos = await response.json();
        
        if (eventos.length === 0) {
            eventosContainer.innerHTML = '<p class="placeholder">No hay eventos registrados</p>';
            return;
        }
        
        eventosContainer.innerHTML = eventos.map(evento => 
            crearEventoHTML(evento)
        ).join('');
    } catch (error) {
        console.error('Error al cargar eventos:', error);
    }
}

// Agregar evento al DOM en tiempo real
function agregarEventoAlDOM(evento) {
    if (eventosContainer.querySelector('.placeholder')) {
        eventosContainer.innerHTML = '';
    }
    
    const eventoHTML = crearEventoHTML(evento, true);
    eventosContainer.insertAdjacentHTML('afterbegin', eventoHTML);
}

// Crear HTML de un evento
function crearEventoHTML(evento, esNuevo = false) {
    const fecha = new Date(evento.timestamp);
    const fechaFormateada = fecha.toLocaleString('es-ES');
    
    return `
        <div class="evento-item ${esNuevo ? 'nuevo' : ''}">
            <div class="evento-info">
                <span class="evento-icon">🚨</span>
                <div>
                    <div class="evento-distancia">${evento.distancia} cm</div>
                    <div class="evento-fecha">${fechaFormateada}</div>
                </div>
            </div>
        </div>
    `;
}

// Cargar estadísticas
async function cargarEstadisticas() {
    try {
        const response = await fetch(`${API_URL}/estadisticas`, {
            headers: getHeaders()
        });
        
        if (!response.ok) throw new Error('Error al cargar estadísticas');
        
        const stats = await response.json();
        
        statHoy.textContent = stats.hoy;
        statSemana.textContent = stats.ultimaSemana;
        statTotal.textContent = stats.total;
    } catch (error) {
        console.error('Error al cargar estadísticas:', error);
    }
}

// Limpiar historial
btnLimpiar.addEventListener('click', async () => {
    if (!confirm('¿Estás seguro de eliminar todo el historial?')) return;
    
    try {
        const response = await fetch(`${API_URL}/eventos`, { 
            method: 'DELETE',
            headers: getHeaders()
        });
        
        if (!response.ok) throw new Error('Error al limpiar');
        
        mostrarNotificacion('✓ Historial limpiado', 'success');
        cargarEventos();
        cargarEstadisticas();
    } catch (error) {
        mostrarError('Error al limpiar historial');
    }
});

// Reproducir sonido de alerta (opcional)
function reproducirSonidoAlerta() {
    console.log('🔔 ¡Nueva detección!');
}

// Mostrar notificación
function mostrarNotificacion(mensaje, tipo = 'info') {
    alert(mensaje);
}

function mostrarError(mensaje) {
    mostrarNotificacion(`❌ ${mensaje}`, 'error');
}