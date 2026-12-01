const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function createDom() {
  const nodes = new Map();
  const docEvents = {};
  const makeNode = (id = '') => {
    const classes = new Set();
    return {
      id,
      textContent: '',
      innerHTML: '',
      value: '',
      hidden: false,
      disabled: false,
      open: false,
      dataset: {},
      events: {},
      attributes: new Map(),
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.delete && names.forEach((n) => classes.delete(n)),
        toggle: (name, force) => {
          if (force === undefined) {
            if (classes.has(name)) { classes.delete(name); return false; }
            classes.add(name); return true;
          }
          if (force) classes.add(name); else classes.delete(name);
          return Boolean(force);
        },
        contains: (name) => classes.has(name)
      },
      setAttribute(name, val) { this.attributes.set(name, String(val)); },
      removeAttribute(name) { this.attributes.delete(name); },
      addEventListener(name, cb) { this.events[name] = cb; },
      showModal() { this.open = true; },
      close() { this.open = false; },
      prepend() {},
      append() {},
      hasAttribute() { return false; },
      querySelectorAll() { return []; }
    };
  };
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode(id));
    return nodes.get(id);
  };
  get('filtroEstadoFlota').value = 'todos';
  return {
    get,
    docEvents,
    document: {
      documentElement: { classList: { contains: (c) => c === 'panel-authorized' } },
      body: get('body'),
      getElementById: get,
      querySelector: (sel) => sel === '.admin-sidebar' ? get('adminSidebar') : get(sel),
      querySelectorAll: () => [],
      createElement: () => makeNode('created'),
      addEventListener(name, cb) { docEvents[name] = cb; }
    }
  };
}

async function mountCoopParada({ buses = null, fail = false, hoja } = {}) {
  const dom = createDom();
  const calls = [];
  const state = {
    buses: buses || [
      { ID_BUS: 'B01', NUM_BUS: '101', PLA_BUS: 'PAA-1001', ANIO_BUS: 2024, NUM_PIS: 2, EST_BUS: 'PARADA', TOTAL_ASIENTOS: 40, ID_COP_PER: 'C001' },
      { ID_BUS: 'B02', NUM_BUS: '102', PLA_BUS: 'PBB-2002', ANIO_BUS: 2022, NUM_PIS: 1, EST_BUS: 'OPERANDO', TOTAL_ASIENTOS: 36, ID_COP_PER: 'C001' },
      { ID_BUS: 'B03', NUM_BUS: '103', PLA_BUS: 'PCC-3003', ANIO_BUS: 2020, NUM_PIS: 1, EST_BUS: 'TALLER', TOTAL_ASIENTOS: 32, ID_COP_PER: 'C001' }
    ]
  };

  const windowObj = {
    API_BASE_URL: 'http://localhost:3000/api',
    TransportSession: { ready: Promise.resolve({ rolId: 'R002', cooperativaId: 'C001', nombre: 'Coop Demo' }) },
    CoopRotacion: require('../frontend/src/js/coop_rotacion.js'),
    localStorage: { getItem: clave => clave === 'coop_rotacion_v1_C001' && hoja ? JSON.stringify(hoja) : null }
  };

  const script = fs.readFileSync('frontend/src/js/coop_parada.js', 'utf8');
  vm.runInNewContext(script, {
    window: windowObj,
    document: dom.document,
    location: { pathname: '/frontend/src/views/cooperativa/parada_buses.html', hash: '' },
    Date,
    Intl,
    clearTimeout,
    setTimeout,
    fetch: async (url, options = {}) => {
      const route = url.replace('http://localhost:3000/api', '');
      calls.push({ method: options.method || 'GET', route, body: options.body || null });
      if (fail) return { ok: false, status: 500, json: async () => ({ success: false, message: 'Fallo simulado de flota' }) };
      if (route === '/coop/parada/flota?estado=PARADA') {
        return { ok: true, status: 200, json: async () => ({ success: true, buses: state.buses.filter((b) => b.EST_BUS === 'PARADA') }) };
      }
      if (route === '/coop/parada/flota') {
        return { ok: true, status: 200, json: async () => ({ success: true, buses: state.buses }) };
      }
      if (route === '/coop/frecuencias') return { ok: true, status: 200, json: async () => ({ success: true, frecuencias: [] }) };
      if (route === '/coop/grupos-programacion') return { ok: true, status: 200, json: async () => ({
        success: true, enCurso: [{ ID_BUS: 'B02', desde: '2026-12-01T17:00:00Z' }]
      }) };
      if (route === '/coop/hojas-ruta') {
        return { ok: true, status: 200, json: async () => ({ success: true, hojas: [{ ID_HOJ: 'H01', CIU_ORI_FRE: 'Quito', CIU_DES_FRE: 'Ambato' }] }) };
      }
      if (route === '/coop/parada/asignar/H01' && options.method === 'PUT') {
        const payload = JSON.parse(options.body);
        state.buses = state.buses.map((b) => (b.ID_BUS === payload.idBusRee ? { ...b, EST_BUS: 'OPERANDO' } : b));
        return { ok: true, status: 200, json: async () => ({ success: true, message: 'Bus de reemplazo asignado correctamente.' }) };
      }
      if (route === '/coop/parada/buses/B02/asientos') {
        return { ok: true, status: 200, json: async () => ({ success: true, asientos: [{ ID_ASI: 'A01', PIS_ASI: 1, NOM_TIP: 'VIP', PRE_TIP: 18.5 }] }) };
      }
      throw new Error(`Ruta inesperada: ${route}`);
    }
  });

  await new Promise((r) => setTimeout(r, 20));
  return { ...dom, calls };
}

