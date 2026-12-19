# RindeYa — beta 0.6
**Alquila. Ahorra. Aprovecha.** Un marketplace para generar ingresos con bienes que no se usan y productos en promoción, incluidas comidas del día. Bolivia, moneda Bs, hora America/La_Paz.

## Ejecutar
Node.js 24 o superior. `npm install` (pg se usa en modo Postgres); `npm start`. Abrir http://localhost:3000. Por defecto usa un SQLite local privado, con datos persistentes entre reinicios. `npm test` ejecuta pruebas sin servicios externos.

Para entorno de servidor, configura un DATABASE_URL **dedicado a RindeYa**, nunca el de barbería, y NODE_ENV=production. Aplicar schema.sql, migrations/003.sql, migrations/004.sql, migrations/005.sql y migrations/006.sql por separado mediante el propietario de la base. El arranque PostgreSQL comprueba las diecinueve tablas con un rol limitado de lectura/escritura, no ejecuta DDL. Configura BETA_INVITE como secreto para habilitar registros privados. PORT se lee del entorno. GET /healthz comprueba disponibilidad del proceso (la conexión se valida al iniciar y en las rutas de datos; los sondeos frecuentes no mantienen despierto el compute). La rama y subdirectorio son independientes del proyecto anterior; no cambiar el despliegue principal hasta aprobar la prueba. No almacenar secretos en Git.

## Reglas
- Una cuenta puede publicar, comprar y alquilar. Se valida autorización en el servidor.
- Alquiler de una sola unidad por publicación, con precio diario y garantía opcional (no se cobra en la app). Fechas inclusivas. Solicitud pendiente no bloquea fechas: aceptación atómica bloquea la disponibilidad. Las solicitudes competidoras no pueden confirmarse. Un producto entregado y no devuelto bloquea nuevas confirmaciones.
- Venta y comida: el vendedor acepta o rechaza. Se descuenta el stock al aceptar y se restaura al cancelar antes de entrega. Las ofertas vencidas dejan de aparecer y no pueden aceptarse o entregarse. Alimentos deben tener límite de retiro de hasta 24 h, aptitud de consumo confirmada y descripción informativa.
- El cliente recibe código de entrega después de aceptar; vendedor valida código. Alquiler: cliente solicita devolución y dueño confirma.
- Los estados de la compra y la bandeja del vendedor son los mismos registros. No se genera ingreso por una solicitud pendiente. Mis ingresos suma los valores acordados de operaciones completadas, no dinero verificado ni saldo transferible.
- Publicaciones y órdenes se conservan; no se elimina el historial al pausar una publicación. La dirección de retiro se muestra únicamente a las partes después de aceptar.

## Pendientes antes de lanzar públicamente
- Prueba de integración de PostgreSQL/Neon, migraciones versionadas y revisión de seguridad de la beta.
- Verificación de correo, revisión de identidad y permisos comerciales, términos, privacidad, límites y requisitos locales; reforzar sesiones/rate limiting para múltiples instancias y proxy.
- Imágenes actualmente almacenadas en la base de datos para el piloto; migrar a R2 con acceso seguro.
- Propuestas de otra fecha, calendario visual, vencimiento/cancelación automática de solicitudes, publicación recurrente, gestión de disputas/daños.
- Pagos: se acuerdan directamente entre las partes, sin pasarela, comisiones ni retención de garantía. No aceptar datos de tarjetas o comprobantes sensibles en la app. Definir pagos, garantías y reglas de recuperación antes de lanzar.
- Revisar políticas de alimentos aptos para consumo y productos permitidos; la declaración del vendedor no constituye verificación sanitaria.
- APK nativo pendiente; la PWA es instalable en navegadores compatibles. Sin datos de clientes de barbería reutilizados.

## Beta 0.2
- Conversación privada por pedido, notificaciones internas sobre solicitudes, aceptación, entrega, mensajes y cierre. Los mensajes posteriores a operaciones cerradas se bloquean, pero se conserva el historial.
- Acceso con código de invitación configurable fuera del repositorio. No es verificación de identidad ni control de acceso al catálogo público. No publicar datos sensibles; usar cuentas de prueba.
- Almacenamiento: base rindeya, rol rindeya_app con permisos de datos únicamente en esa base. Compartimos el recurso de cómputo existente, no las tablas.

## Beta 0.3
- Ubicación voluntaria: al publicar se redondean latitud y longitud a centésimas de grado en el navegador y el servidor. No se almacena la ubicación exacta del comprador: se calcula la distancia en el dispositivo. La búsqueda por ciudad sigue disponible sin GPS. Distancias en línea recta, no rutas.
- Reputación entre las dos partes de un pedido completado. Una calificación (1–5) por parte y operación, sin comentarios públicos en la beta.
- Administrador único con activación privada de un solo uso. Se crea una fila con id=1, SHA-256 de un código aleatorio de alta entropía y vencimiento en milisegundos; no se almacena ni se versiona el código sin hash. El usuario entra a su cuenta y activa el código. El servidor valida la autorización en cada ruta. No es autenticación de segundo factor; recuperación de administrador pendiente.
- Reportes y moderación: ocultar/restaurar publicaciones con motivo, cerrar reportes, historial de acciones. Nunca desaparecen pedidos existentes por moderación. Vista de datos operativos (no contraseñas, direcciones de retiro, correos ni chats privados).
- Web instalable PWA con manifest, iconos, pantalla de desconexión; no se cachean datos privados ni respuestas API. Requiere conexión para operaciones.
- Pendientes: prueba real de ubicación en equipos móviles, verificación de identidad, recuperación de cuenta, notificaciones push, pagos electrónicos, APK nativo y revisión de producción.

