/**
 * Ohana TV — backend en Google Apps Script.
 *
 * - Horario en una hoja de cálculo (pestaña "Clases").
 * - Imágenes en una carpeta de Drive (compartidas "cualquiera con el enlace").
 * - Lista de administradores en la pestaña "Admins" (el propietario siempre lo es).
 * - Imagen por defecto: se muestra cuando no hay ninguna clase específica en curso.
 * - La hora la decide el servidor (zona Europe/Madrid), no el reloj de la TV.
 *
 * Instalación: pega este archivo en script.google.com, ejecuta `setup` una vez
 * y luego `setClientId` con tu ID de cliente OAuth. Ver README.md.
 */

var TZ = 'Europe/Madrid';
var CLASS_MINUTES = 60; // todas las clases duran 1 hora
var CLASS_HEADERS = ['id', 'nombre', 'dias', 'inicio', 'fin', 'imagenId', 'actualizado'];
var DAY_NAMES = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/* ------------------------------------------------------------------ */
/* Instalación                                                         */
/* ------------------------------------------------------------------ */

function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SPREADSHEET_ID')) {
    var ss = SpreadsheetApp.create('Ohana TV - Horario');
    var clases = ss.getSheets()[0];
    clases.setName('Clases');
    clases.getRange(1, 1, 1, CLASS_HEADERS.length).setValues([CLASS_HEADERS]);
    clases.getRange('C:E').setNumberFormat('@'); // texto, para que "09:00" no se convierta en hora
    var admins = ss.insertSheet('Admins');
    admins.getRange(1, 1).setValue('email');
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }
  if (!props.getProperty('FOLDER_ID')) {
    props.setProperty('FOLDER_ID', DriveApp.createFolder('Ohana TV - Imagenes').getId());
  }
  if (!props.getProperty('OWNER_EMAIL')) {
    props.setProperty('OWNER_EMAIL', Session.getEffectiveUser().getEmail().toLowerCase());
  }
  Logger.log('Listo. Propietario: ' + props.getProperty('OWNER_EMAIL'));
  Logger.log('Hoja: https://docs.google.com/spreadsheets/d/' + props.getProperty('SPREADSHEET_ID'));
}

/** Cambia el valor y ejecuta esta función una vez tras crear el ID de cliente OAuth. */
function setClientId() {
  var CLIENT_ID = 'PEGA_AQUI_TU_CLIENT_ID.apps.googleusercontent.com';
  PropertiesService.getScriptProperties().setProperty('CLIENT_ID', CLIENT_ID);
  Logger.log('CLIENT_ID guardado');
}

/* ------------------------------------------------------------------ */
/* Endpoints                                                           */
/* ------------------------------------------------------------------ */

/** GET: estado para las TVs. Soporta JSONP (?callback=fn) para navegadores antiguos. */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var data;
  try {
    data = getScreenState_(new Date());
  } catch (err) {
    data = { ok: false, error: String(err) };
  }
  return output_(data, p.callback);
}

/** POST: acciones del panel de administración. Cuerpo JSON como text/plain. */
function doPost(e) {
  var res;
  try {
    var body = JSON.parse(e.postData.contents);
    var email = verifyIdToken_(body.idToken);
    res = handleAdmin_(email, body);
    res.ok = true;
  } catch (err) {
    res = { ok: false, error: err.message || String(err), auth: !!err.auth };
  }
  return output_(res);
}

function output_(obj, callback) {
  var json = JSON.stringify(obj);
  if (callback && /^[A-Za-z_$][\w$.]*$/.test(callback)) {
    return ContentService.createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* Lógica del horario                                                  */
/* ------------------------------------------------------------------ */

function toMinutes_(hhmm) {
  var m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm));
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : -1;
}

function fromMinutes_(m) {
  var h = Math.floor(m / 60), mm = m % 60;
  return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
}

function endOf_(inicio) {
  return fromMinutes_(toMinutes_(inicio) + CLASS_MINUTES);
}

function imageUrl_(id) {
  return id ? 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w1920' : '';
}

