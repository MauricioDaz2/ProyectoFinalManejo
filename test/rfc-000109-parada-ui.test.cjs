const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function createDom() {
  const nodes = new Map();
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
        remove: (...names) => names.forEach((n) => classes.delete(n)),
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
      append() {}
    };
  };
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode(id));
    return nodes.get(id);
  };
  get('filtroEstadoFlota').value = 'todos';
  get('filtroCooperativaFlota').value = 'todas';
  return { get, document: {
    documentElement: { classList: { contains: (c) => c === 'admin-authorized' } },
    getElementById: get,
    querySelector: get,
    querySelectorAll: () => [],
    createElement: () => makeNode('created')
  } };
}

async function mountParada({ buses = null, fail = false } = {}) {
  const dom = createDom();
  const calls = [];
  const state = {
    buses: buses || [
      { ID_BUS: 'B01', NUM_BUS: '101', PLA_BUS: 'PAA-1001', ANIO_BUS: 2024, NUM_PIS: 2, EST_BUS: 'PARADA', TOTAL_ASIENTOS: 40, NOM_COP: 'Coop Norte' },
      { ID_BUS: 'B02', NUM_BUS: '102', PLA_BUS: 'PBB-2002', ANIO_BUS: 2022, NUM_PIS: 1, EST_BUS: 'OPERANDO', TOTAL_ASIENTOS: 36, NOM_COP: 'Coop Sur' },
      { ID_BUS: 'B03', NUM_BUS: '103', PLA_BUS: 'PCC-3003', ANIO_BUS: 2020, NUM_PIS: 1, EST_BUS: 'TALLER', TOTAL_ASIENTOS: 32, NOM_COP: 'Coop Norte' }
    ]
  };

  const windowObj = {
    API_BASE_URL: 'http://localhost:3000/api',
    TransportSession: { ready: Promise.resolve({ rolId: 'R001', nombre: 'Administrador' }) }
  };

  const script = `${fs.readFileSync('frontend/src/js/admin_shell.js', 'utf8')}\n${fs.readFileSync('frontend/src/js/admin_parada.js', 'utf8')}`;
  vm.runInNewContext(script, {
    window: windowObj,
    document: dom.document,
    location: { pathname: '/frontend/src/views/admin/parada_buses.html' },
    Date,
    Intl,
    clearTimeout,
    setTimeout,
    fetch: async (url, options = {}) => {
      const route = url.replace('http://localhost:3000/api', '');
      calls.push({ method: options.method || 'GET', route, body: options.body || null });
      if (fail) return { ok: false, status: 500, json: async () => ({ success: false, message: 'Fallo simulado de flota' }) };
      if (route === '/admin/parada/flota?estado=PARADA') {
        return { ok: true, status: 200, json: async () => ({ success: true, buses: state.buses.filter((b) => b.EST_BUS === 'PARADA') }) };
      }
      if (route === '/admin/parada/flota') {
        return { ok: true, status: 200, json: async () => ({ success: true, buses: state.buses }) };
      }
      if (route === '/admin/rutas/hojas') {
        return { ok: true, status: 200, json: async () => ({ success: true, hojas: [{ ID_HOJ: 'H01', CIU_ORI_FRE: 'Quito', CIU_DES_FRE: 'Ambato' }] }) };
      }
      if (route === '/admin/parada/asignar/H01' && options.method === 'PUT') {
        const payload = JSON.parse(options.body);
        state.buses = state.buses.map((b) => (b.ID_BUS === payload.idBusRee ? { ...b, EST_BUS: 'OPERANDO' } : b));
        return { ok: true, status: 200, json: async () => ({ success: true, message: 'Bus de reemplazo asignado correctamente.' }) };
      }
      if (route === '/admin/parada/buses/B02/asientos') {
        return { ok: true, status: 200, json: async () => ({ success: true, asientos: [{ ID_ASI: 'A01', PIS_ASI: 1, NOM_TIP: 'VIP', PRE_TIP: 18.5 }] }) };
      }
      throw new Error(`Ruta inesperada: ${route}`);
    }
  });

  await new Promise((r) => setTimeout(r, 20));
  return { ...dom, calls };
}

