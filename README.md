# Ohana TV

Muestra en las TVs del gimnasio la imagen de la clase que está en curso o, si no hay ninguna, la de la próxima clase.
Las imágenes y el horario se gestionan desde el panel de administración, que también lleva las tarifas de atletas y la contabilidad.

- **TVs** (LG y TD Systems): abren `https://tv.ohanabearbox.es` en el navegador. Ambas muestran lo mismo porque leen el mismo horario.
- **Admin** (móvil u ordenador): `https://admin.ohanabearbox.es`. Su código está en el repositorio **`ohana-admin`** (GitHub Pages con dominio propio). Se entra con Google (cuentas autorizadas) o eligiendo **Coach** o **Boss** y su contraseña (ver «Acceso al panel»).
- **Backend**: Google Apps Script. El horario se guarda en una hoja de cálculo y las imágenes en Drive. La hora la marca Google (Madrid), no el reloj de la TV.

```
apps-script/Code.gs          backend: TVs, sesión y cuentas
apps-script/Contabilidad.gs  backend: tarifas de atletas, resumen y configuración
apps-script/appsscript.json  manifiesto (zona horaria y permisos)
docs/index.html              pantalla de las TVs
docs/admin.html              aviso que lleva al panel nuevo (admin.ohanabearbox.es)
docs/config.js               URL del backend (rellenar)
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
   En **Orígenes de JavaScript autorizados** añade `https://admin.ohanabearbox.es`.
4. Copia el ID de cliente (`….apps.googleusercontent.com`).
5. En Apps Script, en la función `setClientId`, sustituye `PEGA_AQUI_TU_CLIENT_ID…` por ese ID y ejecútala.

### 3. Publicar el backend
1. En Apps Script: **Implementar → Nueva implementación → Aplicación web**.
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario** (las TVs no inician sesión; el panel comprueba tu cuenta por su cuenta).
2. Copia la URL que termina en `/exec`.

> Los cambios posteriores de `Code.gs` se despliegan solos desde GitHub (ver "Despliegue automático").

### 3b. Contraseñas de coach y boss
En Apps Script, ⚙️ *Configuración del proyecto → Propiedades de la secuencia de comandos*, añade:

| Propiedad    | Valor                         |
|--------------|-------------------------------|
| `PASS_COACH` | contraseña del rol Coach      |
| `PASS_BOSS`  | contraseña del rol Boss       |

- Ponlas en texto normal (mínimo 6 caracteres). La primera vez que alguien entra con ellas, el servidor las
  sustituye por una versión cifrada (verás un valor que empieza por `h1$`). Es lo normal.
- Después se cambian desde el panel: *Administración → Configuración → Contraseñas de acceso*.
  Si se olvida una, vuelve a escribirla aquí en texto normal.
- Asegúrate de ponerlas en el proyecto de **producción** (su URL `/exec` es la de `config.js`), no en el de prueba.
- No van nunca en el código ni en GitHub: los repositorios son públicos.
- El servidor crea solo otra propiedad, `SESSION_SECRET`, para firmar las sesiones. Si la borras, todas las sesiones
  de coach y boss se cierran y hay que volver a entrar.

### 4. Configurar y publicar la web
1. Edita `docs/config.js` y pon `API_URL` (la URL `/exec`) y `CLIENT_ID`. Haz commit y push.
2. En GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**, rama `main`, carpeta `/docs`.
   (GitHub Pages gratis necesita que el repositorio sea **público**. `config.js` no contiene secretos: la URL y el Client ID son públicos por diseño.)
3. En la misma página, en **Custom domain**, comprueba que aparece `tv.ohanabearbox.es` (lo toma del archivo `docs/CNAME`) y, cuando GitHub lo permita, marca **Enforce HTTPS**. El certificado puede tardar desde minutos hasta unas horas.
4. Recomendado: en la configuración de tu cuenta de GitHub, **Settings → Pages → Add a domain**, verifica `ohanabearbox.es` (GitHub te da un registro TXT para IONOS). Así nadie más puede usar tus subdominios en GitHub Pages.

### 5. Subdominios en IONOS
1. **IONOS → Dominios y SSL → `ohanabearbox.es` → DNS**: añade un registro **CNAME** con host `tv` y destino `soler5.github.io`.
   Si IONOS ha creado registros A o AAAA para `tv`, bórralos: chocan con el CNAME.
2. Añade otro **CNAME** con host `admin` y destino `soler5.github.io` (el panel, repositorio `ohana-admin`). En ese repositorio, *Settings → Pages*: dominio `admin.ohanabearbox.es` y **Enforce HTTPS**.
3. Comprueba que `https://tv.ohanabearbox.es` carga. Mientras el DNS no esté listo, la web no se ve
   (la antigua dirección `soler5.github.io/ohana-tv` redirige al subdominio).

### 6. Las TVs
1. Abre el navegador de cada TV y entra en `https://tv.ohanabearbox.es`. Guárdala en favoritos o como página de inicio.
2. Pulsa **OK** en el mando para pantalla completa.
3. Desactiva el salvapantallas y el apagado automático:
   - **LG (webOS)**: Ajustes → General → Ahorro de energía → *Apagado automático* desactivado. En *Ajustes → General → Sistema → Configuración adicional* desactiva el *Salvapantallas*, si aparece.
   - **TD Systems** (Android TV/Google TV o VIDAA según modelo): Ajustes → Sistema/Energía → *Temporizador de apagado* y *Salvapantallas / Protector de pantalla* en "Nunca".

## Despliegue automático de Apps Script

