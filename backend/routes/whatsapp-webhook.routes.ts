import express = require('express');
import { rateLimit } from 'express-rate-limit';
import whatsapp = require('../controllers/whatsapp.controller');
const router = express.Router();

// Público: lo llama Meta. Solo cuentan para el límite las peticiones rechazadas.
router.use(rateLimit({ windowMs: 60_000, max: 60, skipSuccessfulRequests: true, standardHeaders: false, legacyHeaders: false }));
router.get('/', whatsapp.verificarWebhook);
router.post('/', express.raw({ type: () => true, limit: '3mb' }), whatsapp.webhook);

export = router;
