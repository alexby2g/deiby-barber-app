# RindeYa para Android — beta 1.0.0
Identificador **bo.rindeya.app**, Android 8 (API 26) o superior, target Android 15 (API 35).
La actividad abre exclusivamente la URL oficial HTTPS de RindeYa con un navegador compatible
con Custom Tabs y Trusted Web Activity. Emplea las interfaces Binder de AndroidX Browser 1.8.0
(Apache 2.0). La verificación de propiedad usa /.well-known/assetlinks.json. Si no hay
un proveedor compatible o se pierde la verificación, se abre el sitio en un navegador.
No incorpora cuentas, claves, bases de datos ni permisos sensibles. Los permisos y las
funciones web dependen del navegador. No incluye código nativo de notificaciones.
Compilación del proyecto: Android SDK 35, Gradle 8.9, JDK 17, `gradle assembleRelease`.
Firmar siempre la versión de lanzamiento con el certificado original privado (alias rindeya-release)
y aumentar versionCode cuando cambie la actividad Android. Verificar con apksigner y
actualizar el artefacto `public/downloads/RindeYa-Beta.apk`. No almacenar la clave en Git.
La aplicación web mantiene su propia versión y se actualiza independientemente de la APK.
