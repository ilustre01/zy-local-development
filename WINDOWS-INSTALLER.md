# Instalador de Windows — ZY LOCAL

## Qué instala

La compilación produce el archivo release/ZY-LOCAL-Setup-1.0.0-x64.exe. Es un instalador NSIS para Windows 10/11 de 64 bits. Permite elegir la carpeta de instalación, crea accesos directos en Inicio y en el escritorio y conserva los datos de la aplicación al desinstalar.

## Base de datos integrada

ZY LOCAL utiliza SQLite integrada. La base de datos se crea automáticamente en el primer inicio de la aplicación y se mantiene dentro del perfil privado de Windows:

%APPDATA%\ZY LOCAL\data\zy-local.sqlite

No es necesario instalar ni configurar un servidor de base de datos. La aplicación no necesita PHP, MySQL, MariaDB, XAMPP, variables de conexión externas ni contraseñas de un servidor externo.

La primera cuenta registrada en el equipo se convierte en SUPER_ADMIN. Las siguientes cuentas se crean con el rol normal USER. Cada recurso de las bibliotecas personales se vincula a su propietario; las consultas y descargas verifican la sesión y la propiedad.

## Secciones funcionales

- ZY HOME: resumen de elementos guardados, favoritos, espacio ocupado y estado de SQLite.
- ZY GAMES: directorio personal para juegos, servidores y sus enlaces.
- ZY CINEMA: biblioteca de vídeos cargados y reproducción en navegador para formatos compatibles.
- ZY MUSIC: colección de audio cargado y reproducción en navegador para formatos compatibles.
- ZY FILES: almacenamiento privado de archivos por cuenta.
- ZY APPS: catálogo personal de accesos a aplicaciones.
- ZY WEB: colección de enlaces HTTP/HTTPS.
- ZY LIBRARY: documentos adjuntos o referencias web.
- ZY NETWORK: inventario manual de dispositivos y direcciones de panel.
- ZY CONTROL: acceso a ZY MASTER CONTROL para cuentas con permisos administrativos.
- ZY BACKUP: acceso directo al apartado de copias manuales SQLite de ZY MASTER CONTROL.

En los módulos personales se pueden crear elementos, editarlos, categorizarlos, buscarlos, marcarlos como favoritos y eliminarlos. Cada cuenta consulta únicamente sus propios elementos. Las bibliotecas de audio, vídeo, archivos y documentos guardan sus adjuntos en el directorio privado de datos de ZY LOCAL.

## Límites y funciones pendientes

- Los adjuntos tienen un límite de 256 MB por archivo. No se permite cargar instaladores, ejecutables ni scripts.
- La reproducción multimedia usa los controles nativos del navegador; la compatibilidad depende del códec disponible. Esto todavía no es un servidor de transcodificación.
- ZY NETWORK registra equipos de forma manual. No incluye todavía un escáner automático ni garantiza que un dispositivo esté conectado.
- ZY GAMES, ZY APPS y ZY WEB guardan direcciones; todavía no instalan software ni administran procesos externos.
- El agente de Windows admite únicamente el reinicio firmado del servidor integrado. No controla todavía servicios externos.
- Los respaldos SQLite son manuales y verificables. La programación automática y la restauración asistida siguen pendientes.
- Conviene conservar una copia adicional de los respaldos en otro disco.

## Funcionamiento y privacidad

- El servidor Next.js se inicia dentro del paquete Electron y escucha solo en 127.0.0.1.
- No se expone un puerto de base de datos a la red.
- El servidor local se cierra al salir de la aplicación.
- Los datos se conservan al desinstalar. Para eliminar también las cuentas se debe borrar la carpeta de datos de ZY LOCAL.
- El agente de Windows no abre un puerto de control. Recibe órdenes locales firmadas y valida la acción permitida antes de ejecutarla.

## Compilar manualmente

Requisitos:

- Windows 10/11 x64.
- Node.js 24.23.0 o compatible.
- Corepack y pnpm 12.23.0.
- Internet durante la primera instalación de dependencias y herramientas de empaquetado.

Desde la raíz del repositorio:

    corepack enable
    corepack prepare pnpm@12.23.0 --activate
    pnpm install
    pnpm run typecheck
    pnpm run dist:win

El comando crea el instalador en release/.

## Obtener el instalador desde GitHub

1. Abre la pestaña Actions del repositorio.
2. Selecciona la ejecución correcta de Windows Installer.
3. Descarga el artefacto zy-local-windows-installer-x64.
4. Extrae el ZIP y ejecuta ZY-LOCAL-Setup-1.0.0-x64.exe.

Los artefactos de Actions se conservan durante 14 días. La compilación CI no publica automáticamente un Release.

## Firma digital

El instalador CI no está firmado con certificado de editor. Windows puede mostrar una advertencia de SmartScreen. Para distribución pública se recomienda configurar un certificado de firma de código y proteger su clave mediante GitHub Actions Secrets.
