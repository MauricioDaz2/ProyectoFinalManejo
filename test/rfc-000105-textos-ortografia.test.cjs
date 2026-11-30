const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readRelative(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('RFC-000105: paneles administrativos de cooperativas y usuarios no exponen referencias técnicas de BD', () => {
  const adminFiles = [
    'frontend/src/views/admin/cooperativas.html',
    'frontend/src/views/admin/usuarios.html',
    'frontend/src/js/admin_cooperativas.js',
    'frontend/src/js/admin_company_detail.js',
    'frontend/src/js/admin_usuarios.js'
  ];

  for (const relPath of adminFiles) {
    const content = readRelative(relPath);
    assert.equal(
      /SQL Server/i.test(content),
      false,
      `${relPath} no debe contener referencias visibles a "SQL Server"`
    );
    assert.equal(
      /Conectando con la base de datos/i.test(content),
      false,
      `${relPath} no debe contener "Conectando con la base de datos"`
    );
    assert.equal(
      /provienen de la base de datos/i.test(content),
      false,
      `${relPath} no debe contener "provienen de la base de datos"`
    );
  }
});

test('RFC-000105: mensajes de backend corrigen errata de vigencia y jerga de base de datos', () => {
  const coopBus = readRelative('backend/src/controllers/coopBusController.js');
  assert.equal(coopBus.includes('debe be menor'), false);
  assert.ok(
    coopBus.includes('La fecha de programación debe ser menor o igual a la fecha de fin de vigencia de la frecuencia.')
  );

  const adminUsuario = readRelative('backend/src/controllers/adminUsuarioController.js');
  assert.equal(adminUsuario.includes('en la base de datos'), false);
  assert.ok(adminUsuario.includes('Uno de los valores supera la longitud máxima permitida.'));

  const userReserva = readRelative('backend/src/controllers/userReservaController.js');
  assert.equal(userReserva.includes('en la base de datos'), false);
  assert.ok(userReserva.includes('El usuario titular no se encuentra registrado.'));
});

test('RFC-000105: vista de usuarios usa el shell y estilos unificados del panel administrativo', () => {
  const usuariosHtml = readRelative('frontend/src/views/admin/usuarios.html');
  assert.ok(usuariosHtml.includes('../../assets/admin_dashboard.css'));
  assert.ok(usuariosHtml.includes('../../js/admin_shell.js'));
  assert.match(usuariosHtml, /<body[^>]*class="[^"]*\bdashboard-page\b[^"]*"[^>]*data-page="usuarios"/);
});
