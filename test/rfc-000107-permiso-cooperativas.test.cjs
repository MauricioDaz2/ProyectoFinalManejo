const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('RFC-000107: migración 020 y su reversión son aditivas, transaccionales e idempotentes', () => {
  const up = fs.readFileSync(path.join(ROOT, 'database/scripts/020_permiso_funcionamiento_cooperativas.sql'), 'utf8');
  const down = fs.readFileSync(path.join(ROOT, 'database/scripts/020_reversion_permiso_funcionamiento_cooperativas.sql'), 'utf8');

  assert.match(up, /SET XACT_ABORT ON/);
  assert.match(up, /BEGIN TRANSACTION/);
  for (const col of ['PER_FUN_ARC_COP', 'PER_FUN_NOM_COP', 'PER_FUN_MIME_COP', 'PER_FUN_UTC_COP']) {
    assert.ok(up.includes(`COL_LENGTH('dbo.COOPERATIVAS', '${col}') IS NULL`), col);
    assert.ok(down.includes(`COL_LENGTH('dbo.COOPERATIVAS', '${col}') IS NOT NULL`), col);
  }
});

test('RFC-000107: validateFile valida magic bytes reales (PDF/JPG/PNG), tamaño <= 8 MB y rechaza archivos falsificados', () => {
  const permits = require('../backend/src/services/companyPermits');

  const pdf = permits.validateFile({ buffer: Buffer.from('%PDF-1.4\n%test'), size: 10, originalname: 'permiso 2026.pdf' });
  assert.equal(pdf.mime, 'application/pdf');
  assert.equal(pdf.ext, '.pdf');

  const jpg = permits.validateFile({ buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), size: 6, originalname: 'foto.jpg' });
  assert.equal(jpg.mime, 'image/jpeg');
  assert.equal(jpg.ext, '.jpg');

  const png = permits.validateFile({ buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), size: 9, originalname: 'doc.png' });
  assert.equal(png.mime, 'image/png');
  assert.equal(png.ext, '.png');

  assert.throws(() => permits.validateFile({ buffer: Buffer.alloc(0), size: 0, originalname: 'vacio.pdf' }), (e) => e.status === 400);
  assert.throws(() => permits.validateFile({ buffer: Buffer.from('<script>alert(1)</script>'), size: 25, originalname: 'fake.pdf' }), (e) => e.status === 400);
  assert.throws(() => permits.validateFile({ buffer: Buffer.alloc(8 * 1024 * 1024 + 1, 0x25), size: 8 * 1024 * 1024 + 1, originalname: 'grande.pdf' }), (e) => e.status === 400);
});

