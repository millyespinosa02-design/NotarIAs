/* =====================================================================
   NotarIAs: conexión con la base de datos (Supabase)
   - Si /api/config no entrega llaves (por ejemplo al abrir index.html
     directo en el navegador), la app sigue en modo demostración.
   - Con llaves: inicio de sesión real, una notaría por cuenta, y todo lo
     que se captura se guarda en la base (clientes, escrituras, avisos,
     seguimiento, coincidencias, capacitación y bitácora).
   ===================================================================== */
(() => {
  const T = window.NT;
  if (!T) return;
  const { S, CL, E, AV, BIT, COINC, ASU, CAP, NOT, USERS, ROLEUSER, ROLES, render, toast, esc, ic, logo, iso } = T;
  const $ = s => document.querySelector(s);
  const SUPABASE_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';

  // Copia de los datos ficticios para sembrar una notaría de ejemplo.
  const SEMILLA = JSON.parse(JSON.stringify({ CL, E, AV, COINC, ASU, CAP }));

  const NB = (window.NB = {
    on: false, sb: null, user: null, nid: null, rol: null,
    pantalla: 'cargando', // cargando | login | crear
    modo: 'entrar',       // entrar | crear-cuenta
    msg: '', ocupado: false,
    last: new Map(), bitGuardada: new WeakSet(), timer: null, guardando: false, otraVez: false, avisoError: 0,
  });

  // ---------- colecciones que se guardan ----------
  const capId = c => `${c.u}|${c.curso}|${c.f}`;
  const COLS = [
    { arr: CL, tabla: 'clientes', key: c => c.id, fila: c => ({ id: c.id, tipo: c.tipo, nombre: c.nombre, rfc: c.rfc || null, curp: c.curp || null }) },
    { arr: E, tabla: 'escrituras', key: e => String(e.num), fila: e => ({ num: e.num, acto: e.tipo, fecha_firma: e.firma || null, estado: e.estado, valor: Number(e.valor) || 0 }) },
    { arr: AV, tabla: 'avisos', key: a => a.id, fila: a => ({ id: a.id, num: a.num, mes: a.mes, estado: a.estado, folio: a.folio || null }) },
    { arr: COINC, tabla: 'registros', col: 'coincidencias', key: k => k.id, fila: k => ({ coleccion: 'coincidencias', id: k.id }) },
    { arr: ASU, tabla: 'registros', col: 'seguimiento', key: a => a.id, fila: a => ({ coleccion: 'seguimiento', id: a.id }) },
    { arr: CAP, tabla: 'registros', col: 'capacitacion', key: capId, fila: c => ({ coleccion: 'capacitacion', id: capId(c) }) },
  ];
  const lk = (c, k) => `${c.tabla}:${c.col || ''}:${k}`;
  const reemplazar = (arr, items) => { arr.length = 0; items.forEach(x => arr.push(x)); };
  const iniciales = n => (n || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

  // ---------- arranque ----------
  async function init() {
    let cfg = {};
    try {
      const r = await fetch('/api/config', { cache: 'no-store' });
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) cfg = await r.json();
    } catch (e) { /* sin servidor: modo demo */ }
    if (!cfg.url || !cfg.key) return; // modo demostración
    try { await cargarScript(SUPABASE_CDN); } catch (e) { console.error('No cargó Supabase', e); return; }
    NB.sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
    NB.on = true;
    S.auth = false;
    location.hash = '';
    render();
    const { data } = await NB.sb.auth.getSession();
    if (data.session) await despuesDeEntrar(data.session.user);
    else { NB.pantalla = 'login'; render(); }
  }
  function cargarScript(src) {
    return new Promise((ok, mal) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
  }

  // ---------- pantallas de acceso ----------
  NB.vLogin = () => {
    const pie = `<p class="small muted" style="text-align:center;margin-top:12px">${ic('lock')} Conectado a la base de datos de NotarIAs. Cada notaría solo ve sus propios datos.</p>`;
    const err = NB.msg ? `<p class="err" style="margin-top:8px">${esc(NB.msg)}</p>` : '';
    if (NB.pantalla === 'cargando') return `<div class="auth"><div class="card">${logo('logo')}<p class="muted" style="text-align:center">Conectando…</p></div></div>`;
    if (NB.pantalla === 'crear') return `<div class="auth"><div class="card">${logo('logo')}<h1 style="text-align:center;font-size:22px">Da de alta tu notaría</h1>
      <p class="muted" style="text-align:center">Tu cuenta (${esc(NB.user.email)}) todavía no pertenece a ninguna notaría. Créala y quedarás como notario titular. Si tu notaría ya usa NotarIAs, pide al titular que te invite con este correo.</p>
      <form data-form="nb-crear" class="grid" style="gap:12px;margin-top:8px">
        <label class="f">Tu nombre completo<input class="inp" id="nbnom" required autocomplete="name"></label>
        <div class="fg"><label class="f">Número de notaría<input class="inp" id="nbnum" inputmode="numeric" required value="27"></label>
        <label class="f">Entidad federativa<input class="inp" id="nbent" required value="Jalisco"></label></div>
        <label class="f">Municipio<input class="inp" id="nbmun" required value="Zapopan"></label>
        <label class="f">Nombre del notario titular<input class="inp" id="nbtit" required></label>
        <label class="chk"><input type="checkbox" id="nbsem" checked> Cargar los datos ficticios de ejemplo (25 clientes, 40 escrituras, 12 avisos) para probar</label>
        <button class="btn p sso" type="submit" ${NB.ocupado ? 'disabled' : ''}>${NB.ocupado ? 'Creando…' : 'Crear notaría'}</button>${err}
      </form><div class="row" style="justify-content:center;margin-top:8px"><button class="btn q sm" data-nb="salir">${ic('out')}Usar otra cuenta</button></div>${pie}</div></div>`;
    const crear = NB.modo === 'crear-cuenta';
    return `<div class="auth"><div class="card">${logo('logo')}<h1 style="text-align:center;font-size:24px">Tu notaría, al día</h1>
      <p class="muted" style="text-align:center">${crear ? 'Crea tu cuenta con tu correo de trabajo.' : 'Entra con tu correo de trabajo y contraseña.'}</p>
      <form data-form="nb-login" class="grid" style="gap:12px;margin-top:8px">
        <label class="f">Correo de trabajo<input class="inp" type="email" id="nbmail" autocomplete="email" required></label>
        <label class="f">Contraseña<input class="inp" type="password" id="nbpass" autocomplete="${crear ? 'new-password' : 'current-password'}" minlength="8" required></label>
        <button class="btn p sso" type="submit" ${NB.ocupado ? 'disabled' : ''}>${NB.ocupado ? 'Un momento…' : crear ? 'Crear cuenta' : 'Entrar'}</button>${err}
      </form>
      <div class="row" style="justify-content:center;margin-top:12px"><button class="btn q sm" data-nb="modo">${crear ? '¿Ya tienes cuenta? Entra' : '¿Primera vez? Crea tu cuenta'}</button>
      <button class="btn q sm" data-act="tema">${ic(document.documentElement.dataset.tema === 'claro' ? 'moon' : 'sun')}Tema</button></div>${pie}</div></div>`;
  };

  NB.menuUser = () => `<div class="demo" style="margin-bottom:8px">${ic('lock')} ${esc(NB.user ? NB.user.email : '')}<br>${esc(ROLES[NB.rol] || '')} · Notaría ${esc(NOT.n27.num)}</div>${NB.rol === 'titular' ? `<a class="mi" href="#configuracion-usuarios">${ic('users')}Invitar a mi equipo</a>` : ''}`;

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-nb]');
    if (!b) return;
    ev.preventDefault();
    if (b.dataset.nb === 'modo') { NB.modo = NB.modo === 'entrar' ? 'crear-cuenta' : 'entrar'; NB.msg = ''; render(); }
    if (b.dataset.nb === 'salir') NB.salir();
  });

  document.addEventListener('submit', async ev => {
    const f = ev.target.dataset.form;
    if (f !== 'nb-login' && f !== 'nb-crear') return;
    ev.preventDefault();
    if (NB.ocupado) return;
    // leer el formulario antes de volver a dibujar la pantalla
    const v = id => { const el = $('#' + id); return el ? (el.type === 'checkbox' ? el.checked : el.value.trim()) : ''; };
    const F = { mail: v('nbmail'), pass: $('#nbpass') ? $('#nbpass').value : '', nom: v('nbnom'), num: v('nbnum'), ent: v('nbent'), mun: v('nbmun'), tit: v('nbtit'), sem: v('nbsem') };
    NB.msg = ''; NB.ocupado = true; render();
    try {
      if (f === 'nb-login') {
        const email = F.mail, password = F.pass;
        const r = NB.modo === 'crear-cuenta' ? await NB.sb.auth.signUp({ email, password }) : await NB.sb.auth.signInWithPassword({ email, password });
        if (r.error) throw r.error;
        if (!r.data.session) { NB.ocupado = false; NB.modo = 'entrar'; NB.msg = 'Te enviamos un correo para confirmar tu cuenta. Confírmala y vuelve a entrar.'; render(); return; }
        NB.ocupado = false;
        await despuesDeEntrar(r.data.session.user);
      } else {
        const r = await NB.sb.rpc('crear_notaria', { p_numero: parseInt(F.num, 10), p_entidad: F.ent, p_municipio: F.mun, p_titular: F.tit, p_nombre: F.nom });
        if (r.error) throw r.error;
        NB.nid = r.data;
        if (F.sem) await sembrarEjemplo();
        NB.ocupado = false;
        await despuesDeEntrar(NB.user);
      }
    } catch (e) {
      NB.ocupado = false; NB.msg = traducir(e); render();
    }
  });

  function traducir(e) {
    const m = (e && (e.message || e.error_description)) || String(e);
    if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
    if (/already registered|already exists/i.test(m)) return 'Ese correo ya tiene cuenta. Usa "Entra".';
    if (/Password should be/i.test(m)) return 'La contraseña debe tener al menos 8 caracteres.';
    if (/Email not confirmed/i.test(m)) return 'Falta confirmar tu correo. Revisa tu bandeja de entrada.';
    if (/row-level security|permission denied/i.test(m)) return 'Tu rol no tiene permiso para guardar este cambio.';
    return m;
  }

  // ---------- después de iniciar sesión: cargar la notaría ----------
  async function despuesDeEntrar(user) {
    NB.user = user;
    const nombre = (user.user_metadata && user.user_metadata.nombre) || null;
    await NB.sb.rpc('aceptar_invitaciones', { p_nombre: nombre });
    const { data: mem, error } = await NB.sb.from('miembros').select('notaria_id, rol, nombre, correo, notarias(*)').eq('user_id', user.id).eq('activo', true).order('created_at');
    if (error) { NB.pantalla = 'login'; NB.msg = traducir(error); render(); return; }
    if (!mem.length) { NB.pantalla = 'crear'; render(); return; }
    const m = mem[0]; // primera versión: una notaría por cuenta
    NB.nid = m.notaria_id; NB.rol = m.rol;
    await cargarDatos(m.notarias);
    S.role = m.rol; S.auth = true; S.mfa = true; S.notaria = 'n27'; S.privacidad = false; S.today = iso(new Date());
    T.log('Iniciar sesión', 'Acceso', user.email);
    location.hash = 'tablero';
    render();
  }

  async function traerTodo(tabla, extra) {
    const out = []; const paso = 1000;
    for (let i = 0; ; i += paso) {
      let q = NB.sb.from(tabla).select('*').eq('notaria_id', NB.nid);
      if (extra) q = extra(q);
      const { data, error } = await q.range(i, i + paso - 1);
      if (error) { if (/row-level|permission/i.test(error.message)) return out; throw error; }
      out.push(...data);
      if (data.length < paso) return out;
    }
  }

  async function cargarDatos(n) {
    // notaría
    Object.assign(NOT.n27, { num: n.numero, ent: n.entidad, mun: n.municipio, titular: n.titular || '', rfc: n.rfc || '', clave: n.clave_sujeto || '', dom: n.domicilio || '', tel: n.telefono || '' });
    if (n.config && typeof n.config.doble === 'boolean') S.doble = n.config.doble;
    // personas de la notaría
    const miembros = await traerTodo('miembros');
    miembros.forEach(m => { USERS[m.user_id] = { n: m.nombre || m.correo, ini: iniciales(m.nombre || m.correo), mail: m.correo || '', prov: 'Correo', rol: m.rol, real: true }; });
    ROLEUSER[NB.rol] = NB.user.id;
    // expedientes
    const [cl, es, av, rg, bt] = await Promise.all([
      traerTodo('clientes'), traerTodo('escrituras', q => q.order('num')), traerTodo('avisos'), traerTodo('registros'),
      traerTodo('bitacora', q => q.order('fecha', { ascending: false }).limit(1000)),
    ]);
    reemplazar(CL, cl.map(r => r.datos));
    reemplazar(E, es.map(r => r.datos));
    reemplazar(AV, av.map(r => r.datos));
    reemplazar(COINC, rg.filter(r => r.coleccion === 'coincidencias').map(r => r.datos));
    reemplazar(ASU, rg.filter(r => r.coleccion === 'seguimiento').map(r => r.datos));
    reemplazar(CAP, rg.filter(r => r.coleccion === 'capacitacion').map(r => r.datos));
    // bitácora
    reemplazar(BIT, bt.map(b => {
      if (b.user_id && !USERS[b.user_id]) USERS[b.user_id] = { n: b.usuario || 'Usuario', ini: iniciales(b.usuario), mail: '', prov: 'Correo', rol: 'auditor' };
      return { f: fechaLocal(b.fecha), u: b.user_id || NB.user.id, acc: b.accion, mod: b.modulo || '', reg: b.registro || '', antes: b.antes || '', despues: b.despues || '', ip: b.ip || '' };
    }));
    BIT.forEach(b => NB.bitGuardada.add(b));
    // lo que vino de la base ya está guardado
    NB.last.clear();
    COLS.forEach(c => c.arr.forEach(x => NB.last.set(lk(c, c.key(x)), JSON.stringify(x))));
  }
  const fechaLocal = t => { const d = new Date(t); return `${iso(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  async function sembrarEjemplo() {
    const tmp = { CL: SEMILLA.CL, E: SEMILLA.E, AV: SEMILLA.AV, COINC: SEMILLA.COINC, ASU: SEMILLA.ASU, CAP: SEMILLA.CAP };
    const arrs = [tmp.CL, tmp.E, tmp.AV, tmp.COINC, tmp.ASU, tmp.CAP];
    for (let i = 0; i < COLS.length; i++) {
      const c = COLS[i];
      const filas = arrs[i].map(x => Object.assign({ notaria_id: NB.nid, datos: x }, c.fila(x)));
      if (!filas.length) continue;
      const { error } = await NB.sb.from(c.tabla).insert(filas);
      if (error) throw error;
    }
    await NB.sb.from('bitacora').insert({ notaria_id: NB.nid, accion: 'Importar', modulo: 'Configuración', registro: 'Datos ficticios de ejemplo' });
  }

  // ---------- guardar cambios ----------
  // Después de cada acción la app vuelve a dibujar la pantalla; aquí se
  // comparan los registros con la última versión guardada y se envían
  // solo los que cambiaron.
  NB.sync = () => { if (!NB.on || !NB.nid || !S.auth) return; clearTimeout(NB.timer); NB.timer = setTimeout(guardar, 500); };

  async function guardar() {
    if (NB.guardando) { NB.otraVez = true; return; }
    NB.guardando = true;
    try {
      // bitácora primero (solo agregar)
      const nuevas = BIT.filter(b => !NB.bitGuardada.has(b)).reverse();
      if (nuevas.length) {
        nuevas.forEach(b => NB.bitGuardada.add(b));
        const { data, error } = await NB.sb.from('bitacora').insert(nuevas.map(b => ({ notaria_id: NB.nid, accion: b.acc, modulo: b.mod, registro: b.reg, antes: b.antes, despues: b.despues }))).select('fecha, ip');
        if (error) avisar(error);
        else data.forEach((d, i) => { nuevas[i].ip = d.ip || ''; nuevas[i].f = fechaLocal(d.fecha); });
      }
      // expedientes
      const porTabla = {};
      COLS.forEach(c => c.arr.forEach(x => {
        const k = lk(c, c.key(x)); const j = JSON.stringify(x);
        if (NB.last.get(k) === j) return;
        (porTabla[c.tabla] = porTabla[c.tabla] || []).push({ k, j, fila: Object.assign({ notaria_id: NB.nid, datos: JSON.parse(j) }, c.fila(x)) });
      }));
      for (const [tabla, items] of Object.entries(porTabla)) {
        const onConflict = { clientes: 'notaria_id,id', escrituras: 'notaria_id,num', avisos: 'notaria_id,id', registros: 'notaria_id,coleccion,id' }[tabla];
        const { error } = await NB.sb.from(tabla).upsert(items.map(i => i.fila), { onConflict });
        items.forEach(i => NB.last.set(i.k, i.j)); // no reintentar en bucle
        if (error) avisar(error);
      }
      // configuración de la notaría (solo titular)
      if (NB.rol === 'titular') {
        const cfg = JSON.stringify({ doble: S.doble });
        if (NB.lastCfg && NB.lastCfg !== cfg) { const { error } = await NB.sb.from('notarias').update({ config: JSON.parse(cfg) }).eq('id', NB.nid); if (error) avisar(error); }
        NB.lastCfg = cfg;
      }
    } catch (e) { avisar(e); }
    NB.guardando = false;
    if (NB.otraVez) { NB.otraVez = false; guardar(); }
  }
  function avisar(e) {
    console.error('NotarIAs: no se guardó', e);
    if (Date.now() - NB.avisoError > 5000) { NB.avisoError = Date.now(); toast(`${ic('alert')} No se guardó en la base: ${esc(traducir(e))}`, 'at'); }
  }

  // ---------- invitaciones y salida ----------
  NB.invitar = async (correo, rol) => {
    const { error } = await NB.sb.from('invitaciones').insert({ notaria_id: NB.nid, correo: correo.trim().toLowerCase(), rol });
    if (error) { toast(`${ic('alert')} ${esc(/duplicate|unique/i.test(error.message) ? 'Ese correo ya estaba invitado.' : traducir(error))}`, 'at'); return; }
    T.log('Invitar', 'Configuración', correo, '', ROLES[rol]);
    T.closeModal();
    toast(`${ic('check')} Listo. Pide a ${esc(correo)} que cree su cuenta en NotarIAs con ese correo: entrará como ${esc(ROLES[rol].toLowerCase())}.`);
    render();
  };

  NB.salir = async () => {
    try { if (NB.nid && S.auth) { T.log('Cerrar sesión', 'Acceso', NB.user.email); clearTimeout(NB.timer); await guardar(); } await NB.sb.auth.signOut(); } catch (e) { /* nada */ }
    location.hash = '';
    location.reload();
  };

  init();
})();
