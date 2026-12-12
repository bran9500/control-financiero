TAB_TITLES.people = 'Deudas y gastos'; TAB_TITLES.cplan = 'Plan de deudas';

// =====================================================================
//  PLAN PARA SALIR DE DEUDAS — mes a mes, visual, con escenarios y metas
//  Primero se pagan las cuotas obligatorias (y los pagos programados);
//  lo que sobra va a la deuda que toque según la estrategia.
// =====================================================================
const PLAN_COLORS = ['#D85A30', '#7F77DD', '#D4537E', '#1D9E75', '#378ADD', '#BA7517', '#639922', '#993556', '#0F6E56', '#878787'];
let planOpen = null, planBest = null, planScen = false;
function planCfg(){
  data.plan2 = data.plan2 || {};
  const P = data.plan2;
  if(!P.method) P.method = 'interes';
  P.pauses = P.pauses || {}; P.order = P.order || []; P.goal = P.goal || null;
  return P;
}
function ymKey(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
function ymAdd(ym, n){ const [y, m] = ym.split('-').map(Number); return ymKey(new Date(y, m - 1 + n, 1)); }
function ymLabel(ym, long){ const [y, m] = ym.split('-').map(Number); const s = new Date(y, m - 1, 1).toLocaleDateString('es-ES', long ? { month:'long', year:'numeric' } : { month:'short' }).replace('.', ''); return capFirst(s) + (long ? '' : (y !== calToday().getFullYear() ? " '" + String(y).slice(2) : '')); }

/** Las deudas con su cuota mínima de cada mes (los pagos programados cuentan en su mes). */
function planDebts(){
  const t = todayISO();
  return (data.debts || []).filter(d => (+d.balance || 0) > 0.004).map((d, i) => {
    const sched = {};
    (d.schedule || []).filter(x => x.date >= t).forEach(x => { const k = x.date.slice(0, 7); sched[k] = (sched[k] || 0) + (+x.amount || 0); });
    const min = d.payFreq === 'week' && (+d.weeklyPayment || 0) > 0 ? (+d.weeklyPayment) * 52 / 12 : (+d.monthlyPayment || 0);
    const day = d.payFreq === 'week' ? null : (d.dueDate ? isoToDate(d.dueDate).getDate() : null);
    return { id:d.id, name:d.name, bal:+d.balance || 0, rate:+d.rate || 0, min, day, weekly: d.payFreq === 'week', sched, owner:ownerOf(d), flexible:!!d.flexible, color:PLAN_COLORS[i % PLAN_COLORS.length] };
  });
}
/** Plata del mes para deudas = lo que entra − gastos fijos − lo de gastar. */
function planIncome(){
  if(aiCoupleOn()) return coupleWeeklyIncome().total * 52 / 12;
  const t0 = calToday(), from = addDays(t0, -60);
  const L = allIncomes().filter(x => isoToDate(x.date) >= from);
  return L.reduce((s, x) => s + (+x.amount || 0), 0) / 60 * 30.4;
}
function planBudgetAuto(){
  const inc = planIncome();
  const fixed = (data.expenses || []).reduce((s, e) => s + expenseMonthly(e), 0);
  let living = 0;
  if(aiCoupleOn()){ const cd = coupleData(); living = ((+cd.daily || 0) + (+cd.budget.me || 0) + (+cd.budget.her || 0)) * 52 / 12 + (cd.shared || []).filter(x => x.inMine === false).reduce((s, x) => s + (+x.amount || 0), 0); }
  return { inc, fixed, living, free: inc - fixed - living };
}
function planBudget(){ const P = planCfg(); return P.budget != null && P.budget !== '' ? +P.budget : Math.max(0, planBudgetAuto().free); }

function planSim(opts){
  opts = opts || {};
  const P = planCfg();
  const method = opts.method || P.method;
  const pauses = opts.pauses || P.pauses;
  const B = planBudget() + (opts.extra || 0);
  const t0 = calToday(), dim = new Date(t0.getFullYear(), t0.getMonth() + 1, 0).getDate(), frac = (dim - t0.getDate() + 1) / dim;
  const ds = planDebts().map(d => Object.assign({}, d, { paid:0, end:null }));
  const start = ymKey(calToday());
  const months = [];
  let interest = 0, intFree = ds.some(d => d.rate > 0) ? null : -1;
  const ord = list => {
    if(method === 'pequena') return list.slice().sort((a, b) => a.bal - b.bal || b.rate - a.rate);
    if(method === 'mio'){ const o = P.order; return list.slice().sort((a, b) => ((o.indexOf(a.id) + 1) || 999) - ((o.indexOf(b.id) + 1) || 999)); }
    return list.slice().sort((a, b) => b.rate - a.rate || a.bal - b.bal);
  };
  for(let m = 0; m < 120 && ds.some(d => d.bal > 0.005); m++){
    const ym = ymAdd(start, m);
    const pays = {}, done = [];
    ds.forEach(d => { if(d.bal > 0.005 && d.rate > 0){ const i = d.bal * d.rate / 100 / 12; d.bal += i; interest += i; } });
    let used = 0;
    ds.forEach(d => {
      if(d.bal <= 0.005) return;
      let base = d.sched[ym] != null ? d.sched[ym] : (Object.keys(d.sched).length && !d.min ? 0 : d.min);
      // Este mes ya va por la mitad: lo que vencía antes de hoy ya se pagó (o se ve en Revisión).
      if(m === 0 && d.sched[ym] == null){ if(d.weekly) base = d.min * frac; else if(d.day && d.day < t0.getDate()) base = 0; }
      const pz = pauses[d.id];
      if(pz && m < (+pz.months || 0)) base = Math.min(base, +pz.amount || 0);
      const p = Math.min(d.bal, base);
      d.bal -= p; pays[d.id] = (pays[d.id] || 0) + p; used += p;
    });
    let left = (m === 0 ? B * frac : B) - used;
    const short = left < -0.5 ? -left : 0;
    for(const d of ord(ds.filter(x => x.bal > 0.005 && !(pauses[x.id] && m < (+pauses[x.id].months || 0))))){
      if(left <= 0.005) break;
      const p = Math.min(d.bal, left); d.bal -= p; left -= p; pays[d.id] = (pays[d.id] || 0) + p;
    }
    ds.forEach(d => { if(d.bal <= 0.005 && d.end === null){ d.bal = 0; d.end = m; done.push(d.name); } });
    if(intFree === null && ds.every(d => d.rate <= 0 || d.bal <= 0.005)) intFree = m;
    months.push({ ym, pays, done, short, total:Object.values(pays).reduce((s, v) => s + v, 0), left:Math.max(0, left) });
    if(m > 24 && months.slice(-12).every(x => x.total < 0.5)) break;
  }
  const finished = ds.every(d => d.bal <= 0.005);
  return { months, debts:ds, interest, end: finished ? months.length - 1 : null, intFree: intFree === -1 ? -1 : intFree, start, B };
}
function planFindBest(){
  const P = planCfg();
  const base = planSim({ pauses:{} });
  const cands = [{ label:'Pagar todo normal, primero lo que tiene interés', method:'interes', pauses:{} }, { label:'Primero la deuda más pequeña', method:'pequena', pauses:{} }];
  planDebts().filter(d => d.rate <= 0 && d.min > 0 && !Object.keys(d.sched).length).forEach(d => {
    [1, 2, 3].forEach(n => cands.push({ label:`Pausar ${d.name} ${n} mes${n > 1 ? 'es' : ''}`, method:'interes', pauses:{ [d.id]:{ months:n, amount:0 } } }));
    cands.push({ label:`Bajar ${d.name} a la mitad 3 meses`, method:'interes', pauses:{ [d.id]:{ months:3, amount:Math.round(d.min / 2) } } });
  });
  const score = r => [r.intFree == null ? 999 : r.intFree, r.end == null ? 999 : r.end, r.interest];
  const res = cands.map(c => Object.assign(c, { r:planSim({ method:c.method, pauses:c.pauses }) }));
  res.sort((a, b) => { const A = score(a.r), Bs = score(b.r); return A[0] - Bs[0] || A[1] - Bs[1] || A[2] - Bs[2]; });
  planBest = { best:res[0], base, all:res.slice(0, 4) };
  render();
}
function planApplyBest(){ if(!planBest) return; const P = planCfg(); P.method = planBest.best.method; P.pauses = JSON.parse(JSON.stringify(planBest.best.pauses)); planBest = null; saveData(); render(); showToast('Plan aplicado.'); }
function planSet(k, v){ const P = planCfg(); P[k] = v; saveData(); render(); }
function planSetPause(id, v){
  const P = planCfg(), d = planDebts().find(x => x.id === id);
  if(!v) delete P.pauses[id];
  else { const [n, how] = v.split(':'); P.pauses[id] = { months:+n, amount: how === 'half' ? Math.round((d ? d.min : 0) / 2) : how === 'q50' ? Math.round(50 * 52 / 12) : 0 }; }
  saveData(); render();
}
function planMove(id, dir){
  const P = planCfg(); const ids = planDebts().map(d => d.id);
  let o = P.order.filter(x => ids.includes(x)); ids.forEach(x => { if(!o.includes(x)) o.push(x); });
  const i = o.indexOf(id), j = i + dir; if(j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]]; P.order = o; P.method = 'mio'; saveData(); render();
}
function planSetGoal(){
  const kind = (document.getElementById('pg-kind') || {}).value || 'interes', ym = (document.getElementById('pg-ym') || {}).value || '';
  if(!ym) return showToast('Elige el mes de la meta.');
  planSet('goal', { kind, ym });
}
/** Cuánto extra al mes hace falta para llegar a la meta. */
function planGoalNeed(){
  const P = planCfg(); if(!P.goal) return null;
  const start = ymKey(calToday());
  const [gy, gm] = P.goal.ym.split('-').map(Number), [sy, sm] = start.split('-').map(Number);
  const idx = (gy - sy) * 12 + (gm - sm);
  const hit = r => { const v = P.goal.kind === 'todo' ? r.end : r.intFree; return v != null && v <= idx; };
  if(idx < 0) return { idx, extra:null };
  if(hit(planSim())) return { idx, extra:0 };
  let lo = 0, hi = 20000;
  if(!hit(planSim({ extra:hi }))) return { idx, extra:null };
  for(let k = 0; k < 22; k++){ const mid = (lo + hi) / 2; if(hit(planSim({ extra:mid }))) hi = mid; else lo = mid; }
  return { idx, extra:Math.ceil(hi) };
}
/** Resumen corto del plan para Claude. */
function planSummaryForAI(){
  const r = planSim(), P = planCfg();
  return { plata_para_deudas_al_mes: Math.round(r.B), estrategia: { interes:'primero mayor interés', pequena:'primero la más pequeña', mio:'orden manual' }[P.method], pausas: P.pauses,
    sin_deudas_de_interes: r.intFree == null ? 'nunca' : r.intFree < 0 ? 'ya' : ymLabel(ymAdd(r.start, r.intFree), true), todo_pagado: r.end == null ? 'no alcanza' : ymLabel(ymAdd(r.start, r.end), true), intereses_totales: Math.round(r.interest),
    meses: r.months.slice(0, 18).map(m => ({ mes:m.ym, pagos:Object.fromEntries(Object.entries(m.pays).filter(([, v]) => v > 0.5).map(([id, v]) => [(r.debts.find(d => d.id === id) || {}).name, Math.round(v)])), terminan:m.done, falta:Math.round(m.short) })) };
}
function planAskClaude(){
  setTab('ai');
  aiAsk('Analiza mi plan para salir de deudas y dime qué cambiarías para salir más rápido de las deudas con interés y ahorrar intereses. Considera pausar o bajar deudas sin interés, mover pagos flexibles y meter plata extra. Dame 2 o 3 escenarios con números y fechas. PLAN: ' + JSON.stringify(planSummaryForAI()), true);
}

