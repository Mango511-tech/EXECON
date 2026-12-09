const { EventEmitter } = require('events');

/*
  Bus de eventos en memoria para la actualización al instante.
  No consulta la base de datos: cada escritura exitosa (POST/PUT/PATCH/DELETE
  bajo /api) avisa aquí y GET /api/eventos lo reenvía a las pantallas abiertas,
  que recargan sus datos solo cuando algo cambió.
*/
const bus = new EventEmitter();
bus.setMaxListeners(0);

// /api/incidentes/12 -> 'incidentes'; /api/auth/mi-perfil -> 'usuarios'
function tipoDeRuta(ruta) {
  const parte = String(ruta || '').split('?')[0].split('/').filter(Boolean)[1] || 'general';
  if (parte === 'auth') return 'usuarios';
  return parte;
}

// Middleware: emite el evento cuando la respuesta de una escritura termina bien
function emitirAlEscribir(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (/^\/api\/auth\/(login|registrar)/.test(req.originalUrl)) return next();
  res.on('finish', () => {
    if (res.statusCode < 400) bus.emit('cambio', { tipo: tipoDeRuta(req.originalUrl), en: Date.now() });
  });
  return next();
}

// GET /api/eventos (text/event-stream). Requiere verificarToken antes.
function flujoEventos(req, res) {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  res.write('event: listo\ndata: {}\n\n');

  const enviar = (evento) => res.write(`event: cambio\ndata: ${JSON.stringify(evento)}\n\n`);
  // Latido para que Render y los proxies no cierren la conexión inactiva
  const latido = setInterval(() => res.write(': latido\n\n'), 25000);

  bus.on('cambio', enviar);
  req.on('close', () => {
    clearInterval(latido);
    bus.off('cambio', enviar);
  });
}

module.exports = { bus, emitirAlEscribir, flujoEventos, tipoDeRuta };