test('parada_buses.html usa shell y estilos unificados sin <style> ni atributos style inline', () => {
  const html = fs.readFileSync('frontend/src/views/admin/parada_buses.html', 'utf8');
  assert.doesNotMatch(html, /<style[\s>]/i);
  assert.doesNotMatch(html, /\sstyle\s*=/i);
  assert.doesNotMatch(html, /panel_pages\.css|admin_operaciones\.js/);
  for (const asset of ['admin_layout.css', 'admin_dashboard.css', 'admin_parada.css', 'admin_layout.js', 'admin_shell.js', 'admin_parada.js']) {
    assert.ok(html.includes(asset), `Falta referencia a ${asset}`);
  }
  for (const id of [
    'adminSidebar', 'menuBackdrop', 'adminTopbar', 'main-content',
    'avisoParada', 'mensajeEstadoParada',
    'metricTotalFlota', 'metricEnParada', 'metricOperando', 'metricTaller',
    'btnActualizarParada', 'tablaParada', 'paradaVacia', 'contadorParada',
    'buscarFlota', 'filtroEstadoFlota', 'filtroCooperativaFlota',
    'tablaFlota', 'flotaVacia', 'contadorFlota',
    'modalAsignar', 'busAsignarLabel', 'hojaSelect', 'errorAsignar', 'btnConfirmarAsignar',
    'modalAsientos', 'busAsientosLabel', 'cuerpoAsientos', 'toast'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Falta id="${id}" en parada_buses.html`);
  }
});

test('admin_shell y admin_parada cargan métricas, etiquetas, orden Año/Pisos y filtros', async () => {
  const app = await mountParada();
  assert.match(app.get('adminSidebar').innerHTML, /class="nav-link active" href="parada_buses\.html" aria-current="page"/);
  assert.equal(app.get('metricTotalFlota').textContent, '3');
  assert.equal(app.get('metricEnParada').textContent, '1');
  assert.equal(app.get('metricOperando').textContent, '1');
  assert.equal(app.get('metricTaller').textContent, '1');

  const paradaHtml = app.get('tablaParada').innerHTML;
  assert.match(paradaHtml, /En parada/);
  assert.doesNotMatch(paradaHtml, />Operando</);

  const flotaHtml = app.get('tablaFlota').innerHTML;
  assert.ok(flotaHtml.indexOf('<td>2024</td>') < flotaHtml.indexOf('<td>2</td>'), 'La columna Año debe aparecer antes que Pisos');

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

test('flujo de asignación de reemplazo y modal de asientos conserva endpoints y refresca tablas', async () => {
  const app = await mountParada();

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
  assert.ok(app.calls.some((c) => c.method === 'PUT' && c.route === '/admin/parada/asignar/H01'));

  app.get('tablaFlota').events.click({ target: { closest: (sel) => sel === '[data-asientos]' ? { dataset: { asientos: 'B02' } } : null } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(app.get('modalAsientos').open, true);
  assert.equal(app.get('busAsientosLabel').textContent, 'B02');
  assert.match(app.get('cuerpoAsientos').innerHTML, /VIP/);
  assert.match(app.get('cuerpoAsientos').innerHTML, /\$18\.50/);
});

test('fallos de API muestran estado de error sin romper la interfaz', async () => {
  const app = await mountParada({ fail: true });
  assert.equal(app.get('avisoParada').classList.contains('is-error'), true);
  assert.match(app.get('mensajeEstadoParada').textContent, /Fallo simulado de flota/);
  assert.equal(app.get('paradaVacia').hidden, false);
  assert.equal(app.get('flotaVacia').hidden, false);
});