test('Parada de buses incluye las reservas de la fecha sin duplicar la flota ni habilitar reemplazo en viaje', async () => {
  const hoja = { version: 1, grupoActivo: 'G1', grupos: [{
    id: 'G1', nombre: 'UTA', buses: ['B02', 'B01'], fechas: ['2026-12-02'],
    asignaciones: { '2026-12-02': [0, 1] }
  }] };
  const ui = await mountCoopParada({ hoja });
  ui.get('fechaParada').value = '2026-12-02';
  await ui.get('fechaParada').events.change();
  const tabla = ui.get('tablaParada').innerHTML;
  assert.match(tabla, /Parada 1 · UTA/);
  assert.match(tabla, /Viaje en curso/);
  assert.doesNotMatch(tabla, /data-asignar="B02"/);
  assert.equal(ui.get('metricEnParada').textContent, '2');
  ui.get('fechaParada').value = '2026-12-03';
  await ui.get('fechaParada').events.change();
  assert.doesNotMatch(ui.get('tablaParada').innerHTML, /Parada 1 · UTA/);
  assert.equal(ui.get('metricEnParada').textContent, '1');
});

test('panel admin excluye parada_buses y server redirige la antigua URL admin', () => {
  assert.equal(fs.existsSync('frontend/src/views/admin/parada_buses.html'), false);
  const adminShell = fs.readFileSync('frontend/src/js/admin_shell.js', 'utf8');
  assert.equal(adminShell.includes('parada_buses.html'), false);
  const adminDashboard = fs.readFileSync('frontend/src/views/admin/dashboard.html', 'utf8');
  assert.equal(adminDashboard.includes('parada_buses.html'), false);
  const server = fs.readFileSync('backend/src/server.js', 'utf8');
  assert.match(server, /app\.get\('\/src\/views\/admin\/parada_buses\.html'/);
});

test('parada_buses.html en cooperativa usa diseño unificado sin estilos inline', () => {
  const html = fs.readFileSync('frontend/src/views/cooperativa/parada_buses.html', 'utf8');
  assert.doesNotMatch(html, /<style[\s>]/i);
  assert.doesNotMatch(html, /\sstyle\s*=/i);
  for (const asset of ['admin_layout.css', 'panel_pages.css', 'coop_dashboard.css', 'coop_navigation.css', 'coop_parada.css', 'panel_layout.js', 'coop_navigation.js', 'coop_access.js', 'coop_parada.js']) {
    assert.ok(html.includes(asset), `Falta referencia a ${asset}`);
  }
  for (const id of [
    'adminSidebar', 'menuBackdrop', 'adminTopbar', 'main-content',
    'avisoParada', 'mensajeEstadoParada',
    'metricTotalFlota', 'metricEnParada', 'metricOperando', 'metricTaller',
    'btnActualizarParada', 'tablaParada', 'paradaVacia', 'contadorParada',
    'buscarFlota', 'filtroEstadoFlota',
    'tablaFlota', 'flotaVacia', 'contadorFlota',
    'modalAsignar', 'busAsignarLabel', 'hojaSelect', 'errorAsignar', 'btnConfirmarAsignar',
    'modalAsientos', 'busAsientosLabel', 'cuerpoAsientos', 'toast'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Falta id="${id}" en parada_buses.html`);
  }
});

test('navegación y permisos de cooperativa enlazan parada_buses.html bajo permiso buses', () => {
  const coopNav = fs.readFileSync('frontend/src/js/coop_navigation.js', 'utf8');
  assert.match(coopNav, /\['parada_buses\.html','clock','Parada de buses','buses'\]/);
  const panelLayout = fs.readFileSync('frontend/src/js/panel_layout.js', 'utf8');
  assert.match(panelLayout, /parada:\s*'Parada de Buses'/);
  assert.match(panelLayout, /href:\s*'parada_buses\.html'/);
  const coopAccess = fs.readFileSync('frontend/src/js/coop_access.js', 'utf8');
  assert.match(coopAccess, /parada_buses\.html/);
});

test('coop_parada carga métricas cooperativas, etiqueta En parada, orden Año/Pisos y filtros', async () => {
  const app = await mountCoopParada();
  assert.equal(app.get('metricTotalFlota').textContent, '3');
  assert.equal(app.get('metricEnParada').textContent, '1');
  assert.equal(app.get('metricOperando').textContent, '1');
  assert.equal(app.get('metricTaller').textContent, '1');

  const paradaHtml = app.get('tablaParada').innerHTML;
  assert.match(paradaHtml, /En parada/);
  assert.doesNotMatch(paradaHtml, />Operando</);

  const flotaHtml = app.get('tablaFlota').innerHTML;
  assert.ok(flotaHtml.indexOf('<td>2024</td>') < flotaHtml.indexOf('<td>2</td>'), 'La columna Año debe preceder a Pisos');

  app.get('buscarFlota').value = 'PBB-2002';
  app.get('buscarFlota').events.input();
  assert.match(app.get('tablaFlota').innerHTML, /B02/);
  assert.doesNotMatch(app.get('tablaFlota').innerHTML, /B01/);
  assert.equal(app.get('contadorFlota').textContent, '1 de 3 unidades');

  app.get('buscarFlota').value = '';
  app.get('filtroEstadoFlota').value = 'TALLER';
  app.get('filtroEstadoFlota').events.change();
  assert.match(app.get('tablaFlota').innerHTML, /B03/);
  assert.doesNotMatch(app.get('tablaFlota').innerHTML, /B01/);
});

test('flujo cooperativo de reemplazo, asientos y cierre con × funciona sin errores', async () => {
  const app = await mountCoopParada();

  app.get('tablaParada').events.click({ target: { closest: (sel) => sel === '[data-asignar]' ? { dataset: { asignar: 'B01' } } : null } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(app.get('modalAsignar').open, true);
  assert.equal(app.get('busAsignarLabel').textContent, 'B01');
  assert.match(app.get('hojaSelect').innerHTML, /H01 · Quito → Ambato/);

  app.get('hojaSelect').value = 'H01';
  await app.get('btnConfirmarAsignar').events.click();
  assert.equal(app.get('modalAsignar').open, false);
  assert.equal(app.get('metricEnParada').textContent, '0');
  assert.equal(app.get('metricOperando').textContent, '2');
  assert.equal(app.get('paradaVacia').hidden, false);
  assert.ok(app.calls.some((c) => c.method === 'PUT' && c.route === '/coop/parada/asignar/H01'));

  app.get('tablaFlota').events.click({ target: { closest: (sel) => sel === '[data-asientos]' ? { dataset: { asientos: 'B02' } } : null } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(app.get('modalAsientos').open, true);
  assert.match(app.get('cuerpoAsientos').innerHTML, /VIP/);
  assert.match(app.get('cuerpoAsientos').innerHTML, /\$18\.50/);

  app.docEvents.click({ target: { closest: (sel) => sel === '[data-cerrar]' ? { dataset: { cerrar: 'modalAsientos' } } : null } });
  assert.equal(app.get('modalAsientos').open, false);
});

test('backend aisla flota, reemplazo y asientos por cooperativa y corrige conteo de asientos', () => {
  const controller = fs.readFileSync('backend/src/controllers/adminParadaController.js', 'utf8');
  assert.match(controller, /WHERE A\.ID_BUS_PER = B\.ID_BUS/);
  assert.match(controller, /B\.ID_COP_PER = @cooperativa/);
  assert.match(controller, /ID_COP_PER = @cooperativa/);
  const routes = fs.readFileSync('backend/src/routes/coopBusRoutes.js', 'utf8');
  assert.match(routes, /parada:\s*'buses'/);
  assert.match(routes, /\/parada\/flota/);
  assert.match(routes, /\/parada\/asignar\/:idHoja/);
  assert.match(routes, /\/parada\/buses\/:idBus\/asientos/);
});

test('fallos de API muestran estado de error sin romper la interfaz cooperativa', async () => {
  const app = await mountCoopParada({ fail: true });
  assert.equal(app.get('avisoParada').classList.contains('is-error'), true);
  assert.match(app.get('mensajeEstadoParada').textContent, /Fallo simulado de flota/);
  assert.equal(app.get('paradaVacia').hidden, false);
  assert.equal(app.get('flotaVacia').hidden, false);
});
