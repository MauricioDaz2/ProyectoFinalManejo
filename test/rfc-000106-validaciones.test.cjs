const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const V = require('../frontend/src/js/ecuador_validation');

const ROOT = path.resolve(__dirname, '..');

function resMock() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    set(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
}

test('RFC-000106: RUC SRI acepta persona natural, entidad pública y sociedad privada con ceros iniciales', () => {
  assert.equal(V.ruc('1710034065001'), true);
  assert.equal(V.ruc('1760001550001'), true);
  assert.equal(V.ruc('1790016919001'), true);
  assert.equal(V.ruc('0190001059001'), true);

  for (const invalid of [
    '',
    '179001691900',
    '9990016919001',
    '1770016919001',
    '1790016918001',
    '1790016919000',
    '1760001540001',
    '1760001550000',
    '1710034064001',
    '1710034065000',
    '0198765432001'
  ]) {
    assert.equal(V.ruc(invalid), false, `Debe rechazar RUC inválido ${invalid}`);
  }
});

test('RFC-000106: allowLegacyRuc permite editar cooperativa existente sin cambiar su RUC legado pero exige SRI si cambia', () => {
  const base = {
    NOM_COP: 'Cooperativa Demo',
    RUC_COP: '0000000907101',
    PROVINCIA_COP: 'Tungurahua',
    CIUDAD_COP: 'Ambato',
    DIR_COP: 'Av. Bolivariana s/n',
    TEL_COP: '0999999999',
    COR_INS_COP: 'coop@example.test',
    EST_COP: '1'
  };
  assert.ok(V.validate(base).RUC_COP);
  assert.equal(V.validate(base, { allowLegacyRuc: '0000000907101' }).RUC_COP, undefined);
  assert.ok(V.validate({ ...base, RUC_COP: '0198765432001' }, { allowLegacyRuc: '0000000907101' }).RUC_COP);
});

test('RFC-000106: isoDate, email e isValidPhone validan formatos reales y rechazan fechas o teléfonos inválidos', () => {
  assert.equal(V.isoDate('2026-11-29'), true);
  assert.equal(V.isoDate('2024-02-29'), true);
  assert.equal(V.isoDate('2025-02-29'), false);
  assert.equal(V.isoDate('2026-13-01'), false);
  assert.equal(V.isoDate('29-11-2026'), false);

  assert.equal(V.email('pasajero@example.test', 40), true);
  assert.equal(V.email('sin-arroba.test', 40), false);
  assert.equal(V.email(`${'a'.repeat(35)}@test.ec`, 40), false);

  assert.equal(V.isValidPhone('+593 99 876 5432'), true);
  assert.equal(V.isValidPhone('032841234'), true);
  assert.equal(V.isValidPhone('0812345678'), false);
  assert.equal(V.isValidPhone('1234567'), false);
});

test('RFC-000106: oficinistaBoletoController.registrarPasajero rechaza cédula, teléfono o correo inválidos con HTTP 400', async () => {
  const { registrarPasajero } = require('../backend/src/controllers/oficinistaBoletoController');

  const rCedula = resMock();
  await registrarPasajero({ body: { CEDULA: '1710034064', NOMBRE: 'Ana', APELLIDO: 'Perez', TELEFONO: '0999999999' } }, rCedula);
  assert.equal(rCedula.statusCode, 400);
  assert.match(rCedula.body.message, /cédula ecuatoriana/i);

  const rTel = resMock();
  await registrarPasajero({ body: { CEDULA: '1710034065', NOMBRE: 'Ana', APELLIDO: 'Perez', TELEFONO: '0812345678' } }, rTel);
  assert.equal(rTel.statusCode, 400);
  assert.match(rTel.body.message, /teléfono/i);

  const rCorreo = resMock();
  await registrarPasajero({ body: { CEDULA: '1710034065', NOMBRE: 'Ana', APELLIDO: 'Perez', TELEFONO: '0999999999', CORREO: 'invalido' } }, rCorreo);
  assert.equal(rCorreo.statusCode, 400);
  assert.match(rCorreo.body.message, /correo/i);
});

test('RFC-000106: userProfileController.save rechaza teléfono no ecuatoriano con HTTP 400', async () => {
  const profileCtrl = require('../backend/src/controllers/userProfileController');
  const res = resMock();
  await profileCtrl.save({
    auth: { id: 'U1' },
    body: { nombres: 'Ana', apellidos: 'Perez', correo: 'ana@example.test', telefono: '1234567', passwordActual: '' }
  }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /teléfono ecuatoriano/i);
});

test('RFC-000106: vistas y scripts de Ventanilla, Catálogo de Pasajero y Mi Perfil cargan validaciones estandarizadas', () => {
  const ventanillaHtml = fs.readFileSync(path.join(ROOT, 'frontend/src/views/oficinista/ventanilla_boletos.html'), 'utf8');
  const catalogoHtml = fs.readFileSync(path.join(ROOT, 'frontend/src/views/usuario/catalogo_viajes.html'), 'utf8');
  const ventanillaJs = fs.readFileSync(path.join(ROOT, 'frontend/src/js/oficinista_ventanilla.js'), 'utf8');
  const viajesJs = fs.readFileSync(path.join(ROOT, 'frontend/src/js/user_viajes.js'), 'utf8');
  const perfilJs = fs.readFileSync(path.join(ROOT, 'frontend/src/js/mi_perfil.js'), 'utf8');

  assert.ok(ventanillaHtml.includes('../../js/ecuador_validation.js'));
  assert.ok(catalogoHtml.includes('../../js/ecuador_validation.js'));
  assert.ok(ventanillaJs.includes('EcuadorValidation'));
  assert.ok(viajesJs.includes('El origen y el destino deben ser distintos.'));
  assert.ok(perfilJs.includes('EcuadorValidation'));
});