## Beta 0.4
- La invitación para registrar una cuenta es distinta de la clave de administrador. Después de ingresar, el propietario puede activarla desde Mi cuenta. Se conserva el borrador de solicitud de un visitante durante el ingreso, sin enviarlo automáticamente.
- Bandeja de solicitudes recibidas con indicador de pendientes, actualización cada 15 segundos mientras la pestaña esté visible y aviso de nueva actividad.
- Cambio de contraseña con reautenticación; código de recuperación aleatorio de 128 bits, de un solo uso, almacenado solo como hash. Generar otro invalida el anterior; cambiar/restablecer contraseña revoca todos los accesos y códigos. No hay recuperación por correo ni correo verificado.
- Web Push: configurar VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY (generar con web-push, guardar las claves fuera del repositorio). Activación voluntaria por sesión y dispositivo; al cerrar sesión, cambiar contraseña o expirar la sesión ya no se envían avisos. Notificaciones genéricas; no muestran detalles privados. Entrega de mejor esfuerzo, no garantizada. La campana conserva el registro. Compatibilidad y recepción en teléfonos reales por verificar.
- Se mantienen los servicios y la base de datos previos, sin pagos ni nuevas instancias.

## Beta 0.5
- Galerías de hasta cuatro fotografías por publicación; portada en la primera posición. Las imágenes se comprimen antes de subir y se conservan si no se reemplazan en edición.
- Editar datos, precios, stock y fotografías desde Mis ingresos. Se bloquea la edición mientras existan solicitudes activas o moderación. Los pedidos conservan su título, ciudad, retiro y vencimiento originales; los importes ya estaban congelados.
- Calendario de los próximos 90 días. Reservas aceptadas y artículos en uso bloquean fechas; las solicitudes pendientes no reservan. El propietario puede bloquear y desbloquear rangos para mantenimiento o uso personal. El servidor verifica los conflictos dentro de la transacción. No se muestran nombres o datos de pedidos en el calendario público.
- Aplicar migrations/005.sql en la base rindeya antes de desplegar. La migración agrega tres tablas y conserva todos los registros previos.
- Queda pendiente la verificación visual y de carga de fotos en dispositivos reales, el perfil comercial, programación de ofertas, garantías/disputas y APK.

## Beta 0.6
- Perfil comercial opcional por cuenta: nombre, ciudad, rubro y presentación; consentimiento explícito para publicar. Directorio público y enlaces a la vitrina. Perfil autodeclarado, no verificado. El administrador puede suspender/restaurar el perfil con motivo, sin alterar pedidos ni publicaciones de la cuenta.
- Ofertas y alimentos con inicio programado opcional, evaluado en cada consulta y solicitud (sin cron ni procesos en segundo plano). No aparecen al público antes de su fecha de inicio; tampoco se exponen fotos directamente antes del inicio. El vencimiento se valida al aceptar y entregar. Para alimentos, inicio hasta siete días por adelantado y límite de retiro dentro de las 24 horas desde el inicio; esta regla no sustituye la obligación de conservar y entregar alimentos aptos.
- Estadísticas privadas de vendedor en 7, 30 y 90 días, agregadas en la base de datos por fecha de Bolivia y tipo de operación. Solo se incluyen operaciones completadas; los importes no representan cobros verificados, dinero en custodia ni utilidad neta. El histórico anterior se preserva.
- Aplicar migrations/006.sql en rindeya antes de desplegar. Agrega dos tablas e índices sin eliminar datos.
- Pendiente: APK firmada y prueba física en Android, verificación de comercios, gestión de disputas y garantías.

## Beta 0.7
- Reclamos privados por pedido, con un relato, respuestas de ambas partes, estado y nota administrativa. Un reclamo por pedido; retirarlo o cerrarlo no cambia el pedido ni ejecuta pagos. El administrador ve solo los datos del reclamo, no la conversación privada. No puede resolver una operación propia.
- Garantías de alquiler: comprador y vendedor registran por separado la entrega y devolución completa del importe pactado. No hay cobro ni custodia; son declaraciones de las partes, no comprobantes de pago.
- Revisión manual de perfil personal o comercial con referencia pública. La etiqueta «Perfil revisado» no verifica identidad ni garantiza solvencia, calidad o seguridad. Cambios en el perfil comercial o suspensión invalidan la revisión. No hay autoaprobación; una cuenta administradora necesita revisión independiente.
- Aplicar migrations/007.sql en rindeya antes de desplegar. Agrega cuatro tablas e índices sin eliminar registros.
- Pendiente: pruebas físicas de Android y APK firmada, verificación de identidad y pagos (no implementados).

