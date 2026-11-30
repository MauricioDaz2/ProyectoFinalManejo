const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { sql, conectarBD } = require('../config/db');
const access = require('../security/permissions');
const accounts = require('./accounts');

const MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_DIR = path.join(__dirname, '../../private_media/cooperativas/permisos');
const FILE_RE = /^permiso-[a-f0-9-]{36}\.(pdf|jpg|png)$/i;
const ID_RE = /^[A-Z0-9_-]{1,5}$/;

const fail = access.failure;
const request = (db) => (db.request ? db.request() : new sql.Request(db));

function detectType(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;
    if (buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
        return { mime: 'application/pdf', ext: '.pdf' };
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return { mime: 'image/jpeg', ext: '.jpg' };
    }
    if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
        return { mime: 'image/png', ext: '.png' };
    }
    return null;
}

function safeOriginalName(rawName, ext) {
    const base = path.basename(String(rawName || '')).replace(/[^\w.\- ()áéíóúÁÉÍÓÚñÑ]/g, '_').trim();
    if (!base) return `permiso-funcionamiento${ext}`;
    return base.slice(0, 160);
}

function validateFile(file) {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
        throw fail(400, 'Adjunta el documento de permiso de funcionamiento en formato PDF, JPG o PNG.');
    }
    if (file.buffer.length > MAX_BYTES || (file.size && file.size > MAX_BYTES)) {
        throw fail(400, 'El permiso de funcionamiento no puede superar los 8 MB.');
    }
    const detected = detectType(file.buffer);
    if (!detected) {
        throw fail(400, 'Formato no permitido. Usa un archivo PDF, JPG o PNG válido.');
    }
    return {
        buffer: file.buffer,
        mime: detected.mime,
        ext: detected.ext,
        nombre: safeOriginalName(file.originalname, detected.ext)
    };
}

async function installed(db) {
    const result = await request(db).query(`
        SELECT CASE
            WHEN COL_LENGTH('dbo.COOPERATIVAS', 'PER_FUN_ARC_COP') IS NOT NULL
             AND COL_LENGTH('dbo.COOPERATIVAS', 'PER_FUN_NOM_COP') IS NOT NULL
             AND COL_LENGTH('dbo.COOPERATIVAS', 'PER_FUN_MIME_COP') IS NOT NULL
             AND COL_LENGTH('dbo.COOPERATIVAS', 'PER_FUN_UTC_COP') IS NOT NULL
            THEN 1 ELSE 0
        END AS PERMISO_INSTALADO
    `);
    return result.recordset[0]?.PERMISO_INSTALADO === 1;
}

function meta(row, id) {
    const archivo = typeof row?.PER_FUN_ARC_COP === 'string' ? row.PER_FUN_ARC_COP.trim() : '';
    if (!archivo) return null;
    return {
        archivo,
        nombre: row.PER_FUN_NOM_COP || 'Permiso de funcionamiento',
        mime: row.PER_FUN_MIME_COP || 'application/octet-stream',
        actualizadoUtc: row.PER_FUN_UTC_COP || null,
        url: `/api/admin/cooperativas/${encodeURIComponent(id)}/permiso`
    };
}

function resolveInside(directory, archivo) {
    if (!FILE_RE.test(archivo || '')) {
        throw fail(404, 'Permiso de funcionamiento no encontrado.');
    }
    const root = path.resolve(directory);
    const full = path.resolve(root, archivo);
    if (!full.startsWith(root + path.sep)) {
        throw fail(404, 'Permiso de funcionamiento no encontrado.');
    }
    return full;
}

async function savePermit(user, id, file, directory = DEFAULT_DIR) {
    if (user?.rolId !== 'R001') throw fail(403, 'Esta operación corresponde al administrador general.');
    const code = String(id || '').trim().toUpperCase();
    if (!ID_RE.test(code)) throw fail(400, 'Código de cooperativa inválido.');
    const valid = validateFile(file);

    const pool = await conectarBD();
    if (!(await installed(pool))) {
        throw fail(503, 'La carga del permiso de funcionamiento requiere aplicar la migración 020.');
    }

    const storedName = `permiso-${crypto.randomUUID()}${valid.ext}`;
    const destPath = resolveInside(directory, storedName);
    await fs.mkdir(path.resolve(directory), { recursive: true });
    await fs.writeFile(destPath, valid.buffer);

    let previousName = null;
    try {
        const result = await accounts.transaction(async (db) => {
            await accounts.actor(db, user);
            const current = (await request(db).input('id', sql.VarChar(5), code).query(
                'SELECT ID_COP, PER_FUN_ARC_COP FROM dbo.COOPERATIVAS WITH (UPDLOCK,HOLDLOCK) WHERE ID_COP = @id'
            )).recordset[0];
            if (!current) throw fail(404, 'Cooperativa no encontrada.');
            previousName = typeof current.PER_FUN_ARC_COP === 'string' ? current.PER_FUN_ARC_COP.trim() : null;

            const updated = (await request(db)
                .input('id', sql.VarChar(5), code)
                .input('arc', sql.VarChar(80), storedName)
                .input('nom', sql.NVarChar(160), valid.nombre)
                .input('mime', sql.VarChar(40), valid.mime)
                .query(`
                    UPDATE dbo.COOPERATIVAS
                    SET PER_FUN_ARC_COP = @arc,
                        PER_FUN_NOM_COP = @nom,
                        PER_FUN_MIME_COP = @mime,
                        PER_FUN_UTC_COP = SYSUTCDATETIME()
                    OUTPUT INSERTED.ID_COP, INSERTED.PER_FUN_ARC_COP, INSERTED.PER_FUN_NOM_COP,
                           INSERTED.PER_FUN_MIME_COP, INSERTED.PER_FUN_UTC_COP
                    WHERE ID_COP = @id
                `)).recordset[0];
            return meta(updated, code);
        });

        if (previousName && FILE_RE.test(previousName) && previousName !== storedName) {
            await fs.unlink(resolveInside(directory, previousName)).catch(() => {});
        }
        return result;
    } catch (error) {
        await fs.unlink(destPath).catch(() => {});
        throw error;
    }
}

async function readPermit(user, id, directory = DEFAULT_DIR) {
    if (user?.rolId !== 'R001') throw fail(403, 'Esta operación corresponde al administrador general.');
    const code = String(id || '').trim().toUpperCase();
    if (!ID_RE.test(code)) throw fail(400, 'Código de cooperativa inválido.');

    const pool = await conectarBD();
    if (!(await installed(pool))) {
        throw fail(503, 'La descarga del permiso de funcionamiento requiere aplicar la migración 020.');
    }

    const row = (await request(pool).input('id', sql.VarChar(5), code).query(
        'SELECT ID_COP, PER_FUN_ARC_COP, PER_FUN_NOM_COP, PER_FUN_MIME_COP FROM dbo.COOPERATIVAS WHERE ID_COP = @id'
    )).recordset[0];
    if (!row) throw fail(404, 'Cooperativa no encontrada.');
    const archivo = typeof row.PER_FUN_ARC_COP === 'string' ? row.PER_FUN_ARC_COP.trim() : '';
    const filePath = resolveInside(directory, archivo);
    try {
        await fs.stat(filePath);
    } catch {
        throw fail(404, 'El documento de permiso de funcionamiento no se encuentra disponible.');
    }
    return {
        filePath,
        mime: row.PER_FUN_MIME_COP || 'application/octet-stream',
        nombre: row.PER_FUN_NOM_COP || archivo
    };
}

module.exports = { MAX_BYTES, DEFAULT_DIR, detectType, validateFile, installed, meta, savePermit, readPermit };
