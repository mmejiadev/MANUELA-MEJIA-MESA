const API_URL = '/api';
const AUTH_URL = '/auth';
const WS_URL = 'ws://localhost:3001';

let ws;
let estadoActual = 'desactivada';
let token = localStorage.getItem('token');

// Elementos del DOM
const statusBadge = document.getElementById('statusBadge');
const statusText = statusBadge ? statusBadge.querySelector('.status-text') : null;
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
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!response.ok) throw new Error('Token inválido');

        const data = await response.json();
        if (welcomeMessage) welcomeMessage.textContent = `Bienvenida, ${data.user.username} ✦`;
        return true;
    } catch (error) {
        console.error('Error de autenticación:', error);
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login.html';
        return false;
    }
}

function getHeaders() {
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
    };
}

document.addEventListener('DOMContentLoaded', async () => {
    const autenticado = await verificarAutenticacion();
    if (!autenticado) return;

    conectarWebSocket();
    cargarEstado();
    cargarEventos();
    cargarEstadisticas();

    if (umbralRange) {
        umbralRange.addEventListener('input', (e) => {
            if (umbralInput) umbralInput.value = e.target.value;
        });
    }
    if (umbralInput) {
        umbralInput.addEventListener('input', (e) => {
            if (umbralRange) umbralRange.value = e.target.value;
        });
    }
});

if (btnLogout) {
    btnLogout.addEventListener('click', async () => {
        try {
            await fetch(`${AUTH_URL}/logout`, { method: 'POST', headers: getHeaders() });
        } catch (error) {
            console.error('Error al cerrar sesión:', error);
        }
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/login.html';
    });
}

function conectarWebSocket() {
    ws = new WebSocket(WS_URL);

    ws.onopen = () => {
        console.log('✦ Conectado al servidor WebSocket');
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
                if (umbralRange) umbralRange.value = mensaje.datos.umbral;
                if (umbralInput) umbralInput.value = mensaje.datos.umbral;
                break;
            case 'historialLimpiado':
                if (eventosContainer) eventosContainer.innerHTML = '<p class="placeholder">No hay eventos registrados</p>';
                cargarEstadisticas();
                break;
                case 'lecturaReal':
    const distancia = mensaje.datos.distancia;
    if (umbralInput) umbralInput.value = distancia;
    if (umbralRange) umbralRange.value = distancia;
    
    // Llamamos a la función que cambia el color
    actualizarEstiloDistancia(distancia);
    break;
        }
    };

    ws.onclose = () => {
        console.log('✦ Desconectado del WebSocket. Reconectando...');
        setTimeout(conectarWebSocket, 3000);
    };
}

async function cargarEstado() {
    try {
        const response = await fetch(`${API_URL}/estado`, { headers: getHeaders() });
        if (!response.ok) throw new Error('Error al cargar estado');
        const data = await response.json();
        actualizarEstado(data.estado);
        if (umbralRange) umbralRange.value = data.umbral;
        if (umbralInput) umbralInput.value = data.umbral;
    } catch (error) {
        console.error('Error al cargar estado:', error);
        mostrarError('No se pudo conectar con el servidor');
    }
}

function actualizarEstado(estado) {
    estadoActual = estado;
    if (statusBadge) statusBadge.className = `status-badge ${estado}`;
    if (statusText)  statusText.textContent = estado === 'activada' ? '✦ Alarma Activa' : '✦ Alarma Desactivada';
    if (btnActivar)   btnActivar.disabled   = estado === 'activada';
    if (btnDesactivar) btnDesactivar.disabled = estado === 'desactivada';
}

if (btnActivar) {
    btnActivar.addEventListener('click', async () => {
        try {
            const response = await fetch(`${API_URL}/activar`, { method: 'POST', headers: getHeaders() });
            if (!response.ok) throw new Error('Error al activar');
            mostrarNotificacion('✦ Alarma activada', 'success');
        } catch (error) { mostrarError('Error al activar alarma'); }
    });
}

if (btnDesactivar) {
    btnDesactivar.addEventListener('click', async () => {
        try {
            const response = await fetch(`${API_URL}/desactivar`, { method: 'POST', headers: getHeaders() });
            if (!response.ok) throw new Error('Error al desactivar');
            mostrarNotificacion('✦ Alarma desactivada', 'success');
        } catch (error) { mostrarError('Error al desactivar alarma'); }
    });
}

