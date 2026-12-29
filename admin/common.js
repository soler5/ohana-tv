// Código común del panel: sesión de Google, llamadas al backend, avisos, pestañas e imágenes.

var token = sessionStorage.getItem('ohanaToken');
var isOwner = false;
var today = isoDate(new Date());
var $ = function (id) { return document.getElementById(id); };

function toast(text, bad) {
  var t = $('toast');
  t.textContent = text;
  t.className = bad ? 'bad' : '';
  t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { t.style.display = 'none'; }, bad ? 5000 : 2500);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function pad(n) { return (n < 10 ? '0' : '') + n; }
function isoDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function addDays(s, n) { var d = parseDate(s); d.setDate(d.getDate() + n); return isoDate(d); }
function longDate(s) {
  var t = parseDate(s).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

async function api(action, extra) {
  var body = Object.assign({ action: action, idToken: token }, extra || {});
  var res = await fetch(OHANA_CONFIG.API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // evita preflight CORS
    body: JSON.stringify(body)
  });
  var d = await res.json();
  if (!d.ok) {
    if (d.auth) signOut(d.error);
    if (d.accLocked && window.Contab) Contab.onLocked();
    throw new Error(d.error || 'Error');
  }
  return d;
}

// Ejecuta una acción con el botón bloqueado y recarga los datos al terminar.
async function run(btn, label, fn, okMsg) {
  var old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try {
    await fn();
    if (okMsg) toast(okMsg);
    await loadTvs();
    return true;
  } catch (e) {
    toast(e.message, true);
    return false;
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

/* ---------- Sesión ---------- */

function initGoogle() {
  if (!window.google || !google.accounts) { setTimeout(initGoogle, 200); return; }
  google.accounts.id.initialize({ client_id: OHANA_CONFIG.CLIENT_ID, callback: onCredential, auto_select: true });
  google.accounts.id.renderButton($('gbtn'), { theme: 'filled_black', size: 'large', text: 'signin_with', locale: 'es' });
  if (!token) google.accounts.id.prompt();
}

function onCredential(resp) {
  token = resp.credential;
  sessionStorage.setItem('ohanaToken', token);
  start();
}

function signOut(reason) {
  token = null;
  sessionStorage.removeItem('ohanaToken');
  $('app').classList.add('hidden');
  $('login').classList.remove('hidden');
  $('logout').classList.add('hidden');
  $('who').textContent = '';
  if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
  tabsLoaded = {};
  if (window.Contab) Contab.reset();
  if (reason) toast(reason, true);
}

async function start() {
  try {
    var me = await api('whoami');
    isOwner = me.isOwner;
    $('who').textContent = me.email;
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('logout').classList.remove('hidden');
    showTab(localStorage.getItem('ohanaTab') || 'tvs');
    loadAdmins();
  } catch (e) {
    toast(e.message, true);
  }
}

$('logout').onclick = function () { signOut(); };

/* ---------- Pestañas ---------- */

var tabsLoaded = {};
function showTab(name) {
  if (['tvs', 'contab'].indexOf(name) < 0) name = 'tvs';
  localStorage.setItem('ohanaTab', name);
  document.querySelectorAll('.tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === name); });
  $('tabTvs').classList.toggle('hidden', name !== 'tvs');
  $('tabContab').classList.toggle('hidden', name !== 'contab');
  if (!tabsLoaded[name]) {
    tabsLoaded[name] = true;
    (name === 'tvs' ? loadTvs : Contab.init)().catch(function (e) { tabsLoaded[name] = false; toast(e.message, true); });
  }
}
document.querySelectorAll('.tabs button').forEach(function (b) { b.onclick = function () { showTab(b.dataset.tab); }; });

// Reduce la foto del móvil a 1920 px de lado máximo, en JPEG.
function resizeImage(file) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var scale = Math.min(1, 1920 / Math.max(img.width, img.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = function () { reject(new Error('No se pudo leer la imagen')); };
    img.src = url;
  });
}

// Conecta un selector de archivo con su vista previa y su botón de guardar.
function imagePicker(inputId, previewId, key, saveBtnId) {
  $(inputId).onchange = async function () {
    var f = this.files[0];
    pending[key] = null;
    if (saveBtnId) $(saveBtnId).disabled = true;
    if (!f) return;
    try {
      pending[key] = await resizeImage(f);
      $(previewId).src = pending[key];
      $(previewId).style.display = 'block';
      if (saveBtnId) $(saveBtnId).disabled = false;
    } catch (e) { toast(e.message, true); }
  };
}
/* ---------- Cuentas ---------- */

async function loadAdmins() {
  try {
    var d = await api('listAdmins');
    var html = '<div class="admin-row"><span>' + esc(d.owner) + '</span><span class="muted">propietario</span></div>';
    d.admins.forEach(function (a) {
      html += '<div class="admin-row"><span>' + esc(a) + '</span>' +
        (isOwner ? '<button class="small danger" data-rm="' + esc(a) + '">Quitar</button>' : '') + '</div>';
    });
    $('admins').innerHTML = html;
    $('addAdminForm').classList.toggle('hidden', !isOwner);
  } catch (e) { $('admins').textContent = e.message; }
}

$('admins').onclick = async function (e) {
  var b = e.target.closest('button[data-rm]');
  if (!b || !confirm('¿Quitar acceso a ' + b.dataset.rm + '?')) return;
  try { await api('removeAdmin', { email: b.dataset.rm }); loadAdmins(); }
  catch (err) { toast(err.message, true); }
};

$('addAdminForm').onsubmit = async function (e) {
  e.preventDefault();
  try {
    await api('addAdmin', { email: $('newAdmin').value });
    $('newAdmin').value = '';
    toast('Acceso añadido');
    loadAdmins();
  } catch (err) { toast(err.message, true); }
};

/* ---------- Arranque (se llama desde index.html cuando ya están cargados todos los scripts) ---------- */

function startApp() {
  if (!OHANA_CONFIG.API_URL || !OHANA_CONFIG.CLIENT_ID) {
    $('login').innerHTML = '<h2>Falta configuración</h2><p class="muted">Rellena API_URL y CLIENT_ID en config.js.</p>';
    return;
  }
  initGoogle();
  if (token) start();
}
