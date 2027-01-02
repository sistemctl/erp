import express = require('express');
const router = express.Router();
import { rateLimit } from 'express-rate-limit';
import whatsapp = require('../controllers/whatsapp.controller');
import authMiddleware = require('../middleware/auth.middleware');
import rolesMiddleware = require('../middleware/roles.middleware');

const equipo = rolesMiddleware(['admin', 'superadmin', 'gerente_sede']);
const administradores = rolesMiddleware(['admin', 'superadmin']);
const soloSuperadmin = rolesMiddleware(['superadmin']);
const limiteMeta = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados intentos seguidos. Espere un momento.' } });

router.use(authMiddleware);
router.get('/resumen', equipo, whatsapp.resumen);
router.get('/avisos', equipo, whatsapp.claveAvisos);
router.put('/avisos', equipo, whatsapp.guardarAviso);
router.get('/chats', equipo, whatsapp.listarChats);
router.get('/chats/:id', equipo, whatsapp.verChat);
router.post('/chats/:id/leido', equipo, whatsapp.marcarLeido);
router.post('/chats/:id/tomar', equipo, whatsapp.tomarChat);
router.post('/chats/:id/devolver', equipo, whatsapp.devolverChat);
router.post('/chats/:id/mensajes', equipo, whatsapp.responderChat);
router.delete('/chats/:id', administradores, whatsapp.eliminarChat);
router.get('/archivos/:id', equipo, whatsapp.verArchivo);
router.put('/ajustes', administradores, whatsapp.guardarAjustes);
router.put('/privacidad', administradores, whatsapp.guardarPrivacidad);
router.put('/conexion', soloSuperadmin, whatsapp.guardarConexion);
router.delete('/conexion', soloSuperadmin, whatsapp.borrarConexion);
router.post('/conexion/probar', soloSuperadmin, limiteMeta, whatsapp.probarConexion);
router.post('/conexion/registrar', soloSuperadmin, limiteMeta, whatsapp.registrar);

export = router;