## Beta 0.8
- Favoritos privados de cada cuenta y seguimiento voluntario de negocios públicos, con una sección Mis guardados. Los anuncios caducados, ocultos o agotados dejan de aparecer; se pueden quitar las referencias no disponibles. No se envían avisos promocionales masivos.
- Destacados beta sujetos a aprobación: una solicitud pendiente o promoción vigente por anuncio, plan de 1, 3 o 7 días (alimentos: máximo 24 horas y hasta su vencimiento). Se distinguen claramente, se muestran primero en el catálogo general y respetan el orden por distancia si el usuario lo elige. Los anuncios pausados, suspendidos, vencidos o agotados no aparecen. Edición o suspensión cancela los destacados; pausar no detiene su plazo. El propietario puede solicitar/cancelar, administración aprobar/rechazar/finalizar con motivo e historial. No hay ventas garantizadas ni cobros en esta beta.
- Conversaciones: contador privado de mensajes sin leer por pedido, confirmación de lectura hasta el último mensaje mostrado cuando el usuario llega al final del chat, acceso directo desde la notificación y actualización que conserva el desplazamiento. No se exponen confirmaciones de lectura a terceros.
- Aplicar migrations/008.sql antes de desplegar. Agrega cuatro tablas e índices; conserva las cuentas, publicaciones y pedidos existentes.
- Pendiente: APK firmada, dispositivo Android real, verificación de identidad y cobros/monetización efectiva.

## Beta 0.9
- Plan gratuito intacto. Negocio Plus como prueba gratuita de 30 días desde la aprobación, una sola prueba concedida por cuenta; exige perfil comercial público no suspendido, solicitud explícita y decisión administrativa. No hay renovación automática, cobro, tarjeta, QR ni deuda. Cancelar tras iniciarla consume la prueba. Si el perfil deja de estar público, las funciones Plus se bloquean sin extender el plazo.
- Estadísticas Plus privadas por publicación: importe acordado y número de operaciones completadas, por 7, 30 o 90 días en Bolivia. Exportación CSV con campos neutralizados frente a fórmulas. No incluye clientes, conversación, direcciones, garantías ni cobros confirmados; el nombre es el nombre actual de la publicación. Las estadísticas generales gratuitas se mantienen.
- Administración: tarifas editables exclusivamente de referencia (iniciales Bs 0 por 1 día, Bs 5 por 3, Bs 10 por 7 y Bs 49 por mes Plus); habilitar/pausar nuevos pilotos, revisar solicitudes y cancelar pruebas. Los destacados continúan gratis en beta. Escenario bruto hipotético según actividad registrada, sin facturación ni ingresos reales.
- Aplicar migrations/009.sql antes de desplegar. Agrega tablas de configuración y membresías, conservando los registros existentes.
- Pendiente: proveedor de pago autorizado, conciliación, cobros, revisión legal antes del lanzamiento y APK firmada con prueba física.

## Beta 0.9.1 — Identidad visual
- Logotipo original de RindeYa (R ascendente), iconos coherentes, icono de aplicación renovado y tipografía DM Sans alojada localmente (SIL OFL).
- Paleta suave de verde petróleo, salvia, crema y arena; modo oscuro opcional con preferencia local. Navegación superior en escritorio y barra inferior en móvil.
- Inicio con fotografía editorial generada para ilustrar el comercio local (no representa una tienda real), buscador conectado al catálogo, accesos a guardados y negocios, y categorías más claras.
- Refinamiento visual de tarjetas, formularios, diálogos, pedidos y administración. Sin cambios en el flujo comercial, cobros ni permisos.
- No requiere migración de base de datos. Conserva los registros existentes.

## Beta 0.10.0 — QR directo y condiciones de uso
- Los vendedores comparten una imagen QR bancaria por pedido aceptado, exclusivamente para el precio acordado del producto o alquiler (sin garantía). No se generan QR bancarios ni transferencias desde RindeYa. La imagen se sirve únicamente a los participantes y solo mientras el pedido está aceptado y el QR vigente; se elimina del registro activo al declarar pago, retirarlo o cancelar. Los datos declarados e historial permanecen asociados al pedido.
- Confirmación explícita del vendedor al compartir su QR, declaración del comprador y aceptación del abono por el vendedor tras comprobar su propio banco. No son pruebas bancarias, procesamiento, custodia, pago verificado ni devolución automática. Se impide entregar con QR pendiente de declaración/confirmación; puede retirarse un QR no declarado tras acordar otro método. Si hubo una transferencia o discrepancia, usar el reclamo; no duplicar pagos. Se mantiene pago directo presencial sin QR.
- Términos públicos versionados (2026-12-18-v1), registro con consentimiento explícito y aceptación de cuentas existentes antes de nuevas publicaciones, edición, solicitudes, aceptaciones y QR. Las cuentas conservan acceso al historial y reclamos. Borrador de beta, requiere revisión jurídica local e identificación formal del titular/canales de contacto antes de lanzamiento comercial.
- No se activa ninguna comisión, cobro de planes ni saldo de la plataforma. El modelo comercial de la beta sigue gratuito, con tarifas de referencia en administración. Las futuras cuotas por destacados o planes deben ser optativas y pagarse por separado al titular de RindeYa.
- Aplicar migrations/010.sql y conceder al rol restringido SELECT, INSERT, UPDATE en las nuevas tablas de la base rindeya antes de desplegar. Migración aditiva; no modifica ni elimina registros existentes.

