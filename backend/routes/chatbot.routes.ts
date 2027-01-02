import express = require('express');
const router = express.Router();
import { rateLimit } from 'express-rate-limit';
import chatbot = require('../controllers/chatbot.controller');
import authMiddleware = require('../middleware/auth.middleware');
import rolesMiddleware = require('../middleware/roles.middleware');

const administradores = rolesMiddleware(['admin', 'superadmin']);
const soloSuperadmin = rolesMiddleware(['superadmin']);
const limiteIA = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados mensajes seguidos. Espere un momento.' } });

router.use(authMiddleware);
router.get('/config', administradores, chatbot.getConfig);
router.get('/informe', administradores, chatbot.getInforme);
router.put('/config', administradores, chatbot.updateConfig);
router.post('/simulador', administradores, limiteIA, chatbot.simular);
router.put('/proveedor', soloSuperadmin, chatbot.updateProveedor);
router.put('/modelo', soloSuperadmin, chatbot.updateModelo);
router.put('/ollama', soloSuperadmin, chatbot.updateOllama);
router.post('/ollama/modelos', soloSuperadmin, limiteIA, chatbot.listarOllama);
router.post('/aviso-deepseek', soloSuperadmin, chatbot.aceptarDeepseek);
router.put('/claves/:proveedor', soloSuperadmin, chatbot.putClave);
router.delete('/claves/:proveedor', soloSuperadmin, chatbot.deleteClave);
router.post('/claves/:proveedor/probar', soloSuperadmin, limiteIA, chatbot.probarProveedor);

export = router;
