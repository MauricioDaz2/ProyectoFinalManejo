const express = require('express');
const multer = require('multer');
const { MAX_BYTES } = require('../services/companyPermits');
const {
    listarCooperativas,
    obtenerCooperativa,
    crearCooperativa,
    actualizarCooperativa,
    cambiarEstadoCooperativa,
    eliminarCooperativa,
    personal,
    obtenerDestacadas,
    actualizarDestacadas,
    subirPermiso,
    descargarPermiso
} = require('../controllers/adminCooperativaController');

const router = express.Router();
const uploadPermit = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 0, parts: 1 }
}).single('permiso');

function parsePermitUpload(req, res, next) {
    uploadPermit(req, res, (error) => {
        if (!error) return next();
        const message = error.code === 'LIMIT_FILE_SIZE'
            ? 'El permiso de funcionamiento no puede superar los 8 MB.'
            : 'Envía únicamente el archivo del permiso de funcionamiento en formato PDF, JPG o PNG.';
        return res.status(400).json({ success: false, message });
    });
}

const { requireSession, requireRole }=require('../middleware/session');
router.use(requireSession,requireRole('R001'));

router.get('/', listarCooperativas);
router.get('/:id', obtenerCooperativa);
router.get('/:id/imagenes/:imageId',require('../controllers/cooperativaProfileController').serve('admin'));
router.get('/:id/permiso', descargarPermiso);
router.post('/:id/permiso', parsePermitUpload, subirPermiso);
router.post('/', crearCooperativa);
router.put('/:id', actualizarCooperativa);
router.patch('/:id/estado', cambiarEstadoCooperativa);
router.get('/:id/destacadas', obtenerDestacadas);
router.put('/:id/destacadas', actualizarDestacadas);
router.delete('/:id', eliminarCooperativa);

router.post('/:id/personal',personal('create'));
router.put('/:id/personal/:usuario',personal('edit'));
router.patch('/:id/personal/:usuario/estado',personal('state'));
router.post('/:id/personal/:usuario/principal',personal('principal'));
module.exports = router;
