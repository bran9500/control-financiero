// ===================== Journal: analiza el historial (XLS) que exportas de Pocket Option =====================
// Usa las utilidades del Diario (money, smoney, pct, cls, esc, toast, num, render, sheet, renderSheet…).
// Los datos van aparte en 'journal-data' y entran solos en el respaldo completo de la app.
const JKEY = 'journal-data';
const JDEF = { from: '', tz: 0, maxLoss: 0, maxLossStreak: 0, maxOps: 0, rule: '', capital: 0, mgMult: 1.6, mgGap: 300 };
const JTAGS = ['😴 Cansado', '😤 Ganas de recuperar', '😌 Tranquilo', '⏱ Apurado', '📱 Distraído', '🎯 Con plan', '🍀 Confiado de más'];
const MIN_FIND = 100;            // operaciones para mostrar "lo mejor y lo peor"
const MIN_BUCKET = 20;           // operaciones mínimas en cada hallazgo
let J = jLoad();
let jView = 'plan', jRange = 'all', jFile = null;

function jLoad(){
  try{
    const o = JSON.parse(localStorage.getItem(JKEY) || 'null');
    if(o) return { trades: o.trades || [], imports: o.imports || [], flows: o.flows || [], days: o.days || {}, plan: o.plan || null, cfg: Object.assign({}, JDEF, o.cfg || {}) };
  }catch(e){}
  return { trades: [], imports: [], flows: [], days: {}, cfg: Object.assign({}, JDEF) };
}
function jSave(){ try{ localStorage.setItem(JKEY, JSON.stringify(J)); }catch(e){ toast('No se pudo guardar en el teléfono'); } }

// ---------- leer el archivo ----------
function jNorm(s){ return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); }
function jCols(head){
  const h = head.map(jNorm), find = f => h.findIndex(f);
  const c = {};
  c.ot = find(x => /(horario|hora|time|fecha|date)/.test(x) && /(apertura|open|inicio)/.test(x));
  c.ct = find(x => /(horario|hora|time|fecha|date)/.test(x) && /(cierre|close|fin)/.test(x));
  c.op = find(x => /(precio|price)/.test(x) && /(apertura|open)/.test(x));
  c.cp = find(x => /(precio|price)/.test(x) && /(cierre|close)/.test(x));
  c.dir = find(x => /^(direccion|direction|tipo|type|accion)/.test(x));
  c.id = find(x => /^(orden|order|id|ticket)/.test(x));
  c.dur = find(x => /(duracion|duration|expir|tiempo)/.test(x));
  c.asset = find(x => /(activo|asset|instrument|symbol|simbolo|^par$)/.test(x));
  c.amt = find(x => /(monto|amount|inversion|investment|stake|importe)/.test(x));
  c.pnl = find(x => /(ganancia|profit|resultado|result|beneficio)/.test(x));
  c.cur = find(x => /(moneda|currency)/.test(x));
  return c;
}
// Fecha y hora "tal cual" (reloj de pared), guardada como UTC para que no la muevan los cambios de horario.
function jTime(v){
  if(v == null || v === '') return NaN;
  if(typeof v === 'number') return Math.round((v - 25569) * 86400000);           // número de serie de Excel
  if(v instanceof Date) return Date.UTC(v.getFullYear(), v.getMonth(), v.getDate(), v.getHours(), v.getMinutes(), v.getSeconds());
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if(m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if(m){ const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return Date.UTC(y, +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)); }
  return NaN;
}
function jDur(v, a, b){
  const s = String(v == null ? '' : v).trim().toUpperCase();
  let m = s.match(/^([SMH])\s*(\d+)$/);
  if(m) return +m[2] * (m[1] === 'S' ? 1 : m[1] === 'M' ? 60 : 3600);
  m = s.match(/^(\d+):(\d{2}):(\d{2})$/); if(m) return +m[1] * 3600 + +m[2] * 60 + +m[3];
  m = s.match(/^(\d+):(\d{2})$/); if(m) return +m[1] * 60 + +m[2];
  m = s.match(/^(\d+)\s*(S|SEG|SEC|M|MIN|H)?/);
  if(m && m[1]){ const u = m[2] || 'S'; return +m[1] * (u[0] === 'M' ? 60 : u[0] === 'H' ? 3600 : 1); }
  return isFinite(a) && isFinite(b) && b > a ? Math.round((b - a) / 1000) : 0;
}
function jDir(v){
  const s = jNorm(v);
  if(/(compr|buy|call|up|arriba|alza|sub)/.test(s)) return 'call';
  if(/(vend|sell|put|down|abajo|baja)/.test(s)) return 'put';
  return '';
}
function jMoney(v){ if(typeof v === 'number') return v; const s = String(v == null ? '' : v).replace(/[^\d.,\-−]/g, '').replace('−', '-'); return num(/,\d{1,2}$/.test(s) && !/\./.test(s) ? s.replace(',', '.') : s); }

