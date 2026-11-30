(async () => {
  'use strict';

  const usuario = window.TransportSession ? await window.TransportSession.ready : null;
  if (!document.documentElement.classList.contains('admin-authorized') && usuario?.rolId !== 'R001') {
    return;
  }

  const API = (window.API_BASE_URL || 'http://localhost:3000/api').replace(/\/$/, '');
  const $ = (id) => document.getElementById(id);

  const estado = {
    parada: [],
    flota: [],
    busParaReemplazo: null,
    guardando: false
  };

  let toastTimer = null;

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
    const enParada = buses.filter((b) => b.EST_BUS === 'PARADA').length;
    const operando = buses.filter((b) => b.EST_BUS === 'OPERANDO').length;
    const taller = buses.filter((b) => b.EST_BUS === 'TALLER' || b.EST_BUS === 'MANTENIMIENTO').length;
    setText('metricTotalFlota', buses.length);
    setText('metricEnParada', enParada);
    setText('metricOperando', operando);
    setText('metricTaller', taller);
  }

  function actualizarFiltroCooperativas() {
    const select = $('filtroCooperativaFlota');
    if (!select) return;
    const previa = select.value || 'todas';
    const cooperativas = [...new Set(estado.flota.map((b) => String(b.NOM_COP || '').trim()).filter(Boolean))].sort();
    select.innerHTML = '<option value="todas">Todas las cooperativas</option>' +
      cooperativas.map((nom) => `<option value="${escapeHtml(nom)}">${escapeHtml(nom)}</option>`).join('');
    select.value = cooperativas.includes(previa) ? previa : 'todas';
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
        <td><span class="${claseEstado(b.EST_BUS)}">${escapeHtml(etiquetaEstado(b.EST_BUS))}</span></td>
        <td>${escapeHtml(b.NOM_COP)}</td>
        <td><button type="button" class="parada-action parada-action-primary" data-asignar="${escapeHtml(b.ID_BUS)}">Asignar reemplazo</button></td>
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
        <td>${escapeHtml(b.NOM_COP)}</td>
        <td><button type="button" class="parada-action parada-action-muted" data-asientos="${escapeHtml(b.ID_BUS)}">Ver asientos</button></td>
      </tr>
    `).join('');
    setText('contadorFlota', `${buses.length} de ${estado.flota.length} unidades`);
  }

  function aplicarFiltrosFlota() {
    const texto = ($('buscarFlota')?.value || '').trim().toLowerCase();
    const estadoSel = $('filtroEstadoFlota')?.value || 'todos';
    const coopSel = $('filtroCooperativaFlota')?.value || 'todas';

    const filtrados = estado.flota.filter((b) => {
      if (estadoSel !== 'todos' && b.EST_BUS !== estadoSel) return false;
      if (coopSel !== 'todas' && String(b.NOM_COP || '').trim() !== coopSel) return false;
      if (!texto) return true;
      const campos = [b.ID_BUS, b.NUM_BUS, b.PLA_BUS, b.NOM_COP].map((v) => String(v ?? '').toLowerCase());
      return campos.some((c) => c.includes(texto));
    });

    renderFlota(filtrados);
  }

  async function cargarParada() {
    try {
      const data = await fetchJson(`${API}/admin/parada/flota?estado=PARADA`);
      estado.parada = data.buses || [];
      renderParada(estado.parada);
    } catch (error) {
      estado.parada = [];
      renderParada([]);
      mostrarToast(error.message || 'No se pudieron cargar los buses en parada.', true);
      throw error;
    }
  }

  async function cargarFlotaCompleta() {
    try {
      const data = await fetchJson(`${API}/admin/parada/flota`);
      estado.flota = data.buses || [];
      actualizarResumen();
      actualizarFiltroCooperativas();
      aplicarFiltrosFlota();
    } catch (error) {
      estado.flota = [];
      actualizarResumen();
      actualizarFiltroCooperativas();
      renderFlota([]);
      mostrarToast(error.message || 'No se pudo cargar la flota.', true);
      throw error;
    }
  }

  async function cargarTodo() {
    const btnActualizar = $('btnActualizarParada');
    if (btnActualizar) btnActualizar.disabled = true;
    actualizarAviso('Consultando parada de buses y flota registrada...');
    try {
      await Promise.all([cargarParada(), cargarFlotaCompleta()]);
      actualizarAviso(`Información actualizada: ${estado.parada.length} buses en parada y ${estado.flota.length} unidades en flota.`);
    } catch (error) {
      actualizarAviso(error.message || 'No se pudo consultar la parada de buses.', true);
    } finally {
      if (btnActualizar) btnActualizar.disabled = false;
    }
  }

  async function cargarHojasParaAsignar() {
    const select = $('hojaSelect');
    if (!select) return;
    const data = await fetchJson(`${API}/admin/rutas/hojas`);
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
      const data = await fetchJson(`${API}/admin/parada/asignar/${encodeURIComponent(idHoja)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idBusRee: estado.busParaReemplazo })
      });
      cerrarDialogo($('modalAsignar'));
      mostrarToast(data.message || 'Bus de reemplazo asignado correctamente.');
      await Promise.all([cargarParada(), cargarFlotaCompleta()]);
      actualizarAviso(`Reemplazo asignado. ${estado.parada.length} buses en parada y ${estado.flota.length} unidades en flota.`);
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
      const data = await fetchJson(`${API}/admin/parada/buses/${encodeURIComponent(idBus)}/asientos`);
      renderAsientos(data.asientos || []);
    } catch (error) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="4">No se pudieron cargar los asientos.</td></tr>';
      mostrarToast(error.message || 'No se pudieron cargar los asientos.', true);
    }
  }

  function enlazarEventos() {
    $('btnActualizarParada')?.addEventListener('click', cargarTodo);
    $('btnConfirmarAsignar')?.addEventListener('click', asignarBusReemplazo);
    $('buscarFlota')?.addEventListener('input', aplicarFiltrosFlota);
    $('filtroEstadoFlota')?.addEventListener('change', aplicarFiltrosFlota);
    $('filtroCooperativaFlota')?.addEventListener('change', aplicarFiltrosFlota);

    document.querySelectorAll('[data-cerrar]').forEach((btn) => {
      btn.addEventListener('click', () => cerrarDialogo($(btn.dataset.cerrar)));
    });

    [$('modalAsignar'), $('modalAsientos')].forEach((dialogo) => {
      dialogo?.addEventListener('click', (event) => {
        if (event.target === dialogo) cerrarDialogo(dialogo);
      });
    });

    $('tablaParada')?.addEventListener('click', (event) => {
      const btn = event.target.closest?.('[data-asignar]');
      if (btn) abrirModalAsignar(btn.dataset.asignar);
    });

    $('tablaFlota')?.addEventListener('click', (event) => {
      const btn = event.target.closest?.('[data-asientos]');
      if (btn) abrirModalAsientos(btn.dataset.asientos);
    });
  }

  enlazarEventos();
  await cargarTodo();
})();
