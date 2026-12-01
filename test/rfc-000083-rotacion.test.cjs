const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const R = require('../frontend/src/js/coop_rotacion.js');

const tick = () => new Promise(setImmediate);
const nombres = (g, f) => g.asignaciones[f].map((i) => g.buses[i]);

test('tabla inicial coincide con la hoja de ruta solicitada', () => {
  const g = R.grupoActivo(R.estadoInicial());
  assert.deepEqual(g.fechas.map(R.formatoCorto), ['25/11', '26/11', '27/11', '28/11']);
  const fila = (i) => g.fechas.map((f) => nombres(g, f)[i]);
  assert.deepEqual(fila(0), ['01', '04', '03', '02']);
  assert.deepEqual(fila(1), ['02', '01', '04', '03']);
  assert.deepEqual(fila(2), ['03', '02', '01', '04']);
  assert.deepEqual(fila(3), ['04', '03', '02', '01']);
});

test('rotar sigue Parada 2 -> Ambato-Quito -> Quito-Ambato -> Parada 1 -> Parada 2', () => {
  assert.deepEqual(R.rotar([0, 1, 2, 3], 1), [3, 0, 1, 2]);
  assert.deepEqual(R.rotar([0, 1, 2, 3], 4), [0, 1, 2, 3]);
  assert.deepEqual(R.rotar([0, 1, 2, 3], -1), [1, 2, 3, 0]);
});

test('agregar 29/11 y generar produce 01, 02, 03, 04 sin tocar fechas previas', () => {
  const g = R.grupoActivo(R.estadoInicial());
  const antes = JSON.stringify(g.asignaciones);
  assert.equal(R.sugerirFecha(g, '2000-01-01'), '2026-11-29');
  assert.equal(R.agregarFecha(g, '2026-11-29').ok, true);
  assert.equal(R.generar(g).ok, true);
  assert.deepEqual(nombres(g, '2026-11-29'), ['01', '02', '03', '04']);
  const previas = Object.fromEntries(Object.entries(g.asignaciones).filter(([f]) => f !== '2026-11-29'));
  assert.equal(JSON.stringify(previas), antes);
});

test('fechas omitidas avanzan un paso por dia calendario y cada bus aparece una vez', () => {
  const g = R.grupoActivo(R.estadoInicial());
  R.agregarFecha(g, '2026-12-01');
  R.agregarFecha(g, '2027-01-02');
  R.generar(g);
  // 28/11 -> 01/12 son 3 dias: rotar [1,2,3,0] tres pasos.
  assert.deepEqual(g.asignaciones['2026-12-01'], R.rotar([1, 2, 3, 0], 3));
  assert.deepEqual(g.asignaciones['2027-01-02'], R.rotar(g.asignaciones['2026-12-01'], 32));
  for (const f of g.fechas) assert.equal(new Set(g.asignaciones[f]).size, 4);
});

test('fecha duplicada, invalida o sin fechas vacias muestran mensajes claros', () => {
  const g = R.grupoActivo(R.estadoInicial());
  assert.match(R.agregarFecha(g, '2026-11-25').mensaje, /ya existe/);
  assert.equal(R.agregarFecha(g, '2026-02-30').ok, false);
  assert.match(R.generar(g).mensaje, /No hay fechas vacías/);
});

test('grupos validan 4 buses distintos, conservan ceros iniciales e inician en orden de registro', () => {
  const s = R.estadoInicial();
  assert.match(R.guardarGrupo(s, { nombre: 'B', buses: ['05', '06', '', '08'] }).mensaje, /incompleto/);
  assert.match(R.guardarGrupo(s, { nombre: 'B', buses: ['05', '06', '05', '08'] }).mensaje, /distintos/);
  assert.equal(R.guardarGrupo(s, { nombre: 'Grupo 2', buses: ['05', '06', '07', '08'] }).ok, true);
  const g2 = R.grupoActivo(s);
  assert.equal(g2.id, 'G2');
  assert.deepEqual(g2.buses, ['05', '06', '07', '08']);
  assert.match(R.generar(g2).mensaje, /Agrega al menos una fecha/);
  R.agregarFecha(g2, '2026-12-05');
  R.agregarFecha(g2, '2026-12-06');
  R.generar(g2);
  assert.deepEqual(nombres(g2, '2026-12-05'), ['05', '06', '07', '08']);
  assert.deepEqual(nombres(g2, '2026-12-06'), ['08', '05', '06', '07']);
  assert.equal(s.grupos[0].fechas.length, 4, 'el grupo 1 conserva su propia hoja');
});

