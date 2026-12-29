/**
 * Ohana — Contabilidad.
 *
 * Hojas (se crean solas en la misma hoja de cálculo):
 * - Conceptos:   tarifas de cuotas, tarifas de drop y productos de merch/drinks.
 * - Precios:     historial de precios de cada concepto; cada precio vale desde un mes (aaaa-mm).
 * - Movimientos: lo que se apunta cada mes (atleta + tarifa/producto + activo).
 *
 * Cualquier cuenta autorizada puede apuntar movimientos y ve los nombres de tarifas/productos.
 * Precios, totales y configuración solo con la contraseña de contabilidad, que comprueba el
 * servidor (se guarda con hash y sal) y abre una sesión de 30 minutos.
 */

var ACC_TIPOS = ['cuota', 'drop', 'merch'];
var ACC_MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
var ACC_SESSION_SECONDS = 30 * 60;
var ACC_MAX_FAILS = 5;            // intentos fallidos de contraseña…
var ACC_LOCKOUT_SECONDS = 15 * 60; // …antes de bloquear 15 minutos

/** Catálogo inicial, copiado de las hojas Ohana 2027, Drop 2027 y MerchanDrinks. */
var ACC_SEED = {
  cuota: [['Open', 55], ['Open 2', 40], ['9 días', 40], ['13 días', 50], ['17 días', 60],
    ['21 días', 65], ['25 días', 70], ['Pareja', 110]],
  drop: [['Diario open', 10], ['Diario clase', 10], ['Semanal', 35], ['Anual', 90], ['Clase extra', 6]],
  merch: [['Sudadera', 25], ['Camiseta', 18], ['Conjunto chica', 20], ['Pantalón chico', 20],
    ['Chándal', 40], ['Calleras', 20], ['Muñequeras', 10], ['Tape', 5], ['Nocco', 2.5],
    ['Barrita', 2.5], ['Monster', 2], ['Batido proteínas', 2.5]]
};

/* ------------------------------------------------------------------ */
/* Entrada                                                             */
/* ------------------------------------------------------------------ */

function handleAcc_(email, isOwner, b) {
  accEnsureSeed_();
  switch (b.action) {
    // Sin contraseña (coaches incluidos)
    case 'accCatalog':   return { conceptos: accReadConceptos_(), tienePassword: accHasPassword_() };
    case 'accMonth':     return { mes: accMes_(b.mes), movimientos: accReadMovs_(accMes_(b.mes)) };
    case 'accAdd':       return accAdd_(email, b.mov || {});
    case 'accUpdate':    return accUpdate_(b.id, b.cambios || {});
    case 'accDelete':    return accDelete_(b.id);
    // Contraseña
    case 'accUnlock':    return accUnlock_(email, b.password);
    case 'accSetPassword':
      return accSetPassword_(email, isOwner, b.actual, b.nueva, b.token);
    case 'accLock':      CacheService.getScriptCache().remove('accTok_' + b.token); return {};
    // Con contraseña
    case 'accSummary':   accCheckToken_(b.token); return accSummary_(String(b.anio));
    case 'accConfig':    accCheckToken_(b.token); return { conceptos: accReadConceptos_(true) };
    case 'accSaveConcepto': accCheckToken_(b.token); return accSaveConcepto_(b.concepto || {});
    case 'accSetPrecio': accCheckToken_(b.token); return accSetPrecio_(b.id, b.precio, b.desde);
    case 'accDeletePrecio': accCheckToken_(b.token); return accDeletePrecio_(b.id, b.desde);
    default: throw new Error('Acción desconocida');
  }
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function accMes_(m) {
  if (!ACC_MES_RE.test(m || '')) throw new Error('Mes no válido');
  return m;
}

function accTipo_(t) {
  if (ACC_TIPOS.indexOf(t) === -1) throw new Error('Tipo no válido');
  return t;
}

function accPrecioNum_(p) {
  var n = Math.round(parseFloat(String(p).replace(',', '.')) * 100) / 100;
  if (!(n >= 0) || n > 100000) throw new Error('Precio no válido');
  return n;
}

function accNombre_(n, max) {
  n = String(n || '').replace(/\s+/g, ' ').trim();
  if (!n) throw new Error('Falta el nombre');
  if (n.length > (max || 80)) throw new Error('Nombre demasiado largo');
  return n;
}

/** Añade una fila guardando todo como texto (evita que "2027-06" se convierta en fecha). */
function accAppend_(name, row) {
  var sh = sheet_(name);
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row.map(String)]);
}

