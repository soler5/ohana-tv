# Ohana TV

Muestra en las TVs del gimnasio la imagen de la clase que está en curso o, si no hay ninguna, la de la próxima clase.
Las imágenes y el horario se gestionan desde el móvil.

- **TVs** (LG y TD Systems): abren `https://soler5.github.io/ohana-tv/` en el navegador. Ambas muestran lo mismo porque leen el mismo horario.
- **Admin** (móvil): `https://soler5.github.io/ohana-tv/admin.html`. Solo pueden entrar tu cuenta de Gmail y las que autorices desde el propio panel.
- **Backend**: Google Apps Script. El horario se guarda en una hoja de cálculo y las imágenes en Drive. La hora la marca Google (Madrid), no el reloj de la TV.

```
apps-script/Code.gs          backend (se pega en script.google.com)
apps-script/appsscript.json  manifiesto (zona horaria y permisos)
docs/index.html              pantalla de las TVs
docs/admin.html              panel de administración
docs/config.js               URL del backend y Client ID (rellenar)
```

## Instalación (una sola vez)

### 1. Backend en Apps Script
1. Entra en <https://script.google.com> con tu Gmail y crea un **proyecto nuevo** ("Ohana TV").
2. Pega el contenido de `apps-script/Code.gs` en `Código.gs`.
3. En ⚙️ *Configuración del proyecto*, marca **"Mostrar el archivo de manifiesto appsscript.json"**. Abre ese archivo y sustitúyelo por `apps-script/appsscript.json`.
4. Selecciona la función `setup` y pulsa **Ejecutar**. Acepta los permisos. Se crean la hoja "Ohana TV - Horario" y la carpeta "Ohana TV - Imagenes" en tu Drive.

### 2. Client ID para el inicio de sesión
1. En <https://console.cloud.google.com> crea un proyecto (p. ej. "Ohana TV").
2. *APIs y servicios → Pantalla de consentimiento de OAuth*: tipo **Externo**, rellena el nombre y tu email. Puedes dejarla en modo "Prueba" añadiendo como usuarios de prueba las cuentas que vayan a administrar, o publicarla.
3. *Credenciales → Crear credenciales → ID de cliente de OAuth* → **Aplicación web**.
   En **Orígenes de JavaScript autorizados** añade `https://soler5.github.io`.
4. Copia el ID de cliente (`….apps.googleusercontent.com`).
5. En Apps Script, en la función `setClientId`, sustituye `PEGA_AQUI_TU_CLIENT_ID…` por ese ID y ejecútala.

### 3. Publicar el backend
1. En Apps Script: **Implementar → Nueva implementación → Aplicación web**.
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario** (las TVs no inician sesión; el panel comprueba tu cuenta por su cuenta).
2. Copia la URL que termina en `/exec`.

> Si cambias `Code.gs` más adelante: *Implementar → Gestionar implementaciones → ✏️ → Versión: nueva*. Así la URL no cambia.

### 4. Configurar y publicar la web
1. Edita `docs/config.js` y pon `API_URL` (la URL `/exec`) y `CLIENT_ID`. Haz commit y push.
2. En GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**, rama `main`, carpeta `/docs`.
   En un par de minutos la web está en `https://soler5.github.io/ohana-tv/`.
   (GitHub Pages gratis necesita que el repositorio sea **público**. `config.js` no contiene secretos: la URL y el Client ID son públicos por diseño.)

### 5. Las TVs
1. Abre el navegador de cada TV y entra en `https://soler5.github.io/ohana-tv/`. Guárdala en favoritos o como página de inicio.
2. Pulsa **OK** en el mando para pantalla completa.
3. Desactiva el salvapantallas y el apagado automático:
   - **LG (webOS)**: Ajustes → General → Ahorro de energía → *Apagado automático* desactivado. En *Ajustes → General → Sistema → Configuración adicional* desactiva el *Salvapantallas*, si aparece.
   - **TD Systems** (Android TV/Google TV o VIDAA según modelo): Ajustes → Sistema/Energía → *Temporizador de apagado* y *Salvapantallas / Protector de pantalla* en "Nunca".

## Uso diario
En el móvil abre `…/admin.html`, entra con Google y:
- **Nueva clase**: nombre, días, hora de inicio y fin, y foto (se reduce automáticamente).
- **Editar / ✕** en la lista para cambiar o borrar.
- **Cuentas con acceso**: solo el propietario (la cuenta que ejecutó `setup`) puede añadir o quitar cuentas.

Las TVs consultan el horario cada 30 segundos, así que los cambios tardan como mucho medio minuto en verse.
Si no hay clase en curso, muestran la imagen de la siguiente con el texto "Próxima clase: … a las …".
Si dos clases se solapan, se muestra la que empezó más tarde.

## Problemas frecuentes
- **La TV dice "Falta configurar API_URL"**: falta rellenar `docs/config.js` o GitHub Pages aún no se ha actualizado.
- **"La cuenta … no tiene acceso"**: añádela desde *Cuentas con acceso* con la cuenta propietaria.
- **"Client ID no coincide"**: el `CLIENT_ID` de `config.js` y el de `setClientId` deben ser el mismo.
- **El botón de Google no aparece o da error de origen**: revisa que `https://soler5.github.io` esté en los orígenes autorizados del ID de cliente.
- **La imagen no se ve en la TV**: los archivos de la carpeta de Drive deben estar compartidos como "Cualquier persona con el enlace" (el backend lo hace solo al subirlos).