function renderDebtPlan(){
  const P = planCfg();
  const ds = planDebts();
  if(!ds.length) return `<div class="card"><p class="card-title">Plan para salir de deudas</p><p class="item-meta">No tienes deudas con saldo. 🎉</p></div>`;
  const auto = planBudgetAuto();
  const r = planSim();
  const base = Object.keys(P.pauses).length ? planSim({ pauses:{} }) : null;
  const lbl = i => i == null ? 'No alcanza' : i < 0 ? 'Ya' : ymLabel(ymAdd(r.start, i), true);
  const diffM = (a, b) => (a == null || b == null) ? '' : a < b ? ` <span style="color:var(--good)">(${b - a} mes${b - a > 1 ? 'es' : ''} antes)</span>` : a > b ? ` <span style="color:var(--warn)">(${a - b} mes${a - b > 1 ? 'es' : ''} después)</span>` : '';
  const colorOf = id => (ds.find(d => d.id === id) || {}).color || '#878787';
  const maxT = Math.max(1, ...r.months.map(m => m.total));
  const shortMonths = r.months.filter(m => m.short > 0.5);
  const cs = ds.find(d => /child|manutenc/i.test(d.name));
  const csEnd = cs ? (r.debts.find(d => d.id === cs.id) || {}).end : null;
  let h = `<div class="card">
    <p class="card-title">Plan para salir de deudas</p>
    <p class="item-meta" style="margin:4px 0 10px 0;">Cada mes se pagan las cuotas obligatorias y lo que sobra va a la deuda que toca. La barra muestra a dónde va la plata; ✓ marca la deuda que se termina ese mes.</p>
    <div class="mini-grid" style="margin-bottom:10px;">
      <div class="mini"><p class="mini-label">Sin deudas con interés</p><p class="mini-value" style="font-size:16px;">${lbl(r.intFree)}${base ? diffM(r.intFree, base.intFree) : ''}</p></div>
      <div class="mini"><p class="mini-label">Todo pagado</p><p class="mini-value" style="font-size:16px;">${lbl(r.end)}${base ? diffM(r.end, base.end) : ''}</p></div>
      <div class="mini"><p class="mini-label">Intereses que pagas</p><p class="mini-value" style="font-size:16px;">${fmtMoney(r.interest)}${base && base.interest - r.interest > 1 ? ` <span style="color:var(--good);font-size:12px;">ahorras ${fmtMoney(base.interest - r.interest)}</span>` : ''}</p></div>
      ${cs ? `<div class="mini"><p class="mini-label">${escapeAttr(cs.name)} en $0 (pasaporte)</p><p class="mini-value" style="font-size:16px;">${lbl(csEnd)}</p></div>` : `<div class="mini"><p class="mini-label">Para deudas al mes</p><p class="mini-value" style="font-size:16px;">${fmtMoney(r.B)}</p></div>`}
    </div>
    ${shortMonths.length ? `<p class="item-meta" style="color:var(--warn);margin:0 0 8px 0;">⚠ En ${shortMonths.length} mes${shortMonths.length > 1 ? 'es' : ''} no alcanza para las cuotas obligatorias (falta ${fmtMoney(Math.max(...shortMonths.map(m => m.short)))} en el peor). Revisa lo que entra o pausa algo flexible.</p>` : ''}
    <div style="display:flex;flex-wrap:wrap;gap:10px;font-size:11.5px;color:var(--ink-dim);margin-bottom:8px;">${ds.map(d => `<span><i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${d.color};margin-right:4px;vertical-align:middle;"></i>${escapeAttr(d.name)}${d.rate ? ' ' + d.rate + '%' : ''}</span>`).join('')}</div>
    ${r.months.slice(0, 36).map((m, i) => `<div style="border-top:1px solid var(--line);padding:8px 0;cursor:pointer;" onclick="planOpen=planOpen===${i}?null:${i};render()">
      <div style="display:grid;grid-template-columns:52px 1fr 64px;gap:8px;align-items:center;">
        <span style="font-size:13px;font-weight:600;">${ymLabel(m.ym)}</span>
        <div><div style="display:flex;height:16px;border-radius:5px;overflow:hidden;background:var(--surface-raised);">${Object.entries(m.pays).filter(([, v]) => v > 0.5).map(([id, v]) => `<div style="width:${(v / maxT * 100).toFixed(1)}%;background:${colorOf(id)};"></div>`).join('')}</div>
          ${m.done.length ? `<div style="font-size:11.5px;color:var(--good);margin-top:3px;">✓ termina: ${m.done.map(escapeAttr).join(', ')}</div>` : ''}
          ${m.short > 0.5 ? `<div style="font-size:11.5px;color:var(--warn);margin-top:3px;">Falta ${fmtMoney(m.short)} para las cuotas</div>` : ''}</div>
        <span class="num" style="font-size:12px;text-align:right;color:var(--ink-dim);">${fmtMoney(m.total).replace('.00', '')}</span>
      </div>
      ${planOpen === i ? `<div style="margin-top:6px;">${Object.entries(m.pays).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).map(([id, v]) => `<div class="mini-row"><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${colorOf(id)};margin-right:6px;"></i>${escapeAttr((ds.find(d => d.id === id) || {}).name)}</span><b>${fmtMoney(v)}</b></div>`).join('')}${m.left > 0.5 ? `<div class="mini-row"><span>Sobra</span><b>${fmtMoney(m.left)}</b></div>` : ''}</div>` : ''}
    </div>`).join('')}
    ${r.months.length > 36 ? `<p class="item-meta">…sigue ${r.months.length - 36} meses más.</p>` : ''}
  </div>`;
  // Lo mejor que encontré
  h += `<div class="card"><p class="card-title">🔎 Buscar el mejor camino</p>
    <p class="item-meta" style="margin:4px 0 10px 0;">La app prueba varios escenarios (pausar o bajar deudas sin interés, otro orden) y te dice cuál te saca antes de las deudas con interés.</p>
    <div class="field-row"><button class="btn btn-solid" style="flex:1;" onclick="planFindBest()">Probar escenarios</button>${aiHasKey() ? `<button class="btn" style="flex:1;" onclick="planAskClaude()">✨ Que Claude lo analice</button>` : ''}</div>
    ${planBest ? `<div style="margin-top:12px;">
      <p class="sub-head" style="margin-top:0;">Lo mejor que encontré</p>
      ${(() => { const cur = planSim(); const b = planBest.best.r; return (cur.intFree === b.intFree && cur.end === b.end && Math.abs(cur.interest - b.interest) < 1) ? '<p class="item-meta" style="color:var(--good);">Tu plan de ahora ya es igual de bueno que el mejor.</p>' : ''; })()}
      ${planBest.all.map((c, k) => `<div class="mini-row" style="${k === 0 ? 'color:var(--ink);' : ''}"><span>${k === 0 ? '⭐ ' : ''}${escapeAttr(c.label)}</span><b style="font-size:12px;">${c.r.intFree == null ? '—' : c.r.intFree < 0 ? 'ya' : ymLabel(ymAdd(c.r.start, c.r.intFree))} · ${fmtMoney(c.r.interest).replace('.00', '')} int.</b></div>`).join('')}
      <p class="item-meta">Fecha = cuando quedas sin deudas con interés. "int." = intereses que pagarías en total.</p>
      <button class="btn btn-solid btn-block" style="margin-top:8px;" onclick="planApplyBest()">Usar "${escapeAttr(planBest.best.label)}"</button></div>` : ''}
  </div>`;
  // Escenario manual
  h += `<div class="card"><p class="card-title">Escenario</p>
    <div class="field"><label>Estrategia</label><select onchange="planSet('method',this.value)">
      <option value="interes" ${P.method === 'interes' ? 'selected' : ''}>Primero lo que cobra más interés (recomendado)</option>
      <option value="pequena" ${P.method === 'pequena' ? 'selected' : ''}>Primero la deuda más pequeña</option>
      <option value="mio" ${P.method === 'mio' ? 'selected' : ''}>Mi propio orden</option></select></div>
    <p class="sub-head">Pausar o bajar deudas</p>
    ${ds.map(d => { const pz = P.pauses[d.id]; const v = pz ? pz.months + ':' + (pz.amount === 0 ? 'zero' : Math.abs(pz.amount - Math.round(d.min / 2)) < 1 ? 'half' : 'q50') : '';
      return `<div class="mini-row" style="gap:8px;"><span style="flex:1;min-width:0;">${P.method === 'mio' ? `<button class="cal-nav" style="width:26px;height:26px;font-size:12px;" onclick="planMove('${d.id}',-1)">▲</button> ` : ''}${escapeAttr(d.name)} <span class="item-meta">${fmtMoney(d.min).replace('.00', '')}/mes${d.rate ? ' · ' + d.rate + '%' : ''}</span></span>
        <select style="width:auto;max-width:150px;padding:6px 8px;font-size:12.5px;" onchange="planSetPause('${d.id}',this.value)">
          <option value="" ${!v ? 'selected' : ''}>Normal</option>
          ${[1, 2, 3, 6].map(n => `<option value="${n}:zero" ${v === n + ':zero' ? 'selected' : ''}>Pausar ${n} mes${n > 1 ? 'es' : ''}</option>`).join('')}
          <option value="3:half" ${v === '3:half' ? 'selected' : ''}>Mitad 3 meses</option>
          <option value="3:q50" ${v === '3:q50' ? 'selected' : ''}>$50/sem 3 meses</option></select></div>`; }).join('')}
    <p class="sub-head">Plata para deudas cada mes</p>
    <div class="mini-row"><span>Entra (los dos)</span><b>${fmtMoney(auto.inc)}</b></div>
    <div class="mini-row"><span>Gastos fijos</span><b>−${fmtMoney(auto.fixed)}</b></div>
    ${auto.living > 0.5 ? `<div class="mini-row"><span>Para gastar / día a día</span><b>−${fmtMoney(auto.living)}</b></div>` : ''}
    <div class="mini-row"><span>Queda para deudas</span><b>${fmtMoney(Math.max(0, auto.free))}</b></div>
    <div class="field" style="margin-top:8px;"><label>Usar otra cifra (vacío = automático)</label><input type="text" inputmode="decimal" value="${P.budget != null && P.budget !== '' ? P.budget : ''}" placeholder="${Math.round(Math.max(0, auto.free))}" onchange="planSet('budget', this.value === '' ? null : parseMoney(this.value))"></div>
    ${auto.inc < 1 ? '<p class="item-meta" style="color:var(--warn);">Falta lo que les pagan: anótalo en Deudas y gastos → Lo que entra.</p>' : ''}
  </div>`;
  // Meta
  const g = planGoalNeed();
  h += `<div class="card"><p class="card-title">🎯 Meta</p>
    ${P.goal ? `<p class="muted" style="margin:4px 0 8px 0;">${P.goal.kind === 'todo' ? 'Todo pagado' : 'Sin deudas con interés'} para <b>${ymLabel(P.goal.ym, true)}</b>: ${g && g.extra === 0 ? '<span style="color:var(--good)">con el plan de ahora llegas ✓</span>' : g && g.extra ? `te faltan <b>${fmtMoney(g.extra)} al mes</b> (${fmtMoney(g.extra * 12 / 52)} por semana) más para llegar.` : 'no se puede llegar a esa fecha con montos razonables.'}</p>` : '<p class="item-meta" style="margin:4px 0 8px 0;">Pon una fecha y la app te dice cuánto extra por semana necesitas.</p>'}
    <div class="field-row"><select id="pg-kind"><option value="interes" ${P.goal && P.goal.kind === 'interes' ? 'selected' : ''}>Sin deudas con interés</option><option value="todo" ${P.goal && P.goal.kind === 'todo' ? 'selected' : ''}>Todo pagado</option></select>
      <input type="month" id="pg-ym" value="${P.goal ? P.goal.ym : ymAdd(ymKey(calToday()), 8)}"></div>
    <div class="field-row" style="margin-top:8px;"><button class="btn btn-solid" style="flex:1;" onclick="planSetGoal()">Guardar meta</button>${P.goal ? `<button class="btn" onclick="planSet('goal',null)">Quitar</button>` : ''}</div>
  </div>`;
  return h;
}
function planHomeCard(){
  const ds = planDebts(); if(!ds.length) return '';
  const r = planSim();
  const m = r.months[0]; if(!m) return '';
  const top = Object.entries(m.pays).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const next = r.months.find(x => x.done.length);
  return `<div class="card clickable" style="cursor:pointer;" onclick="setTab('cplan')">
    <div class="card-head" style="margin-bottom:4px;"><div><p class="card-title">Plan de deudas · este mes</p><p class="card-sub">${next ? 'Próxima en terminarse: ' + escapeAttr(next.done[0]) + ' (' + ymLabel(next.ym, true) + ')' : ''}</p></div><span class="chevron">›</span></div>
    ${top.map(([id, v]) => `<div class="mini-row"><span>${escapeAttr((ds.find(d => d.id === id) || {}).name)}</span><b>${fmtMoney(v)}</b></div>`).join('')}
    <div class="mini-row"><span>Sin deudas con interés</span><b>${r.intFree == null ? '—' : r.intFree < 0 ? 'Ya' : ymLabel(ymAdd(r.start, r.intFree), true)}</b></div>
  </div>`;
}