test('persistencia aislada por cooperativa y tolerante a datos corruptos', () => {
  const datos = new Map();
  const almacen = { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, v) };
  const s = R.estadoInicial();
  R.agregarFecha(R.grupoActivo(s), '2026-11-29');
  R.generar(R.grupoActivo(s));
  assert.equal(R.guardar(almacen, 'cp001', s).ok, true);
  assert.ok(datos.has('coop_rotacion_v1_CP001'));
  assert.equal(R.grupoActivo(R.cargar(almacen, 'CP001')).fechas.length, 5);
  assert.equal(R.grupoActivo(R.cargar(almacen, 'CP002')).fechas.length, 4);
  assert.equal(R.guardar(almacen, '', s).ok, false);
  datos.set('coop_rotacion_v1_CP003', '{malo');
  assert.equal(R.grupoActivo(R.cargar(almacen, 'CP003')).fechas.length, 4);
});

function montarUI(almacen, cooperativaId = 'CP001', api) {
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      id, value: '', textContent: '', innerHTML: '', hidden: true, className: '', events: {},
      addEventListener(k, fn) { this.events[k] = fn; }, focus() {}, append(node) { this.child = node; }
    });
    return nodes.get(id);
  };
  get('rotacionApp');
  for (const id of ['tabRotacion', 'tabGrupos', 'panelRotacion', 'panelGrupos']) get(id);
  const window = {
    document: { readyState: 'complete', getElementById: (id) => (id === 'rotacionApp' || nodes.has(id) || id.startsWith('rotacion') ? get(id) : null) },
    localStorage: almacen,
    addEventListener(k, fn) { get('window').events[k] = fn; },
    App: { sesion: () => ({ rolId: 'R002', cooperativaId }), api }
  };
  vm.runInNewContext(fs.readFileSync('frontend/src/js/coop_rotacion.js', 'utf8'), { window, Date, JSON, Set, Map, Math, String, Number, Object, Array });
  return get;
}

