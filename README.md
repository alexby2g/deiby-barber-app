# DEIBY BARBER · Digital Experience 0.2.1
Prototipo independiente de AGR Studio, sin modificar Keyu ni la versión 0.1.

## Uso
Abrir `index.html` en navegador. Para probar PWA, ejecutar `python -m http.server 8080` desde esta carpeta y abrir http://localhost:8080. Para instalación en un teléfono se requiere alojamiento HTTPS y navegador compatible. El archivo HTML autónomo que se entrega aparte incluye imágenes incorporadas y no es instalable como PWA.

## Demostración
Cambiar perfil en la barra lateral (computadora) o selector superior (móvil). DB CLIENT crea una cita, DB PRO la confirma y completa (elegir el profesional correcto), Club DB suma la visita del cliente y DB BUSINESS refleja el ingreso. También se pueden generar pedidos de ropa y marcarlos entregados, reservar un turno gamer, registrar egresos y modificar precios y duración de servicios. Los horarios evitan solapamientos en la misma agenda local. Datos guardados en localStorage del mismo navegador. Reiniciar demo en computadora o borrar almacenamiento para restablecer.

## Límites
HTML/CSS/JavaScript sin dependencias externas: se eligió para validar el concepto sin instalaciones. No es todavía Quasar/Vue/Capacitor ni tiene backend, autenticación, permisos reales, sincronización entre dispositivos, cobros, notificaciones ni publicación. Los precios, nombres, comisiones, horarios y beneficios son ejemplos, no datos reales de Deiby Barber. La caja solo refleja operaciones de la simulación y no descuenta comisiones. No usar con datos de clientes reales. Antes de producción validar requisitos, privacidad, autorización de uso de imágenes, servicios y precios, y conectar API/base de datos. Migración a Quasar + Vue y Capacitor prevista después de aprobación.

## Corrección 0.2.1
Reservas administrativas en tarjetas adaptables, acciones debajo de los datos de cada cita, ajustes de formularios y navegación en pantallas pequeñas. Se conserva la clave localStorage db02 y las reglas de negocio.