function publicClass_(c) {
  return { id: c.id, nombre: c.nombre, inicio: c.inicio, fin: endOf_(c.inicio), imagen: imageUrl_(c.imagenId) };
}

/**
 * Devuelve la clase en curso o, si no hay, la siguiente (buscando hasta 7 días adelante).
 * Función pura sobre la lista de clases para poder probarla.
 */
function computeState_(classes, weekday, minutes) {
  var current = null;
  classes.forEach(function (c) {
    if (c.dias.indexOf(weekday) === -1) return;
    var s = toMinutes_(c.inicio), f = s + CLASS_MINUTES;
    if (minutes >= s && minutes < f) {
      // Si se solapan, gana la que empezó más tarde.
      if (!current || s > toMinutes_(current.inicio)) current = c;
    }
  });

  var next = null, nextOffset = 0;
  for (var offset = 0; offset <= 7 && !next; offset++) {
    var day = ((weekday - 1 + offset) % 7) + 1;
    var best = null;
    classes.forEach(function (c) {
      if (c.dias.indexOf(day) === -1) return;
      var s = toMinutes_(c.inicio);
      if (offset === 0 && s <= minutes) return;
      if (!best || s < toMinutes_(best.inicio)) best = c;
    });
    if (best) { next = best; nextOffset = offset; }
  }

  return {
    current: current ? publicClass_(current) : null,
    next: next ? (function () {
      var n = publicClass_(next);
      n.dentroDeDias = nextOffset;
      n.dia = DAY_NAMES[((weekday - 1 + nextOffset) % 7) + 1];
      return n;
    })() : null
  };
}

function getScreenState_(now) {
  var weekday = parseInt(Utilities.formatDate(now, TZ, 'u'), 10); // 1 = lunes … 7 = domingo
  var hhmm = Utilities.formatDate(now, TZ, 'HH:mm');
  var state = computeState_(readClasses_(), weekday, toMinutes_(hhmm));
  state.porDefecto = imageUrl_(defaultImageId_()) || null;
  state.ok = true;
  state.hora = hhmm;
  state.dia = DAY_NAMES[weekday];
  return state;
}

/* ------------------------------------------------------------------ */
/* Datos                                                               */
/* ------------------------------------------------------------------ */

function sheet_(name) {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Falta ejecutar setup()');
  return SpreadsheetApp.openById(id).getSheetByName(name);
}

function readClasses_() {
  var values = sheet_('Clases').getDataRange().getDisplayValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (!r[0]) continue;
    out.push({
      id: r[0], nombre: r[1],
      dias: String(r[2]).split(',').map(function (d) { return parseInt(d, 10); })
        .filter(function (d) { return d >= 1 && d <= 7; }),
      inicio: r[3], fin: r[4], imagenId: r[5], actualizado: r[6]
    });
  }
  out.sort(function (a, b) { return toMinutes_(a.inicio) - toMinutes_(b.inicio); });
  return out;
}

function findRow_(sh, id) {
  var ids = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues();
  for (var i = 1; i < ids.length; i++) if (ids[i][0] === id) return i + 1;
  return -1;
}

function saveImage_(dataUrl, nombre) {
  var m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw new Error('Imagen no válida');
  var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], nombre + '.jpg');
  var folder = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID'));
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file.getId();
}

function trashImage_(id) {
  if (!id) return;
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* ya no existe */ }
}

function defaultImageId_() {
  return PropertiesService.getScriptProperties().getProperty('DEFAULT_IMAGE_ID') || '';
}

function setDefaultImage_(dataUrl) {
  var props = PropertiesService.getScriptProperties();
  var old = defaultImageId_();
  if (dataUrl) {
    props.setProperty('DEFAULT_IMAGE_ID', saveImage_(dataUrl, 'por-defecto'));
  } else {
    props.deleteProperty('DEFAULT_IMAGE_ID');
  }
  trashImage_(old);
  return { porDefecto: imageUrl_(defaultImageId_()) || null };
}

/* ------------------------------------------------------------------ */
/* Autenticación                                                       */
/* ------------------------------------------------------------------ */

function authError_(msg) {
  var e = new Error(msg);
  e.auth = true;
  return e;
}

