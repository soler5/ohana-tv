/**
 * Ohana TV — backend en Google Apps Script.
 *
 * Datos (en una hoja de cálculo):
 * - Pestaña "Dias": imagen del día (la clase que se repite ese día) por fecha.
 * - Pestaña "Especificas": clases específicas de un día, con una o varias horas
 *   de inicio. Cada clase dura 1 hora.
 * - Pestaña "Admins": cuentas autorizadas (el propietario siempre lo es).
 * - Imagen general de reserva: propiedad DEFAULT_IMAGE_ID.
 * Las imágenes se guardan en una carpeta de Drive compartida "cualquiera con el enlace".
 *
 * Qué ve la TV: clase específica en curso → imagen del día → imagen general.
 * La hora la decide el servidor (Europe/Madrid), no el reloj de la TV.
 *
 * Instalación: pega este archivo en script.google.com, ejecuta `setup` una vez
 * y luego `setClientId` con tu ID de cliente OAuth. Ver README.md.
 */

var TZ = 'Europe/Madrid';
var CLASS_MINUTES = 60; // todas las clases duran 1 hora
var LEAD_MINUTES = 1;    // la imagen de una clase aparece 1 minuto antes de empezar
                         // y deja paso a lo siguiente 1 minuto antes de acabar
var SHEETS = {
  Especificas: ['id', 'nombre', 'fecha', 'horas', 'imagenId', 'actualizado'],
  Dias: ['fecha', 'imagenId', 'actualizado'],
  Admins: ['email'],
  // Contabilidad (ver Contabilidad.gs)
  Conceptos: ['id', 'tipo', 'nombre', 'orden', 'archivado'],
  Precios: ['conceptoId', 'desde', 'precio'],
  Movimientos: ['id', 'tipo', 'mes', 'nombre', 'conceptoId', 'talla', 'activo', 'creado', 'creadoPor']
};
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ------------------------------------------------------------------ */
/* Instalación                                                         */
/* ------------------------------------------------------------------ */

function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SPREADSHEET_ID')) {
    var ss = SpreadsheetApp.create('Ohana TV - Horario');
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }
  Object.keys(SHEETS).forEach(function (name) { sheet_(name); });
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

/** GET: imagen que deben mostrar las TVs. Soporta JSONP (?callback=fn). */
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
    res = { ok: false, error: err.message || String(err), auth: !!err.auth, accLocked: !!err.accLocked };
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

function imageUrl_(id) {
  return id ? 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w1920' : '';
}

/**
 * Elige la imagen para una fecha y minuto del día. Función pura para poder probarla.
 * Prioridad: clase específica en curso o a punto de empezar (desde LEAD_MINUTES antes;
 * si se solapan, la que empieza más tarde)
 * → imagen del día → imagen general.
 */
function pickImage_(especificas, dias, defaultId, date, minutes) {
  var best = null, bestStart = -1;
  especificas.forEach(function (c) {
    if (c.fecha !== date || !c.imagenId) return;
    c.horas.forEach(function (h) {
      var s = toMinutes_(h);
      var from = s - LEAD_MINUTES, to = s + CLASS_MINUTES - LEAD_MINUTES; // 10:00 → de 9:59 a 10:58
      if (minutes >= from && minutes < to && s > bestStart) { best = c; bestStart = s; }
    });
  });
  if (best) return { tipo: 'especifica', nombre: best.nombre, imagenId: best.imagenId };
  if (dias[date]) return { tipo: 'dia', imagenId: dias[date] };
  if (defaultId) return { tipo: 'general', imagenId: defaultId };
  return { tipo: 'ninguna', imagenId: '' };
}

function getScreenState_(now) {
  var date = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  var hhmm = Utilities.formatDate(now, TZ, 'HH:mm');
  var pick = pickImage_(readEspecificas_(), readDias_(), defaultImageId_(), date, toMinutes_(hhmm));
  return { ok: true, imagen: imageUrl_(pick.imagenId) || null, tipo: pick.tipo, fecha: date, hora: hhmm };
}

/* ------------------------------------------------------------------ */
/* Datos                                                               */
/* ------------------------------------------------------------------ */

function sheet_(name) {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Falta ejecutar setup()');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    var headers = SHEETS[name];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@'); // todo como texto
  }
  return sh;
}

function rows_(name) {
  return sheet_(name).getDataRange().getDisplayValues().slice(1);
}