function accEnsureSeed_() {
  if (rows_('Conceptos').length) return;
  var sh = sheet_('Conceptos'), sp = sheet_('Precios');
  var c = [], p = [];
  ACC_TIPOS.forEach(function (tipo) {
    ACC_SEED[tipo].forEach(function (x, i) {
      var id = Utilities.getUuid();
      c.push([id, tipo, x[0], String(i + 1), '']);
      p.push([id, '2000-01', String(x[1])]);
    });
  });
  sh.getRange(2, 1, c.length, 5).setNumberFormat('@').setValues(c);
  sp.getRange(2, 1, p.length, 3).setNumberFormat('@').setValues(p);
}

/* ------------------------------------------------------------------ */
/* Catálogo y precios                                                  */
/* ------------------------------------------------------------------ */

/** Precios de un concepto ordenados por mes: [{desde, precio}]. */
function accPriceTable_() {
  var t = {};
  rows_('Precios').forEach(function (r) {
    if (!r[0] || !ACC_MES_RE.test(r[1])) return;
    (t[r[0]] = t[r[0]] || []).push({ desde: r[1], precio: parseFloat(r[2]) || 0 });
  });
  Object.keys(t).forEach(function (k) { t[k].sort(function (a, b) { return a.desde < b.desde ? -1 : 1; }); });
  return t;
}

/** Precio vigente en un mes: el último cuyo "desde" es <= mes. Función pura. */
function accPriceAt_(historial, mes) {
  var p = 0;
  (historial || []).forEach(function (h) { if (h.desde <= mes) p = h.precio; });
  return p;
}

function accReadConceptos_(withPrices) {
  var precios = withPrices ? accPriceTable_() : null;
  return rows_('Conceptos').filter(function (r) { return r[0]; }).map(function (r) {
    var c = { id: r[0], tipo: r[1], nombre: r[2], orden: parseInt(r[3], 10) || 0, archivado: r[4] === 'si' };
    if (precios) c.precios = precios[c.id] || [];
    return c;
  }).sort(function (a, b) { return a.tipo === b.tipo ? a.orden - b.orden : (a.tipo < b.tipo ? -1 : 1); });
}

function accSaveConcepto_(c) {
  var nombre = accNombre_(c.nombre, 40);
  var sh = sheet_('Conceptos');
  var all = accReadConceptos_();
  if (c.id) {
    var row = findRow_('Conceptos', c.id);
    if (row < 0) throw new Error('No existe');
    var tipo = sh.getRange(row, 2).getDisplayValue();
    if (all.some(function (x) { return x.id !== c.id && x.tipo === tipo && x.nombre.toLowerCase() === nombre.toLowerCase(); })) {
      throw new Error('Ya existe "' + nombre + '"');
    }
    sh.getRange(row, 3).setValue(nombre);
    if (typeof c.archivado === 'boolean') sh.getRange(row, 5).setValue(c.archivado ? 'si' : '');
    if (typeof c.orden === 'number') sh.getRange(row, 4).setValue(String(c.orden));
    return { id: c.id };
  }
  var t = accTipo_(c.tipo);
  if (all.some(function (x) { return x.tipo === t && x.nombre.toLowerCase() === nombre.toLowerCase(); })) {
    throw new Error('Ya existe "' + nombre + '"');
  }
  var orden = all.filter(function (x) { return x.tipo === t; }).length + 1;
  var id = Utilities.getUuid();
  var precio = String(accPrecioNum_(c.precio));
  accAppend_('Conceptos', [id, t, nombre, String(orden), '']);
  accAppend_('Precios', [id, '2000-01', precio]);
  return { id: id };
}

/** Fija el precio de un concepto desde un mes (sustituye si ya había uno para ese mes). */
function accSetPrecio_(id, precio, desde) {
  if (findRow_('Conceptos', id) < 0) throw new Error('No existe');
  var p = String(accPrecioNum_(precio));
  desde = accMes_(desde);
  var sh = sheet_('Precios');
  var values = sh.getDataRange().getDisplayValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === id && values[i][1] === desde) {
      sh.getRange(i + 1, 3).setValue(p);
      return {};
    }
  }
  accAppend_('Precios', [id, desde, p]);
  return {};
}