test('la tabla utiliza frecuencias y números de bus de los catálogos de la cooperativa', async () => {
  const datos = new Map();
  const almacen = { getItem: k => datos.get(k), setItem: (k, v) => datos.set(k, v) };
  const frecuencias = [{ ID_FRE: 'F0001', CIU_ORI_FRE: 'LOJA', CIU_DES_FRE: 'CUENCA', HORA_SAL_FRE: '08:00', HORA_LLE_FRE: '11:00', EST_RES: '1' }];
  const flota = [{ ID_BUS: 'B0001', NUM_BUS: '040' }, { ID_BUS: 'B0002', NUM_BUS: '041' }];
  const publicadas = [];
  const api = async (path, options) => {
    if (path.endsWith('/publicar')) {
      publicadas.push(...options.body.filas);
      return { hojas: [{ idHoja: 'H0001' }] };
    }
    return path.endsWith('/frecuencias') ? { frecuencias } : { flota };
  };
  const get = montarUI(almacen, 'CP001', api);
  await tick();
  assert.match(get('rotacionTabla').innerHTML, /LOJA - CUENCA.*08:00/);
  get('rotacionFecha').value = '2026-12-04';
  get('rotacionFormFecha').events.submit({ preventDefault() {} });
  await get('tabGrupos').events.click();
  get('rotacionBtnGrupo').events.click();
  get('rotacionNombreGrupo').value = 'UTA';
  get('rotacionBus1').value = 'B0001';
  get('rotacionBus2').value = 'B0002';
  get('rotacionFrecuenciasGrupo').selectedOptions = [{ value: 'F0001' }];
  get('rotacionFormGrupo').events.submit({ preventDefault() {} });
  await get('tabRotacion').events.click();
  assert.doesNotMatch(get('rotacionTabla').innerHTML, /LOJA - CUENCA/);
  assert.match(get('rotacionTabla').innerHTML, /No hay frecuencias activas sin grupo/);
  await get('tabGrupos').events.click();
  assert.doesNotMatch(get('rotacionTabla').innerHTML, /Ambato|Quito|25\/11/);
  assert.match(get('rotacionUnidades').innerHTML, /040.*041/);
  get('rotacionFecha').value = '2026-12-02';
  get('rotacionFormFecha').events.submit({ preventDefault() {} });
  get('rotacionBtnGenerar').events.click();
  assert.match(get('rotacionTabla').innerHTML, /data-reemplazar-bus="B0001"/);
  await get('rotacionBtnPublicar').events.click();
  assert.equal(JSON.stringify(publicadas), JSON.stringify([{ fecha: '2026-12-02', idFre: 'F0001', idBus: 'B0001' }]));
  const recarga = montarUI(almacen, 'CP001', api);
  await tick();
  assert.match(recarga('rotacionTabla').innerHTML, /04\/12/);
  assert.doesNotMatch(recarga('rotacionTabla').innerHTML, /02\/12/);
  assert.equal(recarga('rotacionGrupoNombre').textContent, '');
  assert.doesNotMatch(recarga('rotacionUnidades').innerHTML, /040|041/);
  assert.doesNotMatch(recarga('rotacionTabla').innerHTML, /LOJA - CUENCA/);
  frecuencias.push({ ...frecuencias[0], ID_FRE: 'F0002', CIU_ORI_FRE: 'NUEVA' });
  flota.push({ ID_BUS: 'B0003', NUM_BUS: '042' });
  await recarga('window').events['coop:frecuencias-updated']();
  assert.match(recarga('rotacionTabla').innerHTML, /NUEVA - CUENCA/);
  await recarga('tabGrupos').events.click();
  assert.equal(recarga('panelGrupos').child, recarga('rotacionApp'));
  assert.match(recarga('rotacionTabla').innerHTML, /LOJA - CUENCA/);
  assert.match(recarga('rotacionGrupoNombre').textContent, /UTA/);
  assert.match(recarga('rotacionTabla').innerHTML, /02\/12/);
  assert.doesNotMatch(recarga('rotacionTabla').innerHTML, /04\/12/);
  assert.match(recarga('rotacionTabla').innerHTML, /Llegada estimada 11:00/);
  assert.doesNotMatch(recarga('rotacionTabla').innerHTML, /NUEVA - CUENCA/);
  await recarga('tabRotacion').events.click();
  assert.equal(recarga('panelRotacion').child, recarga('rotacionApp'));
  assert.doesNotMatch(recarga('rotacionTabla').innerHTML, /LOJA - CUENCA/);
  await recarga('tabGrupos').events.click();
  assert.match(recarga('rotacionUnidadDisponible').innerHTML, /042/);
  recarga('rotacionTabla').events.change({ target: { dataset: { reemplazarBus: 'B0001' }, value: 'B0003' } });
  assert.match(recarga('rotacionUnidades').innerHTML, /042.*041/);
  assert.doesNotMatch(recarga('rotacionUnidades').innerHTML, /040/);
  recarga('rotacionUnidadDisponible').value = 'B0001';
  recarga('rotacionAgregarBus').events.click();
  const nuevaRecarga = montarUI(almacen, 'CP001', api);
  await tick();
  await nuevaRecarga('tabGrupos').events.click();
  assert.match(nuevaRecarga('rotacionUnidades').innerHTML, /042.*041.*040/);
});

test('un bus que llega después de la siguiente salida queda en reserva', () => {
  const grupo = { buses: ['A', 'B'], fechas: ['2026-12-01', '2026-12-02'],
    asignaciones: { '2026-12-01': [0, 1], '2026-12-02': [0, 1] } };
  const frecuencias = [
    { ID_FRE: 'LARGA', HORA_SAL_FRE: '21:00', HORA_LLE_FRE: '10:00', FEC_HOR_FIN_FRE: '2026-12-01' },
    { ID_FRE: 'CORTA', HORA_SAL_FRE: '07:00', HORA_LLE_FRE: '09:00', FEC_HOR_INI_FRE: '2026-12-02' }
  ];
  const plan = R.planificarTurnos(grupo, frecuencias);
  assert.equal(plan['2026-12-01'].turnos.LARGA, 'A');
  assert.equal(plan['2026-12-02'].turnos.CORTA, 'B');
  assert.deepEqual(plan['2026-12-02'].reservas, ['A']);
});

test('la hoja general excluye ambos tipos de vínculo guardados en SQL Server', async () => {
  const frecuencias = ['LIBRE', 'BUS01', 'GRP01'].map(id => ({
    ID_FRE: id, CIU_ORI_FRE: id, CIU_DES_FRE: 'DESTINO', EST_RES: '1'
  }));
  const api = async path => path.endsWith('/frecuencias') ? { frecuencias } : {
    grupos: [
      { TIPO: 'BUS', ID_FRE_PER: 'bus01', miembros: ['LIBRE'] },
      { TIPO: 'FRECUENCIA', miembros: ['GRP01'] }
    ]
  };
  const get = montarUI({ getItem: () => null }, 'CP001', api);
  await tick();
  assert.match(get('rotacionTabla').innerHTML, /LIBRE - DESTINO/);
  assert.doesNotMatch(get('rotacionTabla').innerHTML, /(?:BUS01|GRP01) - DESTINO/);
});