function readEspecificas_() {
  return rows_('Especificas').filter(function (r) { return r[0]; }).map(function (r) {
    return {
      id: r[0], nombre: r[1], fecha: r[2],
      horas: String(r[3]).split(',').map(function (h) { return h.trim(); })
        .filter(function (h) { return toMinutes_(h) >= 0; }).sort(),
      imagenId: r[4]
    };
  });
}

/** { 'aaaa-mm-dd': imagenId } */
function readDias_() {
  var out = {};
  rows_('Dias').forEach(function (r) { if (DATE_RE.test(r[0]) && r[1]) out[r[0]] = r[1]; });
  return out;
}

function findRow_(name, key) {
  var values = sheet_(name).getDataRange().getDisplayValues();
  for (var i = 1; i < values.length; i++) if (values[i][0] === key) return i + 1;
  return -1;
}

function now_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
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

/** Solo se borra una imagen de Drive si ya no la usa nada. */
function imageInUse_(id) {
  if (!id) return false;
  if (defaultImageId_() === id) return true;
  return rows_('Especificas').some(function (r) { return r[4] === id; }) ||
    rows_('Dias').some(function (r) { return r[1] === id; });
}

function releaseImage_(id) {
  if (!id || imageInUse_(id)) return;
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* ya no existe */ }
}

function defaultImageId_() {
  return PropertiesService.getScriptProperties().getProperty('DEFAULT_IMAGE_ID') || '';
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
  // Google tarda en contestar a tokeninfo: se recuerda el resultado unos minutos
  // (el token de Google dura 1 h). La lista de cuentas autorizadas se comprueba siempre.
  var cache = CacheService.getScriptCache();
  var key = 'tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var cached = cache.get(key);
  if (cached) {
    if (getAdmins_().indexOf(cached) === -1) throw authError_('La cuenta ' + cached + ' no tiene acceso');
    return cached;
  }
  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) throw authError_('Sesión caducada, vuelve a entrar');
  var info = JSON.parse(resp.getContentText());
  var clientId = PropertiesService.getScriptProperties().getProperty('CLIENT_ID');
  if (!clientId || info.aud !== clientId) throw authError_('Client ID no coincide');
  if (String(info.email_verified) !== 'true') throw authError_('Email no verificado');
  var email = String(info.email).toLowerCase();
  if (getAdmins_().indexOf(email) === -1) throw authError_('La cuenta ' + email + ' no tiene acceso');
  var left = Number(info.exp) - Math.floor(Date.now() / 1000);
  if (left > 60) cache.put(key, email, Math.min(600, left - 30));
  return email;
}

function owner_() {
  return PropertiesService.getScriptProperties().getProperty('OWNER_EMAIL');
}

function getAdmins_() {
  var list = [owner_()];
  rows_('Admins').forEach(function (r) {
    var e = String(r[0]).trim().toLowerCase();
    if (e && list.indexOf(e) === -1) list.push(e);
  });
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
        return listAll_();
      case 'saveEspecifica':
        return saveEspecifica_(body.clase || {});
      case 'deleteEspecifica':
        return deleteEspecifica_(body.id);
      case 'setDia':
        return setDia_(body.fecha, body.imagen || null);
      case 'clearDia':
        return clearDia_(body.fecha);
      case 'setDefault':
        return setDefaultImage_(body.imagen || null);
      case 'listAdmins':
        return { owner: owner_(), admins: getAdmins_().slice(1), isOwner: isOwner };
      case 'addAdmin':
        if (!isOwner) throw new Error('Solo el propietario puede gestionar accesos');
        return addAdmin_(body.email);
      case 'removeAdmin':
        if (!isOwner) throw new Error('Solo el propietario puede gestionar accesos');
        return removeAdmin_(body.email);
      default:
        if (/^acc/.test(body.action || '')) return handleAcc_(email, isOwner, body); // Contabilidad.gs
        throw new Error('Acción desconocida');
    }
  } finally {
    lock.releaseLock();
  }
}

function listAll_() {
  var dias = readDias_();
  var diasUrl = {};
  Object.keys(dias).forEach(function (f) { diasUrl[f] = imageUrl_(dias[f]); });
  return {
    especificas: readEspecificas_().map(function (c) {
      return { id: c.id, nombre: c.nombre, fecha: c.fecha, horas: c.horas, imagen: imageUrl_(c.imagenId) };
    }),
    dias: diasUrl,
    porDefecto: imageUrl_(defaultImageId_()) || null
  };
}