## Beta 0.11.0 — Punto RindeYa y RindeYa Solidario (preapertura)
- Se presenta la visión de un futuro punto físico y programa social desde Inicio y Mis ingresos. No existe todavía establecimiento, recepción, transporte, inventario físico, contrato, tarifa ni cobro operativo.
- Las cuentas aceptan las condiciones específicas de preapertura y pueden enviar propuestas privadas de venta por consignación, alquiler gestionado o donación. Pueden indicar cantidad y precio orientativo de venta/alquiler; una donación no tiene precio ni genera comisión. Se pueden vincular publicaciones propias compatibles, sin cambiar el anuncio, stock, órdenes o propiedad.
- Administración evalúa las propuestas (interés viable o no viable por ahora), registra motivo e historial. El solicitante puede consultar y retirar una propuesta abierta. La evaluación no es aprobación de entregas o contratación. Los conteos representan propuestas, nunca existencias, donaciones ejecutadas ni ingresos.
- Solo propuestas de alimentos no perecederos en envases originales intactos y vigentes; no se admiten propuestas vinculadas a publicaciones de comida preparada. No se reciben alimentos de ningún tipo durante la preapertura.
- Migración aditiva migrations/011.sql, conceder SELECT, INSERT, UPDATE a rindeya_app únicamente en ry_hub_requests. No crea recursos de cómputo ni modifica registros existentes.
- Próxima fase, después de definir local, permisos, condiciones de consignación, seguro, almacenamiento y normas de inocuidad: recepción con acta, inventario trazable, publicación gestionada, liquidaciones, retiro, retorno y entrega solidaria documentada. No activar cobros o custodia antes de validar los procedimientos.

## Beta 0.12.0 — Almacén (preapertura y entrenamiento)
- Nueva pestaña Administración → Almacén. Fichas preliminares vinculadas exclusivamente a propuestas de Punto RindeYa o Solidario con evaluación favorable vigente, cantidades limitadas por la propuesta, zona prevista y requisitos pendientes. Una ficha abierta por propuesta; la retirada de la propuesta invalida su vigencia. Se puede cancelar la ficha conservando la historia. Nunca acredita entrega, contrato, custodia o inventario real.
- Inventario de entrenamiento segregado en tablas ry_warehouse_sim_lots y ry_warehouse_sim_moves con código SIM, modalidad, cantidad, condición y zona ficticias. Reserva/liberación, salida de venta, salida solidaria, entrega/devolución de alquiler, separación por incidencia, liberación tras revisión y retorno al propietario, todos ficticios. Las donaciones jamás salen por venta. Se exige confirmación explícita de simulación. Solo administración.
- Saldos de entrenamiento disponibles, reservados, en alquiler, en revisión y salida final, con suma conservada a la cantidad original; movimientos serializados por lote, historial por secuencia y validación de saldo. No hay pedidos, QR, transacciones, liquidaciones ni publicaciones asociadas a la práctica.
- Operación física explícitamente bloqueada. Para habilitar inventario físico real se necesitan local, permisos y protocolos, contratos y autorización de apertura; habrá que implementar acta real, responsables, ubicación y trazabilidad de unidades, cierre y cuenta de consignación. La simulación no puede convertirse en stock real.
- Aplicar migrations/012.sql en rindeya antes de desplegar, conceder permisos SELECT/INSERT/UPDATE para planes y lotes, y SELECT/INSERT para movimientos al rol rindeya_app. No elimina ni modifica registros existentes.

## Beta 0.13.0 — Finanzas de entrenamiento
- Administración → Finanzas. Las tarifas privadas de venta, alquiler y almacenamiento por unidad/día se guardan por versión. No hay tarifas predeterminadas activas; cada cálculo conserva la revisión utilizada.
- Un cálculo por movimiento de salida comercial del inventario ficticio (venta por consignación o entrega de alquiler). El precio y los días son hipotéticos, la cantidad procede del movimiento; el servidor calcula en centavos y rechaza deducciones superiores al importe. Alquiler usa días previstos, no confirma que se haya devuelto un bien. Los movimientos solidarios no admiten cálculo financiero.
- Flujo de entrenamiento: cálculo → cobro ficticio → liquidación ficticia al propietario, con historial, sin transferencias ni comprobantes reales. Puede anularse un cálculo antes del cobro; una vez anulado no se reutiliza ese movimiento. No hay reembolso real ni reversión posterior a un cobro ficticio. Se requiere confirmación explícita y acceso administrativo.
- Caja de prueba y resultado separado de los importes de propietarios. Gastos ficticios y escenarios de destacado y Negocio Plus usan exclusivamente las referencias comerciales, sin generar membresías ni promociones reales. Anulación conserva motivo e historial. Impacto solidario en unidades y movimientos de entrega ficticia (no personas ni alimentos reales). Totales acumulados, hasta 150 registros recientes por sección.
- No es contabilidad oficial ni custodia, no procesa dinero, no cambia el QR directo de vendedores, no impone cobros ni modifica inventario o pedidos. Para apertura real faltan contratos, reglas de tarifas, permisos, procedimientos de reversión, liquidación y conciliación, revisión fiscal/legal y pruebas operativas.
- Migración aditiva migrations/013.sql: conceder SELECT/INSERT para tarifas y eventos; SELECT/INSERT/UPDATE para operaciones y caja al rol rindeya_app. No modifica registros existentes.

