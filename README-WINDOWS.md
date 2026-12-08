# ZY LOCAL — Windows

## Qué genera este instalador

El instalador NSIS empaqueta la aplicación Next.js actual dentro de Electron. El usuario final no necesita instalar Node.js, pnpm ni ejecutar comandos para abrir el panel.

- Compatible con Windows 10/11 de 64 bits.
- Instala ZY LOCAL en el perfil del usuario y crea accesos directos en Inicio y en el escritorio.
- Inicia el servidor Next.js en un puerto local disponible y lo enlaza únicamente a `127.0.0.1`.
- Desactiva la telemetría de Next.js.
- Cierra el proceso local cuando se cierra la aplicación.
- Guarda el registro de inicio en `%APPDATA%\ZY LOCAL\logs\desktop.log`.
- Conserva los datos de usuario al desinstalar.

## Descargar el instalador

1. Abre la pestaña **Actions** del repositorio.
2. Selecciona una ejecución correcta de **Windows Installer**.
3. Descarga el artefacto `ZY-LOCAL-Windows-x64-...`.
4. Dentro encontrarás el instalador `ZY-LOCAL-Setup-0.1.0-x64.exe` y el archivo `SHA256SUMS.txt`.

El proyecto no tiene un certificado de firma de código configurado. Windows puede mostrar una advertencia de editor desconocido; la firma digital requerirá un certificado válido del desarrollador.

## Crear el instalador manualmente

Requisitos para compilar desde el código:

- Windows 10/11 de 64 bits.
- Node.js 22.
- pnpm 12.3.4.

Desde la carpeta raíz del repositorio:

```powershell
pnpm install
pnpm run desktop:build
```

El instalador aparecerá en la carpeta `release/`.

## Alcance actual y componentes pendientes

Esta entrega empaqueta la interfaz Next.js que existe hoy. No convierte automáticamente los módulos visuales en servicios funcionales.

El repositorio actual contiene:

- El panel visual de ZY LOCAL y navegación por módulos.
- Un backend PHP pequeño con los endpoints GET `/api/health` y GET `/api/modules`.
- Un esquema SQL inicial para MariaDB/MySQL.

Todavía no contiene un flujo completo de registro/inicio de sesión, creación del primer administrador, gestión real de permisos, configuración automática de la base de datos ni los servicios de multimedia, archivos, juegos y copias de seguridad. Esas funciones no se anuncian como terminadas y no se incluyen como servicios activos en este instalador.

El instalador tampoco incluye PHP, XAMPP ni MariaDB/MySQL. El backend PHP debe desplegarse por separado hasta que se implemente y pruebe un instalador de servidor completo.

## Ejecutar el backend PHP por separado (opcional)

Para probar el backend existente en una instalación local de XAMPP:

1. Inicia MariaDB desde XAMPP.
2. Importa `backend/database/schema.sql` en phpMyAdmin o en MariaDB.
3. Abre PowerShell en la raíz del proyecto y ejecuta:

```powershell
$env:ZY_DB_HOST = "127.0.0.1"
$env:ZY_DB_PORT = "3306"
$env:ZY_DB_NAME = "zy_local"
$env:ZY_DB_USER = "root"
# Si la cuenta root tiene contraseña, configúrala en ZY_DB_PASSWORD.
& "C:\xampp\php\php.exe" -S 127.0.0.1:8787 -t backend/public backend/public/index.php
```

4. Comprueba `http://127.0.0.1:8787/api/health`.

El servidor PHP de desarrollo debe permanecer enlazado a `127.0.0.1`; no lo expongas directamente a otras redes. Si MariaDB usa contraseña, define `$env:ZY_DB_PASSWORD` antes de iniciar PHP.

## Diagnóstico

Si la aplicación no abre, revisa:

`%APPDATA%\ZY LOCAL\logs\desktop.log`

La aplicación de escritorio necesita que Windows permita ejecutar el instalador y que ningún software local esté bloqueando el proceso de la aplicación.