/** Saca las operaciones de una tabla (filas de celdas). */
function jParseRows(rows){
  let hi = rows.findIndex(r => r && r.some(c => /^(direcci|direction)/.test(jNorm(c))) && r.some(c => /(ganancia|profit|resultado)/.test(jNorm(c))));
  if(hi < 0) hi = rows.findIndex(r => r && r.filter(c => /(activo|asset|monto|amount|ganancia|profit|apertura|open)/.test(jNorm(c))).length >= 3);
  if(hi < 0) return { trades: [], error: 'No encontré las columnas (Dirección, Activo, Monto, Ganancia…). ¿Es el historial exportado de Pocket Option?' };
  const c = jCols(rows[hi]);
  if(c.ot < 0 || c.amt < 0 || c.pnl < 0) return { trades: [], error: 'Al archivo le faltan columnas: hora de apertura, monto o ganancia.' };
  const out = [];
  for(let i = hi + 1; i < rows.length; i++){
    const r = rows[i]; if(!r || !r.length) continue;
    const t = jTime(r[c.ot]); if(!isFinite(t)) continue;
    const tc = c.ct >= 0 ? jTime(r[c.ct]) : NaN;
    const amt = Math.abs(jMoney(r[c.amt])); if(!(amt > 0)) continue;
    const pnl = jMoney(r[c.pnl]);
    const asset = c.asset >= 0 ? String(r[c.asset] || '').trim() : '';
    const dir = c.dir >= 0 ? jDir(r[c.dir]) : '';
    const id = c.id >= 0 && String(r[c.id] || '').trim() ? String(r[c.id]).trim() : [t, asset, dir, amt, pnl].join('|');
    out.push({ id, t, tc: isFinite(tc) ? tc : 0, dir, dur: jDur(c.dur >= 0 ? r[c.dur] : '', t, tc), asset, amt: r2(amt), pnl: r2(pnl),
      op: c.op >= 0 ? jMoney(r[c.op]) : 0, cp: c.cp >= 0 ? jMoney(r[c.cp]) : 0, cur: c.cur >= 0 ? String(r[c.cur] || '') : '' });
  }
  return { trades: out, error: out.length ? '' : 'El archivo no tiene operaciones.' };
}
function jReadFile(file){
  return file.arrayBuffer().then(buf => {
    if(!window.XLSX) throw new Error('Falta el lector de Excel');
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false });
    let best = { trades: [], error: 'El archivo está vacío.' };
    wb.SheetNames.forEach(n => {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
      const r = jParseRows(rows);
      if(r.trades.length > best.trades.length || (!best.trades.length && r.error)) best = r;
    });
    return best;
  });
}
function jPick(){ const i = document.getElementById('jfile'); if(i){ i.value = ''; i.click(); } }
function jImport(files){
  files = Array.from(files || []); if(!files.length) return;
  toast('Leyendo ' + (files.length > 1 ? files.length + ' archivos…' : 'el archivo…'));
  Promise.all(files.map(f => jReadFile(f).then(r => ({ f, r })).catch(e => ({ f, r: { trades: [], error: 'No pude abrir ' + f.name + ' (' + (e.message || e) + ')' } }))))
    .then(list => {
      const have = new Set(J.trades.map(t => t.id));
      let added = 0, dup = 0, errs = [];
      list.forEach(({ f, r }) => {
        if(r.error && !r.trades.length){ errs.push(r.error); return; }
        const id = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        let n = 0;
        r.trades.forEach(t => { if(have.has(t.id)){ dup++; return; } have.add(t.id); t.imp = id; J.trades.push(t); n++; });
        J.imports.push({ id, name: f.name, at: Date.now(), n: r.trades.length, added: n });
        added += n;
      });
      J.trades.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
      jSave();
      if(errs.length && !added) toast(errs[0]);
      else toast(`Listo: ${added} operaciones nuevas` + (dup ? ` · ${dup} ya estaban` : ''));
      jView = pGet() && Object.keys(J.plan.weeks).length ? 'plan' : 'res'; render(); scrollTo(0, 0);
      const al = jAlerts(jStats()); if(al.length) setTimeout(() => toast(al[0].replace(/<[^>]+>/g, '')), 2400);
    });
}
/** Lo llama la app cuando abres el XLS con "Abrir con" o "Compartir". */
function jImportB64(list){
  const files = (list || []).map(x => { const bin = atob(x.b64), u = new Uint8Array(bin.length);
    for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return { name: x.name, arrayBuffer: () => Promise.resolve(u.buffer) }; });
  if(!files.length) return;
  tab = 'journal'; sheet = null; renderSheet();
  jImport(files);
}
function jUndoImport(id){
  if(!sure('ji' + id, 'Toca otra vez para quitar las operaciones de esa carga')) return;
  J.trades = J.trades.filter(t => t.imp !== id); J.imports = J.imports.filter(x => x.id !== id);
  jSave(); render(); toast('Carga quitada');
}

