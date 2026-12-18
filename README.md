# RindeYa — versión inicial 0.1
**Alquila. Ahorra. Aprovecha.** Un marketplace para generar ingresos con bienes que no se usan y productos en promoción, incluidas comidas del día. Bolivia, moneda Bs, hora America/La_Paz.

## Ejecutar
Node.js 24 o superior. `npm install` (pg se usa en modo Postgres); `npm start`. Abrir http://localhost:3000. Por defecto usa un SQLite local privado, con datos persistentes entre reinicios. `npm test` ejecuta pruebas sin servicios externos.

Para entorno de servidor, configura un DATABASE_URL **dedicado a RindeYa**, nunca el de barbería, y NODE_ENV=production. El arranque aplica schema.sql (idempotente en esta versión; migraciones versionadas en la siguiente). PORT se lee del entorno. GET /healthz verifica la conexión. La rama y subdirectorio son independientes del proyecto anterior; no cambiar el despliegue principal hasta aprobar la prueba. No almacenar secretos en Git.

## Reglas
- Una cuenta puede publicar, comprar y alquilar. Se valida autorización en el servidor.
- Alquiler de una sola unidad por publicación, con precio diario y garantía opcional (no se cobra en la app). Fechas inclusivas. Solicitud pendiente no bloquea fechas: aceptación atómica bloquea la disponibilidad. Las solicitudes competidoras no pueden confirmarse. Un producto entregado y no devuelto bloquea nuevas confirmaciones.
- Venta y comida: el vendedor acepta o rechaza. Se descuenta el stock al aceptar y se restaura al cancelar antes de entrega. Las ofertas vencidas dejan de aparecer y no pueden aceptarse o entregarse. Alimentos deben tener límite de retiro de hasta 24 h, aptitud de consumo confirmada y descripción informativa.
- El cliente recibe código de entrega después de aceptar; vendedor valida código. Alquiler: cliente solicita devolución y dueño confirma.
- Los estados de la compra y la bandeja del vendedor son los mismos registros. No se genera ingreso por una solicitud pendiente. Mis ingresos suma los valores acordados de operaciones completadas, no dinero verificado ni saldo transferible.
- Publicaciones y órdenes se conservan; no se elimina el historial al pausar una publicación. La dirección de retiro se muestra únicamente a las partes después de aceptar.

## Pendientes antes de lanzar públicamente
- Prueba de integración de PostgreSQL/Neon en entorno aislado, migraciones versionadas y despliegue piloto.
- Verificación de correo y recuperación de contraseña, moderación/denuncias, revisión de identidad y permisos comerciales, términos, privacidad, límites y requisitos locales; reforzar sesiones/rate limiting para múltiples instancias y proxy.
- Imágenes actualmente almacenadas en la base de datos para el piloto; migrar a R2 con acceso seguro.
- Chat, propuestas de otra fecha, calendario visual, vencimiento/cancelación automática de solicitudes, publicación recurrente, calificaciones, notificaciones push, gestión de disputas/daños, panel administrador.
- Pagos: se acuerdan directamente entre las partes, sin pasarela, comisiones ni retención de garantía. No aceptar datos de tarjetas o comprobantes sensibles en la app. Definir pagos, garantías y reglas de recuperación antes de lanzar.
- Revisar políticas de alimentos aptos para consumo y productos permitidos; la declaración del vendedor no constituye verificación sanitaria.
- APK y PWA instalable pendientes; esta es una web responsive. Sin datos de clientes de barbería reutilizados.
