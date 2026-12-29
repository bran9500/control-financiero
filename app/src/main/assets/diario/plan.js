// ===================== Plan de la semana: riesgo diario, límite semanal y cuánto dejar en el bróker =====================
// Se calcula con lo que se sube en el Journal (o con el resultado anotado a mano). Vive en J.plan, dentro de 'journal-data'.
const PDEF = { risk: 2.3, week: 7, ops: 5, free: false, weeks: {}, man: {} };
let pEdit = false, pFrom = 'now';
function pGet(){ J.plan = Object.assign({}, PDEF, J.plan || {}); J.plan.weeks = J.plan.weeks || {}; J.plan.man = J.plan.man || {}; return J.plan; }
function pNum(v){ const n = parseFloat(String(v == null ? '' : v).replace(/[^\d.,]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isFinite(n) ? n : 0; }
function pAdd(k, n){ const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); }
function pMon(k){ return pAdd(k, -((new Date(k + 'T12:00:00').getDay() + 6) % 7)); }
function pWall(){ const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()); }

/** Entrada y operación más grande permitida para una cadena de n operaciones doblando (mínimo $1). */
function pChain(risk, ops){
  const u = Math.pow(2, ops) - 1, raw = Math.floor(risk / u * 100) / 100, e = Math.max(1, raw);
  return { e, max: r2(e * Math.pow(2, ops - 1)), all: r2(e * u), short: raw < 1 };
}
/** Punto de partida de la semana: lo que anotaste o, si no, lo de la última semana más lo que ganaste desde ahí. */
function pStart(wk, by){
  const P = pGet(), own = P.weeks[wk]; if(own) return { total: own.total, from: own.from || wk, at: own.at || 0, own: true };
  const prev = Object.keys(P.weeks).filter(k => k < wk).sort().pop(); if(!prev) return null;
  const w = P.weeks[prev]; let sum = 0;
  for(let k = w.from || prev; k < wk; k = pAdd(k, 1)) sum += pDay(k, w, by).net;
  return { total: r2(w.total + sum), from: wk, at: 0, own: false };
}
function pByDay(){ const by = {}; J.trades.forEach(t => { const k = jDay(t); (by[k] = by[k] || []).push(t); }); return by; }
function pDay(k, w, by){
  const P = pGet(), tr = (by[k] || []).filter(t => k !== w.from || !w.at || jT(t) >= w.at);
  const man = !tr.length && P.man[k] != null ? P.man[k] : null;
  return { k, tr, man, net: r2(man != null ? man : tr.reduce((s, t) => s + t.pnl, 0)), has: tr.length > 0 || man != null };
}
function pWeek(wk, by){
  const P = pGet(); by = by || pByDay(); const w = pStart(wk, by); if(!w) return null;
  const W = { wk, w, limit: r2(w.total * P.week / 100), net: 0, low: 0, days: [], bad: 0 };
  for(let i = 0; i < 7; i++){
    const k = pAdd(wk, i); if(k < w.from){ W.days.push({ k, off: true }); continue; }
    const d = pDay(k, w, by); d.cap = r2(w.total + W.net); d.D = r2(d.cap * P.risk / 100); const ch = pChain(d.D, P.ops), lim = Math.max(d.D, ch.all);
    let cum = 0, stop = 0; d.after = 0; d.big = 0; d.low = 0;
    d.tr.forEach(t => { if(stop) d.after++; if(t.amt > ch.max * 1.15) d.big++; cum += t.pnl; d.low = Math.min(d.low, cum); W.low = Math.min(W.low, W.net + cum);
      if(!stop && (cum <= -lim + 0.005 || cum >= d.D - 0.005)) stop = cum < 0 ? -1 : 1; });
    if(d.man != null){ d.low = Math.min(0, d.man); W.low = Math.min(W.low, W.net + d.man); if(d.man <= -lim + 0.005) stop = -1; else if(d.man >= d.D - 0.005) stop = 1; }
    d.stop = stop; d.over = d.low < -lim - 0.005; d.ch = ch; W.net = r2(W.net + d.net);
    d.warn = []; if(d.big) d.warn.push(d.big + (d.big === 1 ? ' operación más grande' : ' operaciones más grandes') + ' que tu tope de ' + money(ch.max));
    if(d.over) d.warn.push('pasaste el límite del día (' + money(lim) + ')'); if(d.after) d.warn.push('seguiste ' + d.after + (d.after === 1 ? ' operación' : ' operaciones') + ' después de tener que cerrar');
    if(d.warn.length) W.bad++; W.days.push(d);
  }
  W.cap = r2(w.total + W.net); W.done = W.low <= -W.limit + 0.005; W.left = W.done ? 0 : r2(Math.max(0, W.limit + W.net)); return W;
}
/** Qué toca hacer hoy. */
function pState(W, by){
  const td = today(), d = W.days.find(x => x.k === td);
  if(W.done) return { c: 'loss', t: 'Se acabó la semana', s: `Llegaste a tu límite de ${money(W.limit)}. No operes hasta el lunes.` };
  if(d && d.stop < 0) return { c: 'loss', t: 'Por hoy se cierra', s: 'Tocaste el límite del día. Cierra Pocket Option y no la abras hasta mañana.' };
  if(d && d.stop > 0) return { c: 'win', t: 'Meta cumplida, cierra', s: 'Ya hiciste lo de hoy. Lo que sigue es riesgo de más.' };
  const last = []; for(let i = 1; i <= 2; i++){ const k = pAdd(td, -i), x = W.days.find(z => z.k === k), y = x && !x.off ? x : (x && x.off ? null : pDay(k, { from: '', at: 0 }, by)); if(y && y.has) last.push(y.net); }
  if(last.length === 2 && last[0] < 0 && last[1] < 0 && !(d && d.has)) return { c: 'gold', t: 'Hoy mejor descansa', s: 'Vienes de 2 días perdiendo seguidos. Un día sin operar te cuesta menos que uno con la cabeza caliente.' };
  return { c: 'good', t: 'Puedes operar', s: 'Si te aparece el «esta sí la gano», esa es la señal para cerrar.' };
}
function pCardHtml(){
  const P = pGet(), by = pByDay(), td = today(), wk = pMon(td), W = pWeek(wk, by);
  if(pEdit || !W) return pFormHtml(W);
  const s = pState(W, by), d = W.days.find(x => x.k === td), D0 = d && !d.off ? d.D : r2(W.cap * P.risk / 100), D = Math.min(D0, W.left); let nop = P.ops; while(nop > 1 && pChain(D, nop).all > Math.max(W.left, 1)) nop--; const ch = pChain(D, nop), e0 = pChain(D0, P.ops).e; if(ch.e > e0){ ch.e = e0; ch.max = r2(e0 * Math.pow(2, nop - 1)); }
  const used = W.limit ? Math.min(100, Math.max(0, W.done ? 100 : -W.net / W.limit * 100)) : 0;
  const seen = W.days.filter(x => !x.off);
  const warns = seen.filter(x => x.warn.length);
  const past = Object.keys(P.weeks).length ? pPast(by, wk) : [];
  return `<div class="card" style="border-color:var(--${s.c});"><p class="faint" style="margin:0;">Plan de la semana</p>
      <p class="card-title" style="margin:4px 0 4px 0;font-size:21px;color:var(--${s.c});">${s.t}</p><p class="muted">${s.s}</p>
      <div class="kv" style="margin-top:12px;border-top:none;padding-bottom:0;"><span>Te queda por arriesgar esta semana</span><b class="num">${money(W.left)}</b></div>
      <div class="progress"><span style="width:${used.toFixed(0)}%;background:var(--loss);"></span></div>
      <p class="faint" style="margin:0 0 10px 0;">Límite: ${money(W.limit)} (${pTxt(P.week)}% de ${money(W.w.total)}) · vas ${smoney(W.net)}</p>
      ${s.c === 'loss' || s.c === 'win' ? '' : `<div class="kv"><span>${D < D0 ? 'Hoy: pérdida máxima' : 'Hoy: meta y pérdida máxima'}</span><b class="num">${money(D)}</b></div>
      <div class="kv"><span>Primera operación</span><b class="num">${money(ch.e)}</b></div>
      <div class="kv"><span>La más grande permitida</span><b class="num">${money(ch.max)}</b></div>`}
      ${s.c === 'loss' || s.c === 'win' ? '' : nop < P.ops ? `<p class="faint" style="margin:6px 0 0 0;">Con lo que te queda de la semana solo alcanza para ${nop} operaci${nop > 1 ? 'ones' : 'ón'} en la cadena, no ${P.ops}.</p>` : ch.short ? `<p class="faint" style="margin:6px 0 0 0;">Con la entrada mínima de $1, la cadena completa de ${P.ops} arriesga ${money(ch.all)}.</p>` : ''}
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:12px 0 4px 0;">${W.days.map((x, i) => `<button class="chip" style="padding:8px 0;border-radius:10px;font-size:11px;text-align:center;min-width:0;${x.k === td ? 'border-color:var(--gold);' : ''}" ${x.off || x.k > td ? 'disabled' : `onclick="pOpenDay('${x.k}')"`}>${DIAS[i]}<br><b class="num ${x.has ? cls(x.net) : ''}">${x.has ? (x.net > 0 ? '+' : '') + Math.round(x.net) : '–'}</b>${x.warn && x.warn.length ? '<br>⚠' : ''}</button>`).join('')}</div>
      <p class="faint" style="margin:4px 0 0 0;">Toca un día para anotar cómo te fue si no has subido el historial.</p>
      ${warns.map(x => `<div class="insight"><i>⚠</i><span><b>${niceDate(x.k)}</b>: ${x.warn.join('; ')}.</span></div>`).join('')}
    </div>
    <div class="card"><p class="card-title">Cuánto dejar en el bróker</p>
      ${P.free ? `<div class="kv"><span>Deja en Pocket Option</span><b class="num">${money(W.limit)}</b></div><div class="kv"><span>Ten afuera, a salvo</span><b class="num pos">${money(Math.max(0, W.w.total - W.limit))}</b></div>
        <p class="faint" style="margin:8px 0 0 0;">Es la cuenta para empezar la semana. Si se acaba, no recargas hasta el lunes. La meta sigue saliendo de todo tu capital.</p>`
      : `<p class="muted">Todavía tienes el bono sin liberar, así que toda la plata sigue adentro. Cuando lo liberes, dejarías <b>${money(W.limit)}</b> y sacarías el resto.</p>`}
      <button class="btn btn-block" style="margin-top:10px;" onclick="pFree()">${P.free ? 'Volví a tomar un bono' : 'Ya liberé el bono'}</button></div>
    ${past.length ? `<div class="card"><p class="card-title">Semanas anteriores</p>${past.map(x => `<div class="kv"><span>${niceDate(x.wk)}<br><span class="faint">${x.done ? 'Llegó al límite' : 'Dentro del límite'}${x.bad ? ` · ${x.bad} día${x.bad > 1 ? 's' : ''} fuera del plan` : ''}</span></span><b class="num ${cls(x.net)}">${smoney(x.net)} · ${pct(x.w.total ? x.net / x.w.total * 100 : 0, 1)}</b></div>`).join('')}</div>` : ''}
    <button class="link" onclick="pEdit=true;render();scrollTo(0,0)">Cambiar mi plan o mi capital</button>`;
}
function pTxt(n){ return String(r2(n)); }
function pPast(by, wk){ const P = pGet(), first = Object.keys(P.weeks).sort()[0], out = []; for(let k = pAdd(wk, -7); k >= first && out.length < 8; k = pAdd(k, -7)){ const W = pWeek(k, by); if(W && W.days.some(d => d.has)) out.push(W); } return out; }
function pFormHtml(W){
  const P = pGet(), f = (id, label, v, help) => `<label class="f">${label}<input type="text" inputmode="decimal" id="${id}" value="${v}">${help ? `<span class="faint">${help}</span>` : ''}</label>`;
  const c = (k, l) => `<button class="chip ${pFrom === k ? 'active' : ''}" id="pf-${k}" onclick="pFrom='${k}';['now','mon'].forEach(x=>document.getElementById('pf-'+x).classList.toggle('active',x===pFrom))">${l}</button>`;
  return `<div class="card"><p class="card-title">${W ? 'Tu plan' : 'Arma tu plan de la semana'}</p>
    ${W ? f('p-total', 'Capital con el que empezó esta semana ($)', W.w.total, 'Lo que ya perdiste o ganaste esta semana se sigue contando: cambiar esto no borra el límite.') : f('p-total', 'Tu capital total ($)', '', 'Todo lo de trading: lo que está en Pocket Option más lo que tengas afuera.')}
    ${W ? '' : `<label class="f" style="margin-bottom:4px;">¿Ese capital es de cuándo?</label><div class="chips">${c('now', 'De ahora')}${c('mon', 'Del lunes al empezar')}</div>`}
    <div class="grid2">${f('p-risk', 'Meta y riesgo por día (%)', P.risk)}${f('p-week', 'Pérdida máxima por semana (%)', P.week)}</div>
    ${f('p-ops', 'Operaciones en tu cadena', P.ops, 'La entrada más las martingalas. Ej. 5 = 1, 2, 4, 8, 16.')}
    <button class="btn btn-solid btn-block" onclick="pSave()">Guardar plan</button>
    ${W ? `<button class="link" onclick="pEdit=false;render()">Cancelar</button>` : ''}
    <p class="faint" style="margin:8px 0 0 0;">Cada lunes se calcula solo otra vez, con lo que ganaste o perdiste.</p></div>`;
}
function pSave(){
  const v = id => pNum(document.getElementById(id).value), total = v('p-total'), risk = v('p-risk'), week = v('p-week'), ops = Math.round(v('p-ops'));
  if(!(total > 0)) return toast('Pon tu capital total');
  if(!(risk > 0 && risk <= 50) || !(week > 0 && week <= 100)) return toast('Revisa los porcentajes');
  if(week < risk) return toast('El límite de la semana no puede ser menor que el del día');
  if(!(ops >= 1 && ops <= 8)) return toast('La cadena va de 1 a 8 operaciones');
  const P = pGet(), td = today(), wk = pMon(td); Object.assign(P, { risk, week, ops });
  const cur = pStart(wk, pByDay());
  if(cur){ P.weeks[wk] = { total: r2(total), from: cur.from, at: cur.at }; }
  else P.weeks[wk] = pFrom === 'mon' ? { total: r2(total), from: wk, at: 0 } : { total: r2(total), from: td, at: pWall() };

  pEdit = false; jSave(); render(); scrollTo(0, 0); toast('Plan guardado');
}
function pFree(){ const P = pGet(); if(!sure('pfree', P.free ? 'Toca otra vez si tomaste otro bono' : 'Toca otra vez si ya lo liberaste')) return; P.free = !P.free; jSave(); render(); }
function pOpenDay(k){ sheet = { type: 'pday', day: k }; renderSheet(); }
function pSheetHtml(){
  const k = sheet.day, n = J.trades.filter(t => jDay(t) === k).length, m = pGet().man[k];
  if(n) return `<p class="card-title">${niceDate(k, true)}</p><p class="muted">Este día ya sale del historial que subiste (${n} operaciones).</p><button class="btn btn-block" style="margin-top:12px;" onclick="jOpenDay('${k}')">Ver el día</button>`;
  return `<p class="card-title">${niceDate(k, true)}</p><label class="f">¿Cuánto ganaste o perdiste? ($)<input type="text" inputmode="decimal" id="p-man" value="${m != null ? Math.abs(m) : ''}" placeholder="0"></label>
    <div class="row"><button class="btn btn-win" onclick="pMan('${k}',1)">Gané</button><button class="btn btn-loss" onclick="pMan('${k}',-1)">Perdí</button></div>
    ${m != null ? `<button class="link" onclick="delete pGet().man['${k}'];jSave();sheet=null;renderSheet();render()">Quitar lo anotado</button>` : ''}
    <p class="faint" style="margin:10px 0 0 0;">Cuando subas el historial de ese día, se usa el historial y no esto.</p>`;
}
function pMan(k, s){ const v = pNum(document.getElementById('p-man').value); if(!(v > 0)) return toast('Pon el monto'); pGet().man[k] = r2(v * s); jSave(); sheet = null; renderSheet(); render(); toast('Anotado'); }