test('RFC-000107: savePermit y readPermit exigen rol R001, almacenan fuera de rutas públicas y reemplazan el archivo previo', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rfc107-permits-'));
  t.after(async () => fsp.rm(dir, { recursive: true, force: true }));

  const row = {
    ID_COP: 'CP001',
    PER_FUN_ARC_COP: null,
    PER_FUN_NOM_COP: null,
    PER_FUN_MIME_COP: null,
    PER_FUN_UTC_COP: null
  };

  const dbPath = require.resolve('../backend/src/config/db');
  const accountsPath = require.resolve('../backend/src/services/accounts');
  const permitsPath = require.resolve('../backend/src/services/companyPermits');
  const prevDb = require.cache[dbPath];
  const prevAcc = require.cache[accountsPath];

  const makeReq = () => ({
    inputs: {},
    input(k, _t, v) { this.inputs[k] = v; return this; },
    async query(q) {
      if (q.includes('PERMISO_INSTALADO')) return { recordset: [{ PERMISO_INSTALADO: 1 }] };
      if (q.includes('SELECT ID_COP, PER_FUN_ARC_COP FROM dbo.COOPERATIVAS')) {
        return { recordset: this.inputs.id === 'CP001' ? [{ ID_COP: row.ID_COP, PER_FUN_ARC_COP: row.PER_FUN_ARC_COP }] : [] };
      }
      if (q.includes('UPDATE dbo.COOPERATIVAS')) {
        row.PER_FUN_ARC_COP = this.inputs.arc;
        row.PER_FUN_NOM_COP = this.inputs.nom;
        row.PER_FUN_MIME_COP = this.inputs.mime;
        row.PER_FUN_UTC_COP = '2026-11-30T00:00:00Z';
        return { recordset: [{ ...row }] };
      }
      if (q.includes('SELECT ID_COP, PER_FUN_ARC_COP, PER_FUN_NOM_COP')) {
        return { recordset: this.inputs.id === 'CP001' ? [{ ...row }] : [] };
      }
      return { recordset: [] };
    }
  });

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { sql: require('mssql'), conectarBD: async () => ({ request: makeReq }) }
  };
  require.cache[accountsPath] = {
    id: accountsPath,
    filename: accountsPath,
    loaded: true,
    exports: {
      transaction: async (fn) => fn({ request: makeReq }),
      actor: async () => {}
    }
  };
  delete require.cache[permitsPath];
  const permits = require(permitsPath);
  t.after(() => {
    delete require.cache[permitsPath];
    if (prevDb) require.cache[dbPath] = prevDb; else delete require.cache[dbPath];
    if (prevAcc) require.cache[accountsPath] = prevAcc; else delete require.cache[accountsPath];
  });

  await assert.rejects(
    () => permits.savePermit({ rolId: 'R002', id: 'U1' }, 'CP001', { buffer: Buffer.from('%PDF-1.4\n1'), size: 10, originalname: 'p.pdf' }, dir),
    (e) => e.status === 403
  );
  await assert.rejects(
    () => permits.readPermit({ rolId: 'R005', id: 'U2' }, 'CP001', dir),
    (e) => e.status === 403
  );

  const first = await permits.savePermit({ rolId: 'R001', id: 'ADM' }, 'CP001', { buffer: Buffer.from('%PDF-1.4\nuno'), size: 12, originalname: 'permiso1.pdf' }, dir);
  assert.equal(first.url, '/api/admin/cooperativas/CP001/permiso');
  assert.equal(fs.existsSync(path.join(dir, first.archivo)), true);

  const second = await permits.savePermit({ rolId: 'R001', id: 'ADM' }, 'CP001', { buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), size: 6, originalname: 'permiso2.jpg' }, dir);
  assert.equal(fs.existsSync(path.join(dir, first.archivo)), false, 'Debe eliminar el archivo anterior al reemplazar');
  assert.equal(fs.existsSync(path.join(dir, second.archivo)), true);

  const downloaded = await permits.readPermit({ rolId: 'R001', id: 'ADM' }, 'CP001', dir);
  assert.equal(downloaded.mime, 'image/jpeg');
  assert.equal(downloaded.nombre, 'permiso2.jpg');
  assert.ok(downloaded.filePath.startsWith(path.resolve(dir)));
});

test('RFC-000107: rutas, formulario simplificado y ficha administrativa incluyen controles de permiso', () => {
  const routes = fs.readFileSync(path.join(ROOT, 'backend/src/routes/adminCooperativaRoutes.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'frontend/src/views/admin/cooperativas.html'), 'utf8');
  const jsReg = fs.readFileSync(path.join(ROOT, 'frontend/src/js/admin_cooperativas.js'), 'utf8');
  const jsDet = fs.readFileSync(path.join(ROOT, 'frontend/src/js/admin_company_detail.js'), 'utf8');

  assert.ok(routes.includes("router.get('/:id/permiso'"));
  assert.ok(routes.includes("router.post('/:id/permiso'"));
  assert.ok(html.includes('company-optional-details'));
  assert.ok(html.includes('id="permisoArchivo"'));
  assert.ok(html.includes('id="companyPermitBox"'));
  assert.ok(jsReg.includes('/permiso'));
  assert.ok(jsDet.includes('/permiso'));
});
