(async () => {
  'use strict';

  const usuario = window.TransportSession ? await window.TransportSession.ready : null;
  if (!document.documentElement.classList.contains('panel-authorized') && usuario?.rolId !== 'R002') {
    return;
  }

  const API = (window.API_BASE_URL || 'http://localhost:3000/api').replace(/\/$/, '');
  const $ = (id) => document.getElementById(id);
  const fechaParada = $('fechaParada');
  if (fechaParada) fechaParada.value = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());

  const estado = {
    parada: [],
    flota: [],
    busParaReemplazo: null,
    guardando: false
  };

  let toastTimer = null;
  let cargaPendiente = Promise.resolve();

  function escapeHtml(valor) {
    return String(valor ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function etiquetaEstado(codigo) {
    const mapa = {
      PARADA: 'En parada',
      OPERANDO: 'Operando',
      TALLER: 'En taller',
      ACTIVO: 'Activo',
      '1': 'Activo',
      MANTENIMIENTO: 'Mantenimiento'
    };
    return mapa[codigo] || codigo || 'S/E';
  }

  function claseEstado(codigo) {
    if (codigo === '1' || codigo === 'ACTIVO') return 'badge badge-activo';
    const conocidas = ['PARADA', 'OPERANDO', 'TALLER', 'MANTENIMIENTO'];
    if (conocidas.includes(codigo)) return `badge badge-${codigo.toLowerCase()}`;
    return 'badge badge-sin';
  }

  function mostrarToast(mensaje, esError = false) {
    const toast = $('toast');
    if (!toast) return;
    toast.textContent = mensaje;
    toast.classList.toggle('is-error', Boolean(esError));
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
  }

  function actualizarAviso(mensaje, esError = false) {
    const aviso = $('avisoParada');
    const texto = $('mensajeEstadoParada');
    if (texto) texto.textContent = mensaje;
    aviso?.classList.toggle('is-error', Boolean(esError));
  }

  function abrirDialogo(el) {
    if (!el) return;
    if (typeof el.showModal === 'function') {
      if (!el.open) el.showModal();
    } else {
      el.open = true;
      el.setAttribute?.('open', '');
    }
  }

  function cerrarDialogo(el) {
    if (!el) return;
    if (typeof el.close === 'function') {
      if (el.open) el.close();
    } else {
      el.open = false;
      el.removeAttribute?.('open');
    }
  }

  async function fetchJson(url, options) {
    const respuesta = await fetch(url, options);
    const data = await respuesta.json();
    if (!respuesta.ok || !data.success) {
      throw new Error(data.message || 'No se pudo completar la operación.');
    }
    return data;
  }

  function setText(id, value) {
    const el = $(id);
    if (el) el.textContent = String(value);
  }

  function actualizarResumen() {
    const buses = estado.flota;
    const enParada = estado.parada.length;
    const operando = buses.filter((b) => b.EST_BUS === 'OPERANDO').length;
    const taller = buses.filter((b) => b.EST_BUS === 'TALLER' || b.EST_BUS === 'MANTENIMIENTO').length;
    setText('metricTotalFlota', buses.length);
    setText('metricEnParada', enParada);
    setText('metricOperando', operando);
    setText('metricTaller', taller);
  }

  function renderParada(buses) {
    const tbody = $('tablaParada');
    const vacio = $('paradaVacia');
    if (!tbody) return;

    if (!buses || buses.length === 0) {
      tbody.innerHTML = '';
      if (vacio) vacio.hidden = false;
      setText('contadorParada', '0 buses en parada');
      return;
    }

    if (vacio) vacio.hidden = true;
    tbody.innerHTML = buses.map((b) => `
      <tr>
        <td class="parada-cell-strong">${escapeHtml(b.ID_BUS)}</td>
        <td>${escapeHtml(b.NUM_BUS)}</td>
        <td>${escapeHtml(b.PLA_BUS)}</td>
        <td><span class="${claseEstado(b.EST_BUS)}">${escapeHtml(b.enViaje ? 'Viaje en curso' : etiquetaEstado(b.EST_BUS))}</span>
          ${b.origen ? `<div>${escapeHtml(b.origen)}</div>` : ''}</td>
        <td>${b.EST_BUS === 'PARADA' && !b.enViaje
          ? `<button type="button" class="parada-action parada-action-primary" data-asignar="${escapeHtml(b.ID_BUS)}">Asignar reemplazo</button>`
          : `<button type="button" class="parada-action parada-action-muted" data-asientos="${escapeHtml(b.ID_BUS)}">Ver asientos</button>`}</td>
      </tr>
    `).join('');
    setText('contadorParada', `${buses.length} ${buses.length === 1 ? 'bus en parada' : 'buses en parada'}`);
  }

  function renderFlota(buses) {
    const tbody = $('tablaFlota');
    const vacio = $('flotaVacia');
    if (!tbody) return;

    if (!buses || buses.length === 0) {
      tbody.innerHTML = '';
      if (vacio) vacio.hidden = false;
      setText('contadorFlota', `0 de ${estado.flota.length} unidades`);
      return;
    }

    if (vacio) vacio.hidden = true;
    tbody.innerHTML = buses.map((b) => `
      <tr>
        <td class="parada-cell-strong">${escapeHtml(b.ID_BUS)}</td>
        <td>${escapeHtml(b.NUM_BUS)}</td>
        <td>${escapeHtml(b.PLA_BUS)}</td>
        <td>${escapeHtml(b.ANIO_BUS ?? '—')}</td>
        <td>${escapeHtml(b.NUM_PIS ?? '—')}</td>
        <td><span class="${claseEstado(b.EST_BUS)}">${escapeHtml(etiquetaEstado(b.EST_BUS))}</span></td>
        <td>${escapeHtml(b.TOTAL_ASIENTOS ?? 0)}</td>
        <td><button type="button" class="parada-action parada-action-muted" data-asientos="${escapeHtml(b.ID_BUS)}">Ver asientos</button></td>
      </tr>
    `).join('');
    setText('contadorFlota', `${buses.length} de ${estado.flota.length} unidades`);
  }

  function aplicarFiltrosFlota() {
    const texto = ($('buscarFlota')?.value || '').trim().toLowerCase();
    const estadoSel = $('filtroEstadoFlota')?.value || 'todos';

    const filtrados = estado.flota.filter((b) => {
      if (estadoSel !== 'todos' && b.EST_BUS !== estadoSel) return false;
      if (!texto) return true;
      const campos = [b.ID_BUS, b.NUM_BUS, b.PLA_BUS].map((v) => String(v ?? '').toLowerCase());
      return campos.some((c) => c.includes(texto));
    });

    renderFlota(filtrados);
  }

  async function cargarParada() {
    try {
      const data = await fetchJson(`${API}/coop/parada/flota?estado=PARADA`);
      estado.parada = data.buses || [];
    } catch (error) {
      estado.parada = [];
      renderParada([]);
      mostrarToast(error.message || 'No se pudieron cargar los buses en parada.', true);
      throw error;
    }
  }

  async function incluirReservas() {
    const rotacion = window.CoopRotacion;
    const cooperativaId = usuario?.cooperativaId || window.App?.sesion()?.cooperativaId;
    const fecha = fechaParada?.value;
    if (!rotacion || !cooperativaId || !rotacion.esFechaIso(fecha)) return;
    let guardado;
    try {
      guardado = rotacion.cargar(window.localStorage, cooperativaId, () => null);
    } catch {
      return;
    }
    if (!guardado || ![guardado.general, ...guardado.grupos].some(hoja => hoja?.asignaciones?.[fecha])) return;
    const [catalogo, datos] = await Promise.all([
      fetchJson(`${API}/coop/frecuencias`), fetchJson(`${API}/coop/grupos-programacion`)
    ]);
    const activos = datos.enCurso || [];
    const enViaje = new Set(activos.map(viaje => viaje.ID_BUS));
    const porBus = new Map(estado.parada.map(bus => [bus.ID_BUS, { ...bus, enViaje: enViaje.has(bus.ID_BUS) }]));
    const flota = new Map(estado.flota.map(bus => [bus.ID_BUS, bus]));
    const frecuencias = (catalogo.frecuencias || []).filter(f => String(f.EST_RES) === '1');
    for (const { id, origen } of rotacion.reservasDeFecha(guardado, frecuencias, datos.grupos || [], activos, fecha)) {
      const unidad = porBus.get(id) || flota.get(id);
      if (!unidad) continue;
      const origenes = new Set([...(unidad.origenes || []), origen]);
      porBus.set(id, { ...unidad, origenes, origen: [...origenes].join(' / '), enViaje: enViaje.has(id) });
    }
    estado.parada = [...porBus.values()];
  }

  async function cargarFlotaCompleta() {
    try {
      const data = await fetchJson(`${API}/coop/parada/flota`);
      estado.flota = data.buses || [];
      actualizarResumen();
      aplicarFiltrosFlota();
    } catch (error) {
      estado.flota = [];
      actualizarResumen();
      renderFlota([]);
      mostrarToast(error.message || 'No se pudo cargar la flota.', true);
      throw error;
    }
  }

  function cargarTodo() {
    cargaPendiente = cargaPendiente.then(actualizarVista);
    return cargaPendiente;
  }

  async function actualizarVista() {
    const btnActualizar = $('btnActualizarParada');
    if (btnActualizar) btnActualizar.disabled = true;
    actualizarAviso('Consultando buses en parada y flota de tu cooperativa...');
    try {
      await Promise.all([cargarParada(), cargarFlotaCompleta()]);
      try {
        await incluirReservas();
        actualizarAviso(`Información actualizada: ${estado.parada.length} buses en parada y ${estado.flota.length} unidades en tu flota.`);
      } catch (error) {
        actualizarAviso('La flota se cargó. No se pudieron consultar las reservas de la hoja: ' + error.message, true);
      }
    } catch (error) {
      actualizarAviso(error.message || 'No se pudo consultar la parada de buses.', true);
    } finally {
      renderParada(estado.parada);
      actualizarResumen();
      if (btnActualizar) btnActualizar.disabled = false;
    }
  }

  async function cargarHojasParaAsignar() {
    const select = $('hojaSelect');
    if (!select) return;
    const data = await fetchJson(`${API}/coop/hojas-ruta`);
    const hojas = data.hojas || [];
    select.innerHTML = '<option value="">Seleccione una hoja de ruta...</option>' +
      hojas.map((h) => `<option value="${escapeHtml(h.ID_HOJ)}">${escapeHtml(h.ID_HOJ)} · ${escapeHtml(h.CIU_ORI_FRE)} → ${escapeHtml(h.CIU_DES_FRE)}</option>`).join('');
  }

  async function abrirModalAsignar(idBus) {
    estado.busParaReemplazo = idBus;
    setText('busAsignarLabel', idBus);
    setText('errorAsignar', '');
    try {
      await cargarHojasParaAsignar();
      abrirDialogo($('modalAsignar'));
    } catch (error) {
      mostrarToast(error.message || 'No se pudieron cargar las hojas de ruta.', true);
    }
  }

  async function asignarBusReemplazo() {
    if (estado.guardando) return;
    const errorBox = $('errorAsignar');
    if (errorBox) errorBox.textContent = '';

    const idHoja = $('hojaSelect')?.value || '';
    if (!idHoja) {
      if (errorBox) errorBox.textContent = 'Seleccione la hoja de ruta a cubrir.';
      return;
    }

    const btnConfirmar = $('btnConfirmarAsignar');
    estado.guardando = true;
    if (btnConfirmar) btnConfirmar.disabled = true;
    try {
      const data = await fetchJson(`${API}/coop/parada/asignar/${encodeURIComponent(idHoja)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idBusRee: estado.busParaReemplazo })
      });
      cerrarDialogo($('modalAsignar'));
      mostrarToast(data.message || 'Bus de reemplazo asignado correctamente.');
      await cargarTodo();
      actualizarAviso(`Reemplazo asignado. ${estado.parada.length} buses en parada y ${estado.flota.length} unidades en tu flota.`);
    } catch (error) {
      if (errorBox) errorBox.textContent = error.message || 'No se pudo asignar el bus de reemplazo.';
    } finally {
      estado.guardando = false;
      if (btnConfirmar) btnConfirmar.disabled = false;
    }
  }

  function renderAsientos(asientos) {
    const tbody = $('cuerpoAsientos');
    if (!tbody) return;
    if (!asientos || asientos.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4">El bus no tiene asientos registrados.</td></tr>';
      return;
    }

    tbody.innerHTML = asientos.map((a) => {
      const tipo = a.NOM_TIP || a.NOM_TIPO || 'Estándar';
      const precio = a.PRE_TIP !== null && a.PRE_TIP !== undefined && a.PRE_TIP !== ''
        ? `$${Number(a.PRE_TIP).toFixed(2)}`
        : '—';
      return `
        <tr>
          <td class="parada-cell-strong">${escapeHtml(a.ID_ASI)}</td>
          <td>${escapeHtml(a.PIS_ASI)}</td>
          <td>${escapeHtml(tipo)}</td>
          <td>${escapeHtml(precio)}</td>
        </tr>
      `;
    }).join('');
  }

  async function abrirModalAsientos(idBus) {
    setText('busAsientosLabel', idBus);
    const tbody = $('cuerpoAsientos');
    if (tbody) tbody.innerHTML = '<tr><td colspan="4">Cargando asientos...</td></tr>';
    abrirDialogo($('modalAsientos'));

    try {
      const data = await fetchJson(`${API}/coop/parada/buses/${encodeURIComponent(idBus)}/asientos`);
      renderAsientos(data.asientos || []);
    } catch (error) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="4">No se pudieron cargar los asientos.</td></tr>';
      mostrarToast(error.message || 'No se pudieron cargar los asientos.', true);
    }
  }

  function enlazarEventos() {
    fechaParada?.addEventListener('change', cargarTodo);
    window.addEventListener?.('storage', event => {
      if (event.key === window.CoopRotacion?.claveAlmacen(usuario?.cooperativaId)) cargarTodo();
    });
    $('btnActualizarParada')?.addEventListener('click', cargarTodo);
    $('btnConfirmarAsignar')?.addEventListener('click', asignarBusReemplazo);
    $('buscarFlota')?.addEventListener('input', aplicarFiltrosFlota);
    $('filtroEstadoFlota')?.addEventListener('change', aplicarFiltrosFlota);

    document.addEventListener('click', (event) => {
      const btn = event.target?.closest?.('[data-cerrar]');
      if (btn) {
        cerrarDialogo($(btn.dataset.cerrar));
        return;
      }
      if (event.target === $('modalAsignar') || event.target === $('modalAsientos')) {
        cerrarDialogo(event.target);
      }
    });

    $('tablaParada')?.addEventListener('click', (event) => {
      const btn = event.target.closest?.('[data-asignar]');
      if (btn) abrirModalAsignar(btn.dataset.asignar);
      const asientos = event.target.closest?.('[data-asientos]');
      if (asientos) abrirModalAsientos(asientos.dataset.asientos);
    });

    $('tablaFlota')?.addEventListener('click', (event) => {
      const btn = event.target.closest?.('[data-asientos]');
      if (btn) abrirModalAsientos(btn.dataset.asientos);
    });
  }

  enlazarEventos();
  await cargarTodo();
})();