function accDeletePrecio_(id, desde) {
  var sh = sheet_('Precios');
  var values = sh.getDataRange().getDisplayValues();
  var count = values.filter(function (r) { return r[0] === id; }).length;
  if (count <= 1) throw new Error('Tiene que quedar al menos un precio');
  for (var i = values.length - 1; i >= 1; i--) {
    if (values[i][0] === id && values[i][1] === desde) { sh.deleteRow(i + 1); return {}; }
  }
  throw new Error('No existe');
}

/* ------------------------------------------------------------------ */
/* Movimientos                                                         */
/* ------------------------------------------------------------------ */

function accReadMovs_(mes, anio) {
  return rows_('Movimientos').filter(function (r) {
    return r[0] && (mes ? r[2] === mes : r[2].slice(0, 4) === anio);
  }).map(function (r) {
    return { id: r[0], tipo: r[1], mes: r[2], nombre: r[3], conceptoId: r[4], talla: r[5], activo: r[6] === 'si', creado: r[7] };
  });
}

function accConceptoTipo_(id) {
  var c = accReadConceptos_().filter(function (x) { return x.id === id; })[0];
  if (!c) throw new Error('Tarifa o producto no válido');
  return c;
}

function accAdd_(email, m) {
  var tipo = accTipo_(m.tipo);
  var mes = accMes_(m.mes);
  var c = accConceptoTipo_(m.conceptoId);
  if (c.tipo !== tipo) throw new Error('Tarifa o producto no válido');
  if (c.archivado) throw new Error('"' + c.nombre + '" ya no está disponible');
  var id = Utilities.getUuid();
  var row = [id, tipo, mes, accNombre_(m.nombre), c.id, String(m.talla || '').trim().slice(0, 10),
    m.activo === false ? '' : 'si', now_(), email];
  accAppend_('Movimientos', row);
  return { mov: { id: id, tipo: tipo, mes: mes, nombre: row[3], conceptoId: c.id, talla: row[5], activo: row[6] === 'si', creado: row[7] } };
}

function accUpdate_(id, cambios) {
  var row = findRow_('Movimientos', id);
  if (row < 0) throw new Error('No existe');
  var sh = sheet_('Movimientos');
  var tipo = sh.getRange(row, 2).getDisplayValue();
  if ('nombre' in cambios) sh.getRange(row, 4).setValue(accNombre_(cambios.nombre));
  if ('conceptoId' in cambios) {
    var c = accConceptoTipo_(cambios.conceptoId);
    if (c.tipo !== tipo) throw new Error('Tarifa o producto no válido');
    sh.getRange(row, 5).setValue(c.id);
  }
  if ('talla' in cambios) sh.getRange(row, 6).setValue(String(cambios.talla || '').trim().slice(0, 10));
  if ('activo' in cambios) sh.getRange(row, 7).setValue(cambios.activo ? 'si' : '');
  return {};
}

function accDelete_(id) {
  var row = findRow_('Movimientos', id);
  if (row < 0) throw new Error('No existe');
  sheet_('Movimientos').deleteRow(row);
  return {};
}

/* ------------------------------------------------------------------ */
/* Resumen                                                             */
/* ------------------------------------------------------------------ */

/**
 * Totales por mes del año. Función pura sobre movimientos, conceptos y precios.
 * Devuelve meses[12] con { total, porTipo:{cuota,drop,merch}, atletas, conceptos:[{id,nombre,tipo,n,precio,importe}] }.
 */
