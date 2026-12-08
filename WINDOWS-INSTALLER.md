# Instalador de Windows — ZY LOCAL

## Qué genera

La compilación produce un instalador NSIS x64:

\`release/ZY-LOCAL-Setup-1.0.0-x64.exe\`

El instalador es por usuario, permite seleccionar el directorio, crea accesos directos en Inicio y en el escritorio, y no elimina los datos de usuario al desinstalar.

## Requisitos para compilar

- Windows 10/11 de 64 bits.
- Node.js 24.
- Corepack y pnpm 12.3.4.
- Conexión a Internet durante la primera instalación de dependencias y herramientas de compilación.

Desde la carpeta del proyecto:

\`\`\`powershell
corepack enable
corepack prepare pnpm@12.3.4 --activate
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run dist:win
\`\`\`

El comando \`dist:win\` construye Next.js, verifica que el servidor standalone pueda arrancar y genera el instalador NSIS.

## Obtener el instalador desde GitHub

1. Abre la pestaña **Actions** del repositorio.
2. Entra en la ejecución correcta de **Windows Installer**.
3. Descarga el artefacto \`zy-local-windows-installer-x64\`.
4. Descomprime el ZIP y ejecuta \`ZY-LOCAL-Setup-1.0.0-x64.exe\`.

Las ejecuciones de CI guardan el instalador como artefacto durante 14 días. La compilación no publica automáticamente una versión en Releases.

## Funcionamiento y privacidad

La aplicación de escritorio inicia el servidor Next.js local en una dirección de loopback (\`127.0.0.1\`) y utiliza un puerto libre elegido al iniciar. No escucha en todas las interfaces de red. El proceso del servidor se cierra al salir de la aplicación. La telemetría de Vercel fue retirada del layout.

El servidor web integrado no requiere instalar Node.js en el equipo donde se ejecuta el instalador.

## Límites funcionales de esta versión

Este instalador empaqueta la interfaz y el servidor Next.js que existen actualmente en el repositorio. **No convierte por sí solo el prototipo en una plataforma terminada.**

En el código revisado, los módulos del panel todavía muestran estados de ejemplo y avisos de funciones pendientes. El repositorio tampoco contiene todavía un servicio/agente de Windows, un flujo real de registro e inicio de sesión, creación segura del administrador principal ni un panel administrativo funcional.

El backend PHP actual expone únicamente comprobación de salud de base de datos y listado de módulos. PHP y MariaDB/XAMPP no se incluyen ni se instalan con este instalador y deben configurarse por separado antes de utilizar esas rutas.

No se debe introducir una contraseña de base de datos dentro del instalador ni almacenar secretos en el repositorio.

## Firma digital

El instalador generado por CI no está firmado con un certificado de editor. Windows puede mostrar una advertencia de SmartScreen. Para publicar a usuarios finales se debe configurar posteriormente un certificado de firma de código y proteger su clave en GitHub Actions Secrets.
