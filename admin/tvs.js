// Pestaña TVs: imagen del día, clases específicas e imagen general.

var DOW = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
var data = { especificas: [], dias: {}, porDefecto: null };
var selected = today;
var horas = [];
var pending = { day: null, def: null, esp: null };

async function loadTvs() {
  data = await api('list');
  renderDay();
  renderDefault();
}

/* ---------- Calendario ---------- */

function espOn(date) {
  return data.especificas.filter(function (c) { return c.fecha === date; })
    .sort(function (a, b) { return a.horas[0].localeCompare(b.horas[0]); });
}

function selectDate(iso) {
  selected = iso;
  closeEspForm();
  renderDay();
}

$('prevDay').onclick = function () { selectDate(addDays(selected, -1)); };
$('nextDay').onclick = function () { selectDate(addDays(selected, 1)); };
$('todayBtn').onclick = function () { selectDate(today); };
$('jumpDate').onchange = function () { if (this.value) selectDate(this.value); };

/* ---------- Día seleccionado ---------- */

function renderDay() {
  var diff = Math.round((parseDate(selected) - parseDate(today)) / 86400000);
  var rel = diff === 0 ? 'Hoy' : diff === 1 ? 'Mañana' : diff === -1 ? 'Ayer' : '';
  var opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (selected.slice(0, 4) !== today.slice(0, 4)) opts.year = 'numeric';
  var txt = parseDate(selected).toLocaleDateString('es-ES', opts).replace(/\./g, '').replace(/,/g, '');
  $('dayTitle').innerHTML = rel ? '<b>' + rel + '</b> · ' + esc(txt) : esc(txt.charAt(0).toUpperCase() + txt.slice(1));
  $('todayBtn').classList.toggle('hidden', diff === 0);
  $('jumpDate').value = selected;
  var img = data.dias[selected];
  $('dayPreview').style.display = img ? 'block' : 'none';
  if (img) $('dayPreview').src = img;
  $('dayNone').textContent = img ? '' : (data.porDefecto ? 'Sin imagen del día: se verá la imagen general.' : 'Sin imagen del día: la pantalla estará en negro salvo en las clases específicas.');
  $('dayNone').classList.toggle('hidden', !!img);
  $('dayClear').classList.toggle('hidden', !img);
  $('dayImg').value = '';
  pending.day = null;
  $('daySave').disabled = true;

  var list = espOn(selected);
  $('espList').innerHTML = list.length ? list.map(function (c) {
    return '<div class="cls"><img src="' + esc(c.imagen) + '" alt="">' +
      '<div class="info"><b>' + esc(c.nombre) + '</b><div class="hours">' +
      c.horas.map(function (h) { return '<span class="hour">' + esc(h) + '</span>'; }).join('') + '</div></div>' +
      '<button class="small" data-edit="' + esc(c.id) + '">Editar</button>' +
      '<button class="small danger" data-del="' + esc(c.id) + '">✕</button></div>';
  }).join('') : 'Ninguna.';
}

imagePicker('dayImg', 'dayPreview', 'day', 'daySave');
imagePicker('defImg', 'defPreview', 'def', 'defSave');
imagePicker('eimg', 'epreview', 'esp', null);

$('daySave').onclick = function () {
  if (pending.day) run(this, 'Guardando…', function () { return api('setDia', { fecha: selected, imagen: pending.day }); }, 'Imagen del día guardada');
};
$('dayClear').onclick = function () {
  if (confirm('¿Quitar la imagen del día?')) run(this, 'Quitando…', function () { return api('setDia', { fecha: selected, imagen: null }); }, 'Imagen del día quitada');
};

/* ---------- Clases específicas ---------- */

function renderHoras() {
  $('ehoras').innerHTML = horas.map(function (h) {
    return '<span class="hour">' + h + '<button type="button" data-h="' + h + '" aria-label="Quitar">✕</button></span>';
  }).join('');
}
$('ehoras').onclick = function (e) {
  var b = e.target.closest('button[data-h]');
  if (!b) return;
  horas = horas.filter(function (h) { return h !== b.dataset.h; });
  renderHoras();
};
function addHora() {
  var h = $('ehora').value;
  if (!h) { toast('Elige una hora', true); return false; }
  if (h > '23:00') { toast('La última clase puede empezar a las 23:00', true); return false; }
  if (horas.indexOf(h) < 0) horas.push(h);
  horas.sort();
  $('ehora').value = '';
  renderHoras();
  return true;
}
$('addHora').onclick = addHora;

function openEspForm(c) {
  $('espForm').reset();
  $('eid').value = c ? c.id : '';
  $('enombre').value = c ? c.nombre : '';
  horas = c ? c.horas.slice() : [];
  renderHoras();
  pending.esp = null;
  $('epreview').style.display = c ? 'block' : 'none';
  if (c) $('epreview').src = c.imagen;
  $('espTitle').textContent = c ? 'Editar clase específica' : 'Nueva clase específica';
  $('eimgHint').textContent = c ? '(déjala vacía para mantener la actual)' : '';
  $('espForm').classList.remove('hidden');
  $('addEsp').classList.add('hidden');
  $('espForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function closeEspForm() {
  $('espForm').classList.add('hidden');
  $('addEsp').classList.remove('hidden');
}
$('addEsp').onclick = function () { openEspForm(null); };
$('espCancel').onclick = closeEspForm;

$('espList').onclick = async function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  var c = data.especificas.find(function (x) { return x.id === (b.dataset.edit || b.dataset.del); });
  if (!c) return;
  if (b.dataset.edit) openEspForm(c);
  else if (confirm('¿Borrar "' + c.nombre + '" de este día?')) {
    run(b, '…', function () { return api('deleteEspecifica', { id: c.id }); }, 'Borrada');
  }
};

$('espForm').onsubmit = async function (e) {
  e.preventDefault();
  if ($('ehora').value && !addHora()) return; // hora escrita pero sin pulsar "Añadir hora"
  if (!horas.length) { toast('Añade al menos una hora', true); return; }
  if (!$('eid').value && !pending.esp) { toast('Elige la imagen', true); return; }
  var clase = { id: $('eid').value || null, nombre: $('enombre').value.trim(), fecha: selected, horas: horas, imagen: pending.esp };
  var ok = await run($('espSave'), 'Guardando…', function () { return api('saveEspecifica', { clase: clase }); }, 'Guardada');
  if (ok) closeEspForm();
};

/* ---------- Vaciar ---------- */
$('clearDayBtn').onclick = function () {
  if (confirm('¿Vaciar ' + longDate(selected).toLowerCase() + '? Se borran la imagen del día y sus clases específicas.')) {
    run(this, 'Vaciando…', function () { return api('clearDia', { fecha: selected }); }, 'Día vaciado');
  }
};

/* ---------- Imagen general ---------- */

function renderDefault() {
  var url = data.porDefecto;
  $('defPreview').style.display = url ? 'block' : 'none';
  if (url) $('defPreview').src = url;
  $('defNone').classList.toggle('hidden', !!url);
  $('defClear').classList.toggle('hidden', !url);
  $('defImg').value = '';
  pending.def = null;
  $('defSave').disabled = true;
}
$('defSave').onclick = function () {
  if (pending.def) run(this, 'Guardando…', function () { return api('setDefault', { imagen: pending.def }); }, 'Imagen general guardada');
};
$('defClear').onclick = function () {
  if (confirm('¿Quitar la imagen general?')) run(this, 'Quitando…', function () { return api('setDefault', { imagen: null }); }, 'Imagen general quitada');
};

