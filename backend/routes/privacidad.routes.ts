import express = require('express');
import { obtenerConfig } from '../services/chatbot.service';
import { politicaPrivacidad } from '../services/chatbot-whatsapp.service';
import { paginaPrivacidad } from '../utils/privacidad';
const router = express.Router();

/** Página pública: Meta exige un enlace a la política de privacidad. */
router.get('/', async (_req, res, next) => {
  try {
    const config = await obtenerConfig(), politica = await politicaPrivacidad(config);
    res.set({ 'Cache-Control': 'no-cache', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" });
    if (!politica.publicada) return void res.status(404).type('text/plain').send('Esta página todavía no está publicada.');
    res.type('html').send(paginaPrivacidad(politica, config.privacidadEn ?? config.updatedAt));
  } catch (error) { next(error); }
});

export = router;
