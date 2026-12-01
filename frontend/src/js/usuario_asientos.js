const API_BASE = window.API_BASE_URL || 'http://localhost:3000/api';
const idHoja = new URLSearchParams(window.location.search).get('idHoja');
const searchContext = new URLSearchParams(window.location.search);
searchContext.delete('idHoja');
document.querySelectorAll('a[href="catalogo_viajes.html"]').forEach((link) => {
    if (searchContext.has('cooperativa')) link.href = `catalogo_viajes.html?${searchContext}`;
});



const tripSummary = document.querySelector('#tripSummary');
const floorTabs = document.querySelector('#floorTabs');
const seatGrid = document.querySelector('#seatGrid');
const seatStatus = document.querySelector('#seatStatus');
const reservationPanel = document.querySelector('#reservationPanel');
const reservationSummary = document.querySelector('#reservationSummary');
const passengerTypesContainer = document.querySelector('#passengerTypesContainer');
const reservationForm = document.querySelector('#reservationForm');
const qrResult = document.querySelector('#qrResult');
const metodoPagoInput = document.querySelector('#metodoPago');
const bancoOrigenInput = document.querySelector('#bancoOrigen');
const reservationError = document.querySelector('#reservationError');
const comprobanteInput = document.querySelector('#comprobante');
const cancelReservation = document.querySelector('#cancelReservation');
const btnSubmitAccion = document.querySelector('#btnSubmitAccion');

const relojTransferencia = document.querySelector('#relojTransferencia');
const barraProgresoTimer = document.querySelector('#barraProgresoTimer');

const DURACION_TIMER_SEGUNDOS = 5 * 60;

let seats = [];
let viajeActual = null;
let selectedSeats = [];
let activeFloor = 1;
let cupoDisponible = Infinity;

let timerInterval = null;
let timerExpiraMs = 0;
let boletosRetenidos = [];

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
}[character]));

const seatStatusClass = (status) => String(status || 'LIBRE').toLowerCase();

const etiquetaVisibleAsiento = (seat) => {
    if (!seat) return '—';
    if (seat.ETIQUETA) return String(seat.ETIQUETA);
    const piso = Number(seat.PIS_ASI) === 2 ? 2 : 1;
    const num = Number(seat.NUMERO) || 1;
    return `${piso}${String(num).padStart(2, '0')}`;
};

const showError = (message) => {
    if (!seatStatus) return;
    seatStatus.className = 'usuario-status error';
    seatStatus.textContent = message;
};