function accComputeSummary_(anio, movs, conceptos, precios) {
  var byId = {};
  conceptos.forEach(function (c) { byId[c.id] = c; });
  var meses = [];
  for (var m = 1; m <= 12; m++) {
    var mes = anio + '-' + (m < 10 ? '0' : '') + m;
    var porConcepto = {};
    var mm = { mes: mes, total: 0, porTipo: { cuota: 0, drop: 0, merch: 0 }, n: { cuota: 0, drop: 0, merch: 0 }, activos: 0, conceptos: [] };
    movs.forEach(function (x) {
      if (x.mes !== mes) return;
      var c = byId[x.conceptoId];
      if (!c) return;
      var precio = accPriceAt_(precios[c.id], mes);
      var pc = porConcepto[c.id] = porConcepto[c.id] ||
        { id: c.id, nombre: c.nombre, tipo: c.tipo, orden: c.orden, n: 0, precio: precio, importe: 0 };
      pc.n++;
      pc.importe = Math.round((pc.importe + precio) * 100) / 100;
      mm.porTipo[c.tipo] = Math.round((mm.porTipo[c.tipo] + precio) * 100) / 100;
      mm.total = Math.round((mm.total + precio) * 100) / 100;
      mm.n[c.tipo]++;
      if (x.activo && c.tipo !== 'merch') mm.activos++;
    });
    // Incluye también las tarifas sin movimientos (para ver los ceros), salvo archivadas.
    conceptos.forEach(function (c) {
      if (!porConcepto[c.id] && !c.archivado) {
        porConcepto[c.id] = { id: c.id, nombre: c.nombre, tipo: c.tipo, orden: c.orden, n: 0, precio: accPriceAt_(precios[c.id], mes), importe: 0 };
      }
    });
    mm.conceptos = Object.keys(porConcepto).map(function (k) { return porConcepto[k]; })
      .sort(function (a, b) { return a.tipo === b.tipo ? a.orden - b.orden : ACC_TIPOS.indexOf(a.tipo) - ACC_TIPOS.indexOf(b.tipo); });
    meses.push(mm);
  }
  var total = meses.reduce(function (s, x) { return Math.round((s + x.total) * 100) / 100; }, 0);
  return { anio: anio, total: total, meses: meses };
}

function accSummary_(anio) {
  if (!/^\d{4}$/.test(anio)) throw new Error('Año no válido');
  return accComputeSummary_(anio, accReadMovs_(null, anio), accReadConceptos_(), accPriceTable_());
}

/* ------------------------------------------------------------------ */
/* Contraseña y sesión                                                 */
/* ------------------------------------------------------------------ */

function accHasPassword_() {
  return !!PropertiesService.getScriptProperties().getProperty('ACC_PASS_HASH');
}

function accHash_(password, salt) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + password, Utilities.Charset.UTF_8);
  for (var i = 0; i < 500; i++) { // estiramiento simple para frenar ataques por fuerza bruta
    bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
  }
  return Utilities.base64Encode(bytes);
}

function accCheckPassword_(password) {
  var props = PropertiesService.getScriptProperties();
  var salt = props.getProperty('ACC_PASS_SALT') || '';
  return accHash_(String(password || ''), salt) === props.getProperty('ACC_PASS_HASH');
}

function accNewSession_() {
  var token = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('accTok_' + token, '1', ACC_SESSION_SECONDS);
  return { token: token, segundos: ACC_SESSION_SECONDS };
}

function accCheckToken_(token) {
  if (!token || !CacheService.getScriptCache().get('accTok_' + token)) {
    var e = new Error('Introduce la contraseña de contabilidad');
    e.accLocked = true;
    throw e;
  }
}

function accUnlock_(email, password) {
  if (!accHasPassword_()) throw new Error('Aún no hay contraseña: el propietario debe crearla');
  var cache = CacheService.getScriptCache();
  var key = 'accFail_' + email;
  var fails = parseInt(cache.get(key) || '0', 10);
  if (fails >= ACC_MAX_FAILS) throw new Error('Demasiados intentos. Espera 15 minutos.');
  if (!accCheckPassword_(password)) {
    cache.put(key, String(fails + 1), ACC_LOCKOUT_SECONDS);
    throw new Error('Contraseña incorrecta');
  }
  cache.remove(key);
  return accNewSession_();
}

/**
 * Crear (solo el propietario, la primera vez) o cambiar la contraseña
 * (con la contraseña actual o con una sesión de contabilidad abierta).
 */
function accSetPassword_(email, isOwner, actual, nueva, token) {
  nueva = String(nueva || '');
  if (nueva.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres');
  if (accHasPassword_()) {
    var okToken = token && CacheService.getScriptCache().get('accTok_' + token);
    if (!okToken && !accCheckPassword_(actual)) throw new Error('La contraseña actual no es correcta');
  } else if (!isOwner) {
    throw new Error('Solo el propietario puede crear la contraseña');
  }
  var salt = Utilities.getUuid();
  var props = PropertiesService.getScriptProperties();
  props.setProperty('ACC_PASS_SALT', salt);
  props.setProperty('ACC_PASS_HASH', accHash_(nueva, salt));
  return accNewSession_();
}