## Beta 0.14.0 — Documentos operativos y seguimiento
- Administración → Documentos: fichas de planificación de recepción y hojas de preparación de acuerdo por modalidad (consignación, alquiler o donación), etiquetas QR de lotes ficticios, actas de movimientos, constancias de liquidaciones ficticias finalizadas y entregas solidarias ficticias. Se abren como documentos privados e imprimibles (también guardar PDF desde el navegador). No incorporan firma, obligaciones contractuales ni comprobantes bancarios/fiscales.
- El contenido se genera bajo demanda desde registros existentes: ficha y vigencia actuales, saldo histórico del movimiento, liquidación finalizada. Los documentos están marcados como borrador/preapertura o simulación y no crean nuevos movimientos. No son un archivo documental de contratos firmados ni un servicio de certificación.
- QR de identificación exclusivamente de lotes de entrenamiento: contiene el código SIM, no datos personales, enlaces de pago ni importe. Etiqueta privada con acceso administrativo; escanear con lector externo y buscar el código en Documentos. No se solicita acceso a cámara. Generador local basado en QRCode for JavaScript de Kazuhiko Arase (MIT, adaptación Node de qrcode-terminal 0.12.0; licencias en vendor/qr).
- Los propietarios consultan su propuesta y el estado de ficha preliminar desde Punto RindeYa / RindeYa Solidario → Ver seguimiento. Pueden imprimir un resumen propio. Solo se muestra cantidad planificada y vigencia; sin notas internas, zona de almacén, datos de otras cuentas ni lotes ficticios. Una propuesta retirada invalida la ficha. No se abre recepción, reserva, pagos ni custodia real.
- Sin migración de base de datos, cambios de permisos, nuevos recursos o alteraciones de los QR bancarios. Próximo paso: revisión de condiciones y requisitos del punto físico, formalización de contratos y protocolos con asesoría local, antes de implementar recepción real.

## Beta 0.15.0 — Centro de control y preparación de apertura
- Administración se reorganiza en cinco áreas: Gestión general, Marketplace, Confianza, Comercial, Punto y Solidario. El centro de control presenta métricas acumuladas de operaciones del marketplace, actividad creada durante los últimos 30 días, tareas administrativas pendientes y solicitudes entre usuarios. Los importes de pedidos completados son valores acordados, no ingresos propios ni dinero verificado; los QR declarados siguen sujetos a confirmación por parte del vendedor.
- Se distingue expresamente la actividad del marketplace (registros de la beta), las propuestas de preapertura y las simulaciones de inventario, liquidaciones y donaciones. Los accesos llevan a los módulos correspondientes; no se alteran las operaciones de usuarios.
- Preparación contiene 15 tareas internas (7 digitales y 8 del futuro punto físico) con responsable por área, fecha prevista, estados pendiente/en preparación/documentado e historial de revisiones. La administración registra motivo o referencia de respaldo, sin datos privados; un cambio concurrente requiere releer la versión. Las revisiones son append-only y el estado documentado exige confirmación explícita de revisión interna.
- No existe un interruptor de apertura ni verificación legal automática, incluso si todas las tareas están documentadas. Los permisos, contratos, procedimientos, apertura física y tratamiento de dinero requieren validación independiente; la lista no es una autorización ni asesoría jurídica. No se modifican requisitos de invitación, QR directos, tarifas, pagos, inventario ni donaciones.
- Aplicar migrations/014.sql antes de desplegar a la base rindeya existente. Conceder SELECT e INSERT (sin UPDATE/DELETE) en ry_launch_events al rol rindeya_app. Es una migración aditiva, no modifica registros existentes ni crea recursos de cómputo.

## Beta 0.16.0 — Primeros participantes y piloto digital
- Administración → Gestión general → Prueba piloto. Genera invitaciones individuales de registro de siete días y un solo uso, con modalidad sugerida y etiqueta interna no personal. Se muestra la clave aleatoria una sola vez, se almacena únicamente su SHA-256, se consume en la misma transacción que el alta y se puede revocar antes de uso. Máximo 50 invitaciones vigentes. El enlace pasa el código por fragmento del navegador, se retira de la URL al abrirlo; no se envían mensajes automáticos. El código general de beta y el acceso administrativo siguen separados e inalterados.
- Las cuentas existentes o nuevas se unen voluntariamente desde Mi cuenta → Prueba piloto, eligen modalidad y consienten compartir su resumen de actividad con administración. Pueden retirarse sin afectar su cuenta o pedidos. Las invitaciones no inscriben automáticamente en el piloto. Se muestra progreso de publicación, vitrina, operaciones y revisión; no certifica identidad, garantiza ingresos ni acredita pagos.
- Administración consulta invitaciones emitidas/vigentes/usadas/vencidas/revocadas y participantes activos, orientados o pendientes. El seguimiento de orientación conserva la última nota interna no personal y revisión para evitar pisar cambios concurrentes. Retirarse oculta al participante de la lista y elimina la nota de orientación. Los conteos de publicaciones y operaciones son acumulados de las cuentas inscritas, no ventas atribuibles al piloto. No se exponen claves, correos, pagos ni conversaciones.
- Aplicar migrations/015.sql en la base existente; conceder SELECT, INSERT, UPDATE (sin DELETE) sobre ry_pilot_invites y ry_pilot_participants al rol rindeya_app. No cambia datos previos, precios, QR, apertura física ni cobros. El programa es gratuito. Las pruebas de interfaz y API son locales con datos ficticios, sin invitar a personas reales.