Cada push a `main` que cambie algo en `apps-script/` ejecuta el workflow
`.github/workflows/deploy-apps-script.yml`. Este sube el código con
[clasp](https://github.com/google/clasp) y actualiza la implementación web existente,
así que la URL `/exec` no cambia. El resultado se ve en la pestaña **Actions** de GitHub.

Configuración (una sola vez):

1. **Activa la API de Apps Script** en <https://script.google.com/home/usersettings> (*API de Google Apps Script → Activado*).
2. **Script ID**: en Apps Script, ⚙️ *Configuración del proyecto → ID de la secuencia de comandos*. Cópialo.
3. **Credenciales de clasp**. Inicia sesión una vez con tu Gmail en un ordenador con Node.js:
   ```
   npx @google/clasp@2.4.2 login
   ```
   Se abre el navegador. Acepta y se crea el archivo `.clasprc.json` en tu carpeta de usuario
   (`C:\Users\TU_USUARIO\.clasprc.json` en Windows, `~/.clasprc.json` en Mac/Linux).
   Abre ese archivo y copia todo su contenido.
4. En GitHub: **Settings → Secrets and variables → Actions → New repository secret**:
   - `CLASPRC_JSON`: el contenido completo de `.clasprc.json`
   - `SCRIPT_ID`: el ID del paso 2
5. Ve a **Actions → Desplegar Apps Script → Run workflow** para probarlo.

> `.clasprc.json` da acceso a tu cuenta de Google: guárdalo solo como secreto de GitHub y no lo subas al repositorio.
> Si algún día deja de funcionar ("invalid_grant"), repite el paso 3 y actualiza el secreto.
> El workflow sustituye todos los archivos del proyecto de Apps Script por los de `apps-script/`.

## Acceso al panel
En `https://admin.ohanabearbox.es` hay dos formas de entrar:

| Cómo entra                                   | Rol   | Ve Administración |
|----------------------------------------------|-------|-------------------|
| Google, con la cuenta propietaria            | Boss  | Sí                |
| Google, con otra cuenta autorizada           | Coach | No                |
| «Entrar como Coach» + `PASS_COACH`           | Coach | No                |
| «Entrar como Boss» + `PASS_BOSS`             | Boss  | Sí                |

- La cuenta propietaria es la que ejecutó `setup` (propiedad `OWNER_EMAIL`).
- Entrando por rol, la sesión dura 30 días en ese dispositivo. Al cambiar una contraseña, quien estuviera dentro con ella tiene que volver a entrar.
- Tras 10 contraseñas incorrectas seguidas, ese rol queda bloqueado 10 minutos.
- El coach apunta atletas y gestiona las TVs, pero no ve precios, totales ni configuración. El servidor lo comprueba en cada petición.

## Uso diario
Hay tres pestañas: **Tarifas de atletas**, **TVs** y **🔒 Administración** (resumen, precios, cuentas de Google y contraseñas; solo boss).

En **TVs**, elige el día con las flechas ‹ ›, el botón **Hoy** o el selector de fecha:
- **Imagen del día**: la de la clase que se repite ese día. Se ve todo el día salvo cuando hay una clase específica.
- **Clases específicas**: nombre, imagen y una o varias horas de inicio (por ejemplo 10:00 y 18:00). Su imagen se ve desde 1 minuto antes de la hora de inicio hasta 1 minuto antes de acabar (una clase a las 10:00 se ve de 9:59 a 10:58; a las 10:59 ya aparece lo siguiente).
- **Vaciar este día**: borra su imagen del día y sus clases específicas.
- **Imagen general de reserva**: solo se usa en los días sin imagen del día.

En **Tarifas de atletas** se apuntan, mes a mes, las cuotas, los drop y las ventas de merch & drinks.
Desde el día 20 se abre ya en el mes siguiente, porque los atletas pagan a final de mes.

Las **cuentas de Google con acceso** y las **contraseñas de coach y boss** se gestionan en *Administración → Configuración* (solo boss).

Qué muestran las TVs (solo la imagen, sin textos):
1. La clase específica en curso. Si se solapan dos, la que empezó más tarde.
2. Si no hay ninguna, la imagen del día.
3. Si el día no tiene imagen, la imagen general.
4. Si tampoco hay imagen general, pantalla en negro.

Las TVs consultan cada 30 segundos, así que los cambios tardan como mucho medio minuto en verse.
Los días que pasaron hace más de una semana se borran solos, junto con sus fotos.

## Problemas frecuentes
- **`tv.ohanabearbox.es` no carga**: revisa el CNAME en IONOS (puede tardar hasta unas horas en propagarse) y que en GitHub Pages el dominio aparezca sin errores.
- **La TV dice "Falta configurar API_URL"**: falta rellenar `docs/config.js` o GitHub Pages aún no se ha actualizado.
- **"La cuenta … no tiene acceso"**: añádela en *Administración → Configuración → Cuentas de Google con acceso* (entrando como boss).
- **"La contraseña de coach/boss no está configurada"**: falta la propiedad `PASS_COACH` o `PASS_BOSS` en el proyecto de Apps Script de producción (ver «Contraseñas de coach y boss»).
- **"Demasiados intentos. Espera 10 minutos."**: se han escrito 10 contraseñas incorrectas seguidas para ese rol.
- **"La contraseña ha cambiado, vuelve a entrar"**: el boss cambió esa contraseña; entra con la nueva.
- **"Client ID no coincide"**: el `CLIENT_ID` de `config.js` y el de `setClientId` deben ser el mismo.
- **El botón de Google no aparece o da error de origen**: revisa que `https://admin.ohanabearbox.es` esté en los orígenes autorizados del ID de cliente.
- **La imagen no se ve en la TV**: los archivos de la carpeta de Drive deben estar compartidos como "Cualquier persona con el enlace" (el backend lo hace solo al subirlos).
