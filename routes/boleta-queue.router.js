// routes/boleta-queue.router.js
'use strict';

const express = require('express');
const multer = require('multer');
const controller = require('../controllers/boleta-queue.controller');
const { jwtValidate, isSuperAdmin } = require('../middlewares/auth.handler');
const { requireEntityAccess } = require('../middlewares/entity-access.handler');
const { requireEntityPermission } = require('../middlewares/permission.handler');

const router = express.Router();
const ensureEntityAccess = requireEntityAccess();
const ensureEntityCreateAccess = requireEntityAccess('create');

const upload = multer({
   storage: multer.memoryStorage(),
   limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
});

// 1. Rutas del Worker de Harry (autentican con X-Agent-Token)
router.get('/next', controller.getNextJob);
router.get('/api_boletas_next.php', controller.getNextJob);
router.get('/consultar', controller.consultPendingJobs);
router.get('/pendientes', controller.consultPendingJobs);

router.post('/upload', upload.single('archivo'), controller.uploadPdf);
router.post('/api_boletas_upload.php', upload.single('archivo'), controller.uploadPdf);

router.post('/error', controller.reportError);
router.post('/api_boletas_error.php', controller.reportError);

// 2. Rutas internas de Leins (autenticadas con JWT y entidad)
router.post('/queue', jwtValidate, ensureEntityCreateAccess, requireEntityPermission('bank_movements', 'boletear'), controller.createRequest);
router.post('/queue-batch', jwtValidate, ensureEntityCreateAccess, requireEntityPermission('bank_movements', 'boletear'), controller.createBatchRequests);
router.get('/', jwtValidate, ensureEntityAccess, controller.listRequests);
router.get('/active-map', jwtValidate, ensureEntityAccess, controller.getActiveMap);
router.post('/retry-all', jwtValidate, ensureEntityAccess, requireEntityPermission('bank_movements', 'boletear'), controller.retryAllFailed);
router.post('/:id/retry', jwtValidate, ensureEntityAccess, requireEntityPermission('bank_movements', 'boletear'), controller.retryRequest);
// TEMP_RESET_BOLETAS: boton temporal solo para super administradores
router.delete('/reset-all', jwtValidate, isSuperAdmin, ensureEntityAccess, controller.resetAllForEntity);
router.delete('/:id', jwtValidate, ensureEntityAccess, requireEntityPermission('bank_movements', 'boletear'), controller.cancelRequest);
router.get('/:id/download', jwtValidate, ensureEntityAccess, controller.downloadPdf);

module.exports = router;