## Beta 0.17.0 — Marketplace sencillo, publicación guiada y metas de ingresos
- Inicio más compacto con búsqueda y categorías visibles, anuncios disponibles antes de programas de preapertura; accesos secundarios al piloto, Punto y Solidario. Conserva identidad visual, modo oscuro, temas y navegación. Cuenta organiza actividad, negocio y planes, y seguridad en grupos.
- Publicación guiada en tres pasos: elige alquiler, comida del día u oferta; completa los campos pertinentes; revisa los datos antes de crear o editar. Conserva el borrador en el formulario al volver de la revisión. Garantía, programación, precio anterior y ubicación aproximada quedan en secciones opcionales; el límite de retiro y declaración de aptitud de alimentos siguen siendo obligatorios. No se envía una publicación al servidor hasta confirmar. Los borradores no se guardan al abandonar la página.
- Pedidos separa compras/alquileres de solicitudes recibidas; consulta datos actualizados al entrar para priorizar solicitudes del vendedor. Estados y siguiente paso para cada parte, acciones principales visibles, historial y acciones secundarias desplegables; las notificaciones abren el pedido incluso si está en historial. Compra, aceptación, QR directo y entrega/devolución conservan las reglas existentes, sin cambio de permisos ni cobros.
- Mis ingresos prioriza solicitudes, vitrina y publicaciones. Negocio Plus (prueba gratuita), piloto y futuros programas están separados. Administración → Comercial → Modelo comercial incluye un simulador mensual privado usando cantidades introducidas y tarifas de referencia guardadas; no genera ventas, facturas, comisiones, deudas ni cambios de configuración. La cifra estimada es bruta, no utilidad.
- Sin migración de datos ni cambios de infraestructura. Se mantienen condiciones, pagos directos, invitaciones y permisos existentes. Las pruebas de extremo a extremo se realizaron localmente con cuentas y productos ficticios.

## Beta 0.17.1 — Mascota e identidad de RindeYa
- Personaje de marca inspirado en el retrato del fundador, con cinco poses aprobada/base y derivadas: bienvenida, publicación guiada, confirmaciones de éxito, advertencia de pago directo y Solidario. Imágenes decorativas locales en WebP transparente, sin animación ni interacción.
- Las confirmaciones aparecen después de las respuestas exitosas existentes de la API. La advertencia conserva el texto íntegro: el QR no está protegido o verificado por RindeYa. Solidario permanece en preapertura.
- Sin servicios, migraciones ni cambios al flujo de pedidos, pagos o permisos.

## Beta 0.17.2 — Registro y control de sesiones

- El formulario de registro confirma la contraseña, permite mostrarla u ocultarla y aclara que el correo registrado aún no está verificado. La confirmación no se guarda.
- La publicación exige una sesión y términos vigentes en el servidor; en la revisión se muestra el responsable de la oferta. Se conserva el flujo de publicación tras ingresar con una invitación individual.
- En Mi cuenta → Seguridad y configuración → Seguridad y recuperación → Cerrar otras sesiones se puede consultar cuántas sesiones adicionales hay y revocarlas con la contraseña actual, sin cerrar esta sesión. No se exponen tokens ni datos de otros usuarios.
- No se modifican los requisitos de la beta ni la base de datos. La verificación por correo/SMS queda pendiente de integrar un proveedor real; la revisión manual del perfil no equivale a verificar identidad.

## Beta 0.17.3 — Confirmación de correo preparada (deshabilitada por defecto)

La confirmación de acceso al buzón no es una verificación de identidad. No se crean cuentas verificadas por defecto, no se exponen los correos públicamente ni los códigos en las respuestas. Solo una sesión autenticada puede solicitar un código para su propio correo. Los códigos numéricos de ocho dígitos caducan en diez minutos, tienen cinco intentos, se guardan como HMAC y quedan consumidos al confirmar. Reenvíos: mínimo un minuto, máximo cinco por ventana de 24 horas.

### Activación gradual (operador)