// ---------- fechas ----------
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
function jT(t){ return t.t + (J.cfg.tz || 0) * 3600000; }
function jDay(t){ const d = new Date(jT(t)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
function jHour(t){ return new Date(jT(t)).getUTCHours(); }
function jWd(t){ return (new Date(jT(t)).getUTCDay() + 6) % 7; }
function jClock(t){ const d = new Date(jT(t)); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ':' + String(d.getUTCSeconds()).padStart(2, '0'); }
function jDurTxt(s){ return !s ? '—' : s < 60 ? s + 's' : s < 3600 ? (s % 60 ? Math.floor(s / 60) + 'm' + (s % 60) + 's' : s / 60 + ' min') : (s / 3600) + ' h'; }

function jFiltered(){
  const from = J.cfg.from || '';
  let list = J.trades.filter(t => !from || jDay(t) >= from);
  if(jRange !== 'all' && list.length){
    const now = new Date(); const td = today();
    let lo = '';
    if(jRange === 'today') lo = td;
    else if(jRange === 'week'){ const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); lo = iso(d); }
    else if(jRange === 'month') lo = td.slice(0, 7) + '-01';
    else if(jRange === '30'){ const d = new Date(now); d.setDate(d.getDate() - 29); lo = iso(d); }
    list = list.filter(t => jDay(t) >= lo);
  }
  return list;
}

// ---------- el motor ----------
function jAgg(list){
  const a = { n: list.length, w: 0, l: 0, e: 0, net: 0, stake: 0, gw: 0, gl: 0, pay: 0 };
  list.forEach(t => {
    a.net += t.pnl; a.stake += t.amt;
    if(t.pnl > 0.004){ a.w++; a.gw += t.pnl; a.pay += t.pnl / t.amt; }
    else if(t.pnl < -0.004){ a.l++; a.gl += -t.pnl; }
    else a.e++;
  });
  a.wr = (a.w + a.l) ? a.w / (a.w + a.l) * 100 : 0;
  a.roi = a.stake ? a.net / a.stake * 100 : 0;
  a.exp = a.n ? a.net / a.n : 0;
  return a;
}
/** Martingala: después de una pérdida, si la siguiente es más grande (× el multiplicador) y llega rápido, es el paso siguiente del mismo ciclo. */
function jCycles(list){
  const C = J.cfg, mult = Math.max(1.05, C.mgMult || 1.6), gap = Math.max(5, C.mgGap || 300) * 1000;
  const cycles = []; let cur = null, prev = null;
  const close = () => { if(!cur) return; const last = cur.tr[cur.tr.length - 1];
    cur.status = last.pnl > 0.004 ? 'won' : last.pnl < -0.004 ? 'broken' : 'tie'; cycles.push(cur); cur = null; };
  list.forEach(t => {
    const end = prev ? (prev.tc || prev.t + prev.dur * 1000) : 0;
    const isStep = cur && prev && prev.pnl < -0.004 && t.amt >= prev.amt * mult - 0.01 && t.t - end <= gap && jDay(t) === jDay(prev);
    const isRepeat = cur && prev && Math.abs(prev.pnl) <= 0.004 && Math.abs(t.amt - prev.amt) < 0.01 && t.t - end <= gap;   // empate: se repite el mismo paso
    if(isStep){ cur.tr.push(t); t._lv = cur.tr.length - 1 - cur.ties; }
    else if(isRepeat){ cur.tr.push(t); cur.ties++; t._lv = prev._lv; }
    else { close(); cur = { tr: [t], ties: 0 }; t._lv = 0; }
    prev = t;
  });
  close();
  cycles.forEach(c => { c.lv = Math.max(...c.tr.map(t => t._lv)); c.net = c.tr.reduce((s, t) => s + t.pnl, 0); c.day = jDay(c.tr[0]); });
  return cycles;
}
function jStats(){
  const list = jFiltered();
  const S = jAgg(list);
  S.list = list;
  S.payAvg = S.w ? S.pay / S.w : 0.92;
  S.beWr = 100 / (1 + S.payAvg);
  S.avgW = S.w ? S.gw / S.w : 0; S.avgL = S.l ? S.gl / S.l : 0;
  S.beReal = (S.avgW + S.avgL) ? S.avgL / (S.avgW + S.avgL) * 100 : 0;
  S.pf = S.gl ? S.gw / S.gl : (S.gw ? Infinity : 0);
  // curva, drawdown y rachas
  const cap = J.cfg.capital || 0;
  let cum = 0, peak = 0, dd = 0, ddPct = 0, run = 0, bestW = 0, bestL = 0;
  S.curve = list.map(t => {
    cum += t.pnl; if(cum > peak) peak = cum;
    const d = peak - cum; if(d > dd){ dd = d; ddPct = cap > 0 ? d / (cap + peak) * 100 : 0; }
    if(t.pnl > 0.004){ run = run > 0 ? run + 1 : 1; bestW = Math.max(bestW, run); }
    else if(t.pnl < -0.004){ run = run < 0 ? run - 1 : -1; bestL = Math.max(bestL, -run); }
    return cum;
  });
  S.dd = dd; S.ddPct = ddPct; S.streakW = bestW; S.streakL = bestL; S.streakNow = run;
  // por día
  const days = {};
  list.forEach(t => { const k = jDay(t); (days[k] = days[k] || []).push(t); });
  S.days = Object.keys(days).sort().map(k => {
    const tr = days[k], a = jAgg(tr);
    let run = 0, maxL = 0, cumD = 0, lowD = 0;
    tr.forEach(t => { if(t.pnl < -0.004){ run++; maxL = Math.max(maxL, run); } else if(t.pnl > 0.004) run = 0; cumD += t.pnl; lowD = Math.min(lowD, cumD); });
    const broke = [];
    if(J.cfg.maxLoss > 0 && lowD <= -J.cfg.maxLoss + 0.005) broke.push('pérdida máx.');
    if(J.cfg.maxLossStreak > 0 && maxL >= J.cfg.maxLossStreak) broke.push(maxL + ' pérdidas seguidas');
    if(J.cfg.maxOps > 0 && tr.length > J.cfg.maxOps) broke.push(tr.length + ' operaciones');
    return { k, tr, a, maxL, low: lowD, broke, meta: J.days[k] || { tags: [], note: '' } };
  });
  S.cycles = jCycles(list);
  // exposición conjunta: abiertas en el mismo segundo
  const bySec = {};
  list.forEach(t => { const k = Math.floor(t.t / 1000); (bySec[k] = bySec[k] || []).push(t); });
  S.joint = Object.values(bySec).filter(g => g.length > 1);
  S.jointSet = new Set(); S.joint.forEach(g => g.forEach(t => S.jointSet.add(t)));
  return S;
}
function jAlerts(S){
  const out = [], td = S.days.find(d => d.k === today()) || null;
  const last = td || S.days[S.days.length - 1];
  if(!last || !last.broke.length) return out;
  const who = td ? 'Hoy' : niceDate(last.k);
  if(J.cfg.maxLoss > 0 && last.low <= -J.cfg.maxLoss + 0.005) out.push(`<b>${who}</b> llegaste a ${smoney(last.low)} en el día: pasaste tu pérdida máxima de ${money(J.cfg.maxLoss)}. Regla: se cierra.`);
  if(J.cfg.maxLossStreak > 0 && last.maxL >= J.cfg.maxLossStreak) out.push(`<b>${who}</b> tuviste ${last.maxL} pérdidas seguidas (tu stop es ${J.cfg.maxLossStreak}).`);
  if(J.cfg.maxOps > 0 && last.tr.length > J.cfg.maxOps) out.push(`<b>${who}</b> hiciste ${last.tr.length} operaciones (tu límite es ${J.cfg.maxOps}).`);
  return out;
}

// ---------- "lo mejor y lo peor" ----------
function jFindings(S){
  const L = S.list, base = S;
  const cand = [];
  const add = (label, sub) => { if(sub.length < MIN_BUCKET) return; const a = jAgg(sub); cand.push({ label, a, d: a.roi - base.roi, dw: a.wr - base.wr }); };
  // contexto de cada operación dentro de su día
  const ctx = new Map();
  S.days.forEach(d => { let cum = 0, ls = 0, prevW = null, prevEnd = 0;
    d.tr.forEach((t, i) => { ctx.set(t, { i, cum, ls, prevW, sinceLoss: prevW === false ? (t.t - prevEnd) / 1000 : null });
      cum += t.pnl; if(t.pnl < -0.004){ ls++; prevW = false; } else if(t.pnl > 0.004){ ls = 0; prevW = true; }
      prevEnd = t.tc || t.t + t.dur * 1000; }); });
  const C = t => ctx.get(t) || {};
  add('Después de 2 pérdidas seguidas', L.filter(t => C(t).ls >= 2));
  add('Justo después de una ganancia', L.filter(t => C(t).prevW === true));
  add('Justo después de una pérdida', L.filter(t => C(t).prevW === false));
  add('Entrando menos de 1 min después de perder (revancha)', L.filter(t => C(t).sinceLoss != null && C(t).sinceLoss < 60 && t._lv === 0));
  add('Primeras 5 operaciones del día', L.filter(t => C(t).i < 5));
  add('Después de 20 operaciones en el día', L.filter(t => C(t).i >= 20));
  add('Cuando ya ibas ganando en el día', L.filter(t => C(t).cum > 0.004));
  add('Cuando ibas perdiendo en el día', L.filter(t => C(t).cum < -0.004));
  const entries = L.filter(t => t._lv === 0), med = entries.map(t => t.amt).sort((a, b) => a - b)[Math.floor(entries.length / 2)] || 0;
  if(med) add('Arriesgando más de lo habitual (entrada 1.5× mayor)', entries.filter(t => t.amt >= med * 1.5));
  add('En martingala', L.filter(t => t._lv > 0));
  add('Abiertas en el mismo segundo que otra', L.filter(t => S.jointSet.has(t)));
  add('Primera operación del día', L.filter(t => C(t).i === 0));
  const grp = (fn, name) => { const g = {}; L.forEach(t => { const k = fn(t); if(k !== '' && k != null) (g[k] = g[k] || []).push(t); }); Object.keys(g).forEach(k => add(name(k), g[k])); };
  grp(t => t.dur, k => 'Expiración ' + jDurTxt(+k));
  grp(t => t.dir, k => k === 'call' ? 'Comprando (CALL)' : 'Vendiendo (PUT)');
  grp(t => t.asset, k => k);
  grp(t => Math.floor(jHour(t) / 2) * 2, k => `De ${String(k).padStart(2, '0')}:00 a ${String(+k + 2).padStart(2, '0')}:00`);
  grp(t => jWd(t), k => 'Los ' + ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'][k]);
  // etiquetas del día
  const tagged = {};
  S.days.forEach(d => (d.meta.tags || []).forEach(tg => { (tagged[tg] = tagged[tg] || []).push(...d.tr); }));
  Object.keys(tagged).forEach(tg => add('Días marcados ' + tg, tagged[tg]));
  const score = c => c.d * Math.sqrt(c.a.n);
  const best = cand.filter(c => c.d > 1 && c.a.net > 0).sort((a, b) => score(b) - score(a)).slice(0, 4);
  const worst = cand.filter(c => c.d < -1).sort((a, b) => score(a) - score(b)).slice(0, 4);
  return { best, worst };
}

// ---------- pantallas ----------
function jSeg(){
  const T = [['plan', 'Plan'], ['res', 'Resumen'], ['des', 'Desglose'], ['mg', 'Martingala'], ['dias', 'Días'], ['datos', 'Datos']];
  return `<div class="seg">${T.map(([k, l]) => `<button class="${jView === k ? 'on' : ''}" onclick="jView='${k}';render();scrollTo(0,0)">${l}</button>`).join('')}</div>`;
}
function jRangeChips(){
  const R = [['all', 'Todo'], ['today', 'Hoy'], ['week', 'Semana'], ['month', 'Este mes'], ['30', '30 días']];
  return `<div class="chips">${R.map(([k, l]) => `<button class="chip ${jRange === k ? 'active' : ''}" onclick="jRange='${k}';render()">${l}</button>`).join('')}</div>`;
}
function renderJournal(){
  let h = `<input type="file" id="jfile" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" multiple style="display:none" onchange="jImport(this.files)">
    <div class="topbar"><div><p class="page-title">Journal</p><p class="sub">Tu historial de Pocket Option, analizado</p></div>
    <button class="icon-btn" onclick="jPick()" aria-label="Subir historial">⬆</button></div>`;
  if(!J.trades.length){
    return h + pCardHtml() + `<div class="card"><p class="card-title">Sube tu historial</p>
      <p class="muted">En Pocket Option: <b>Historial → Operaciones</b> → exportar (archivo <b>.xlsx</b>). Súbelo aquí y la app te saca win rate, rachas, drawdown, martingala, mejores horas y activos, y lo que te está costando plata.</p>
      <button class="btn btn-solid btn-block" style="margin-top:12px;" onclick="jPick()">Subir historial (XLS)</button>
      <p class="faint" style="margin:10px 0 0 0;">Puedes subir varios archivos: las operaciones repetidas no se cuentan dos veces.</p></div>`;
  }
  h += jSeg();
  if(jView === 'plan') return h + pCardHtml();
  if(jView !== 'datos') h += jRangeChips();
  if(jView === 'datos') return h + jDatosHtml();
  const S = jStats();
  if(!S.n) return h + `<div class="card"><p class="muted">No hay operaciones en este periodo${J.cfg.from ? ' (cuentas desde el ' + niceDate(J.cfg.from) + ')' : ''}.</p></div>`;
  if(jView === 'res') h += jResumenHtml(S);
  else if(jView === 'des') h += jDesgloseHtml(S);
  else if(jView === 'mg') h += jMgHtml(S);
  else if(jView === 'dias') h += jDiasHtml(S);
  return h;
}

function jCurveHtml(S){
  const v = [0].concat(S.curve), n = v.length;
  if(n < 3) return '';
  const W = 520, H = 160, p = 8;
  const mx = Math.max(...v), mn = Math.min(...v), span = Math.max(0.01, mx - mn);
  const x = i => p + i * (W - p * 2) / (n - 1), y = val => p + (mx - val) / span * (H - p * 2);
  const step = Math.max(1, Math.floor(n / 400));
  let d = '', peak = -Infinity, area = '';
  for(let i = 0; i < n; i += step){ d += (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v[i]).toFixed(1); }
  d += 'L' + x(n - 1).toFixed(1) + ' ' + y(v[n - 1]).toFixed(1);
  // sombra del drawdown (debajo del máximo alcanzado)
  const pk = []; for(let i = 0; i < n; i += step){ peak = Math.max(peak, v[i]); pk.push([x(i), y(peak)]); }
  area = 'M' + pk.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L');
  const back = []; for(let i = 0; i < n; i += step) back.push([x(i), y(v[i])]);
  area += 'L' + back.reverse().map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L') + 'Z';
  const z = mn < 0 && mx > 0 ? `<line x1="${p}" x2="${W - p}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)" stroke-dasharray="4 4"/>` : '';
  const last = v[n - 1];
  return `<div class="card"><p class="card-title">Curva de resultado</p>
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">${z}
      <path d="${area}" fill="var(--loss)" opacity=".16"/>
      <path d="${d}" fill="none" stroke="${last >= 0 ? 'var(--win)' : 'var(--loss)'}" stroke-width="2" stroke-linejoin="round"/></svg>
    <p class="faint" style="margin:6px 0 0 0;">Operación por operación · lo rojo de fondo es lo que bajaste desde tu mejor punto (drawdown)</p></div>`;
}
function jResumenHtml(S){
  const al = jAlerts(S);
  const short = S.n < MIN_FIND;
  let h = al.length ? `<div class="card" style="border-color:var(--loss);">${al.map(a => `<div class="insight"><i>🛑</i><span>${a}</span></div>`).join('')}</div>` : '';
  const pf = S.pf === Infinity ? '∞' : S.pf.toFixed(2);
  h += `<div class="grid3">
      <div class="stat"><div class="n ${cls(S.net)}">${smoney(S.net)}</div><div class="t">Resultado neto</div></div>
      <div class="stat"><div class="n ${S.wr >= S.beWr ? 'pos' : 'neg'}">${pct(S.wr, 1)}</div><div class="t">Win rate · mín. ${pct(S.beWr, 1)}</div></div>
      <div class="stat"><div class="n">${S.n}</div><div class="t">Operaciones</div></div>
    </div>
    <div class="grid3">
      <div class="stat"><div class="n ${S.pf >= 1 ? 'pos' : 'neg'}">${pf}</div><div class="t">Profit factor</div></div>
      <div class="stat"><div class="n ${cls(S.exp)}">${smoney(S.exp)}</div><div class="t">Por operación</div></div>
      <div class="stat"><div class="n neg">${money(S.dd)}</div><div class="t">Drawdown máx.${S.ddPct ? ' · ' + pct(S.ddPct, 0) : ''}</div></div>
    </div>
    ${jCurveHtml(S)}
    <div class="card"><p class="card-title">Detalle</p>
      <div class="kv"><span>Ganadas / perdidas / empates</span><b class="num"><span class="pos">${S.w}</span> / <span class="neg">${S.l}</span> / ${S.e}</b></div>
      <div class="kv"><span>Ganancia promedio</span><b class="num pos">${smoney(S.avgW)}</b></div>
      <div class="kv"><span>Pérdida promedio</span><b class="num neg">${money(-S.avgL)}</b></div>
      <div class="kv"><span>Payout promedio</span><b class="num">${pct(S.payAvg * 100, 0)}</b></div>
      <div class="kv"><span>Monto promedio</span><b class="num">${money(S.stake / S.n)}</b></div>
      <div class="kv"><span>Total invertido</span><b class="num">${money(S.stake)} <span class="faint">· rinde ${pct(S.roi, 1)}</span></b></div>
      <div class="kv"><span>Racha ganadora más larga</span><b class="num pos">${S.streakW}</b></div>
      <div class="kv"><span>Racha perdedora más larga</span><b class="num neg">${S.streakL}</b></div>
      <div class="kv"><span>Racha actual</span><b class="num ${S.streakNow > 0 ? 'pos' : S.streakNow < 0 ? 'neg' : ''}">${S.streakNow > 0 ? S.streakNow + ' ganadas' : S.streakNow < 0 ? -S.streakNow + ' perdidas' : '—'}</b></div>
      <div class="kv"><span>Días operados · en verde</span><b class="num">${S.days.length} · <span class="pos">${S.days.filter(d => d.a.net > 0.004).length}</span></b></div>
    </div>
    ${jNeedHtml(S)}
    ${jWorstDaysHtml(S)}
    ${jFlowsSummaryHtml(S)}`;
  if(short) h += `<div class="card"><p class="card-title">Lo mejor y lo peor</p><p class="muted">Con ${S.n} operaciones todavía es muy poco para sacar conclusiones. Cuando llegues a ${MIN_FIND} (te faltan ${MIN_FIND - S.n}) aquí aparece dónde ganas y dónde se te va la plata.</p></div>`;
  else h += jFindingsHtml(S);
  return h;
}
function jNeedHtml(S){
  const gap = S.beWr - S.wr, gapR = S.beReal - S.wr;
  const need = Math.ceil(S.beWr);
  let t;
  if(gap > 0) t = `Con payout de ${pct(S.payAvg * 100, 0)} necesitas ganar <b>${pct(S.beWr, 1)}</b> para no perder. Hoy ganas ${pct(S.wr, 1)}: te faltan <b>${gap.toFixed(1)} puntos</b>, o sea unas ${need} de cada 100 en vez de ${Math.round(S.wr)}.`;
  else t = `Con payout de ${pct(S.payAvg * 100, 0)} el mínimo es ${pct(S.beWr, 1)} y vas en ${pct(S.wr, 1)}: estás <b>${(-gap).toFixed(1)} puntos arriba</b>.`;
  const m = S.avgW && S.avgL ? `<div class="insight"><i>⚖</i><span>Con tus montos reales (la martingala hace que pierdas más grande de lo que ganas) el mínimo es <b>${pct(S.beReal, 1)}</b>${gapR > 0 ? `: te faltan ${gapR.toFixed(1)} puntos.` : '. Ese lo estás cumpliendo.'}</span></div>` : '';
  return `<div class="card"><p class="card-title">Lo que te haría falta</p><div class="insight"><i>🎯</i><span>${t}</span></div>${m}</div>`;
}
function jWorstDaysHtml(S){
  if(S.days.length < 4) return '';
  const sorted = S.days.slice().sort((a, b) => a.a.net - b.a.net);
  const wo = k => S.net - sorted.slice(0, k).reduce((s, d) => s + d.a.net, 0);
  const k10 = Math.max(1, Math.round(S.days.length * 0.1));
  return `<div class="card"><p class="card-title">Sin los peores días</p>
    <div class="kv"><span>Resultado real</span><b class="num ${cls(S.net)}">${smoney(S.net)}</b></div>
    <div class="kv"><span>Sin el peor día <span class="faint">(${niceDate(sorted[0].k)}: ${smoney(sorted[0].a.net)})</span></span><b class="num ${cls(wo(1))}">${smoney(wo(1))}</b></div>
    ${S.days.length >= 6 ? `<div class="kv"><span>Sin los 3 peores</span><b class="num ${cls(wo(3))}">${smoney(wo(3))}</b></div>` : ''}
    ${S.days.length >= 15 ? `<div class="kv"><span>Sin el 10% peor (${k10} días)</span><b class="num ${cls(wo(k10))}">${smoney(wo(k10))}</b></div>` : ''}
    <p class="faint" style="margin:8px 0 0 0;">Si sin esos días te va mucho mejor, el problema no es la estrategia: son los días que no cerraste a tiempo.</p></div>`;
}
function jFlowsSummaryHtml(S){
  const dep = J.flows.filter(f => f.type === 'dep').reduce((s, f) => s + f.amt, 0), ret = J.flows.filter(f => f.type === 'ret').reduce((s, f) => s + f.amt, 0);
  if(!dep && !ret) return `<div class="card"><p class="card-title">Depósitos y retiros</p><p class="muted">El archivo no trae depósitos ni retiros. Anótalos en <b>Datos</b> para separar lo que metiste de lo que ganaste.</p></div>`;
  const all = J.trades.filter(t => !J.cfg.from || jDay(t) >= J.cfg.from).reduce((s, t) => s + t.pnl, 0);
  return `<div class="card"><p class="card-title">Tu plata</p>
    <div class="kv"><span>Depositado</span><b class="num">${money(dep)}</b></div>
    <div class="kv"><span>Retirado</span><b class="num">${money(ret)}</b></div>
    <div class="kv"><span>Ganado operando (todo)</span><b class="num ${cls(all)}">${smoney(all)}</b></div>
    <div class="kv"><span>Debería haber en la cuenta</span><b class="num">${money(dep - ret + all)}</b></div>
    <div class="kv"><span>Lo que sacaste vs lo que metiste</span><b class="num ${cls(ret - dep)}">${smoney(ret - dep)}</b></div></div>`;
}
function jFindingsHtml(S){
  const F = jFindings(S);
  if(!F.best.length && !F.worst.length) return `<div class="card"><p class="card-title">Lo mejor y lo peor</p><p class="muted">No hay ninguna situación que se salga claramente de tu promedio. Eso es bueno: eres parejo.</p></div>`;
  const row = (c, good) => `<div class="insight"><i>${good ? '✓' : '⚠'}</i><span><b>${esc(c.label)}</b><br>
    <span class="faint">Ganas ${pct(c.a.wr, 0)} (normal ${pct(S.wr, 0)}) · rinde ${pct(c.a.roi, 1)} por $ (normal ${pct(S.roi, 1)}) · ${smoney(c.a.net)} · ${c.a.n} op.${c.a.n < 40 ? ' · muestra chica' : ''}</span></span></div>`;
  return `<div class="card"><p class="card-title">Lo mejor</p>${F.best.length ? F.best.map(c => row(c, true)).join('') : '<p class="muted">Nada sale claramente mejor que tu promedio.</p>'}</div>
    <div class="card"><p class="card-title">Lo peor</p>${F.worst.length ? F.worst.map(c => row(c, false)).join('') : '<p class="muted">Nada sale claramente peor que tu promedio.</p>'}
    <p class="faint" style="margin:8px 0 0 0;">Solo salen situaciones con ${MIN_BUCKET} operaciones o más. "Rinde por $" es lo que ganas por cada dólar invertido, así no engaña que unas operaciones sean más grandes.</p></div>`;
}

function jTable(title, groups, label, note){
  const rows = groups.filter(g => g.list.length).map(g => ({ g, a: jAgg(g.list) }));
  if(!rows.length) return '';
  return `<div class="card"><p class="card-title">${title}</p><table><tr><th>${label}</th><th>Op.</th><th>Ganó</th><th>Rinde</th><th>Resultado</th></tr>
    ${rows.map(({ g, a }) => `<tr><td>${esc(g.k)}</td><td class="num">${a.n}</td><td class="num">${pct(a.wr, 0)}</td><td class="num ${cls(a.roi)}">${pct(a.roi, 0)}</td><td class="num ${cls(a.net)}">${smoney(a.net)}</td></tr>`).join('')}</table>
    ${note ? `<p class="faint" style="margin:8px 0 0 0;">${note}</p>` : ''}</div>`;
}
function jGroup(list, fn, order){
  const g = {}; list.forEach(t => { const k = fn(t); (g[k] = g[k] || []).push(t); });
  let keys = Object.keys(g);
  keys = order ? keys.sort(order) : keys.sort((a, b) => g[b].length - g[a].length);
  return keys.map(k => ({ k, list: g[k] }));
}
function jHeatHtml(S){
  const cell = {}; S.list.forEach(t => { const k = jWd(t) + '-' + jHour(t); (cell[k] = cell[k] || []).push(t); });
  const aggs = {}; let mx = 0.01;
  Object.keys(cell).forEach(k => { aggs[k] = jAgg(cell[k]); mx = Math.max(mx, Math.abs(aggs[k].net)); });
  const cw = 20, chh = 22, lx = 30, W = lx + 24 * cw, H = 7 * chh + 18;
  let s = '';
  for(let d = 0; d < 7; d++){
    s += `<text x="0" y="${d * chh + 15}" font-size="10" fill="var(--ink-faint)">${DIAS[d]}</text>`;
    for(let hr = 0; hr < 24; hr++){
      const a = aggs[d + '-' + hr];
      const fill = !a ? 'var(--surface-raised)' : a.net >= 0 ? 'var(--win)' : 'var(--loss)';
      const op = !a ? 1 : 0.25 + 0.75 * Math.min(1, Math.abs(a.net) / mx);
      s += `<rect x="${lx + hr * cw + 1}" y="${d * chh + 1}" width="${cw - 2}" height="${chh - 2}" rx="3" fill="${fill}" opacity="${op.toFixed(2)}"${a ? ` onclick="toast('${DIAS[d]} ${hr}:00 · ${a.n} op. · ganó ${pct(a.wr, 0)} · ${smoney(a.net).replace('−', '-')}')"` : ''}/>`;
    }
  }
  for(let hr = 0; hr < 24; hr += 3) s += `<text x="${lx + hr * cw + cw / 2}" y="${7 * chh + 14}" font-size="10" fill="var(--ink-faint)" text-anchor="middle">${hr}</text>`;
  return `<div class="card"><p class="card-title">Mapa de calor · día y hora</p>
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">${s}</svg>
    <p class="faint" style="margin:6px 0 0 0;">Verde = ganaste, rojo = perdiste; más fuerte = más plata. Toca un cuadro para ver el detalle.${J.cfg.tz ? '' : ' Si las horas no te cuadran, ajústalas en Datos.'}</p></div>`;
}
function jDesgloseHtml(S){
  const L = S.list;
  const hours = jGroup(L, t => jHour(t), (a, b) => a - b).map(g => ({ k: String(g.k).padStart(2, '0') + ':00', list: g.list }));
  const wds = jGroup(L, t => jWd(t), (a, b) => a - b).map(g => ({ k: DIAS[g.k], list: g.list }));
  const durs = jGroup(L, t => t.dur, (a, b) => a - b).map(g => ({ k: jDurTxt(+g.k), list: g.list }));
  const dirs = jGroup(L, t => t.dir || '?').map(g => ({ k: g.k === 'call' ? '▲ CALL (comprar)' : g.k === 'put' ? '▼ PUT (vender)' : 'Sin dato', list: g.list }));
  const assets = jGroup(L, t => t.asset || 'Sin dato').slice(0, 15);
  const jt = S.joint.length ? (() => { const tr = [].concat(...S.joint), a = jAgg(tr); const gn = S.joint.map(g => g.reduce((s, t) => s + t.pnl, 0));
    return `<div class="card"><p class="card-title">Operaciones al mismo tiempo</p>
      <div class="kv"><span>Veces que abriste 2+ en el mismo segundo</span><b class="num">${S.joint.length}</b></div>
      <div class="kv"><span>Operaciones en esas veces</span><b class="num">${tr.length}</b></div>
      <div class="kv"><span>Resultado juntas</span><b class="num ${cls(a.net)}">${smoney(a.net)} · ganó ${pct(a.wr, 0)}</b></div>
      <div class="kv"><span>Veces que perdiste todo el grupo</span><b class="num neg">${S.joint.filter(g => g.every(t => t.pnl < -0.004)).length}</b></div>
      <div class="kv"><span>Peor grupo</span><b class="num neg">${smoney(Math.min(...gn))}</b></div>
      <p class="faint" style="margin:8px 0 0 0;">Se cuentan como una sola exposición: si el mercado va en contra, pierdes todas a la vez.</p></div>`; })() : '';
  return jHeatHtml(S)
    + jTable('Por expiración', durs, 'Exp.')
    + jTable('Comprar vs vender', dirs, 'Dirección')
    + jTable('Por activo', assets, 'Activo', assets.length >= 15 ? 'Los 15 que más operas.' : '')
    + jTable('Por hora', hours, 'Hora')
    + jTable('Por día de la semana', wds, 'Día')
    + jt;
}
function jMgHtml(S){
  const Cy = S.cycles, cap = J.cfg.capital || 0;
  const withMg = Cy.filter(c => c.lv > 0);
  if(!withMg.length) return `<div class="card"><p class="card-title">Martingala</p><p class="muted">No encontré martingalas en este periodo (una operación más grande justo después de perder). Si la usas con otro multiplicador, ajústalo en Datos.</p></div>`;
  const maxLv = Math.max(...Cy.map(c => c.lv));
  const won = Cy.filter(c => c.status === 'won'), broken = Cy.filter(c => c.status === 'broken');
  const bAvg = broken.length ? broken.reduce((s, c) => s - c.net, 0) / broken.length : 0;
  const bMax = broken.length ? Math.max(...broken.map(c => -c.net)) : 0;
  const wAvg = won.length ? won.reduce((s, c) => s + c.net, 0) / won.length : 0;
  const rows = [];
  for(let k = 0; k <= maxLv; k++){
    const reach = Cy.filter(c => c.lv >= k), at = S.list.filter(t => t._lv === k), a = jAgg(at);
    const wonHere = Cy.filter(c => c.status === 'won' && c.lv === k).length;
    rows.push(`<tr><td>${k ? 'MG ' + k : 'Entrada'}</td><td class="num">${reach.length}</td><td class="num">${pct(a.wr, 0)}</td><td class="num">${wonHere}</td><td class="num ${cls(a.net)}">${smoney(a.net)}</td></tr>`);
  }
  const brokenAt = {}; broken.forEach(c => brokenAt[c.lv] = (brokenAt[c.lv] || 0) + 1);
  const capTxt = cap > 0 ? ` = <b>${pct(bAvg / cap * 100, 1)}</b> de tu cuenta (${money(cap)})` : '';
  return `<div class="grid3">
      <div class="stat"><div class="n">${Cy.length}</div><div class="t">Ciclos</div></div>
      <div class="stat"><div class="n pos">${won.length}</div><div class="t">Ganados</div></div>
      <div class="stat"><div class="n neg">${broken.length}</div><div class="t">Rotos</div></div>
    </div>
    <div class="card"><p class="card-title">Por nivel</p>
      <table><tr><th>Nivel</th><th>Llegaron</th><th>Ganó</th><th>Cerró aquí</th><th>Resultado</th></tr>${rows.join('')}</table>
      <p class="faint" style="margin:8px 0 0 0;">"Llegaron": ciclos que tuvieron que llegar a ese nivel. "Cerró aquí": ciclos que se ganaron justo en ese nivel.</p></div>
    <div class="card"><p class="card-title">Lo que cuesta un ciclo roto</p>
      <div class="insight"><i>💸</i><span>Un ciclo roto te cuesta en promedio <b>${money(bAvg)}</b>${capTxt}. El peor fue de ${money(bMax)}${cap > 0 ? ' (' + pct(bMax / cap * 100, 1) + ')' : ''}.</span></div>
      ${wAvg > 0 && bAvg > 0 ? `<div class="insight"><i>🔁</i><span>Un ciclo ganado te deja ${money(wAvg)}: necesitas <b>${Math.ceil(bAvg / wAvg)} ciclos ganados</b> para recuperar uno roto. Hoy rompes 1 de cada ${broken.length ? (Cy.length / broken.length).toFixed(0) : '—'}.</span></div>` : ''}
      <div class="kv"><span>Total perdido en ciclos rotos</span><b class="num neg">${money(broken.reduce((s, c) => s - c.net, 0))}</b></div>
      <div class="kv"><span>Total ganado en ciclos ganados</span><b class="num pos">${money(won.reduce((s, c) => s + c.net, 0))}</b></div>
      <div class="kv"><span>Dónde se rompen</span><b class="num">${Object.keys(brokenAt).sort((a, b) => a - b).map(k => (k > 0 ? 'MG' + k : 'Entrada') + ': ' + brokenAt[k]).join(' · ') || '—'}</b></div>
      ${cap > 0 ? '' : '<p class="faint" style="margin:8px 0 0 0;">Pon el capital de tu cuenta en Datos para verlo en % de la cuenta.</p>'}</div>`;
}
function jDiasHtml(S){
  const tagStats = {};
  S.days.forEach(d => (d.meta.tags || []).forEach(tg => { const x = tagStats[tg] = tagStats[tg] || { n: 0, net: 0 }; x.n++; x.net += d.a.net; }));
  const avg = S.days.length ? S.net / S.days.length : 0;
  const tagCard = Object.keys(tagStats).length ? `<div class="card"><p class="card-title">Tus etiquetas vs el resultado</p>
    ${Object.keys(tagStats).map(tg => { const x = tagStats[tg]; return `<div class="kv"><span>${esc(tg)} <span class="faint">(${x.n} día${x.n > 1 ? 's' : ''})</span></span><b class="num ${cls(x.net / x.n)}">${smoney(x.net / x.n)}/día</b></div>`; }).join('')}
    <p class="faint" style="margin:8px 0 0 0;">Tu promedio normal es ${smoney(avg)} por día.</p></div>` : '';
  const broke = S.days.filter(d => d.broke.length);
  const brokeCard = broke.length ? (() => { const bn = broke.reduce((s, d) => s + d.a.net, 0), ok = S.days.filter(d => !d.broke.length), on = ok.reduce((s, d) => s + d.a.net, 0);
    return `<div class="card"><p class="card-title">Cuando rompes tus reglas</p>
      <div class="kv"><span>Días que las rompiste</span><b class="num">${broke.length} de ${S.days.length}</b></div>
      <div class="kv"><span>Esos días</span><b class="num ${cls(bn)}">${smoney(bn)}</b></div>
      <div class="kv"><span>Los días que cumpliste</span><b class="num ${cls(on)}">${smoney(on)}</b></div></div>`; })() : '';
  return brokeCard + tagCard + `<div class="card"><p class="card-title">Día por día</p>
    ${S.days.slice().reverse().map(d => `<div class="day" onclick="jOpenDay('${d.k}')"><div><div class="d">${niceDate(d.k)}${d.broke.length ? ' <span class="tag" style="border-color:var(--loss);color:var(--loss)">🛑 ' + esc(d.broke[0]) + '</span>' : ''}</div>
      <div class="m">${d.a.n} op. · ganó ${pct(d.a.wr, 0)}${(d.meta.tags || []).length ? ' · ' + d.meta.tags.map(esc).join(' ') : ''}${d.meta.note ? ' · 📝' : ''}</div></div>
      <b class="num ${cls(d.a.net)}">${smoney(d.a.net)}</b></div>`).join('')}
    <p class="faint" style="margin:8px 0 0 0;">Toca un día para ponerle etiquetas (cansado, ganas de recuperar…) y una nota.</p></div>`;
}
function jOpenDay(k){ sheet = { type: 'jday', day: k }; renderSheet(); }
function jSheetHtml(){
  const k = sheet.day, S = jStats(), d = S.days.find(x => x.k === k) || { tr: J.trades.filter(t => jDay(t) === k), broke: [] };
  const a = jAgg(d.tr), meta = J.days[k] || { tags: [], note: '' };
  return `<p class="card-title">${niceDate(k, true)}</p>
    <div class="grid3"><div class="stat"><div class="n ${cls(a.net)}">${smoney(a.net)}</div><div class="t">Resultado</div></div>
      <div class="stat"><div class="n">${pct(a.wr, 0)}</div><div class="t">Win rate</div></div>
      <div class="stat"><div class="n">${a.n}</div><div class="t">Operaciones</div></div></div>
    ${d.broke && d.broke.length ? `<div class="card" style="border-color:var(--loss);"><p class="muted">🛑 Rompiste: ${d.broke.map(esc).join(', ')}</p></div>` : ''}
    <div class="card"><p class="card-title">¿Cómo estabas?</p>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">${JTAGS.map(tg => `<button class="chip ${meta.tags.includes(tg) ? 'active' : ''}" onclick="jToggleTag('${k}','${tg}')">${tg}</button>`).join('')}</div>
      <label class="f" style="margin-top:10px;">Nota<textarea oninput="jSetNote('${k}', this.value)">${esc(meta.note)}</textarea></label></div>
    <div class="card"><p class="card-title">Operaciones</p><table><tr><th>Hora</th><th>Activo</th><th>Exp.</th><th>Monto</th><th>Result.</th></tr>
      ${d.tr.map(t => `<tr><td class="num">${jClock(t).slice(0, 5)}${t._lv ? ' <span class="tag mg">MG' + t._lv + '</span>' : ''}</td><td>${t.dir === 'call' ? '▲' : t.dir === 'put' ? '▼' : ''} ${esc(t.asset.replace(/ OTC$/, ''))}</td><td class="num">${jDurTxt(t.dur)}</td><td class="num">${money(t.amt)}</td><td class="num ${cls(t.pnl)}">${smoney(t.pnl)}</td></tr>`).join('')}</table></div>`;
}
function jToggleTag(k, tg){
  const m = J.days[k] = J.days[k] || { tags: [], note: '' };
  m.tags = m.tags.includes(tg) ? m.tags.filter(x => x !== tg) : m.tags.concat(tg);
  jSave(); renderSheet();
}
function jSetNote(k, v){ const m = J.days[k] = J.days[k] || { tags: [], note: '' }; m.note = v; jSave(); }

function jDatosHtml(){
  const C = J.cfg;
  const f = (k, label, help, type) => `<label class="f">${label}<input type="${type || 'text'}" ${type ? '' : 'inputmode="decimal"'} value="${esc(C[k] ? C[k] : '')}" placeholder="${type ? '' : '0'}" onchange="jSetCfg('${k}', this.value)">${help ? `<span class="faint">${help}</span>` : ''}</label>`;
  const flows = J.flows.slice().sort((a, b) => b.date < a.date ? -1 : 1);
  return `<div class="card"><p class="card-title">Historial subido</p>
      <p class="muted">${J.trades.length} operaciones guardadas${J.trades.length ? `, del ${niceDate(jDay(J.trades[0]))} al ${niceDate(jDay(J.trades[J.trades.length - 1]))}` : ''}.</p>
      <button class="btn btn-solid btn-block" style="margin-top:10px;" onclick="jPick()">Subir otro historial (XLS)</button>
      ${J.imports.slice().reverse().map(x => `<div class="kv"><span>${esc(x.name)}<br><span class="faint">${new Date(x.at).toLocaleDateString('es-ES')} · ${x.added} nuevas de ${x.n}</span></span><button class="link" onclick="jUndoImport('${x.id}')">Quitar</button></div>`).join('')}
    </div>
    <div class="card"><p class="card-title">Desde cuándo contar</p>
      ${f('from', 'Contar desde (fecha)', 'Lo de antes se guarda pero no entra en las cuentas. Útil si empezaste de cero.', 'date')}
      ${C.from ? `<button class="link" onclick="jSetCfg('from','')">Contar todo</button>` : ''}</div>
    <div class="card"><p class="card-title">Tus reglas</p>
      ${f('maxLoss', 'Pérdida máxima por día ($)', 'Si el día llega a esa pérdida, te avisa y el día queda marcado.')}
      ${f('maxLossStreak', 'Stop: pérdidas seguidas', 'Ej. 3: a la tercera pérdida seguida, se cierra.')}
      ${f('maxOps', 'Máximo de operaciones por día', '')}
      <label class="f">Tu regla de stop, en tus palabras<textarea onchange="jSetCfg('rule', this.value)" placeholder="Ej. Si pierdo 2 ciclos, cierro y me voy.">${esc(C.rule)}</textarea></label></div>
    <div class="card"><p class="card-title">Depósitos y retiros</p>
      <div class="row"><input type="text" inputmode="decimal" id="jfamt" placeholder="Monto"><input type="date" id="jfdate" value="${today()}"></div>
      <input type="text" id="jfnote" placeholder="Nota (opcional)">
      <div class="row" style="margin-top:8px;"><button class="btn" onclick="jAddFlow('dep')">+ Depósito</button><button class="btn" onclick="jAddFlow('ret')">− Retiro</button></div>
      ${flows.map(x => `<div class="kv"><span>${x.type === 'dep' ? 'Depósito' : 'Retiro'} · ${niceDate(x.date)}${x.note ? '<br><span class="faint">' + esc(x.note) + '</span>' : ''}</span><b class="num ${x.type === 'dep' ? '' : 'pos'}">${money(x.amt)} <button class="link" onclick="jDelFlow('${x.id}')">✕</button></b></div>`).join('')}</div>
    <div class="card"><p class="card-title">Cálculos</p>
      ${f('capital', 'Capital de la cuenta ($)', 'Para ver drawdown y ciclos rotos en % de la cuenta.')}
      ${f('mgMult', 'Multiplicador de martingala (mínimo)', 'Una operación así de más grande justo después de perder cuenta como martingala. 1.6 sirve para ×2 y ×2.2.')}
      ${f('mgGap', 'Segundos máximos entre pasos', 'Si pasa más tiempo que esto, se toma como entrada nueva.')}
      ${f('tz', 'Ajustar hora (± horas)', 'Si el archivo trae otra hora que la tuya. Ej. −5 si viene en hora de Londres y estás en Nueva York.')}</div>
    <div class="card"><p class="card-title">Futuros</p><p class="muted">Cuando tengas la cuenta de fondeo, aquí mismo se sube el CSV de la plataforma y se mide igual (contratos, ticks, R y reglas de la empresa).</p></div>
    <button class="btn btn-block" style="border-color:var(--loss);color:var(--loss);" onclick="jWipe()">🗑 Borrar todo el journal</button>`;
}
function jSetCfg(k, v){
  J.cfg[k] = k === 'rule' || k === 'from' ? String(v || '') : (k === 'tz' ? parseFloat(String(v).replace('−', '-')) || 0 : Math.max(0, num(v)));
  jSave(); if(k !== 'rule') { render(); toast('Guardado'); }
}
function jAddFlow(type){
  const amt = num(document.getElementById('jfamt').value), date = document.getElementById('jfdate').value || today(), note = document.getElementById('jfnote').value.trim();
  if(!(amt > 0)) return toast('Pon el monto');
  J.flows.push({ id: 'f' + Date.now().toString(36), type, amt: r2(amt), date, note }); jSave(); render(); toast(type === 'dep' ? 'Depósito anotado' : 'Retiro anotado');
}
function jDelFlow(id){ if(!sure('jf' + id, 'Toca otra vez para borrarlo')) return; J.flows = J.flows.filter(x => x.id !== id); jSave(); render(); }
function jWipe(){ if(!sure('jwipe', 'Toca otra vez para borrar TODO el journal')) return; J = { trades: [], imports: [], flows: [], days: {}, plan: J.plan, cfg: J.cfg }; jSave(); render(); toast('Journal borrado'); }
