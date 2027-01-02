import express = require('express');
const router = express.Router();
import productosController = require('../controllers/productos.controller');
import authMiddleware = require('../middleware/auth.middleware');
import rolesMiddleware = require('../middleware/roles.middleware');
import multer = require('multer');
import completar = require('../controllers/completar-productos.controller');
import { httpError } from '../utils/http-error';

// Subida a memoria para CSV
const upload = multer({ storage: multer.memoryStorage() });

const fotoProducto = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => /^image\/(?:jpeg|png|webp)$/.test(file.mimetype) ? cb(null, true) : cb(httpError(400, 'Usa una foto JPG, PNG o WebP.'))
});

// Consultas permitidas a todos los roles autenticados
router.get('/', authMiddleware, productosController.getProductos);
router.get('/categorias', authMiddleware, productosController.getCategorias);
router.get('/generar-codigo', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), productosController.generarCodigoInterno);
router.get('/barcode/:codigo', authMiddleware, productosController.getProductoByBarcode);

// Completar el catálogo para el chatbot
const editores = rolesMiddleware(['admin', 'superadmin', 'gerente_sede']);
router.get('/completar', authMiddleware, editores, completar.listar);
router.put('/completar/:id', authMiddleware, editores, completar.guardar);
router.post('/completar/:id/foto', authMiddleware, editores, fotoProducto.single('foto'), completar.subirFoto);
router.delete('/completar/:id/foto', authMiddleware, editores, completar.quitarFoto);

// Rutas de administración de catálogo
router.post('/categorias', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), productosController.createCategoria);
router.put('/categorias/:id', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), productosController.updateCategoria);
router.delete('/categorias/:id', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), productosController.deleteCategoria);
router.post('/codigos-internos', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), productosController.asignarCodigosInternos);
router.post('/', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), productosController.createProducto);
router.put('/:id', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), productosController.updateProducto);
router.delete('/:id', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), productosController.deleteProducto);

// Importar catálogo por CSV
router.post('/importar-csv', authMiddleware, rolesMiddleware(['admin', 'superadmin', 'gerente_sede']), upload.single('archivo'), productosController.importarCSV);

export = router;
