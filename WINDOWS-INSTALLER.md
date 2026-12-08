# Instalador de Windows — ZY LOCAL

## Qué instala

La compilación produce:

`release/ZY-LOCAL-Setup-1.0.0-x64.exe`

Es un instalador NSIS para Windows 10/11 de 64 bits. Permite elegir la carpeta de instalación, crea accesos directos en Inicio y en el escritorio y conserva los datos de la aplicación al desinstalar.

## Base de datos integrada

ZY LOCAL utiliza **SQLite integrada**. La base de datos se crea automáticamente en el primer inicio de la aplicación y se mantiene dentro del perfil privado de Windows:

`%APPDATA%\ZY LOCAL\data\zy-local.sqlite`

No es necesario instalar ni configurar un servidor de base de datos. La aplicación no necesita PHP, MySQL, MariaDB, XAMPP, usuarios DB_ ni contraseñas de base de datos.

El archivo de autenticación se guarda por separado en la carpeta privada de datos de ZY LOCAL. Se genera automáticamente y se utiliza para mantener seguras las sesiones y credenciales de la aplicación. No se debe borrar ese archivo ni la carpeta `data` mientras se quiera conservar el acceso a las cuentas existentes.

La primera cuenta registrada en el equipo se convierte en `SUPER_ADMIN`. Las siguientes cuentas se crean con el rol normal `USER`. La creación de cuentas y la asignación inicial de roles se ejecutan en el servidor local.

## Funcionamiento y privacidad

- El servidor Next.js se inicia dentro del paquete Electron.
- El servidor escucha solo en `127.0.0.1` y utiliza un puerto local libre.
- Las peticiones administrativas se autorizan en el servidor.
- SQLite guarda usuarios, sesiones, roles, permisos, módulos, ajustes y auditoría en el equipo.
- No se expone un puerto de base de datos a la red.
- El servidor local se cierra al salir de la aplicación.
- Los datos se conservan al desinstalar; para eliminar también las cuentas se debe borrar la carpeta de datos de ZY LOCAL.

El instalador no se conecta a XAMPP ni a un servidor MySQL/MariaDB. Las funciones de red o multimedia que se muestren como pendientes todavía necesitan sus servicios propios y no se consideran operativas por el simple hecho de instalar el panel.

## Compilar manualmente

Requisitos de compilación:

- Windows 10/11 x64.
- Node.js 24.23.0 o compatible.
- Corepack y pnpm 12.23.0.
- Internet durante la primera instalación de dependencias y herramientas de empaquetado.

Desde la raíz del repositorio:

```powershell
corepack enable
corepack prepare pnpm@12.23.0 --activate
pnpm install
pnpm run typecheck
pnpm run dist:win
```

El comando crea el instalador en `release/`.

## Obtener el instalador desde GitHub

1. Abre la pestaña **Actions** del repositorio.
2. Selecciona la ejecución correcta de **Windows Installer**.
3. Descarga el artefacto `zy-local-windows-installer-x64`.
4. Extrae el ZIP y ejecuta `ZY-LOCAL-Setup-1.0.0-x64.exe`.

Los artefactos de Actions se conservan durante 14 días. La compilación CI no publica automáticamente un Release.

## Alcance funcional

Esta versión incluye el panel, el almacenamiento SQLite local, el inicio de sesión, el control de roles, usuarios, administradores delegados, permisos, catálogo de módulos, inventario de aplicaciones, ajustes y auditoría.

El servicio/agente de Windows, el inicio/detención de servicios reales, la biblioteca multimedia, las transferencias de archivos, las copias de seguridad programadas y la conectividad con otros dispositivos todavía requieren implementación y pruebas específicas. El panel los identifica como pendientes cuando aún no existe el servicio correspondiente; no genera datos ni estados ficticios.

## Firma digital

El instalador CI no está firmado con certificado de editor. Windows puede mostrar una advertencia de SmartScreen. Para distribución pública se recomienda configurar un certificado de firma de código y proteger su clave mediante GitHub Actions Secrets.
