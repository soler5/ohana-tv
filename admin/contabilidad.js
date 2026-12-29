// Pestaña Contabilidad.
// - Vista del mes (coaches incluidos): apuntar atletas de cuotas, drop y merch & drinks.
// - Resumen y configuración: solo con la contraseña de contabilidad (la comprueba el servidor).

var Contab = (function () {
  var MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  var MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var TIPOS = { cuota: 'Cuotas', drop: 'Drop', merch: 'Merch & Drinks' };
  var eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

  var now = new Date();
  var st = {
    anio: now.getFullYear(),
    mes: now.getMonth() + 1,     // 1..12
    tipo: 'cuota',
    conceptos: [],
    tienePassword: false,
    movs: [],
    summary: null,
    config: null,
    vista: 'resumen'
  };

  function mesKey(anio, mes) { return anio + '-' + pad(mes); }
  function curKey() { return mesKey(st.anio, st.mes); }
  function concepto(id) { return st.conceptos.filter(function (c) { return c.id === id; })[0]; }
  function mesLabel(key) {
    if (key === '2000-01') return 'siempre';
    var p = key.split('-');
    return MESES_LARGO[+p[1] - 1] + ' ' + p[0];
  }

  /* ---------- Sesión de contabilidad (token del servidor, 30 min) ---------- */

  function getToken() {
    var t = sessionStorage.getItem('accToken');
    var exp = +sessionStorage.getItem('accTokenExp') || 0;
    return t && Date.now() < exp ? t : null;
  }
  function setToken(r) {
    sessionStorage.setItem('accToken', r.token);
    sessionStorage.setItem('accTokenExp', String(Date.now() + (r.segundos - 30) * 1000));
  }
  function clearToken() {
    sessionStorage.removeItem('accToken');
    sessionStorage.removeItem('accTokenExp');
  }

  /* ---------- Carga ---------- */

  async function init() {
    var d = await api('accCatalog');
    st.conceptos = d.conceptos;
    st.tienePassword = d.tienePassword;
    renderYear();
    renderTipos();
    renderAddForm();
    renderLock();
    await loadMonth();
    if (getToken()) showPrivate();
  }

  async function loadMonth() {
    var key = curKey();
    $('accList').innerHTML = '<p class="muted empty">Cargando…</p>';
    var d = await api('accMonth', { mes: key });
    if (key !== curKey()) return; // el usuario ya cambió de mes
    st.movs = d.movimientos;
    renderTipos();
    renderList();
  }

  /* ---------- Año, meses y apartados ---------- */

  function renderYear() {
    $('accYear').textContent = st.anio;
    var cur = now.getFullYear() === st.anio ? now.getMonth() + 1 : 0;
    $('accMonths').innerHTML = MESES.map(function (m, i) {
      var cls = (i + 1 === st.mes ? 'on' : '') + (i + 1 === cur ? ' cur' : '');
      return '<button type="button" data-m="' + (i + 1) + '" class="' + cls + '">' + m + '</button>';
    }).join('');
  }

  function selectMonth(anio, mes) {
    st.anio = anio;
    st.mes = mes;
    renderYear();
    loadMonth().catch(function (e) { toast(e.message, true); });
    if (isPrivateOpen()) {
      if (st.summary && st.summary.anio === String(anio)) renderSummary();
      else loadSummary();
    }
  }

  $('accMonths').onclick = function (e) {
    var b = e.target.closest('button[data-m]');
    if (b) selectMonth(st.anio, +b.dataset.m);
  };
  $('accPrevYear').onclick = function () { selectMonth(st.anio - 1, st.mes); };
  $('accNextYear').onclick = function () { selectMonth(st.anio + 1, st.mes); };

  function renderTipos() {
    document.querySelectorAll('#accTipos button').forEach(function (b) {
      var n = st.movs.filter(function (m) { return m.tipo === b.dataset.tipo; }).length;
      b.classList.toggle('on', b.dataset.tipo === st.tipo);
      b.querySelector('span').textContent = n ? '(' + n + ')' : '';
    });
  }

  $('accTipos').onclick = function (e) {
    var b = e.target.closest('button[data-tipo]');
    if (!b) return;
    st.tipo = b.dataset.tipo;
    renderTipos();
    renderAddForm();
    renderList();
  };

  /* ---------- Añadir ---------- */

  function options(tipo, selectedId) {
    return st.conceptos.filter(function (c) {
      return c.tipo === tipo && (!c.archivado || c.id === selectedId);
    }).map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === selectedId ? ' selected' : '') + '>' + esc(c.nombre) + '</option>';
    }).join('');
  }

  function renderAddForm() {
    var merch = st.tipo === 'merch';
    $('accNombre').placeholder = merch ? 'Nombre de quien compra' : 'Nombre del atleta';
    $('accConcepto').innerHTML = '<option value="">' + (merch ? 'Producto…' : 'Tarifa…') + '</option>' + options(st.tipo);
    $('accTalla').classList.toggle('hidden', !merch);
    $('accActivoWrap').classList.toggle('hidden', merch);
    $('accAddBtn').textContent = 'Añadir';
  }

  $('accAddForm').onsubmit = async function (e) {
    e.preventDefault();
    var nombre = $('accNombre').value.trim();
    if (!nombre) { toast('Escribe el nombre', true); return; }
    if (!$('accConcepto').value) { toast(st.tipo === 'merch' ? 'Elige el producto' : 'Elige la tarifa', true); return; }
    var mov = {
      tipo: st.tipo, mes: curKey(), nombre: nombre, conceptoId: $('accConcepto').value,
      talla: st.tipo === 'merch' ? $('accTalla').value : '',
      activo: st.tipo === 'merch' ? true : $('accActivo').checked
    };
    var btn = $('accAddBtn');
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    try {
      await api('accAdd', { mov: mov });
      toast(nombre + ' añadido a ' + MESES_LARGO[st.mes - 1]);
      $('accNombre').value = '';
      $('accTalla').value = '';
      $('accActivo').checked = true;
      $('accNombre').focus();
      await loadMonth();
      refreshSummarySoon();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Añadir';
    }
  };

  /* ---------- Lista del mes ---------- */

  function renderList() {
    var q = $('accSearch').value.trim().toLowerCase();
    var all = st.movs.filter(function (m) { return m.tipo === st.tipo; });
    var list = all.filter(function (m) { return !q || m.nombre.toLowerCase().indexOf(q) >= 0; });
    var merch = st.tipo === 'merch';
    var activos = all.filter(function (m) { return m.activo; }).length;
    $('accCount').textContent = merch ? all.length + ' ventas'
      : all.length + ' atletas · ' + activos + ' activos';
    if (!list.length) {
      $('accList').innerHTML = '<p class="muted empty">' + (all.length ? 'Nadie con ese nombre.' :
        'Aún no hay nadie apuntado en ' + TIPOS[st.tipo].toLowerCase() + ' de ' + MESES_LARGO[st.mes - 1] + '.') + '</p>';
      return;
    }
    $('accList').innerHTML = list.map(function (m) {
      var n = all.indexOf(m) + 1;
      return '<div class="item' + (!merch && !m.activo ? ' off' : '') + '" data-id="' + esc(m.id) + '">' +
        '<div class="nm"><b data-act="rename">' + esc(m.nombre) + '</b><span>N.º ' + n +
        (merch && m.talla ? ' · Talla ' + esc(m.talla) : '') + '</span></div>' +
        '<select data-act="concepto" aria-label="' + (merch ? 'Producto' : 'Tarifa') + '">' + options(st.tipo, m.conceptoId) + '</select>' +
        (merch ? '' : '<input type="checkbox" data-act="activo" title="Activo en Wodbuster" aria-label="Activo en Wodbuster"' + (m.activo ? ' checked' : '') + '>') +
        '<button type="button" class="small danger" data-act="del" aria-label="Borrar">✕</button></div>';
    }).join('');
  }

  $('accSearch').oninput = renderList;

  function movById(id) { return st.movs.filter(function (m) { return m.id === id; })[0]; }

  async function update(m, cambios, okMsg) {
    try {
      await api('accUpdate', { id: m.id, cambios: cambios });
      Object.keys(cambios).forEach(function (k) { m[k] = cambios[k]; });
      if (okMsg) toast(okMsg);
      refreshSummarySoon();
    } catch (e) {
      toast(e.message, true);
    }
    renderList();
  }

  $('accList').onchange = function (e) {
    var item = e.target.closest('.item');
    if (!item) return;
    var m = movById(item.dataset.id);
    if (e.target.dataset.act === 'activo') update(m, { activo: e.target.checked }, m.nombre + (e.target.checked ? ': activo' : ': inactivo'));
    if (e.target.dataset.act === 'concepto') update(m, { conceptoId: e.target.value }, 'Cambiado a ' + concepto(e.target.value).nombre);
  };

  $('accList').onclick = async function (e) {
    var el = e.target.closest('[data-act]');
    var item = e.target.closest('.item');
    if (!el || !item) return;
    var m = movById(item.dataset.id);
    if (el.dataset.act === 'rename') {
      var nuevo = prompt('Nombre', m.nombre);
      if (nuevo && nuevo.trim() && nuevo.trim() !== m.nombre) update(m, { nombre: nuevo.trim() }, 'Nombre cambiado');
    }
    if (el.dataset.act === 'del') {
      if (!confirm('¿Borrar a ' + m.nombre + ' de ' + MESES_LARGO[st.mes - 1] + '?')) return;
      el.disabled = true;
      try {
        await api('accDelete', { id: m.id });
        st.movs = st.movs.filter(function (x) { return x.id !== m.id; });
        toast('Borrado');
        renderTipos();
        renderList();
        refreshSummarySoon();
      } catch (err) { toast(err.message, true); el.disabled = false; }
    }
  };

  /* ---------- Contraseña ---------- */

  function renderLock() {
    var open = isPrivateOpen();
    $('accLockCard').classList.toggle('hidden', open);
    $('accPrivate').classList.toggle('hidden', !open);
    var crear = !st.tienePassword;
    $('accUnlockForm').classList.toggle('hidden', crear);
    $('accCreatePassForm').classList.toggle('hidden', !crear || !isOwner);
    $('accLockMsg').textContent = crear
      ? (isOwner ? 'Todavía no hay contraseña de contabilidad. Créala para proteger totales, gráficas, tarifas y precios.'
        : 'Todavía no hay contraseña de contabilidad. El propietario debe crearla.')
      : 'Totales, gráficas, tarifas y precios. Necesita la contraseña de contabilidad.';
  }

  function isPrivateOpen() { return !!getToken(); }

  $('accUnlockForm').onsubmit = async function (e) {
    e.preventDefault();
    var btn = this.querySelector('button');
    btn.disabled = true;
    try {
      setToken(await api('accUnlock', { password: $('accPass').value }));
      $('accPass').value = '';
      showPrivate();
    } catch (err) { toast(err.message, true); }
    btn.disabled = false;
  };

  $('accCreatePassForm').onsubmit = async function (e) {
    e.preventDefault();
    var a = $('accNewPass1').value, b = $('accNewPass2').value;
    if (a.length < 6) { toast('Mínimo 6 caracteres', true); return; }
    if (a !== b) { toast('Las contraseñas no coinciden', true); return; }
    try {
      setToken(await api('accSetPassword', { nueva: a }));
      st.tienePassword = true;
      $('accNewPass1').value = $('accNewPass2').value = '';
      toast('Contraseña creada');
      showPrivate();
    } catch (err) { toast(err.message, true); }
  };

  $('accChangePassForm').onsubmit = async function (e) {
    e.preventDefault();
    var a = $('accChPass1').value, b = $('accChPass2').value;
    if (a.length < 6) { toast('Mínimo 6 caracteres', true); return; }
    if (a !== b) { toast('Las contraseñas no coinciden', true); return; }
    try {
      setToken(await api('accSetPassword', { nueva: a, token: getToken() }));
      $('accChPass1').value = $('accChPass2').value = '';
      toast('Contraseña cambiada');
    } catch (err) { toast(err.message, true); }
  };

  $('accLockBtn').onclick = function () {
    var t = getToken();
    if (t) api('accLock', { token: t }).catch(function () {});
    lock();
  };

  function lock() {
    clearToken();
    st.summary = st.config = null;
    $('accResumen').innerHTML = '';
    $('accConfigLists').innerHTML = '';
    renderLock();
  }

  function showPrivate() {
    renderLock();
    showVista(st.vista);
    $('accPrivate').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function showVista(v) {
    st.vista = v;
    document.querySelectorAll('#accPrivTabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === v); });
    $('accResumen').classList.toggle('hidden', v !== 'resumen');
    $('accConfig').classList.toggle('hidden', v !== 'config');
    if (v === 'resumen') loadSummary();
    else loadConfig();
  }

  $('accPrivTabs').onclick = function (e) {
    var b = e.target.closest('button[data-v]');
    if (b) showVista(b.dataset.v);
  };

  /* ---------- Resumen ---------- */

  var refreshTimer = null;
  function refreshSummarySoon() {
    if (!isPrivateOpen() || st.vista !== 'resumen') return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(loadSummary, 600);
  }

  async function loadSummary() {
    if (!isPrivateOpen()) return;
    if (!st.summary) $('accResumen').innerHTML = '<p class="muted">Cargando resumen…</p>';
    try {
      st.summary = await api('accSummary', { token: getToken(), anio: String(st.anio) });
      renderSummary();
    } catch (e) { if (isPrivateOpen()) toast(e.message, true); }
  }

  function delta(cur, prev) {
    if (!prev) return cur ? 'sin datos del mes anterior' : '';
    var d = (cur - prev) / prev * 100;
    return (d >= 0 ? '▲ +' : '▼ ') + d.toFixed(0) + ' % vs. mes anterior';
  }

  function renderSummary() {
    var s = st.summary;
    var mm = s.meses[st.mes - 1];
    var prev = st.mes > 1 ? s.meses[st.mes - 2].total : 0;
    var nombreMes = MESES_LARGO[st.mes - 1];
    var max = Math.max.apply(null, s.meses.map(function (x) { return x.total; })) || 1;

    var html = '<div class="viz">';
    html += '<div class="kpis">' +
      kpi('Total ' + s.anio, eur.format(s.total), '') +
      kpi('Total ' + nombreMes, eur.format(mm.total), st.mes > 1 ? delta(mm.total, prev) : '') +
      kpi('Atletas con cuota', mm.n.cuota, mm.activos + ' activos (cuotas y drop)') +
      kpi('Drop y merch', mm.n.drop + ' drop · ' + mm.n.merch + ' ventas', '', true) +
      '</div>';

    // Barras apiladas por mes
    html += '<div class="legend"><span><i style="background:var(--s-cuota)"></i>Cuotas</span>' +
      '<span><i style="background:var(--s-drop)"></i>Drop</span><span><i style="background:var(--s-merch)"></i>Merch &amp; Drinks</span>' +
      '<span>· máx. ' + eur.format(max) + '</span></div>';
    html += '<div class="bars" id="accBars">' + s.meses.map(function (x, i) {
      function seg(t) {
        var h = x.porTipo[t] / max * 100;
        return h > 0 ? '<div class="seg-b" style="height:calc(' + h.toFixed(2) + '% - 2px);background:var(--s-' + t + ')"></div>' : '';
      }
      return '<div class="bar' + (i + 1 === st.mes ? ' sel' : '') + '" data-m="' + (i + 1) + '" role="button" aria-label="' +
        MESES_LARGO[i] + ': ' + eur.format(x.total) + '">' + seg('cuota') + seg('drop') + seg('merch') + '</div>';
    }).join('') + '</div>';
    html += '<div class="barlabels">' + MESES.map(function (m, i) {
      return '<span class="' + (i + 1 === st.mes ? 'sel' : '') + '">' + m.charAt(0) + '</span>';
    }).join('') + '</div>';

    // Detalle del mes
    ['cuota', 'drop', 'merch'].forEach(function (t) {
      // En cuotas se ven todas las tarifas (también las de 0); en drop y merch solo lo vendido.
      var rows = mm.conceptos.filter(function (c) { return c.tipo === t && (t === 'cuota' || c.n > 0); });
      html += '<h3>' + TIPOS[t] + ' · ' + nombreMes + '</h3><table class="det"><thead><tr><th>' +
        (t === 'merch' ? 'Producto' : 'Tarifa') + '</th><th class="n">' + (t === 'merch' ? 'Uds.' : 'Atletas') +
        '</th><th class="n">Precio</th><th class="n">Importe</th></tr></thead><tbody>' +
        rows.map(function (c) {
          return '<tr class="' + (c.n ? '' : 'zero') + '"><td>' + esc(c.nombre) + '</td><td class="n">' + c.n + '</td><td class="n">' +
            eur.format(c.precio) + '</td><td class="n">' + eur.format(c.importe) + '</td></tr>';
        }).join('') +
        (rows.length ? '' : '<tr class="zero"><td colspan="4">Nada este mes</td></tr>') +
        '<tr class="tot"><td>Total</td><td class="n">' + mm.n[t] + '</td><td></td><td class="n">' + eur.format(mm.porTipo[t]) + '</td></tr>' +
        '</tbody></table>';
    });

    // Reparto de tarifas de cuotas
    var cuotas = mm.conceptos.filter(function (c) { return c.tipo === 'cuota'; });
    var maxN = Math.max.apply(null, cuotas.map(function (c) { return c.n; })) || 1;
    html += '<h3>Atletas por tarifa · ' + nombreMes + '</h3><div class="dist">' + cuotas.map(function (c) {
      return '<span>' + esc(c.nombre) + '</span><div class="track"><div class="fill" style="width:' + (c.n / maxN * 100).toFixed(1) +
        '%' + (c.n ? '' : ';background:transparent') + '"></div></div><span class="v">' + c.n + '</span>';
    }).join('') + '</div>';

    html += '</div>';
    $('accResumen').innerHTML = html;
  }

  function kpi(label, value, sub, txt) {
    return '<div class="kpi"><small>' + esc(label) + '</small><b' + (txt ? ' class="txt"' : '') + '>' + esc(value) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>';
  }

  // Tocar o pasar por una barra: muestra el desglose y selecciona el mes.
  $('accResumen').onclick = function (e) {
    var b = e.target.closest('.bar');
    if (b) selectMonth(st.anio, +b.dataset.m);
  };
  $('accResumen').onmouseover = function (e) {
    var b = e.target.closest('.bar');
    var old = $('accTip');
    if (old) old.remove();
    if (!b || !st.summary) return;
    var x = st.summary.meses[+b.dataset.m - 1];
    var tip = document.createElement('div');
    tip.className = 'tip';
    tip.id = 'accTip';
    tip.innerHTML = '<b>' + MESES_LARGO[+b.dataset.m - 1] + ': ' + eur.format(x.total) + '</b><br>Cuotas ' + eur.format(x.porTipo.cuota) +
      '<br>Drop ' + eur.format(x.porTipo.drop) + '<br>Merch ' + eur.format(x.porTipo.merch);
    var bars = $('accBars');
    tip.style.left = (b.offsetLeft + b.offsetWidth / 2) + 'px';
    tip.style.top = '0px';
    bars.appendChild(tip);
    var left = b.offsetLeft + b.offsetWidth / 2;
    var half = tip.offsetWidth / 2;
    tip.style.left = Math.min(Math.max(left, half), bars.offsetWidth - half) + 'px';
  };
  $('accResumen').onmouseleave = function () { var t = $('accTip'); if (t) t.remove(); };

  /* ---------- Configuración: tarifas y productos ---------- */

  async function loadConfig() {
    if (!isPrivateOpen()) return;
    if (!st.config) $('accConfigLists').innerHTML = '<p class="muted">Cargando…</p>';
    try {
      st.config = (await api('accConfig', { token: getToken() })).conceptos;
      renderConfig();
    } catch (e) { if (isPrivateOpen()) toast(e.message, true); }
  }

  function priceNow(c) {
    var key = mesKey(now.getFullYear(), now.getMonth() + 1), p = 0;
    c.precios.forEach(function (h) { if (h.desde <= key) p = h.precio; });
    return p;
  }

  var editing = null;

  function renderConfig() {
    var html = '';
    ['cuota', 'drop', 'merch'].forEach(function (t) {
      html += '<h3>' + (t === 'merch' ? 'Productos de Merch & Drinks' : 'Tarifas de ' + TIPOS[t].toLowerCase()) + '</h3><div class="cfg">';
      st.config.filter(function (c) { return c.tipo === t; }).forEach(function (c) {
        var futuros = c.precios.filter(function (h) { return h.desde > mesKey(now.getFullYear(), now.getMonth() + 1); });
        html += '<div class="item' + (c.archivado ? ' arch' : '') + '"><div class="nm"><b>' + esc(c.nombre) + '</b><span>' +
          (c.archivado ? 'Retirado · ' : '') + (futuros.length ? 'Desde ' + mesLabel(futuros[0].desde) + ': ' + eur.format(futuros[0].precio) : '') +
          '</span></div><span class="price">' + eur.format(priceNow(c)) + '</span>' +
          '<button type="button" class="small" data-edit="' + esc(c.id) + '">Editar</button></div>';
        if (editing === c.id) html += editForm(c);
      });
      html += '</div>';
      if (editing === 'new-' + t) {
        html += '<form class="cfgform" data-new="' + t + '"><input type="text" name="nombre" placeholder="Nombre" maxlength="40" required>' +
          '<input type="text" name="precio" inputmode="decimal" placeholder="Precio en €" required>' +
          '<div class="row"><button type="submit" class="primary">Añadir</button><button type="button" data-cancel>Cancelar</button></div></form>';
      } else {
        html += '<div class="actions" style="margin-top:4px"><button type="button" class="small" data-add="' + t + '">+ Añadir ' +
          (t === 'merch' ? 'producto' : 'tarifa') + '</button></div>';
      }
    });
    $('accConfigLists').innerHTML = html;
  }

  function editForm(c) {
    var def = mesKey(st.anio, st.mes);
    return '<form class="cfgform" data-id="' + esc(c.id) + '">' +
      '<label>Nombre</label><input type="text" name="nombre" maxlength="40" value="' + esc(c.nombre) + '">' +
      '<label>Nuevo precio (déjalo vacío si no cambia)</label>' +
      '<div class="row"><input type="text" name="precio" inputmode="decimal" placeholder="€" class="grow">' +
      '<input type="month" name="desde" value="' + def + '" class="grow" aria-label="Desde el mes"></div>' +
      '<div class="hist">Precios: ' + c.precios.map(function (h) {
        return eur.format(h.precio) + ' (' + (h.desde === '2000-01' ? 'inicial' : 'desde ' + mesLabel(h.desde)) + ')' +
          (c.precios.length > 1 ? '<button type="button" data-delprice="' + h.desde + '" aria-label="Borrar este precio">✕</button>' : '');
      }).join(' · ') + '</div>' +
      '<label class="check" style="margin-top:6px"><input type="checkbox" name="archivado"' + (c.archivado ? ' checked' : '') +
      '> Retirada (ya no se puede elegir al apuntar)</label>' +
      '<div class="row"><button type="submit" class="primary">Guardar</button><button type="button" data-cancel>Cancelar</button></div></form>';
  }

  $('accConfigLists').onclick = async function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.edit) { editing = editing === b.dataset.edit ? null : b.dataset.edit; renderConfig(); }
    if (b.dataset.add) { editing = 'new-' + b.dataset.add; renderConfig(); }
    if ('cancel' in b.dataset) { editing = null; renderConfig(); }
    if (b.dataset.delprice) {
      var id = b.closest('form').dataset.id;
      if (!confirm('¿Borrar el precio que empieza en ' + mesLabel(b.dataset.delprice) + '?')) return;
      try {
        await api('accDeletePrecio', { token: getToken(), id: id, desde: b.dataset.delprice });
        toast('Precio borrado');
        await afterConfigChange();
      } catch (err) { toast(err.message, true); }
    }
  };

  $('accConfigLists').onsubmit = async function (e) {
    e.preventDefault();
    var f = e.target, btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      if (f.dataset.new) {
        await api('accSaveConcepto', { token: getToken(), concepto: { tipo: f.dataset.new, nombre: f.nombre.value, precio: f.precio.value } });
        toast('Añadido');
      } else {
        var c = st.config.filter(function (x) { return x.id === f.dataset.id; })[0];
        if (f.nombre.value.trim() !== c.nombre || f.archivado.checked !== c.archivado) {
          await api('accSaveConcepto', { token: getToken(), concepto: { id: c.id, nombre: f.nombre.value, archivado: f.archivado.checked } });
        }
        if (f.precio.value.trim()) {
          if (!f.desde.value) throw new Error('Elige desde qué mes vale el precio');
          await api('accSetPrecio', { token: getToken(), id: c.id, precio: f.precio.value, desde: f.desde.value });
        }
        toast('Guardado');
      }
      editing = null;
      await afterConfigChange();
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
    }
  };

  async function afterConfigChange() {
    st.summary = null;
    await loadConfig();
    var d = await api('accCatalog');
    st.conceptos = d.conceptos;
    renderAddForm();
    renderList();
  }

  return {
    init: init,
    onLocked: function () { if (getToken() || !$('accPrivate').classList.contains('hidden')) { lock(); toast('La sesión de contabilidad ha caducado', true); } },
    reset: function () { clearToken(); st.summary = st.config = null; }
  };
})();