function verifyIdToken_(token) {
  if (!token) throw authError_('Inicia sesión');
  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) throw authError_('Sesión caducada, vuelve a entrar');
  var info = JSON.parse(resp.getContentText());
  var clientId = PropertiesService.getScriptProperties().getProperty('CLIENT_ID');
  if (!clientId || info.aud !== clientId) throw authError_('Client ID no coincide');
  if (String(info.email_verified) !== 'true') throw authError_('Email no verificado');
  var email = String(info.email).toLowerCase();
  if (getAdmins_().indexOf(email) === -1) throw authError_('La cuenta ' + email + ' no tiene acceso');
  return email;
}

function owner_() {
  return PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL');
}

function getAdmins_() {
  var values = sheet_('Admins').getDataRange().getDisplayValues();
  var list = [owner_()];
  for (var i = 1; i < values.length; i++) {
    var e = String(values[i][0]).trim().toLowerCase();
    if (e && list.indexOf(e) === -1) list.push(e);
  }
  return list;
}

/* ------------------------------------------------------------------ */
/* Acciones de administración                                          */
/* ------------------------------------------------------------------ */

function handleAdmin_(email, body) {
  var isOwner = email === owner_();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    switch (body.action) {
      case 'whoami':
        return { email: email, isOwner: isOwner };
      case 'list':
        return {
          classes: readClasses_().map(function (c) {
            var p = publicClass_(c);
            p.dias = c.dias;
            return p;
          }),
          porDefecto: imageUrl_(defaultImageId_()) || null
        };
      case 'setDefault':
        return setDefaultImage_(body.imagen || null);
      case 'save':
        return saveClass_(body.clase || {});
      case 'delete':
        return deleteClass_(body.id);
      case 'listAdmins':
        return { owner: owner_(), admins: getAdmins_().slice(1), isOwner: isOwner };
      case 'addAdmin':
        if (!isOwner) throw new Error('Solo el propietario puede gestionar accesos');
        return addAdmin_(body.email);
      case 'removeAdmin':
        if (!isOwner) throw new Error('Solo el propietario puede gestionar accesos');
        return removeAdmin_(body.email);
      default:
        throw new Error('Acción desconocida');
    }
  } finally {
    lock.releaseLock();
  }
}

function saveClass_(c) {
  var nombre = String(c.nombre || '').trim();
  var dias = (c.dias || []).map(Number).filter(function (d) { return d >= 1 && d <= 7; });
  var s = toMinutes_(c.inicio);
  if (!nombre) throw new Error('Falta el nombre');
  if (!dias.length) throw new Error('Elige al menos un día');
  if (s < 0 || s + CLASS_MINUTES > 24 * 60) throw new Error('Hora no válida (la última clase puede empezar a las 23:00)');

  var sh = sheet_('Clases');
  var row = c.id ? findRow_(sh, c.id) : -1;
  var id = row > 0 ? c.id : Utilities.getUuid();
  var oldImage = row > 0 ? sh.getRange(row, 6).getDisplayValue() : '';
  var imagenId = oldImage;
  if (c.imagen) {
    imagenId = saveImage_(c.imagen, nombre);
    trashImage_(oldImage);
  }
  var values = [[id, nombre, dias.join(','), fromMinutes_(s), endOf_(fromMinutes_(s)), imagenId,
    Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm')]];
  if (row < 0) row = sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, values[0].length).setNumberFormat('@').setValues(values);
  return { id: id };
}

function deleteClass_(id) {
  var sh = sheet_('Clases');
  var row = findRow_(sh, id);
  if (row < 0) throw new Error('No existe');
  trashImage_(sh.getRange(row, 6).getDisplayValue());
  sh.deleteRow(row);
  return {};
}

function addAdmin_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Email no válido');
  if (getAdmins_().indexOf(email) === -1) sheet_('Admins').appendRow([email]);
  return {};
}

function removeAdmin_(email) {
  email = String(email || '').trim().toLowerCase();
  var sh = sheet_('Admins');
  var values = sh.getDataRange().getDisplayValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]).trim().toLowerCase() === email) sh.deleteRow(i + 1);
  }
  return {};
}
