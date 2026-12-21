# Ohana TV

Muestra en las TVs del gimnasio la imagen de la clase que está en curso o, si no hay ninguna, la de la próxima clase.
Las imágenes y el horario se gestionan desde el móvil.

- **TVs** (LG y TD Systems): abren `https://tv.ohanabearbox.es` en el navegador. Ambas muestran lo mismo porque leen el mismo horario.
- **Admin** (móvil): `https://admin.ohanabearbox.es` (redirige a `https://tv.ohanabearbox.es/admin.html`). Solo pueden entrar tu cuenta de Gmail y las que autorices desde el propio panel.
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
   En **Orígenes de JavaScript autorizados** añade `https://tv.ohanabearbox.es`.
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
   (GitHub Pages gratis necesita que el repositorio sea **público**. `config.js` no contiene secretos: la URL y el Client ID son públicos por diseño.)
3. En la misma página, en **Custom domain**, comprueba que aparece `tv.ohanabearbox.es` (lo toma del archivo `docs/CNAME`) y, cuando GitHub lo permita, marca **Enforce HTTPS**. El certificado puede tardar desde minutos hasta unas horas.
4. Recomendado: en la configuración de tu cuenta de GitHub, **Settings → Pages → Add a domain**, verifica `ohanabearbox.es` (GitHub te da un registro TXT para IONOS). Así nadie más puede usar tus subdominios en GitHub Pages.

### 5. Subdominios en IONOS
1. **IONOS → Dominios y SSL → `ohanabearbox.es` → DNS**: añade un registro **CNAME** con host `tv` y destino `soler5.github.io`.
   Si IONOS ha creado registros A o AAAA para `tv`, bórralos: chocan con el CNAME.
2. Crea el subdominio `admin` y en su destino elige **Redirección (HTTP 301)** a `https://tv.ohanabearbox.es/admin.html`.
3. Comprueba que `https://tv.ohanabearbox.es` carga. Mientras el DNS no esté listo, la web no se ve
   (la antigua dirección `soler5.github.io/ohana-tv` redirige al subdominio).

### 6. Las TVs
1. Abre el navegador de cada TV y entra en `https://tv.ohanabearbox.es`. Guárdala en favoritos o como página de inicio.
2. Pulsa **OK** en el mando para pantalla completa.
3. Desactiva el salvapantallas y el apagado automático:
   - **LG (webOS)**: Ajustes → General → Ahorro de energía → *Apagado automático* desactivado. En *Ajustes → General → Sistema → Configuración adicional* desactiva el *Salvapantallas*, si aparece.
   - **TD Systems** (Android TV/Google TV o VIDAA según modelo): Ajustes → Sistema/Energía → *Temporizador de apagado* y *Salvapantallas / Protector de pantalla* en "Nunca".

## Uso diario
En el móvil abre `https://admin.ohanabearbox.es`, entra con Google y toca un día del calendario:
- **Imagen del día**: la de la clase que se repite ese día. Se ve todo el día salvo cuando hay una clase específica.
- **Clases específicas**: nombre, imagen y una o varias horas de inicio (por ejemplo 10:00 y 18:00). Cada hora dura 1 hora y durante ese rato se ve su imagen.
- **Copiar este día**: copia la imagen del día y sus clases específicas al mismo día de las próximas semanas o a otra fecha (reemplaza lo que hubiera). Las fotos no se vuelven a subir.
- **Vaciar este día**: borra su imagen del día y sus clases específicas.
- **Imagen general de reserva**: solo se usa en los días sin imagen del día.
- **Cuentas con acceso**: solo el propietario (la cuenta que ejecutó `setup`) puede añadir o quitar cuentas.

En el calendario, el cuadradito indica que el día tiene imagen del día y el número naranja, cuántas clases específicas tiene.

Qué muestran las TVs (solo la imagen, sin textos):
1. La clase específica en curso. Si se solapan dos, la que empezó más tarde.
2. Si no hay ninguna, la imagen del día.
3. Si el día no tiene imagen, la imagen general.
4. Si tampoco hay imagen general, pantalla en negro.

Las TVs consultan cada 30 segundos, así que los cambios tardan como mucho medio minuto en verse.
Los días que pasaron hace más de una semana se borran solos, junto con las fotos que ya no usa ningún otro día.

## Problemas frecuentes
- **`tv.ohanabearbox.es` no carga**: revisa el CNAME en IONOS (puede tardar hasta unas horas en propagarse) y que en GitHub Pages el dominio aparezca sin errores.
- **La TV dice "Falta configurar API_URL"**: falta rellenar `docs/config.js` o GitHub Pages aún no se ha actualizado.
- **"La cuenta … no tiene acceso"**: añádela desde *Cuentas con acceso* con la cuenta propietaria.
- **"Client ID no coincide"**: el `CLIENT_ID` de `config.js` y el de `setClientId` deben ser el mismo.
- **El botón de Google no aparece o da error de origen**: revisa que `https://tv.ohanabearbox.es` esté en los orígenes autorizados del ID de cliente.
- **La imagen no se ve en la TV**: los archivos de la carpeta de Drive deben estar compartidos como "Cualquier persona con el enlace" (el backend lo hace solo al subirlos).