1. Probar la migración aditiva `migrations/016.sql` en una rama de prueba de la base **RindeYa**, luego aplicarla con el dueño de la base y conceder al rol de la aplicación solo SELECT, INSERT y UPDATE sobre `ry_email_verification`. No modificar la base Barbería ni otras bases.
2. Configurar un dominio remitente confirmado en Resend. Crear una clave con alcance de envío y guardar los secretos exclusivamente en Render (no en GitHub ni en el cliente).
3. En el servicio rindeya-beta configurar `RESEND_API_KEY`, `EMAIL_FROM` (remitente permitido por Resend), `EMAIL_VERIFICATION_SECRET` (secreto aleatorio de al menos 32 caracteres) y `EMAIL_VERIFICATION_ENABLED=true`. Dejar `EMAIL_VERIFICATION_REQUIRED=false`.
4. Con dos cuentas de prueba distintas, comprobar recepción real, reenvío, caducidad, confirmación y consultas de perfil. El proveedor de envío nunca se consulta en pruebas automatizadas.
5. Solo cuando se haya comprobado la entrega real, activar `EMAIL_VERIFICATION_REQUIRED=true`. Exige correo confirmado para crear, editar y reactivar publicaciones. Las publicaciones existentes siguen visibles y pueden desactivarse; navegar, iniciar sesión y gestionar pedidos no requiere verificación. La beta sigue por invitación.
6. Si el proveedor no responde, volver a dejar `EMAIL_VERIFICATION_REQUIRED=false` manteniendo los datos de confirmación. No borrar ni rotar el secreto durante desafíos activos salvo necesidad de seguridad.

Sin estas variables, el servicio arranca sin consultar la nueva tabla Postgres, explica que el envío todavía no está habilitado y mantiene el flujo de la beta. El esquema local de SQLite incluye la migración para las pruebas.

## Beta 0.17.4 — Adaptación a móviles, tabletas y escritorio

- Diseño adaptable desde 320 px: navegación, categorías, tarjetas, formularios y ventanas de cuenta/publicación se reorganizan según ancho y orientación. Controles táctiles más grandes, campos de texto de 16 px en móvil y márgenes para áreas seguras del dispositivo.
- Ventanas desplazables con bloqueo de fondo y ajuste al área visible cuando el teclado virtual reduce la altura; indicaciones de instalación web para Android y iPhone/iPad. Documentos y vista sin conexión también adaptados.
- Se conservan la marca, los flujos, los requisitos de cuenta y los permisos existentes. No se requiere migración ni cambio en los datos.
- Validación local: 68 pruebas automatizadas y 80 vistas comprobadas en Chromium con ocho tamaños (320, 360, 390, 430, 667 horizontal, 768, 1024 y 1440 px). Pendiente comprobar Safari/iOS y dispositivos físicos.

## Beta 0.17.5 — Chat en directo, hitos del pedido y solicitudes de acceso

- La conversación usa un canal SSE autenticado para avisar de cambios inmediatamente, sin publicar texto, identificadores de pedidos ni datos personales en el canal. El contenido se vuelve a pedir mediante rutas autenticadas, solo por compradores y vendedores del pedido. Se reconecta automáticamente, se suspende en pestañas ocultas y sincroniza el chat cada cuatro segundos como respaldo, sin borrar el borrador. Los últimos 100 mensajes se devuelven completos solo cuando cambia el último mensaje. Una lectura registra el cursor de la cuenta y solo se marca cuando la última burbuja está visible; «Leído» significa que la otra cuenta avanzó su cursor, no que una persona comprendió el contenido. Las notificaciones de otros pedidos no se marcan leídas al leer un chat. Los avisos push siguen dependiendo de los permisos del navegador.
- Pedidos muestra hitos de solicitud, aceptación, entrega y devolución (alquileres); el QR muestra etapas del registro manual de transferencia y abono. No modifica importes, estados autorizados, códigos de entrega, reglas de disputa, cobros ni confirmaciones bancarias. RindeYa no verifica transferencias.
- Registro → Solicitar invitación: el interesado facilita nombre, correo, ciudad, modalidad y motivo opcional, con consentimiento para la evaluación. Guarda su enlace privado de seguimiento; el código aleatorio se almacena solo como hash, se transmite en el cuerpo de la petición (el enlace usa fragmento y se retira de la URL al abrirlo). Administración → Gestión general → Solicitudes de acceso: revisar, aprobar, no aprobar o revocar antes de utilizar. La aprobación activa el código por siete días y solo para el correo solicitado; la regla se valida dentro de la misma transacción de alta. Solicitudes sin aprobar vencen después de 30 días. La invitación general y las invitaciones manuales siguen funcionando. No envía mensajes automáticos por correo ni verifica identidad o propiedad del correo; el interesado consulta el estado de su enlace. Se limitan las peticiones y solo administración ve los datos del solicitante.
- Migración aditiva `migrations/017.sql` exclusivamente en la base rindeya, con permisos SELECT, INSERT y UPDATE para rindeya_app. Probada primero en rama temporal y aplicada con autorización del propietario; ninguna fila anterior fue modificada. Si la nueva tabla no está disponible la función de solicitudes queda deshabilitada. Pruebas de interfaz y API con datos ficticios locales; no se enviaron solicitudes, mensajes, pagos ni invitaciones reales desde las pruebas.

## Beta 0.17.6 — Confirmaciones dentro de RindeYa

- Las once acciones que utilizaban el cuadro nativo del navegador pasan a un diálogo visual propio, con título, explicación de la consecuencia, botón de volver y botón específico de confirmar. También se pide confirmación al aceptar un pedido o solicitar su devolución.
- El diálogo usa los colores claro/oscuro de RindeYa y se adapta a móvil y escritorio. Las acciones de cancelación/revocación se distinguen visualmente. El teclado puede cerrar con Escape, el foco inicial queda en la opción segura y se restaura al volver.
- Se mantiene abierto el formulario o diálogo anterior cuando corresponda; regresar no envía cambios ni descarta el borrador. Los avisos de éxito siguen apareciendo dentro de RindeYa. Se conservan las validaciones, permisos, condiciones de pago y reglas de los pedidos; no hay migración de datos.
- El aviso propio del navegador para instalar la aplicación sigue siendo el permitido por el sistema operativo.