if (btnUmbral) {
    btnUmbral.addEventListener('click', async () => {
        const umbral = umbralInput ? umbralInput.value : 50;
        try {
            const response = await fetch(`${API_URL}/umbral`, {
                method: 'POST', headers: getHeaders(),
                body: JSON.stringify({ umbral: parseInt(umbral) })
            });
            if (!response.ok) throw new Error('Error al actualizar umbral');
            mostrarNotificacion(`✦ Umbral actualizado a ${umbral}cm`, 'success');
        } catch (error) { mostrarError('Error al actualizar umbral'); }
    });
}

async function cargarEventos() {
    try {
        const response = await fetch(`${API_URL}/eventos?limite=50`, { headers: getHeaders() });
        if (!response.ok) throw new Error('Error al cargar eventos');
        const eventos = await response.json();
        if (!eventosContainer) return;
        if (eventos.length === 0) {
            eventosContainer.innerHTML = '<p class="placeholder">✦ No hay eventos registrados</p>';
            return;
        }
        eventosContainer.innerHTML = eventos.map(evento => crearEventoHTML(evento)).join('');
    } catch (error) { console.error('Error al cargar eventos:', error); }
}

function agregarEventoAlDOM(evento) {
    if (!eventosContainer) return;
    if (eventosContainer.querySelector('.placeholder')) eventosContainer.innerHTML = '';
    const eventoHTML = crearEventoHTML(evento, true);
    eventosContainer.insertAdjacentHTML('afterbegin', eventoHTML);
}

function crearEventoHTML(evento, esNuevo = false) {
    const fecha = new Date(evento.timestamp);
    const fechaFormateada = fecha.toLocaleString('es-ES');
    return `
        <div class="evento-item ${esNuevo ? 'nuevo' : ''}">
            <div class="evento-info">
                <span class="evento-icon">🌸</span>
                <div>
                    <div class="evento-distancia">${evento.distancia} cm</div>
                    <div class="evento-fecha">${fechaFormateada}</div>
                </div>
            </div>
        </div>`;
}

async function cargarEstadisticas() {
    try {
        const response = await fetch(`${API_URL}/estadisticas`, { headers: getHeaders() });
        if (!response.ok) throw new Error('Error al cargar estadísticas');
        const stats = await response.json();
        if (statHoy)    statHoy.textContent    = stats.hoy;
        if (statSemana) statSemana.textContent = stats.ultimaSemana;
        if (statTotal)  statTotal.textContent  = stats.total;
    } catch (error) { console.error('Error al cargar estadísticas:', error); }
}

if (btnLimpiar) {
    btnLimpiar.addEventListener('click', async () => {
        if (!confirm('¿Estás segura de eliminar todo el historial?')) return;
        try {
            const response = await fetch(`${API_URL}/eventos`, { method: 'DELETE', headers: getHeaders() });
            if (!response.ok) throw new Error('Error al limpiar');
            mostrarNotificacion('✦ Historial limpiado', 'success');
            cargarEventos(); cargarEstadisticas();
        } catch (error) { mostrarError('Error al limpiar historial'); }
    });
}

function reproducirSonidoAlerta() { console.log('✦ ¡Nueva detección!'); }
function mostrarNotificacion(mensaje, tipo = 'info') { alert(mensaje); }
function mostrarError(mensaje) { mostrarNotificacion(`✦ ${mensaje}`, 'error'); }
function actualizarEstiloDistancia(distancia) {
    const umbralActual = parseInt(umbralInput.value) || 50;
    let color;
    let brillo;

    if (distancia <= umbralActual) {
        // PELIGRO: Muy cerca del umbral o por debajo
        color = '#ff3cac'; // Rosa neón / Rojo
        brillo = 'rgba(255, 60, 172, 0.6)';
    } else if (distancia <= umbralActual + 20) {
        // ADVERTENCIA: Cerca del límite
        color = '#ff6fd8'; // Rosa claro
        brillo = 'rgba(255, 111, 216, 0.4)';
    } else {
        // SEGURO: Distancia normal
        color = '#bf5fff'; // Tu morado original
        brillo = 'rgba(191, 95, 255, 0.3)';
    }

    // Aplicamos los cambios al slider y al input
    if (umbralRange) {
        umbralRange.style.setProperty('--dinamico', color);
        umbralRange.style.filter = `drop-shadow(0 0 8px ${brillo})`;
    }
    if (umbralInput) {
        umbralInput.style.borderColor = color;
        umbralInput.style.color = color;
    }
}