function checkDate_(f) {
  if (!DATE_RE.test(f || '')) throw new Error('Fecha no válida');
  return f;
}

function saveEspecifica_(c) {
  var nombre = String(c.nombre || '').trim();
  var fecha = checkDate_(c.fecha);
  var horas = [];
  (c.horas || []).forEach(function (h) {
    var m = toMinutes_(h);
    if (m < 0 || m + CLASS_MINUTES > 24 * 60) throw new Error('Hora no válida: ' + h + ' (la última puede ser 23:00)');
    var norm = fromMinutes_(m);
    if (horas.indexOf(norm) === -1) horas.push(norm);
  });
  horas.sort();
  if (!nombre) throw new Error('Falta el nombre');
  if (!horas.length) throw new Error('Añade al menos una hora');

  var sh = sheet_('Especificas');
  var row = c.id ? findRow_('Especificas', c.id) : -1;
  var id = row > 0 ? c.id : Utilities.getUuid();
  var oldImage = row > 0 ? sh.getRange(row, 5).getDisplayValue() : '';
  var imagenId = oldImage;
  if (c.imagen) imagenId = saveImage_(c.imagen, nombre);
  if (!imagenId) throw new Error('Falta la imagen');
  if (row < 0) row = sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, 6).setNumberFormat('@')
    .setValues([[id, nombre, fecha, horas.join(','), imagenId, now_()]]);
  if (oldImage !== imagenId) releaseImage_(oldImage);
  cleanupPast_();
  return { id: id };
}

function deleteEspecifica_(id) {
  var row = findRow_('Especificas', id);
  if (row < 0) throw new Error('No existe');
  var sh = sheet_('Especificas');
  var img = sh.getRange(row, 5).getDisplayValue();
  sh.deleteRow(row);
  releaseImage_(img);
  return {};
}

function setDiaImageId_(fecha, imagenId) {
  var sh = sheet_('Dias');
  var row = findRow_('Dias', fecha);
  var old = row > 0 ? sh.getRange(row, 2).getDisplayValue() : '';
  if (imagenId) {
    if (row < 0) row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 3).setNumberFormat('@').setValues([[fecha, imagenId, now_()]]);
  } else if (row > 0) {
    sh.deleteRow(row);
  }
  if (old !== imagenId) releaseImage_(old);
}

function setDia_(fecha, dataUrl) {
  checkDate_(fecha);
  setDiaImageId_(fecha, dataUrl ? saveImage_(dataUrl, 'dia-' + fecha) : '');
  cleanupPast_();
  return {};
}

/** Borra la imagen del día y todas sus clases específicas. */
function clearDia_(fecha) {
  checkDate_(fecha);
  var sh = sheet_('Especificas');
  var values = sh.getDataRange().getDisplayValues();
  var imgs = [];
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][2] === fecha) { imgs.push(values[i][4]); sh.deleteRow(i + 1); }
  }
  setDiaImageId_(fecha, '');
  imgs.forEach(releaseImage_);
  return {};
}

function setDefaultImage_(dataUrl) {
  var props = PropertiesService.getScriptProperties();
  var old = defaultImageId_();
  if (dataUrl) props.setProperty('DEFAULT_IMAGE_ID', saveImage_(dataUrl, 'general'));
  else props.deleteProperty('DEFAULT_IMAGE_ID');
  releaseImage_(old);
  return { porDefecto: imageUrl_(defaultImageId_()) || null };
}

/** Borra los días y clases de hace más de 7 días (y sus imágenes si ya nadie las usa). */
function cleanupPast_() {
  var limit = Utilities.formatDate(new Date(Date.now() - 7 * 86400000), TZ, 'yyyy-MM-dd');
  var imgs = [];
  [['Especificas', 2, 4], ['Dias', 0, 1]].forEach(function (t) {
    var sh = sheet_(t[0]);
    var values = sh.getDataRange().getDisplayValues();
    for (var i = values.length - 1; i >= 1; i--) {
      var f = values[i][t[1]];
      if (DATE_RE.test(f) && f < limit) { imgs.push(values[i][t[2]]); sh.deleteRow(i + 1); }
    }
  });
  imgs.forEach(releaseImage_);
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