## Beta 0.17.7 — Mascota protagonista de la portada

- La foto de bienvenida se reemplaza por una ilustración original de la mascota aprobada de RindeYa: personaje con la ropa y los colores de marca, gesto de bienvenida, caja, pan y herramientas.
- Ilustración transparente optimizada en WebP, con fondo adaptable al modo claro y oscuro. En pantallas amplias se mantiene al lado del mensaje; en teléfonos estrechos se muestra completa debajo del texto para no recortar la cara ni los objetos. Se conservan el mensaje y las acciones de inicio.
- Cambio exclusivamente visual, sin modificación a usuarios, publicaciones, pedidos ni base de datos.

### Distribución Android (beta 1.0.0)
La descarga pública oficial se ofrece en `/descargar`; `/descargar/RindeYa.apk` entrega
la APK firmada, `/descargar/qr.png` el QR, y `/.well-known/assetlinks.json`
la asociación del dominio oficial con el certificado de firma. El código de la aplicación
Android está en `mobile-android/`. Las cuentas e invitaciones siguen gestionadas por RindeYa.

## Beta 0.18.0 — Consultas privadas antes de comprar o alquilar

- Contacto directo entre visitante identificado y vendedor desde la publicación, con frases editables, bandeja de consultas y notificaciones. No crea pedidos, reservas ni cambios de stock; el usuario puede solicitar una compra o alquiler aparte.
- Los mensajes solo se muestran a los participantes. Cada participante puede bloquear las consultas de otro usuario y reportar un mensaje recibido. Administración ve el mensaje reportado, no el historial de conversación; las resoluciones quedan auditadas.
- Migración aditiva `migrations/018.sql` exclusivamente en `rindeya`. En PostgreSQL ejecutar como propietario y ajustar los permisos de las cuatro tablas nuevas antes de desplegar (SQLite usa la migración sin estos permisos):

```sql
REVOKE ALL PRIVILEGES ON ry_inquiry_threads, ry_inquiry_messages, ry_inquiry_blocks, ry_inquiry_reports FROM rindeya_app;
GRANT SELECT, INSERT ON ry_inquiry_threads, ry_inquiry_messages, ry_inquiry_blocks, ry_inquiry_reports TO rindeya_app;
GRANT UPDATE(updated_at) ON ry_inquiry_threads TO rindeya_app;
GRANT UPDATE(read_at,notice_read_at) ON ry_inquiry_messages TO rindeya_app;
GRANT UPDATE(active,updated_at) ON ry_inquiry_blocks TO rindeya_app;
GRANT UPDATE(status,resolved_at,resolved_by) ON ry_inquiry_reports TO rindeya_app;
```

- Mantener el APK y QR existentes; la aplicación Android carga la propia web de RindeYa. Las consultas no modifican la mensajería de pedidos en curso.

## Beta 0.18.1 — Acceso a descarga y QR

- En Mi cuenta, el enlace destacado «Descargar aplicación · Código QR» abre la página pública oficial de descarga. También se puede acceder sin cuenta desde el pie de página.
- Se conserva la instalación web, la APK firmada existente, el mismo QR y las invitaciones de la beta. Sin migración de datos.

## Beta 0.18.2 — Auditoría de recorridos y actividad conectada

- El visitante puede consultar su solicitud de invitación; mientras el estado pendiente esté visible se actualiza cada 20 segundos. El código de acceso sigue siendo privado, de un solo uso y vinculado al correo. No se envían correos automáticamente.
- Las consultas muestran hasta 20 pedidos recientes correspondientes a la misma publicación, comprador y vendedor; el pedido enlaza a su consulta previa si existe. Los historiales y permisos de las dos conversaciones se mantienen separados.
- Notificaciones: primero se muestran los avisos no leídos. El contador incluye los avisos aún pendientes, aunque no quepan en el historial mostrado. Al abrir un aviso se marca solo ese aviso, no el mensaje; el contador de consultas se basa en los mensajes realmente leídos.
- El centro de control agrupa los conteos de invitaciones, reportes de consultas y publicaciones, reclamos, revisiones, destacados, membresías, propuestas y fichas pendientes. La cuenta administradora muestra los pendientes mediante la actividad privada existente y sondeo mientras está conectada.
- Pruebas adicionales: gestor real de invitaciones en una base SQLite aislada, recorrido completo de alquiler con QR simulado y devolución, privacidad entre usuarios, actualización en directo, reportes y moderación, prioridad de avisos y ejecución de los renderizadores del cliente con un DOM de ensayo y API real local. Las pruebas de interfaz de ensayo no sustituyen la validación visual en navegadores y teléfonos físicos.
- Los nuevos SELECT se validaron con EXPLAIN en PostgreSQL como rindeya_app, sin escribir en la base de producción. Sin migraciones, nuevos servicios, cambios en la firma APK, pagos reales o alteración de datos de usuarios.
