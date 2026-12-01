/* RFC-000083 · Planificador rotativo «Hoja de ruta y frecuencias» por grupos de 4 buses.
 * La lógica de rotación es pura (CoopRotacion.*) y la interfaz se monta solo si existe #rotacionApp.
 * Los datos se guardan en localStorage aislados por cooperativa (ID_COP_PER).
 */
(function (global) {
  'use strict';

  const VERSION = 1;
  const PREFIJO_CLAVE = 'coop_rotacion_v1_';
  const MS_DIA = 86400000;

  // Filas de la hoja de ruta (orden fijo de arriba hacia abajo).
  const FILAS = Object.freeze([
    Object.freeze({ id: 'AQ', titulo: 'Ambato - Quito', hora: '7:00 am' }),
    Object.freeze({ id: 'QA', titulo: 'Quito - Ambato', hora: '7:00 am' }),
    Object.freeze({ id: 'P1', titulo: 'Parada 1', hora: '' }),
    Object.freeze({ id: 'P2', titulo: 'Parada 2', hora: '' })
  ]);

  // Rotación diaria: Parada 2 -> Ambato - Quito, Ambato - Quito -> Quito - Ambato,
  // Quito - Ambato -> Parada 1, Parada 1 -> Parada 2. Equivale a desplazar la columna 1 fila hacia abajo.
  function rotar(columna, pasos) {
    const n = columna.length;
    const k = ((pasos % n) + n) % n;
    return columna.map((_, i) => columna[(i - k + n) % n]);
  }

  function esFechaIso(valor) {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
    const [a, m, d] = valor.split('-').map(Number);
    const f = new Date(Date.UTC(a, m - 1, d));
    return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
  }

  function diaUtc(iso) {
    const [a, m, d] = iso.split('-').map(Number);
    return Date.UTC(a, m - 1, d);
  }

  function diasEntre(desde, hasta) {
    return Math.round((diaUtc(hasta) - diaUtc(desde)) / MS_DIA);
  }

  function sumarDias(iso, dias) {
    return new Date(diaUtc(iso) + dias * MS_DIA).toISOString().slice(0, 10);
  }

  function formatoCorto(iso) {
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
  }

  function esColumnaCompleta(col, cantidad = 4) {
    return Array.isArray(col) && col.length === cantidad && new Set(col).size === cantidad &&
      col.every((i) => Number.isInteger(i) && i >= 0 && i < cantidad);
  }

  function normalizarBus(valor) {
    return String(valor ?? '').trim();
  }

  function validarBuses(buses) {
    if (!Array.isArray(buses) || buses.length < 2 || buses.length > 4) return 'Grupo incompleto: ingresa de 2 a 4 buses.';
    const limpios = buses.map(normalizarBus);
    if (limpios.some((b) => !b)) return 'Grupo incompleto: llena los campos de bus en orden.';
    if (limpios.some((b) => !/^[A-Za-z0-9-]{1,10}$/.test(b))) return 'Cada bus debe tener hasta 10 letras, números o guiones.';
    if (new Set(limpios.map((b) => b.toUpperCase())).size !== limpios.length) return 'Los buses del grupo deben ser distintos.';
    return null;
  }

  function nuevoId(grupos) {
    let n = grupos.length + 1;
    const usados = new Set(grupos.map((g) => g.id));
    while (usados.has(`G${n}`)) n += 1;
    return `G${n}`;
  }

  function estadoInicial() {
    return {
      version: VERSION,
      grupoActivo: 'G1',
      grupos: [{
        id: 'G1',
        nombre: 'Grupo 1',
        buses: ['01', '02', '03', '04'],
        fechas: ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28'],
        // Índices de bus (0..3) por fila: [Ambato - Quito, Quito - Ambato, Parada 1, Parada 2].
        asignaciones: {
          '2026-11-25': [0, 1, 2, 3],
          '2026-11-26': [3, 0, 1, 2],
          '2026-11-27': [2, 3, 0, 1],
          '2026-11-28': [1, 2, 3, 0]
        }
      }]
    };
  }

  function sanearEstado(dato) {
    if (!dato || dato.version !== VERSION || !Array.isArray(dato.grupos) || !dato.grupos.length) return null;
    const grupos = [];
    for (const g of dato.grupos) {
      if (!g || typeof g.id !== 'string' || !Array.isArray(g.buses) ||
        (g.buses.length >= 2 ? validarBuses(g.buses) : g.buses.some(bus => !/^[A-Za-z0-9-]{1,10}$/.test(bus)))) return null;
      const fechas = [...new Set((g.fechas || []).filter(esFechaIso))].sort();
      const asignaciones = {};
      for (const f of fechas) {
        const col = g.asignaciones?.[f];
        if (esColumnaCompleta(col, g.buses.length)) asignaciones[f] = col.slice();
      }
      grupos.push({
        id: g.id,
        nombre: String(g.nombre || g.id).slice(0, 40),
        buses: g.buses.map(normalizarBus),
        frecuencias: Array.isArray(g.frecuencias) ? [...new Set(g.frecuencias.filter(id => typeof id === 'string'))] : [],
        fechas,
        asignaciones
      });
    }
    const activo = grupos.some((g) => g.id === dato.grupoActivo) ? dato.grupoActivo : grupos[0].id;
    const general = dato.general && sanearEstado({ version: VERSION, grupos: [{ ...dato.general, id: 'general' }] })?.grupos[0];
    return { version: VERSION, grupoActivo: activo, grupos, general };
  }

  function grupoActivo(estado) {
    return estado.grupos.find((g) => g.id === estado.grupoActivo) || estado.grupos[0];
  }

  function sugerirFecha(grupo, hoyIso) {
    if (grupo.fechas.length) return sumarDias(grupo.fechas[grupo.fechas.length - 1], 1);
    return hoyIso;
  }

  function agregarFecha(grupo, iso) {
    if (!esFechaIso(iso)) return { ok: false, mensaje: 'Selecciona una fecha válida.' };
    if (grupo.fechas.includes(iso)) return { ok: false, mensaje: `La fecha ${formatoCorto(iso)} ya existe en ${grupo.nombre}.` };
    grupo.fechas = [...grupo.fechas, iso].sort();
    return { ok: true, mensaje: `Fecha ${formatoCorto(iso)} agregada. Pulsa «Generar Bus» para asignar las unidades.` };
  }

  // Completa las columnas vacías respetando las asignaciones previas.
  function generar(grupo) {
    const cantidad = grupo.buses.length;
    const completa = f => esColumnaCompleta(grupo.asignaciones[f], cantidad);
    const vacias = grupo.fechas.filter(f => !completa(f));
    if (!grupo.fechas.length) return { ok: false, mensaje: 'Agrega al menos una fecha antes de generar.' };
    if (!vacias.length) return { ok: false, mensaje: 'No hay fechas vacías para generar.' };
    const error = validarBuses(grupo.buses);
    if (error) return { ok: false, mensaje: error };

    for (const fecha of vacias) {
      const llenas = grupo.fechas.filter(completa);
      if (!llenas.length) {
        // Grupo nuevo: se inicializa en su orden de registro.
        grupo.asignaciones[fecha] = grupo.buses.map((_, i) => i);
        continue;
      }
      const previas = llenas.filter((f) => f < fecha);
      const referencia = previas.length ? previas[previas.length - 1] : llenas[0];
      grupo.asignaciones[fecha] = rotar(grupo.asignaciones[referencia], diasEntre(referencia, fecha));
    }
    return { ok: true, mensaje: `Se generaron ${vacias.length} fecha(s). Recuerda pulsar «Guardar».` };
  }

  function guardarGrupo(estado, { id, nombre, buses }) {
    const limpios = (buses || []).map(normalizarBus);
    while (limpios.length && !limpios.at(-1)) limpios.pop();
    const error = validarBuses(limpios);
    if (error) return { ok: false, mensaje: error };
    const nombreLimpio = String(nombre || '').trim().slice(0, 40);
    if (id) {
      const grupo = estado.grupos.find((g) => g.id === id);
      if (!grupo) return { ok: false, mensaje: 'El grupo ya no existe.' };
      actualizarBuses(grupo, limpios);
      grupo.nombre = nombreLimpio || grupo.nombre;
      estado.grupoActivo = grupo.id;
      return { ok: true, mensaje: `${grupo.nombre} actualizado.` };
    }
    const nuevo = {
      id: nuevoId(estado.grupos),
      nombre: nombreLimpio || `Grupo ${estado.grupos.length + 1}`,
      buses: limpios,
      fechas: [],
      asignaciones: {}
    };
    estado.grupos.push(nuevo);
    estado.grupoActivo = nuevo.id;
    return { ok: true, mensaje: `${nuevo.nombre} creado. Agrega fechas y pulsa «Generar Bus».` };
  }

  function actualizarBuses(hoja, buses) {
    if (buses.length !== hoja.buses.length) {
      for (const [fecha, columna] of Object.entries(hoja.asignaciones)) {
        const nueva = columna.filter(indice => indice < buses.length);
        for (let indice = 0; indice < buses.length; indice++) {
          if (!nueva.includes(indice)) nueva.push(indice);
        }
        hoja.asignaciones[fecha] = nueva;
      }
    }
    hoja.buses = buses;
  }

  function claveAlmacen(cooperativaId) {
    const id = String(cooperativaId || '').trim().toUpperCase();
    return id ? PREFIJO_CLAVE + id : null;
  }

  function cargar(almacen, cooperativaId, inicial = estadoInicial) {
    const clave = claveAlmacen(cooperativaId);
    if (!clave || !almacen) return inicial();
    try {
      const crudo = almacen.getItem(clave);
      return (crudo && sanearEstado(JSON.parse(crudo))) || inicial();
    } catch {
      return inicial();
    }
  }

  function guardar(almacen, cooperativaId, estado) {
    const clave = claveAlmacen(cooperativaId);
    if (!clave) return { ok: false, mensaje: 'No se identificó la cooperativa de la sesión.' };
    try {
      almacen.setItem(clave, JSON.stringify(estado));
      return { ok: true, mensaje: 'Hoja de ruta guardada correctamente.' };
    } catch {
      return { ok: false, mensaje: 'No se pudo guardar en este navegador.' };
    }
  }

  function horario(fecha, frecuencia) {
    const inicio = String(frecuencia.FEC_HOR_INI_FRE || '').slice(0, 10);
    const fin = String(frecuencia.FEC_HOR_FIN_FRE || '').slice(0, 10);
    const salida = String(frecuencia.HORA_SAL_FRE || '').slice(0, 5);
    const llegada = String(frecuencia.HORA_LLE_FRE || '').slice(0, 5);
    const horaValida = /^([01]\d|2[0-3]):[0-5]\d$/;
    if ((inicio && fecha < inicio) || (fin && fecha > fin) || !horaValida.test(salida) || !horaValida.test(llegada)) return null;
    return {
      salida: Date.parse(`${fecha}T${salida}:00-05:00`),
      llegada: Date.parse(`${llegada <= salida ? sumarDias(fecha, 1) : fecha}T${llegada}:00-05:00`)
    };
  }

  function planificarTurnos(grupo, frecuencias, viajesActivos = []) {
    const disponibilidad = new Map();
    const activos = new Map();
    for (const viaje of viajesActivos) {
      const desde = Date.parse(viaje.desde);
      if (Number.isFinite(desde)) activos.set(viaje.ID_BUS, Math.min(desde, activos.get(viaje.ID_BUS) ?? Infinity));
    }
    const plan = {};
    for (const fecha of grupo.fechas) {
      const orden = grupo.asignaciones[fecha];
      if (!esColumnaCompleta(orden, grupo.buses.length)) continue;
      const candidatos = orden.map(i => grupo.buses[i]);
      const turnos = {};
      for (const [indice, frecuencia] of frecuencias.entries()) {
        const tramo = horario(fecha, frecuencia);
        if (!tramo) continue;
        const prioridad = candidatos[indice];
        const bus = [prioridad, ...candidatos].find(id => id && candidatos.includes(id) &&
          (disponibilidad.get(id) ?? 0) <= tramo.salida && (activos.get(id) ?? Infinity) >= tramo.salida);
        if (!bus) continue;
        turnos[frecuencia.ID_FRE] = bus;
        disponibilidad.set(bus, tramo.llegada);
        candidatos[candidatos.indexOf(bus)] = null;
      }
      const finDelDia = Date.parse(`${sumarDias(fecha, 1)}T00:00:00-05:00`);
      const espera = id => (activos.get(id) ?? Infinity) < finDelDia ? Number.MAX_VALUE : disponibilidad.get(id) ?? 0;
      const reservas = candidatos.filter(Boolean).sort((a, b) => espera(b) - espera(a));
      plan[fecha] = { turnos, reservas };
    }
    return plan;
  }

  function frecuenciasSinGrupo(estado, frecuencias, gruposBD = []) {
    const vinculadas = new Set([
      ...estado.grupos.flatMap(grupo => grupo.frecuencias || []),
      ...gruposBD.flatMap(grupo => [grupo.ID_FRE_PER, ...(grupo.TIPO === 'FRECUENCIA' ? grupo.miembros || [] : [])])
    ].filter(id => typeof id === 'string').map(id => id.trim().toUpperCase()));
    return frecuencias.filter(f => !vinculadas.has(f.ID_FRE.trim().toUpperCase()));
  }

  function reservasDeFecha(estado, frecuencias, gruposBD, viajesActivos, fecha) {
    const reservas = [];
    for (const hoja of [estado.general, ...estado.grupos].filter(Boolean)) {
      const rutas = hoja === estado.general ? frecuenciasSinGrupo(estado, frecuencias, gruposBD)
        : (hoja.frecuencias || []).map(id => frecuencias.find(f => f.ID_FRE === id)).filter(Boolean);
      const turno = planificarTurnos(hoja, rutas, viajesActivos)[fecha];
      turno?.reservas.slice(0, 2).forEach((id, indice) => reservas.push({
        id, origen: `Parada ${indice + 1} · ${hoja === estado.general ? 'Hoja general' : hoja.nombre}`
      }));
    }
    return reservas;
  }

  const CoopRotacion = {
    FILAS, rotar, esFechaIso, diasEntre, sumarDias, formatoCorto, esColumnaCompleta,
    validarBuses, estadoInicial, sanearEstado, grupoActivo, sugerirFecha, agregarFecha,
    generar, guardarGrupo, claveAlmacen, cargar, guardar, planificarTurnos, reservasDeFecha
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CoopRotacion;
  global.CoopRotacion = CoopRotacion;

  /* ------------------------------- Interfaz ------------------------------- */

  function escapar(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function hoyLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  async function montar(doc) {
    const raiz = doc.getElementById('rotacionApp');
    if (!raiz) return;
    if (global.TransportSession) await global.TransportSession.ready;
    const usuario = global.App?.sesion?.() || global.TransportSession?.user || null;
    const cooperativaId = usuario?.cooperativaId;
    let almacen = null;
    try { almacen = global.localStorage; } catch { almacen = null; }

    const usarCatalogo = typeof global.App?.api === 'function';
    const estado = cargar(almacen, cooperativaId, usarCatalogo ? () => ({
      version: VERSION, grupoActivo: 'G1',
      grupos: [{ id: 'G1', nombre: 'Grupo 1', buses: [], fechas: [], asignaciones: {} }]
    }) : estadoInicial);
    if (usarCatalogo) estado.general ||= { id: 'general', buses: [], fechas: [], asignaciones: {} };
    let flota = new Map();
    let frecuencias = [];
    let gruposBD = [];
    let viajesActivos = [];
    let vistaIndividual = false;
    const hojaActual = () => usarCatalogo && !vistaIndividual ? estado.general : grupoActivo(estado);
    const busesAgrupados = () => new Set(estado.grupos.flatMap(g => g.buses));
    const flotaDeLaVista = () => vistaIndividual ? [...flota.values()]
      : [...flota.values()].filter(bus => !busesAgrupados().has(bus.ID_BUS) && !bus.ID_GRU);
    let solicitud = 0;

    const el = (id) => doc.getElementById(id);
    const tabla = el('rotacionTabla');
    const unidades = el('rotacionUnidades');
    const agregarUnidad = usarCatalogo ? el('rotacionAgregarUnidad') : null;
    const unidadDisponible = usarCatalogo ? el('rotacionUnidadDisponible') : null;
    const aviso = el('rotacionAviso');
    const nombreGrupo = el('rotacionGrupoNombre');
    const tituloUnidades = el('rotacionTituloUnidades');
    const botonGrupo = el('rotacionBtnGrupo');
    const agregarBus = el('rotacionAgregarBus');
    const camposGrupo = el('rotacionCamposGrupo');
    const selectorGrupoEdicion = el('rotacionSelectorGrupo');
    const camposFrecuencias = el('rotacionCamposFrecuencias');
    const nuevoGrupo = el('rotacionNuevoGrupo');
    const publicar = usarCatalogo ? el('rotacionBtnPublicar') : null;
    const formFecha = el('rotacionFormFecha');
    const inputFecha = el('rotacionFecha');
    const formGrupo = el('rotacionFormGrupo');
    const selectGrupo = el('rotacionSelectGrupo');
    const grupoVisible = usarCatalogo ? el('rotacionGrupoVisible') : null;
    const filtroGrupo = usarCatalogo ? el('rotacionFiltroGrupo') : null;
    const inputNombre = el('rotacionNombreGrupo');
    const inputsBus = [0, 1, 2, 3].map((i) => el(`rotacionBus${i + 1}`));
    const frecuenciasGrupo = usarCatalogo ? el('rotacionFrecuenciasGrupo') : null;
    const controles = ['rotacionBtnFecha', 'rotacionBtnGrupo', 'rotacionBtnGenerar', 'rotacionBtnGuardar'].map(el);
    let publicando = false;
    let editandoId = null;

    function mostrar(resultado) {
      if (!aviso) return;
      aviso.className = `rotacion-aviso ${resultado.ok ? 'is-ok' : 'is-error'}`;
      aviso.textContent = resultado.mensaje;
      aviso.hidden = false;
    }

    function frecuenciasDeLaVista(grupo) {
      if (vistaIndividual) return (grupo.frecuencias || []).map(id => frecuencias.find(f => f.ID_FRE === id)).filter(Boolean);
      return frecuenciasSinGrupo(estado, frecuencias, gruposBD);
    }

    function render() {
      const grupo = hojaActual();
      const numeroBus = id => usarCatalogo ? flota.get(id)?.NUM_BUS : id;
      const ordenFrecuencias = frecuenciasDeLaVista(grupo);
      const plan = usarCatalogo ? planificarTurnos(grupo, ordenFrecuencias, viajesActivos) : null;
      if (nombreGrupo) nombreGrupo.textContent = (!usarCatalogo || vistaIndividual) && grupo.nombre ? ' · ' + grupo.nombre : '';
      if (usarCatalogo) {
        if (tituloUnidades) tituloUnidades.textContent = vistaIndividual ? 'Unidades del grupo' : 'Unidades de la hoja general';
        if (botonGrupo) botonGrupo.textContent = vistaIndividual ? 'Grupo' : 'Editar unidades';
        if (agregarBus) agregarBus.textContent = vistaIndividual ? 'Añadir al grupo' : 'Añadir a la hoja';
      }
      const cabecera = grupo.fechas.map((f) => `<th scope="col" title="${escapar(f)}">${formatoCorto(f)}</th>`).join('');
      const filasCatalogo = ordenFrecuencias.map(f => ({
        id: f.ID_FRE, frecuencia: f,
        titulo: f.CIU_ORI_FRE + ' - ' + f.CIU_DES_FRE,
        hora: 'Salida ' + (f.HORA_SAL_FRE?.slice(0, 5) || 'sin hora') + ' · Llegada estimada ' + (f.HORA_LLE_FRE?.slice(0, 5) || 'sin hora')
      }));
      const filas = (usarCatalogo ? [...filasCatalogo, ...FILAS.slice(2)] : FILAS).map((fila, i) => {
        const celdas = grupo.fechas.map((f) => {
          const col = grupo.asignaciones[f];
          const id = usarCatalogo ? (fila.frecuencia ? plan[f]?.turnos[fila.id] : plan[f]?.reservas[i - filasCatalogo.length])
            : esColumnaCompleta(col, grupo.buses.length) ? grupo.buses[col[i]] : null;
          const numero = numeroBus(id);
          if (usarCatalogo && numero != null) {
            const opciones = flotaDeLaVista().filter(bus => bus.ID_BUS === id || !grupo.buses.includes(bus.ID_BUS));
            return `<td><select class="filter-select" data-reemplazar-bus="${escapar(id)}"
              aria-label="${escapar(fila.titulo + ' ' + formatoCorto(f) + ', reemplazar bus ' + numero)}">${opciones
                .map(bus => `<option value="${escapar(bus.ID_BUS)}"${bus.ID_BUS === id ? ' selected' : ''}>${escapar(bus.NUM_BUS)}</option>`).join('')}</select></td>`;
          }
          return numero != null
            ? `<td>${escapar(numero)}</td>`
            : '<td class="rotacion-vacia" aria-label="Sin asignar">—</td>';
        }).join('');
        const hora = fila.hora ? `<span class="rotacion-hora">${escapar(fila.hora)}</span>` : '';
        return `<tr data-fila="${fila.id}"><th scope="row"><strong>${escapar(fila.titulo)}</strong>${hora}</th>${celdas}</tr>`;
      }).join('');
      const avisoVacio = usarCatalogo && !filasCatalogo.length
        ? `<tr><td colspan="${grupo.fechas.length + 1}">${vistaIndividual ? 'Este grupo no tiene frecuencias activas.' : 'No hay frecuencias activas sin grupo.'}</td></tr>` : '';
      tabla.innerHTML = `<thead><tr><th scope="col">Origen - Destino / Hora</th>${cabecera}</tr></thead><tbody>${avisoVacio}${filas}</tbody>`;
      unidades.innerHTML = grupo.buses.map((b, i) => `<li>Bus número ${i + 1}: <strong>${escapar(numeroBus(b) ?? 'No disponible')}</strong></li>`).join('');
      if (agregarUnidad && unidadDisponible) {
        const restantes = flotaDeLaVista().filter(bus => !grupo.buses.includes(bus.ID_BUS));
        agregarUnidad.hidden = grupo.buses.length >= 4 || restantes.length === 0;
        unidadDisponible.innerHTML = restantes.map(bus => `<option value="${escapar(bus.ID_BUS)}">${escapar(bus.NUM_BUS)} · ${escapar(bus.PLA_BUS || '')}</option>`).join('');
      }
      if (selectGrupo) {
        selectGrupo.innerHTML = estado.grupos.map((g) => `<option value="${escapar(g.id)}"${g.id === grupo.id ? ' selected' : ''}>${escapar(g.nombre)}</option>`).join('');
      }
      if (grupoVisible) grupoVisible.innerHTML = selectGrupo.innerHTML;
    }

    function guardarCambio() {
      const resultado = guardar(almacen, cooperativaId, estado);
      if (!resultado.ok) mostrar(resultado);
    }

    grupoVisible?.addEventListener('change', () => {
      estado.grupoActivo = grupoVisible.value;
      if (!formGrupo.hidden) abrirFormGrupo(grupoActivo(estado));
      render();
      guardarCambio();
    });

    agregarBus?.addEventListener('click', () => {
      const grupo = hojaActual();
      const id = unidadDisponible?.value;
      if (!flotaDeLaVista().some(bus => bus.ID_BUS === id) || grupo.buses.includes(id) || grupo.buses.length >= 4) return;
      if (usarCatalogo && !vistaIndividual) {
        actualizarBuses(grupo, [...grupo.buses, id]);
        render();
        guardarCambio();
        return;
      }
      const resultado = guardarGrupo(estado, { id: grupo.id, nombre: grupo.nombre, buses: [...grupo.buses, id] });
      mostrar(resultado);
      if (resultado.ok) {
        render();
        guardarCambio();
      }
    });

    tabla?.addEventListener('change', event => {
      const selector = event.target;
      const anterior = selector.dataset?.reemplazarBus;
      const grupo = hojaActual();
      const indice = grupo.buses.indexOf(anterior);
      if (indice < 0 || !flotaDeLaVista().some(bus => bus.ID_BUS === selector.value) || grupo.buses.includes(selector.value)) return;
      grupo.buses[indice] = selector.value;
      render();
      mostrar({ ok: true, mensaje: 'Bus sustituido en las fechas de esta hoja.' });
      guardarCambio();
    });

    function abrirFormGrupo(grupo) {
      editandoId = grupo ? grupo.id : null;
      const editarGeneral = usarCatalogo && !vistaIndividual;
      for (const campo of [camposGrupo, selectorGrupoEdicion, camposFrecuencias, nuevoGrupo]) {
        if (campo) campo.hidden = editarGeneral;
      }
      if (inputNombre) inputNombre.value = grupo ? grupo.nombre : `Grupo ${estado.grupos.length + 1}`;
      inputsBus.forEach((input, i) => {
        if (!input) return;
        if (usarCatalogo) input.innerHTML = '<option value="">Selecciona un bus</option>' + flotaDeLaVista()
          .map(bus => `<option value="${escapar(bus.ID_BUS)}">${escapar(bus.NUM_BUS)} · ${escapar(bus.PLA_BUS)}</option>`).join('');
        input.value = grupo?.buses[i] || '';
      });
      if (frecuenciasGrupo) {
        const otras = new Set(estado.grupos.filter(g => g.id !== grupo?.id).flatMap(g => g.frecuencias || []));
        frecuenciasGrupo.innerHTML = frecuencias.filter(f => !otras.has(f.ID_FRE)).map(f =>
          `<option value="${escapar(f.ID_FRE)}"${grupo?.frecuencias?.includes(f.ID_FRE) ? ' selected' : ''}>${escapar(f.CIU_ORI_FRE)} - ${escapar(f.CIU_DES_FRE)} · ${escapar(f.HORA_SAL_FRE || '')}</option>`).join('');
      }
      if (formGrupo) formGrupo.hidden = false;
      if (formFecha) formFecha.hidden = true;
    }

    el('rotacionBtnFecha')?.addEventListener('click', () => {
      if (inputFecha) inputFecha.value = sugerirFecha(hojaActual(), hoyLocal());
      if (formFecha) formFecha.hidden = false;
      if (formGrupo) formGrupo.hidden = true;
      inputFecha?.focus?.();
    });

    formFecha?.addEventListener('submit', (e) => {
      e.preventDefault();
      const r = agregarFecha(hojaActual(), inputFecha.value);
      mostrar(r);
      if (r.ok) { formFecha.hidden = true; render(); if (usarCatalogo) guardarCambio(); }
    });

    el('rotacionCancelarFecha')?.addEventListener('click', () => { if (formFecha) formFecha.hidden = true; });

    botonGrupo?.addEventListener('click', () => abrirFormGrupo(hojaActual()));
    el('rotacionNuevoGrupo')?.addEventListener('click', () => abrirFormGrupo(null));

    selectGrupo?.addEventListener('change', () => {
      estado.grupoActivo = selectGrupo.value;
      abrirFormGrupo(grupoActivo(estado));
      render();
    });

    formGrupo?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (usarCatalogo && !vistaIndividual) {
        const buses = inputsBus.map(input => input.value).filter(Boolean);
        if (new Set(buses).size !== buses.length || buses.some(id => !flotaDeLaVista().some(bus => bus.ID_BUS === id))) {
          mostrar({ ok: false, mensaje: 'Selecciona unidades disponibles y distintas.' });
          return;
        }
        actualizarBuses(estado.general, buses);
        formGrupo.hidden = true;
        mostrar({ ok: true, mensaje: 'Unidades de la hoja general actualizadas.' });
        render();
        guardarCambio();
        return;
      }
      const rutas = [...(frecuenciasGrupo?.selectedOptions || [])].map(opcion => opcion.value);
      const r = guardarGrupo(estado, { id: editandoId, nombre: inputNombre?.value, buses: inputsBus.map((i) => i?.value) });
      mostrar(r);
      if (r.ok) {
        if (usarCatalogo) grupoActivo(estado).frecuencias = rutas;
        formGrupo.hidden = true;
        render();
        if (usarCatalogo) guardarCambio();
      }
    });

    el('rotacionCancelarGrupo')?.addEventListener('click', () => { if (formGrupo) formGrupo.hidden = true; });

    el('rotacionBtnGenerar')?.addEventListener('click', () => {
      if (usarCatalogo && !frecuenciasDeLaVista(hojaActual()).length) {
        mostrar({ ok: false, mensaje: vistaIndividual
          ? 'Vincula una frecuencia activa al grupo para generar la rotación.'
          : 'No hay frecuencias activas sin grupo para generar la rotación.' });
        return;
      }
      const r = generar(hojaActual());
      mostrar(r);
      if (r.ok) { render(); if (usarCatalogo) guardarCambio(); }
    });

    el('rotacionBtnGuardar')?.addEventListener('click', () => mostrar(guardar(almacen, cooperativaId, estado)));

    publicar?.addEventListener('click', async () => {
      if (publicando) return;
      const hoja = hojaActual();
      const plan = planificarTurnos(hoja, frecuenciasDeLaVista(hoja), viajesActivos);
      const filas = Object.entries(plan).flatMap(([fecha, dia]) =>
        Object.entries(dia.turnos).map(([idFre, idBus]) => ({ fecha, idFre, idBus })));
      if (!filas.length || filas.length > 100) {
        mostrar({ ok: false, mensaje: filas.length ? 'La publicación admite hasta 100 salidas por hoja.' : 'Genera al menos una salida con bus antes de publicar.' });
        return;
      }
      publicando = true;
      publicar.disabled = true;
      try {
        const res = await global.App.api('/coop/grupos-programacion/publicar', { method: 'POST', body: { filas } });
        const nuevas = res.hojas.filter(h => !h.existente).length;
        mostrar({ ok: true, mensaje: nuevas
          ? `${nuevas} salidas publicadas para venta y operación. ${res.hojas.length - nuevas} ya estaban publicadas.`
          : 'Las salidas de esta hoja ya estaban publicadas.' });
      } catch (error) {
        mostrar({ ok: false, mensaje: error.message });
      } finally {
        publicando = false;
        publicar.disabled = false;
      }
    });

    async function actualizarCatalogo() {
      const version = ++solicitud;
      try {
        const [catalogo, datos] = await Promise.all([global.App.api('/coop/frecuencias'), global.App.api('/coop/grupos-programacion')]);
        if (version !== solicitud) return;
        frecuencias = (catalogo.frecuencias || []).filter(f => String(f.EST_RES) === '1');
        gruposBD = datos.grupos || [];
        viajesActivos = datos.enCurso || [];
        flota = new Map((datos.flota || []).map(bus => [bus.ID_BUS, bus]));
        for (const grupo of estado.grupos) {
          const identificadores = grupo.buses.map(id => {
            if (flota.has(id)) return id;
            const coincidencias = [...flota.values()].filter(bus => bus.NUM_BUS === id);
            return coincidencias.length === 1 ? coincidencias[0].ID_BUS : null;
          });
          if (identificadores.some(id => !id) || new Set(identificadores).size !== identificadores.length) {
            grupo.buses = [...new Set(identificadores.filter(Boolean))];
            grupo.asignaciones = {};
          } else grupo.buses = identificadores;
          grupo.frecuencias = (grupo.frecuencias || []).filter(id => frecuencias.some(f => f.ID_FRE === id));
        }
        const reservados = busesAgrupados();
        const disponibles = [...flota.values()].filter(bus => !bus.ID_GRU && !reservados.has(bus.ID_BUS));
        const elegibles = new Set(disponibles.map(bus => bus.ID_BUS));
        const anteriores = estado.general.buses;
        const conservados = anteriores.filter(id => elegibles.has(id));
        if (conservados.length !== anteriores.length) estado.general.asignaciones = {};
        estado.general.buses = conservados.length || estado.general.fechas.length
          ? conservados : disponibles.slice(0, 4).map(bus => bus.ID_BUS);
        for (const boton of controles) if (boton) boton.disabled = false;
        render();
        if (!frecuencias.length || flota.size < 2) {
          mostrar({ ok: false, mensaje: 'La rotación requiere al menos una frecuencia activa y dos buses disponibles de la cooperativa.' });
        }
      } catch (error) {
        if (version === solicitud) mostrar({ ok: false, mensaje: error.message || 'No se pudo consultar la cooperativa.' });
      }
    }

    if (usarCatalogo) {
      for (const boton of controles) if (boton) boton.disabled = true;
      const abrirVista = individual => {
        vistaIndividual = individual;
        formFecha.hidden = true;
        formGrupo.hidden = true;
        if (aviso) aviso.hidden = true;
        el(individual ? 'panelGrupos' : 'panelRotacion')?.append(raiz);
        if (filtroGrupo) filtroGrupo.hidden = !individual;
        render();
        return actualizarCatalogo();
      };
      el('tabRotacion')?.addEventListener('click', () => abrirVista(false));
      el('tabGrupos')?.addEventListener('click', () => abrirVista(true));
      global.addEventListener('coop:frecuencias-updated', actualizarCatalogo);
      await actualizarCatalogo();
    } else render();
  }

  if (global.document) {
    const iniciar = () => { montar(global.document); };
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', iniciar);
    else iniciar();
  }
})(typeof window !== 'undefined' ? window : globalThis);