test('la llegada estimada no libera una unidad cuyo viaje sigue en curso', () => {
  const grupo = { buses: ['44', '33'], fechas: ['2026-12-02'], asignaciones: { '2026-12-02': [0, 1] } };
  const frecuencia = { ID_FRE: 'GL', HORA_SAL_FRE: '15:00', HORA_LLE_FRE: '10:00' };
  const plan = R.planificarTurnos(grupo, [frecuencia], [{ ID_BUS: '44', desde: '2026-12-01T20:00:00Z' }]);
  assert.equal(plan['2026-12-02'].turnos.GL, '33');
  assert.deepEqual(plan['2026-12-02'].reservas, ['44']);
});

test('UI: agregar 29/11, generar, guardar y recargar conserva la columna', async () => {
  const datos = new Map();
  const almacen = { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, v) };
  let get = montarUI(almacen);
  await tick();
  assert.match(get('rotacionTabla').innerHTML, /<strong>Ambato - Quito<\/strong><span class="rotacion-hora">7:00 am<\/span>/);
  assert.match(get('rotacionUnidades').innerHTML, /Bus número 4: <strong>04<\/strong>/);

  get('rotacionBtnFecha').events.click();
  assert.equal(get('rotacionFecha').value, '2026-11-29');
  get('rotacionFormFecha').events.submit({ preventDefault() {} });
  assert.match(get('rotacionTabla').innerHTML, /29\/11/);
  get('rotacionBtnGenerar').events.click();
  get('rotacionBtnGuardar').events.click();
  assert.match(get('rotacionAviso').textContent, /guardada/);

  get = montarUI(almacen);
  await tick();
  const html = get('rotacionTabla').innerHTML;
  const fila = (id) => html.split(`data-fila="${id}"`)[1].split('</tr>')[0];
  assert.ok(fila('AQ').endsWith('<td>01</td>'));
  assert.ok(fila('QA').endsWith('<td>02</td>'));
  assert.ok(fila('P1').endsWith('<td>03</td>'));
  assert.ok(fila('P2').endsWith('<td>04</td>'));

  const otra = montarUI(almacen, 'CP002');
  await tick();
  assert.doesNotMatch(otra('rotacionTabla').innerHTML, /29\/11/);
});

test('UI: fecha duplicada muestra error visible', async () => {
  const get = montarUI({ getItem: () => null, setItem() {} });
  await tick();
  get('rotacionBtnFecha').events.click();
  get('rotacionFecha').value = '2026-11-26';
  get('rotacionFormFecha').events.submit({ preventDefault() {} });
  assert.equal(get('rotacionAviso').hidden, false);
  assert.match(get('rotacionAviso').className, /is-error/);
});

test('la vista de cooperativa incluye la pestaña y el módulo', () => {
  const html = fs.readFileSync('frontend/src/views/cooperativa/resoluciones_ant.html', 'utf8');
  assert.match(html, /id="tabRotacion"[^>]*>\s*Hoja de ruta y frecuencias/);
  assert.match(html, /id="panelRotacion"[^>]*hidden/);
  assert.match(html, /coop_rotacion\.js/);
  for (const id of ['rotacionBtnFecha', 'rotacionBtnGrupo', 'rotacionBtnGenerar', 'rotacionBtnGuardar']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  const css = fs.readFileSync('frontend/src/assets/panel_pages.css', 'utf8');
  assert.match(css, /\.rotacion-wrap\s*{[^}]*overflow-x:\s*auto/);
});

test('un grupo de dos buses rota entre las salidas y conserva ceros al recuperar la hoja', () => {
  const estado = R.estadoInicial();
  assert.equal(R.guardarGrupo(estado, { nombre: 'Dos buses', buses: ['01', '02', '', ''] }).ok, true);
  const grupo = R.grupoActivo(estado);
  R.agregarFecha(grupo, '2026-11-25');
  R.agregarFecha(grupo, '2026-11-28');
  assert.equal(R.generar(grupo).ok, true);
  assert.deepEqual(nombres(grupo, '2026-11-25'), ['01', '02']);
  assert.deepEqual(nombres(grupo, '2026-11-28'), ['02', '01']);
  assert.deepEqual(R.grupoActivo(R.sanearEstado(estado)).asignaciones, grupo.asignaciones);
});
