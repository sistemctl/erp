// Servidor de demostración para revisar la interfaz móvil. Crea siempre una base propia y ficticia.
// Uso: node audits/2026-12-26/lab.cjs   (requiere backend compilado y un PostgreSQL de pruebas en DB_HOST)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const backend = path.resolve(__dirname, '../../backend');
const { Client } = require(path.join(backend, 'node_modules/pg'));
const port = process.env.LAB_PORT || '3004';
const session = process.env.LAB_SESSION || path.join(require('node:os').tmpdir(), 'erp-movil-lab.json');
const database = `erp_movil_${Date.now()}_test`;

(async () => {
  if (!process.env.DB_HOST || /^(startsystem|servitecgamers)/.test(process.env.DB_HOST)) throw new Error('Defina DB_HOST con un PostgreSQL de pruebas');
  const admin = new Client({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 5432, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  await admin.connect(); await admin.query(`CREATE DATABASE "${database}"`); await admin.end();
  Object.assign(process.env, { DB_NAME: database, DB_SYNC_ALTER: 'false', NODE_ENV: 'production', PORT: port, JWT_SECRET: crypto.randomBytes(32).toString('hex'), PUBLIC_BASE_URL: `http://127.0.0.1:${port}`, CORS_ORIGINS: '', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', GEMINI_API_KEY: '', TWILIO_ACCOUNT_SID: '', TWILIO_AUTH_TOKEN: '' });
  const m = require(path.join(backend, 'dist/models'));
  await m.sequelize.sync();
  const sede = await m.Sede.create({ nombre: 'Principal', direccion: 'Calle 1 # 2-3', activa: true });
  const password = process.env.LAB_PASSWORD || crypto.randomBytes(9).toString('base64url');
  const users = {};
  for (const rol of ['superadmin', 'admin', 'gerente_sede', 'cajero', 'tecnico', 'contador']) users[rol] = await m.Usuario.create({ nombre: `Demo ${rol}`, email: `${rol}@example.invalid`, password, rol, sedeId: sede.id, activo: true });
  await m.ConfiguracionSistema.create({ empresa: 'TechStore Demo', notificacionesActivas: false, emailActivo: false, emailFacturaAuto: false, emailCarteraRecordatorio: false });
  const clientes = [];
  for (const [nombre, documento, telefono] of [['María Alejandra Restrepo', '1020304050', '3001234567'], ['Soluciones Integrales de Tecnología del Caribe S.A.S.', '901234567-1', '3102223344'], ['Carlos Pérez', '79888777', '3203334455'], ['Cliente sin datos', null, null]]) clientes.push(await m.Cliente.create({ nombre, documento, telefono, sedeId: sede.id }));
  const categorias = [];
  for (const nombre of ['Accesorios', 'Celulares', 'Redes', 'Repuestos']) categorias.push(await m.Categoria.create({ nombre }));
  const productos = [];
  const base = [['Cable USB-C 1 m', 0, 25000, 12000, 40], ['Adaptador multipuerto USB-C con HDMI y Ethernet para oficina', 0, 189900, 120000, 2], ['Samsung Galaxy A56 256 GB', 1, 1649900, 1390000, 5], ['Router WiFi 6 doble banda', 2, 329900, 240000, 0], ['Pantalla iPhone 13', 3, 420000, 310000, 7], ['Audífonos Bluetooth', 0, 89900, 45000, 18]];
  for (let i = 0; i < 24; i++) {
    const [nombre, cat, venta, costo, stock] = base[i % base.length];
    const p = await m.Producto.create({ nombre: i < base.length ? nombre : `${nombre} · ref ${i}`, codigoBarras: `77000000${String(i).padStart(5, '0')}`, categoriaId: categorias[cat].id, precioVenta: venta, precioCosto: costo, stockMinimo: 3, activo: true });
    await m.StockSede.create({ sedeId: sede.id, productoId: p.id, cantidad: stock });
    productos.push(p);
  }
  const serie = await m.NumeroSerie.create({ serie: '356938035643809', productoId: productos[2].id, sedeId: sede.id });
  const caja = await m.Caja.create({ sedeId: sede.id, usuarioAperturaId: users.cajero.id, fecha: require(path.join(backend, 'dist/utils/caja-fecha')).fechaOperativa(), estado: 'abierta', montoApertura: 200000 });
  const equipos = [['Celular', 'Samsung', 'A54'], ['Laptop', 'Lenovo', 'ThinkPad E14'], ['Consola', 'Sony', 'PS5'], ['Celular', 'Apple', 'iPhone 13']];
  for (let i = 0; i < 8; i++) {
    const [tipoEquipo, marca, modelo] = equipos[i % 4];
    await m.OrdenReparacion.create({ numeroOrden: `OR-${1001 + i}`, clienteId: clientes[i % 3].id, sedeId: sede.id, tecnicoId: users.tecnico.id, tipoEquipo, marca, modelo, problemaReportado: i % 2 ? 'No carga' : 'Pantalla rota, no responde al tacto', costoManoObra: 60000, costoRepuestos: 20000, totalCobrado: 80000 });
  }
  const instalacion = await m.OrdenInstalacion.create({ numeroOrden: 'OI-2001', clienteId: clientes[1].id, sedeId: sede.id, direccion: 'Carrera 45 # 80-12, oficina 302', descripcion: 'Red y cámaras' });
  await m.MaterialInstalacion.create({ ordenId: instalacion.id, productoId: productos[3].id, cantidad: 1, costoUnitario: 240000, precioUnitario: 329900 });
  const proveedor = await m.Proveedor.create({ nombre: 'Distribuidora de accesorios y suministros', nit: '900123456', telefono: '3002223344' });
  for (let i = 0; i < 6; i++) {
    const p = productos[i]; const c = clientes[i % 3]; const vence = new Date(Date.now() + (i - 2) * 86400000);
    const compra = await m.OrdenCompra.create({ proveedorId: proveedor.id, usuarioId: users.admin.id, sedeId: sede.id, total: p.precioCosto, saldoPendiente: p.precioCosto });
    await m.ItemOrdenCompra.create({ ordenCompraId: compra.id, productoId: p.id, cantidadPedida: 1, precioUnitario: p.precioCosto });
    const venta = await m.Venta.create({ numeroVenta: `V-${3001 + i}`, clienteId: c.id, usuarioId: users.cajero.id, sedeId: sede.id, cajaId: caja.id, subtotal: p.precioVenta, total: p.precioVenta });
    await m.ItemVenta.create({ ventaId: venta.id, productoId: p.id, cantidad: 1, precioBase: p.precioVenta, precioModificado: p.precioVenta, descuentoPct: 0, iva: 0, subtotal: p.precioVenta });
    const factura = await m.Factura.create({ numeroFactura: `F-${4001 + i}`, clienteId: c.id, sedeId: sede.id, ventaId: venta.id, total: p.precioVenta, estado: 'pendiente', fechaVencimiento: vence });
    await m.CuentaPorCobrar.create({ facturaId: factura.id, clienteId: c.id, sedeId: sede.id, totalOriginal: p.precioVenta, saldoPendiente: p.precioVenta, fechaVencimiento: vence });
    await m.Cotizacion.create({ numeroCotizacion: `COT-${5001 + i}`, clienteId: c.id, usuarioId: users.admin.id, sedeId: sede.id, fechaVencimiento: vence, total: p.precioVenta });
  }
  await m.TradeIn.create({ clienteId: clientes[0].id, sedeId: sede.id, usuarioId: users.admin.id, tipoEquipo: 'Laptop', marca: 'HP', modelo: 'Pavilion 15', estadoFisico: 'bueno' });
  await m.ReclamoGarantia.create({ numero: 'RMA-6001', serie: serie.serie, sedeId: sede.id, usuarioId: users.admin.id, motivo: 'No enciende' });
  const empleado = await m.Empleado.create({ nombre: 'Empleado Demo', documento: '1099999999', sedeId: sede.id, tipoContrato: 'indefinido', fechaIngreso: new Date() });
  await m.Nomina.create({ empleadoId: empleado.id, periodo: new Date().toISOString().slice(0, 7) + '-15', tipoPeriodo: 'quincenal', salarioBase: 1500000, neto: 1400000 });
  const jwt = require(path.join(backend, 'node_modules/jsonwebtoken'));
  const sesiones = {};
  for (const [rol, u] of Object.entries(users)) sesiones[rol] = { token: jwt.sign({ userId: u.id, sessionVersion: Number(u.sessionVersion) || 0 }, process.env.JWT_SECRET, { expiresIn: '12h' }), usuario: { id: u.id, nombre: u.nombre, email: u.email, rol, sedeId: sede.id, sedeNombre: sede.nombre } };
  await m.sequelize.close();
  fs.writeFileSync(session, JSON.stringify({ base: `http://127.0.0.1:${port}`, password, sesiones }), { mode: 0o600 });
  console.log(`Demostración lista en el puerto ${port}`);
  const server = spawn(process.execPath, ['dist/server.js'], { cwd: backend, env: process.env, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
  server.on('exit', code => process.exit(code ?? 0));
})().catch(error => { console.error(error); process.exitCode = 1; });