const formatearMMSS = (segundos) => {
    const seg = Math.max(0, Math.floor(segundos));
    const min = Math.floor(seg / 60);
    const rem = seg % 60;
    return `${String(min).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

const detenerTemporizadorTransferencia = () => {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
    timerExpiraMs = 0;
};

const actualizarVistaReloj = () => {
    if (!timerExpiraMs) return;
    const restantes = Math.max(0, Math.ceil((timerExpiraMs - Date.now()) / 1000));
    if (relojTransferencia) {
        relojTransferencia.textContent = formatearMMSS(restantes);
    }
    if (barraProgresoTimer) {
        const pct = Math.min(100, Math.max(0, (restantes / DURACION_TIMER_SEGUNDOS) * 100));
        barraProgresoTimer.style.width = `${pct}%`;
    }
    if (restantes <= 0) {
        manejarExpiracionTemporizador();
    }
};

const holdButton = document.querySelector('#holdSeats');
let busy = false;

function resetSelection() {
    detenerTemporizadorTransferencia();
    selectedSeats = [];
    boletosRetenidos = [];
    reservationForm.reset();
    reservationForm.hidden = true;
    holdButton.hidden = false;
    passengerTypesContainer.replaceChildren();
    reservationPanel.classList.remove('visible');
}

async function manejarExpiracionTemporizador() {
    resetSelection();
    await loadSeats();
    await restoreSelection();
    if (!boletosRetenidos.length) showError('El plazo de selección terminó. Consulta los asientos disponibles.');
}

const calcularTotalSeleccionado = () => {
    return selectedSeats.reduce((sum, seat) => {
        const base = Number(seat.PRE_TIP || seat.PRECIO_ASIENTO || viajeActual?.tarifaBase || 5);
        const select = passengerTypesContainer?.querySelector(`[data-seat-id="${seat.ID_ASI}"]`);
        const tipo = select ? select.value : 'ADULTO';
        const mitad = ['NINO', 'ADULTO_MAYOR', 'DISCAPACIDAD'].includes(tipo);
        const cents = Math.round(base * 100);
        const final = Math.round(cents * (mitad ? 0.5 : 1));
        const line = select?.closest('fieldset')?.querySelector('output') || select?.parentElement?.querySelector('output');
        if (line) line.textContent = 'Descuento USD ' + ((cents - final) / 100).toFixed(2) + ' · Precio individual USD ' + (final / 100).toFixed(2);
        return sum + final / 100;
    }, 0);
};

const actualizarResumenReserva = () => {
    if (!reservationSummary) return;
    const totalEstimado = calcularTotalSeleccionado();
    selectedSeats.forEach(seat => {
        const select = passengerTypesContainer.querySelector(`[data-seat-id="${seat.ID_ASI}"]`);
        const line = select?.parentElement.querySelector('output');
        if (!line) return;
        const cents = Math.round(seat.PRE_TIP * 100);
        const final = select.value === 'ADULTO' ? cents : Math.round(cents / 2);
        line.textContent = 'Descuento USD ' + ((cents-final)/100).toFixed(2) + ' · Individual USD ' + (final/100).toFixed(2);
    });
    const etiquetas = selectedSeats.map(etiquetaVisibleAsiento).join(', ');
    reservationSummary.textContent = `${selectedSeats.length} asiento(s) seleccionado(s) (${etiquetas || 'ninguno'}). Total a pagar: $${totalEstimado.toFixed(2)}`;
};

const renderFloor = (floor) => {
    activeFloor = floor;
    document.querySelectorAll('.floor-tab').forEach((tab) => tab.classList.toggle('active', Number(tab.dataset.floor) === floor));
    const floorSeats = seats.filter((seat) => Number(seat.PIS_ASI) === floor)
        .sort((first, second) => String(first.ID_ASI).localeCompare(String(second.ID_ASI), undefined, { numeric: true }));

    seatGrid.innerHTML = SeatPlan.render(viajeActual.plantilla, floor, floorSeats, (seat, cell) =>
        SeatPlan.button(seat, 'data-seat', seat.ESTADO_ASIENTO === 'LIBRE' && cupoDisponible !== 0, selectedSeats.some(s => s.ID_ASI === seat.ID_ASI), cell), viajeActual.modeloPlantilla);
    seatGrid.querySelectorAll('.seat.libre').forEach((button) => button.addEventListener('click', () => selectSeat(button.dataset.seat)));
};

const renderTabs = (floors) => {
    floorTabs.innerHTML = floors.map((floor) => `<button class="floor-tab${floor === activeFloor ? ' active' : ''}" data-floor="${floor}" role="tab" type="button">${floors.length > 1 ? (floor === 1 ? 'Planta baja' : 'Planta alta') : 'Distribución del Bus'}</button>`).join('');
    floorTabs.querySelectorAll('.floor-tab').forEach((button) => button.addEventListener('click', () => renderFloor(Number(button.dataset.floor))));
};

function renderPassengerTypes() {
    passengerTypesContainer.innerHTML = selectedSeats.map(seat => `
        <fieldset class="usuario-field" data-asiento="${escapeHtml(seat.ID_ASI)}">
          <legend>Pasajero del asiento ${escapeHtml(etiquetaVisibleAsiento(seat))} · ${escapeHtml(seat.NOM_TIP || 'NORMAL')} (base ${Number(viajeActual?.tarifaBase || seat.PRE_TIP || 5).toFixed(2)} + recargo ${Number(seat.RECARGO_TIP || 0).toFixed(2)} = $${Number(seat.PRE_TIP || 5).toFixed(2)})</legend>
          <label>Nombre completo <input name="nombre" maxlength="100" required></label>
          <label>Tipo de documento <select name="documento"><option value="cedula">Cédula ecuatoriana</option><option value="extranjero">Documento extranjero</option></select></label>
          <label>Identificación <input name="cedula" maxlength="10" autocomplete="off" required></label>
          <label>Categoría <select name="tipo" data-seat-id="${escapeHtml(seat.ID_ASI)}">
            <option value="ADULTO">Adulto (100%)</option><option value="NINO">Niño / Menor (50%)</option>
            <option value="ADULTO_MAYOR">Adulto mayor (50%)</option><option value="DISCAPACIDAD">Discapacidad (50%)</option>
          </select><output aria-live="polite"></output></label>
        </fieldset>`).join('');
}
passengerTypesContainer.addEventListener('change', actualizarResumenReserva);

const selectSeat = (seatId) => {
    if (busy || boletosRetenidos.length > 0) {
        return showError('Completa o cancela la selección actual antes de elegir otros asientos.');
    }
    const seat = seats.find((item) => item.ID_ASI === seatId);
    if (!seat) return;
    if (selectedSeats.some((item) => item.ID_ASI === seatId)) {
        selectedSeats = selectedSeats.filter((item) => item.ID_ASI !== seatId);
    } else {
        if (selectedSeats.length >= cupoDisponible) return showError('Alcanzaste el cupo disponible para esta frecuencia.');
        selectedSeats.push(seat);
    }
    renderFloor(activeFloor);
    actualizarResumenReserva();
    reservationPanel.classList.toggle('visible', selectedSeats.length > 0);
};

const loadSeats = async () => {
    if (!idHoja) return showError('Falta seleccionar una salida.');
    try {
        const cooperativeQuery = searchContext.has('cooperativa') ? `?${new URLSearchParams({ cooperativa: searchContext.get('cooperativa') })}` : '';
        const response = await fetch(`${API_BASE}/usuario/reservas/${encodeURIComponent(idHoja)}/asientos${cooperativeQuery}`);
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || 'No fue posible cargar los asientos.');
        seats = data.asientos;

        const viaje = data.viaje;
        viajeActual = viaje;
        cupoDisponible = viaje.cupoPasajerosDisponible ?? Infinity;
        const rutaTexto = viaje.origen && viaje.destino ? `${escapeHtml(viaje.origen)} → ${escapeHtml(viaje.destino)} · ` : '';
        const horaTexto = viaje.horaSalida ? `Salida: ${escapeHtml(viaje.horaSalida)} · ` : '';
        const tarifaTexto = viaje.tarifaBase ? ` · Tarifa base: $${Number(viaje.tarifaBase).toFixed(2)}` : '';
        tripSummary.innerHTML = `
            ${viaje.imgBus ? `<img src="${escapeHtml(viaje.imgBus)}" alt="Bus ${escapeHtml(viaje.numeroBus)}" style="width: 110px; height: 75px; object-fit: cover; border-radius: 8px; border: 1px solid var(--usuario-border);" />` : ''}
            <div>
                <strong style="font-size: 16px; color: var(--usuario-primary);">Bus N° ${escapeHtml(viaje.numeroBus)}${viaje.placaBus ? ` · Placa ${escapeHtml(viaje.placaBus)}` : ''} (${escapeHtml(viaje.pisos)} piso(s))</strong><br>
                <span style="color: var(--usuario-muted); font-size: 13px;">${rutaTexto}${horaTexto}Fecha: ${escapeHtml(viaje.fecha?.slice(0, 10))}${tarifaTexto}</span>
            </div>
        `;

        const floors = [...new Set(seats.map((seat) => Number(seat.PIS_ASI)))].sort((a, b) => a - b);
        activeFloor = floors[0];
        renderTabs(floors);
        renderFloor(activeFloor);
        const libres = seats.filter((seat) => seat.ESTADO_ASIENTO === 'LIBRE').length;
        seatStatus.textContent = `Hay ${Math.min(libres, cupoDisponible)} plaza(s) disponible(s).`;
    } catch (error) {
        showError(error.message);
        seatGrid.innerHTML = '<p class="usuario-empty">No se pudo cargar el mapa de asientos.</p>';
    }
};


async function requestCheckout(path, options) {
    const response = await fetch(API_BASE + '/usuario/reservas' + path, options);
    const data = await response.json();
    if (!response.ok || !data.success) throw Object.assign(new Error(data.message || 'No se pudo completar la operación.'), {
        code: data.code, asientos: data.asientos
    });
    return data;
}

async function restoreSelection() {
    const data = await requestCheckout('/' + encodeURIComponent(idHoja) + '/bloqueos');
    if (!data.bloqueos.length) return;
    const held = data.bloqueos.map(row => {
        const seat = seats.find(item => item.ID_ASI === row.asiento);
        if (!seat) throw new Error('Cambió la unidad asignada. Actualiza la disponibilidad.');
        return {...seat, PRE_TIP: row.precio};
    });
    selectedSeats = held;
    boletosRetenidos = data.bloqueos.map(row => row.boleto);
    reservationPanel.classList.add('visible');
    holdButton.hidden = true;
    reservationForm.hidden = false;
    renderPassengerTypes();
    actualizarResumenReserva();
    renderFloor(activeFloor);
    detenerTemporizadorTransferencia();
    const remaining = Date.parse(data.bloqueos[0].vence) - Date.parse(data.bloqueos[0].ahora);
    timerExpiraMs = Date.now() + remaining;
    timerInterval = setInterval(actualizarVistaReloj, 1000);
    actualizarVistaReloj();
}

holdButton.addEventListener('click', async () => {
    if (busy || !selectedSeats.length) return;
    busy = holdButton.disabled = true;
    qrResult.hidden = true;
    try {
        await requestCheckout('/bloqueos', {
            method: 'POST', headers: {'Content-Type':'application/json'},
            body: JSON.stringify({idHoja, asientos:selectedSeats.map(seat => seat.ID_ASI)})
        });
        await loadSeats();
        await restoreSelection();
    } catch (error) {
        if (error.code === 'ASIENTOS_OCUPADOS') {
            const ocupados = new Set(error.asientos || []);
            const retirados = selectedSeats.filter(seat => ocupados.has(seat.ID_ASI)).map(etiquetaVisibleAsiento);
            await loadSeats();
            selectedSeats = selectedSeats.flatMap(seat => seats.filter(actual =>
                actual.ID_ASI === seat.ID_ASI && actual.ESTADO_ASIENTO === 'LIBRE' && !ocupados.has(actual.ID_ASI)));
            if (viajeActual) renderFloor(activeFloor);
            actualizarResumenReserva();
            reservationPanel.classList.toggle('visible', selectedSeats.length > 0);
            showError(retirados.length ? `Se ocuparon los asientos ${retirados.join(', ')}. Los demás asientos libres siguen seleccionados.` : error.message);
        } else if (error.code === 'BLOQUEO_EXISTENTE') {
            try {
                await loadSeats();
                await restoreSelection();
                if (!boletosRetenidos.length) showError('La selección anterior ya venció. Vuelve a elegir los asientos.');
            } catch (restoreError) { showError(restoreError.message); }
        } else showError(error.message);
    } finally {
        busy = holdButton.disabled = false;
    }
});

reservationForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !boletosRetenidos.length || timerExpiraMs <= Date.now()) return;
    reservationError.hidden = true;
    const groups = [...passengerTypesContainer.querySelectorAll('fieldset[data-asiento]')];
    const passengers = groups.map(group => ({
        asiento: group.dataset.asiento, nombre: group.elements.namedItem('nombre').value.trim(),
        documento: group.elements.namedItem('documento').value,
        cedula: group.elements.namedItem('cedula').value.trim().toUpperCase(),
        tipo: group.elements.namedItem('tipo').value
    }));
    const showReservationError = message => {
        reservationError.textContent = message;
        reservationError.hidden = false;
    };
    const documents = new Set();
    for (const [index, person] of passengers.entries()) {
        const seat = selectedSeats.find(item => item.ID_ASI === person.asiento);
        const label = seat ? etiquetaVisibleAsiento(seat) : person.asiento;
        const esCedula = person.documento === 'cedula';
        const formatoValido = esCedula ? /^\d{10}$/.test(person.cedula) : /^[A-Z0-9]{5,10}$/.test(person.cedula);
        const valido = formatoValido && (!esCedula || window.EcuadorValidation.cedula(person.cedula));
        if (!person.nombre || !valido || documents.has(person.cedula)) {
            let mensaje = 'El documento ya se usó en otro asiento.';
            if (!person.nombre) mensaje = 'Ingresa el nombre del pasajero.';
            else if (!formatoValido) mensaje = esCedula ? 'La cédula ecuatoriana debe tener 10 dígitos.'
                : 'El documento extranjero debe tener entre 5 y 10 letras o números.';
            else if (!valido) mensaje = 'El número no supera la validación de cédula ecuatoriana. Compáralo con el documento del pasajero.';
            showReservationError(`Asiento ${label}. ${mensaje}`);
            groups[index].elements.namedItem(!person.nombre ? 'nombre' : 'cedula').focus();
            return;
        }
        documents.add(person.cedula);
    }
    const values = new FormData();
    values.set('idHoja', idHoja);
    values.set('idBoletos', JSON.stringify(boletosRetenidos));
    values.set('pasajeros', JSON.stringify(passengers));
    values.set('metodoPago', metodoPagoInput.value);
    values.set('bancoOrigen', bancoOrigenInput.value);
    values.set('comprobante', comprobanteInput.files[0]);
    busy = btnSubmitAccion.disabled = cancelReservation.disabled = true;
    try {
        const result = await requestCheckout('', {method:'POST', body:values});
        resetSelection();
        await loadSeats();
        qrResult.hidden = false;
        qrResult.textContent = result.message;
    } catch (error) {
        showReservationError(error.message);
    } finally {
        busy = btnSubmitAccion.disabled = cancelReservation.disabled = false;
    }
});

cancelReservation.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    try {
        for (const id of boletosRetenidos) await requestCheckout('/' + encodeURIComponent(id) + '/cancelar', {method:'PUT'});
        resetSelection();
        await loadSeats();
    } catch (error) {
        resetSelection();
        await loadSeats();
        await restoreSelection();
        showError(error.message);
    } finally { busy = false; }
});

window.TransportSession.ready.then(async user => {
    if (!user || !idHoja) return showError('Abre una salida desde el catálogo.');
    await loadSeats();
    await restoreSelection();
}).catch(error => showError(error.message));
