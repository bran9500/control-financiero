// =====================================================================
//  PLAN PARA SALIR DE DEUDAS (Nosotros → Deudas)
//  - Tres formas de ordenar: nuestro orden (a mano), avalancha y bola de nieve.
//  - Meta: "salir en N meses" → la app calcula cuánto abonar extra al mes y a la semana.
//  - Mes a mes: cuánto va a cada deuda, cuál se termina y cuánto queda.
//  - Registrar abono: eliges la deuda, se resta del saldo y el plan se recalcula solo.
// =====================================================================

// Simula mes a mes: se paga el mínimo de cada deuda y todo lo demás va a la deuda de turno.
// Cuando una deuda se termina, su mínimo pasa a la siguiente (por eso cada vez se paga más rápido).
// method: 'custom' (nuestro orden) | 'avalanche' (mayor interés primero) | 'snowball' (menor saldo primero) | 'minimos'
function simulateDebts(list, extra, method, customOrder){
  const ds = list.map(d => ({ id:d.id, name:d.name, owner:d.owner, bal:d.balance, rate:d.rate, min:d.min, paidOff:null, interest:0, startBal:d.balance }));
  const budget = ds.reduce((s,d) => s + d.min, 0) + (method === 'minimos' ? 0 : Math.max(0, extra));
  const pos = id => { const i = (customOrder || []).indexOf(id); return i < 0 ? 999 : i; };
  const order = ds.slice().sort((a,b) => method === 'custom'
    ? (pos(a.id) - pos(b.id)) || (a.bal - b.bal)
    : method === 'snowball'
      ? (a.bal - b.bal) || (b.rate - a.rate)
      : (b.rate - a.rate) || (a.bal - b.bal));
  let month = 0, totalInterest = 0, firstMonth = null;
  const timeline = [];
  const MAX = 600;
  while(ds.some(d => d.bal > 0.005) && month < MAX){
    month++;
    ds.forEach(d => { if(d.bal > 0.005){ const i = d.bal * (d.rate / 100) / 12; d.bal += i; d.interest += i; totalInterest += i; } });
    let left = budget;
    const pays = {}, mins = {};
    // 1) mínimos
    ds.forEach(d => { if(d.bal > 0.005){ const p = Math.min(d.min, d.bal, left); d.bal -= p; left -= p; pays[d.id] = (pays[d.id]||0) + p; mins[d.id] = p; } });
    // 2) lo que sobra, a la deuda de turno (y si se termina, a la siguiente)
    if(method !== 'minimos'){
      for(const d of order){
        if(left <= 0.005) break;
        if(d.bal > 0.005){ const p = Math.min(d.bal, left); d.bal -= p; left -= p; pays[d.id] = (pays[d.id]||0) + p; }
      }
    }
    if(month === 1) firstMonth = pays;
    const done = [];
    ds.forEach(d => { if(d.bal <= 0.005 && d.paidOff === null){ d.bal = 0; d.paidOff = month; done.push(d.id); } });
    if(month <= 120) timeline.push({ month, pays, mins, done, left: ds.reduce((s,d) => s + Math.max(0, d.bal), 0) });
    // Si en 24 meses no baja nada (los pagos no cubren el interés), no se termina nunca.
    if(month === 24 && ds.every(d => d.bal >= d.startBal - 0.01 && d.paidOff === null)) break;
  }
  const done = ds.every(d => d.paidOff !== null);
  return { months: done ? month : null, totalInterest, budget, debts: ds, firstMonth: firstMonth || {}, stuck: !done,
           order: order.map(d => d.id), timeline };
}

// Extra mínimo al mes (además de los mínimos) para terminar en 'goal' meses o antes.
function extraForGoal(debts, goal, method, order){
  if(!debts.length) return 0;
  const fits = x => { const s = simulateDebts(debts, x, method, order); return !s.stuck && s.months <= goal; };
  if(fits(0)) return 0;
  let lo = 0, hi = Math.max(100, debts.reduce((s,d) => s + d.balance, 0));
  if(!fits(hi)) return hi;
  for(let i = 0; i < 40; i++){ const mid = (lo + hi) / 2; if(fits(mid)) hi = mid; else lo = mid; }
  return Math.ceil(hi);
}

// Orden guardado (ids del plan) completado con las deudas nuevas al final (de menor a mayor saldo).
function planOrder(debts){
  const cd = coupleData();
  const saved = (cd.plan.order || []).filter(id => debts.some(d => d.id === id));
  const rest = debts.filter(d => !saved.includes(d.id)).sort((a,b) => a.balance - b.balance).map(d => d.id);
  return saved.concat(rest);
}
function planMethod(){
  const m = coupleData().plan.method;
  return m === 'snowball' || m === 'custom' ? m : 'avalanche';
}
// Todo lo que el plan necesita en un solo lugar (lo usa Inicio y la pantalla del plan).
let planMemo = { key:null, val:null };
function planMethodLabel(){ const m = planMethod(); return m === 'custom' ? 'de ustedes (su orden)' : m === 'snowball' ? 'bola de nieve' : 'avalancha'; }
function planCurrent(){
  const cd = coupleData();
  const debts = coupleDebts().filter(d => !d.excluded);
  const key = JSON.stringify([debts, cd.plan]);
  if(planMemo.key === key) return Object.assign({}, planMemo.val, { cd });
  const method = planMethod();
  const order = planOrder(debts);
  const mode = cd.plan.mode === 'meta' ? 'meta' : 'extra';
  const goal = Math.max(1, +cd.plan.goal || 8);
  const extra = mode === 'meta' ? extraForGoal(debts, goal, method, order) : Math.max(0, cd.plan.extra || 0);
  const sim = debts.length ? simulateDebts(debts, extra, method, order) : null;
  planMemo = { key, val:{ debts, method, order, mode, goal, extra, sim } };
  return { cd, debts, method, order, mode, goal, extra, sim };
}

function setPlanMode(m){ const cd = coupleData(); cd.plan.mode = m === 'meta' ? 'meta' : 'extra'; coupleSave(); render(); }
function setPlanGoal(v){ const cd = coupleData(); cd.plan.goal = Math.max(1, Math.min(120, parseInt(v, 10) || 8)); cd.plan.mode = 'meta'; coupleSave(); render(); }
function movePlanDebt(id, dir){
  const cd = coupleData();
  const debts = coupleDebts().filter(d => !d.excluded);
  const order = planOrder(debts);
  const i = order.indexOf(id), j = i + dir;
  if(i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  cd.plan.order = order; cd.plan.method = 'custom';
  coupleSave(); render();
}
function monthLabel(m){
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + m - 1);
  return capFirst(d.toLocaleDateString('es-ES', { month:'short', year:'numeric' }).replace('.', ''));
}

// ---------------------------------------------------------------- ABONOS
// Un abono a mano (efectivo, Zelle desde otra cuenta, el sobrante del mes…): se elige la deuda y se resta del saldo.
// Los pagos del banco marcados como "Pago de deuda" ya restan solos: no hace falta anotarlos aquí.
let planAbonoOpen = false;
function planDebtRef(key){
  const cd = coupleData();
  if(String(key).startsWith('m:')) return (data.debts || []).find(d => d.id === key.slice(2)) || null;
  if(String(key).startsWith('p:')) return (cd.debts || []).find(d => d.id === key.slice(2)) || null;
  return null;
}
function submitPlanAbono(){
  const g = id => (document.getElementById(id) || {}).value || '';
  const key = g('pab-debt'), amount = Math.round(parseMoney(g('pab-amt')) * 100) / 100, date = g('pab-date') || todayISO();
  const d = planDebtRef(key);
  if(!d){ showToast('Elige a qué deuda fue el abono.'); return; }
  if(!(amount > 0)){ showToast('Pon cuánto abonaron.'); return; }
  const applied = Math.min(amount, Math.max(0, +d.balance || 0));
  d.balance = Math.round(((+d.balance || 0) - applied) * 100) / 100;
  const cd = coupleData();
  cd.abonos = cd.abonos || [];
  cd.abonos.unshift({ id:'ab' + Date.now(), key, name:d.name, amount, applied, date, note: g('pab-note').trim() });
  planAbonoOpen = false;
  if(key.startsWith('m:')) saveData();
  coupleSave(); render();
  showToast(d.balance <= 0.004 ? `¡${d.name} quedó en cero! 🎉` : `Abono de ${fmtMoney(amount)} a ${d.name}. Queda ${fmtMoney(d.balance)}.`);
}
function undoPlanAbono(id){
  const cd = coupleData();
  const a = (cd.abonos || []).find(x => x.id === id);
  if(!a) return;
  const d = planDebtRef(a.key);
  if(d){ d.balance = Math.round(((+d.balance || 0) + (a.applied ?? a.amount)) * 100) / 100; if(a.key.startsWith('m:')) saveData(); }
  cd.abonos = cd.abonos.filter(x => x.id !== id);
  coupleSave(); render();
  showToast('Abono deshecho: el saldo volvió.');
}
function renderPlanAbonos(p){
  const cd = coupleData();
  const list = cd.abonos || [];
  const sel = p.sim && p.sim.order[0];
  const opts = p.order.map(id => p.debts.find(d => d.id === id)).filter(Boolean);
  const monthKey = todayISO().slice(0,7);
  const thisMonth = list.filter(a => (a.date || '').slice(0,7) === monthKey).reduce((s,a) => s + a.amount, 0);
  let html = `<div class="card">
    <div class="card-head"><div><p class="card-title">Registrar un abono</p><p class="card-sub">Elige la deuda: se resta del saldo y el plan se recalcula</p></div></div>`;
  if(planAbonoOpen){
    html += `<div class="field"><label>¿A qué deuda?</label><select id="pab-debt">${opts.map(d => `<option value="${d.id}" ${d.id===sel?'selected':''}>${escapeAttr(d.name)} · debe ${fmtMoney(d.balance)}${d.id===sel?' (la de turno)':''}</option>`).join('')}</select></div>
      <div class="field-row"><div class="field"><label>Monto</label><input type="text" inputmode="decimal" id="pab-amt" placeholder="0.00" style="font-family:var(--mono);"></div>
        <div class="field"><label>Fecha</label><input type="date" id="pab-date" value="${todayISO()}"></div></div>
      <div class="field"><label>Nota (opcional)</label><input type="text" id="pab-note" placeholder="Ej. efectivo de tatuajes"></div>
      <div class="btn-row"><button class="btn btn-primary" style="flex:1;" onclick="submitPlanAbono()">Guardar abono</button><button class="btn" onclick="planAbonoOpen=false;render()">Cancelar</button></div>
      <p class="item-meta" style="margin-top:8px;">Los pagos del banco que marcas como "Pago de deuda" ya restan solos. Anota aquí solo lo que no sale en el extracto (efectivo, otra cuenta, un abono extra).</p>`;
  } else {
    html += `<button class="btn btn-primary" style="width:100%;" onclick="planAbonoOpen=true;render()">+ Anotar abono</button>`;
  }
  if(list.length){
    html += `<p class="sub-head" style="margin:12px 0 4px 0;">Abonos anotados${thisMonth ? ` · este mes ${fmtMoney(thisMonth)}` : ''}</p>
      ${list.slice(0, 12).map((a,i) => `<div class="item-row ${i===0?'list-first':''}">
        <div class="item-main"><div class="item-name">${escapeAttr(a.name)}</div><div class="item-meta">${fmtShortDate(a.date)}${a.note ? ' · ' + escapeAttr(a.note) : ''}</div></div>
        <div class="item-amounts"><span class="item-amount" style="color:var(--good);">−${fmtMoney(a.amount)}</span></div>
        <button class="item-del" title="Deshacer" onclick="undoPlanAbono('${a.id}')">↺</button></div>`).join('')}`;
  }
  return html + `</div>`;
}

// ---------------------------------------------------------------- AJUSTES DEL 5 DE DICIEMBRE
// Lo que se cuadró ese día: orden de pago, tarjeta de ella, gastos unificados y meta de 8 meses.
const SEED_ORDER = [/child|manutenc/i, /capital/i, /oportun/i, /fk|irons/i, /\bmeta\b/i, /amazon/i, /tik\s*tok/i, /has\b|jona/i, /carlit/i];
const SEED_HER_EXP_OUT = /bus|uber|comida|maquill|cabello|u[ñn]as|renta/i;
function seedChanges(){
  const cd = coupleData();
  const out = [];
  const hasHerCap = (cd.debts || []).some(d => /capital/i.test(d.name));
  if(!hasHerCap) out.push(`Deuda de ${partnerName()}: <b>Capital One (tarjeta)</b> · $1,000 · mínimo $100 · día 18`);
  const ex = re => (data.expenses || []).find(e => re.test(e.name || ''));
  const renta = ex(/renta|rent\b/i), merc = ex(/mercado|comida casa/i), gas = ex(/gasolin/i);
  if(renta && Math.abs((renta.amount||0) - 1200) > 0.01) out.push(`Renta: ${fmtMoney(renta.amount)} → <b>$1,200</b> (la de los dos junta)`);
  if(merc && Math.abs((merc.amount||0) - 500) > 0.01) out.push(`Mercado: ${fmtMoney(merc.amount)} → <b>$500</b> al mes`);
  if(gas && !(expenseFreq(gas) === 'week' && Math.abs((gas.amount||0) - 25) < 0.01)) out.push(`Gasolina: ${fmtMoney(gas.amount)} → <b>$50 cada 2 semanas</b> ($25 a la semana)`);
  const outs = (cd.herExpenses || []).filter(x => SEED_HER_EXP_OUT.test(x.name || ''));
  if(outs.length) out.push(`Gastos de ${partnerName()}: ${outs.map(x => escapeAttr(x.name)).join(', ')} pasan a su <b>presupuesto personal de $600 al mes</b> (su teléfono queda como gasto fijo)`);
  else if(Math.abs((+cd.budget.her || 0) - 600 * 12 / 52) > 0.5) out.push(`Presupuesto personal de ${partnerName()}: <b>$600 al mes</b> ($138.46 a la semana)`);
  if(!(+cd.budget.me > 0)) out.push(`Tu presupuesto personal: <b>$160 al mes</b> ($36.92 a la semana, estimado; cámbialo en Personas)`);
  if(!(+cd.pay.her.amount > 0)) out.push(`Pago de ${partnerName()}: <b>$1,100 cada 2 semanas</b>`);
  out.push(`Orden para pagar: <b>child support atrasado → Capital One de ${partnerName()} → Oportun → las pequeñas sin interés → Don Carlitos</b>`);
  out.push(`Meta: <b>salir de las deudas en 8 meses</b>`);
  return out;
}
function applySeed1205(){
  const cd = coupleData();
  if(!(cd.debts || []).some(d => /capital/i.test(d.name)))
    cd.debts.push({ id:'pd' + Date.now(), createdAt:todayISO(), name:'Capital One (tarjeta)', balance:1000, rate:0, min:100, owner:'ella', day:18 });
  const ex = re => (data.expenses || []).find(e => re.test(e.name || ''));
  const renta = ex(/renta|rent\b/i), merc = ex(/mercado|comida casa/i), gas = ex(/gasolin/i);
  if(renta) renta.amount = 1200;
  if(merc) merc.amount = 500;
  if(gas){ gas.amount = 25; gas.freq = 'week'; gas.weekday = gas.weekday ?? 5; }
  cd.herExpenses = (cd.herExpenses || []).filter(x => !SEED_HER_EXP_OUT.test(x.name || ''));
  cd.budget.her = Math.round(600 * 12 / 52 * 100) / 100;
  if(!(+cd.budget.me > 0)) cd.budget.me = Math.round(160 * 12 / 52 * 100) / 100;
  if(!(+cd.pay.her.amount > 0)) cd.pay.her = Object.assign({}, cd.pay.her, { amount:1100, freq:'biweek' });
  const debts = coupleDebts().filter(d => !d.excluded);
  const order = [];
  SEED_ORDER.forEach((re, i) => {
    const cands = debts.filter(d => re.test(d.name) && !order.includes(d.id));
    // Capital One: primero la de ella
    const pick = i === 1 ? (cands.find(d => d.owner !== 'yo') || cands[0]) : cands[0];
    if(pick) order.push(pick.id);
  });
  cd.plan.order = order.concat(debts.filter(d => !order.includes(d.id)).sort((a,b) => a.balance - b.balance).map(d => d.id));
  cd.plan.method = 'custom'; cd.plan.mode = 'meta'; cd.plan.goal = 8;
  cd.seed1205 = 'done';
  saveData(); coupleSave(); render();
  showToast('Listo: datos del plan cargados.');
}
function skipSeed1205(){ const cd = coupleData(); cd.seed1205 = 'skip'; coupleSave(); render(); }
function renderSeedCard(){
  const cd = coupleData();
  if(cd.seed1205) return '';
  const ch = seedChanges();
  return `<div class="card" style="border-color:var(--accent);">
    <div class="card-head"><div><p class="card-title">Cargar lo que cuadramos (5 de diciembre)</p><p class="card-sub">Revisa y toca Aplicar</p></div></div>
    ${ch.map(x => `<div class="mini-row"><span>• ${x}</span></div>`).join('')}
    <div class="btn-row" style="margin-top:10px;"><button class="btn btn-primary" style="flex:1;" onclick="applySeed1205()">Aplicar</button><button class="btn" onclick="skipSeed1205()">Ahora no</button></div>
  </div>`;
}
// Si tú también tienes una deuda Capital One, puede ser la misma tarjeta de ella: preguntar para no contarla dos veces.
function renderCapitalQuestion(){
  const cd = coupleData();
  if(cd.capQ || !cd.seed1205) return '';
  const mine = (data.debts || []).find(d => /capital/i.test(d.name || '') && (d.balance || 0) > 0.004);
  const hers = (cd.debts || []).find(d => /capital/i.test(d.name || ''));
  if(!mine || !hers || cd.excludeMine[mine.id]) return '';
  return `<div class="card" style="border-color:var(--warn);">
    <p class="card-title">¿Tu Capital One de ${fmtMoney(mine.balance)} es la misma tarjeta de ${escapeAttr(partnerName())}?</p>
    <p class="item-meta">Si es la misma, la quito del plan para no contarla dos veces (no se borra de tu app).</p>
    <div class="btn-row" style="margin-top:8px;"><button class="btn" style="flex:1;" onclick="coupleData().excludeMine['${mine.id}']=true;coupleData().capQ='same';coupleSave();render()">Sí, es la misma</button>
      <button class="btn" style="flex:1;" onclick="coupleData().capQ='other';coupleSave();render()">No, es otra</button></div>
  </div>`;
}

// ---------------------------------------------------------------- PANTALLA DEL PLAN
function renderCouplePlan(){
  const p = planCurrent();
  const { cd, debts, method, order, mode, goal, extra, sim } = p;
  const allDebts = coupleDebts();
  let html = renderSeedCard() + renderCapitalQuestion();
  if(!allDebts.length){
    return html + `<div class="card"><p class="empty-chart">No hay deudas con saldo todavía. Agrega las tuyas en <b>Deudas</b> y las de ${escapeAttr(partnerName())} en su pestaña.</p>
      <div class="btn-row" style="margin-top:10px;"><button class="btn" style="flex:1;" onclick="setTab('debts')">Mis deudas</button><button class="btn" style="flex:1;" onclick="setCoupleSeg('ella')">Deudas de ${escapeAttr(partnerName())}</button></div></div>`;
  }
  const n = coupleNumbers();
  const mins = debts.reduce((s,d) => s + d.min, 0);
  const total = mins + extra;
  const free = Math.max(0, Math.floor(n.free));
  const simFree = simulateDebts(debts, free, method, order);

  // 1) Cuánto abonar
  html += `<div class="card hero-card">
    <div class="seg" style="margin-bottom:10px;"><button class="${mode==='meta'?'active':''}" onclick="setPlanMode('meta')">Salir en una fecha</button><button class="${mode==='extra'?'active':''}" onclick="setPlanMode('extra')">Abono fijo</button></div>`;
  if(mode === 'meta'){
    html += `<p class="hero-label">Salir de todas las deudas en</p>
      <div class="q-cats" style="margin:4px 0 10px 0;">${[6,8,10,12,18,24].map(v => `<button class="chip ${goal===v?'active':''}" onclick="setPlanGoal(${v})">${v} meses</button>`).join('')}
        <input type="number" inputmode="numeric" min="1" max="120" value="${goal}" onchange="setPlanGoal(this.value)" style="width:64px;font-family:var(--mono);" aria-label="Meses"></div>`;
  } else {
    html += `<p class="hero-label">Abono extra al mes (además de los mínimos)</p>
      <div class="field-row"><input type="text" inputmode="decimal" id="plan-extra" value="${extra}" onchange="setPlanExtra(this.value)" style="font-family:var(--mono);font-size:18px;">
        <button class="btn btn-primary" onclick="setPlanExtra(document.getElementById('plan-extra').value)">Calcular</button></div>
      <div class="q-cats" style="margin-top:8px;">${[0,200,500,1000,1500].map(v => `<button class="chip ${extra===v?'active':''}" onclick="setPlanExtra(${v})">+${fmtMoney(v).replace(/\.00$/,'')}</button>`).join('')}
        ${free > 1 ? `<button class="chip ${extra===free?'active':''}" onclick="setPlanExtra(${free})">Lo que les sobra</button>` : ''}</div>`;
  }
  html += `<div class="mini-row" style="margin-top:6px;"><span>Mínimos (como ya los pagan)</span><b>${fmtMoney(mins)} / mes</b></div>
    <div class="mini-row"><span>Abono extra</span><b style="color:var(--accent);">${fmtMoney(extra)} / mes · ${fmtMoney(extra * 12 / 52)} / sem</b></div>
    <div class="hero-split"><span class="lbl">Total a deudas</span><span class="val">${fmtMoney(total)} / mes<br><span style="font-size:13px;opacity:.8;">${fmtMoney(total * 12 / 52)} por semana</span></span></div>
    ${sim ? `<p class="item-meta" style="margin:8px 0 0 0;">${sim.stuck ? '<b style="color:var(--warn);">Así no se terminan nunca:</b> no alcanza ni para el interés.' : `Quedan libres en <b>${fmtMonths(sim.months)}</b> · ${monthsToDate(sim.months)} · intereses ${fmtMoney(sim.totalInterest)}`}</p>` : ''}
    ${n.income > 0 ? `<p class="item-meta" style="margin:6px 0 0 0;">Con lo que les sobra hoy (${fmtMoney(free)} al mes): ${simFree.stuck ? '<b style="color:var(--warn);">no alcanza</b>' : `salen en <b>${fmtMonths(simFree.months)}</b> (${monthsToDate(simFree.months)})`}.
      ${free >= extra ? '<b style="color:var(--good);">Les alcanza ✓</b>' : `Les faltan <b style="color:var(--warn);">${fmtMoney(extra - free)}</b> al mes (${fmtMoney((extra - free) * 12 / 52)} por semana).`}</p>` : ''}
  </div>`;

  // 2) Cómo ordenar
  const box = (key, title, tag) => { const s = simulateDebts(debts, extra, key, order); return `<button class="plan-box ${method===key?'on':''}" onclick="setPlanMethod('${key}')">
      <span class="pb-tag">${tag}</span><span class="pb-title">${title}</span>
      <span class="pb-big">${s.stuck ? 'Nunca' : fmtMonths(s.months)}</span>
      <span class="pb-sub">Intereses: <b>${fmtMoney(s.totalInterest)}</b></span></button>`; };
  html += `<div class="plan-grid plan-grid3">
    ${box('custom', 'Nuestro orden', 'El que ustedes eligen')}
    ${box('avalanche', 'Avalancha', 'Más interés primero')}
    ${box('snowball', 'Bola de nieve', 'Más pequeña primero')}
  </div>`;

  if(method === 'custom'){
    html += `<div class="card">
      <div class="card-head"><div><p class="card-title">Nuestro orden</p><p class="card-sub">El abono extra va a la primera; cuando se termina, pasa a la siguiente</p></div></div>
      ${order.map((id, i) => { const d = debts.find(x => x.id === id); return `<div class="item-row ${i===0?'list-first':''}">
        <span class="ps-n">${i+1}</span>
        <div class="item-main"><div class="item-name">${escapeAttr(d.name)}</div><div class="item-meta"><i class="own-dot" style="background:${ownerColor(d.owner)};"></i>${escapeAttr(ownerLabel(d.owner))} · ${fmtMoney(d.balance)}${d.rate ? ' · ' + d.rate + '%' : ''}</div></div>
        <button class="chip" ${i===0?'disabled style="opacity:.3"':''} onclick="movePlanDebt('${id}',-1)">↑</button>
        <button class="chip" ${i===order.length-1?'disabled style="opacity:.3"':''} onclick="movePlanDebt('${id}',1)">↓</button></div>`; }).join('')}
    </div>`;
  }

  html += renderPlanAbonos(p);
  if(!sim || sim.stuck) return html + renderPlanExclude(allDebts);

  // 3) Este mes
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Este mes</p><p class="card-sub">Cuánto ponerle a cada deuda (${fmtMoney(sim.budget)} · ${fmtMoney(sim.budget * 12 / 52)} por semana)</p></div></div>
    ${sim.order.map((id, i) => {
      const src = debts.find(x => x.id === id); const pay = sim.firstMonth[id] || 0;
      if(pay < 0.005) return '';
      const isTarget = pay > (src.min + 0.01);
      return `<div class="item-row">
        <div class="item-main"><div class="item-name">${escapeAttr(src.name)} ${isTarget ? '<span class="tag-good">← aquí va el extra</span>' : ''}</div>
          <div class="item-meta"><i class="own-dot" style="background:${ownerColor(src.owner)};"></i>${escapeAttr(ownerLabel(src.owner))} · debe ${fmtMoney(src.balance)} · mínimo ${fmtMoney(src.min)}</div></div>
        <div class="item-amounts"><span class="item-amount">${fmtMoney(pay)}</span><span class="item-meta">${fmtMoney(pay * 12 / 52)}/sem</span></div>
      </div>`;
    }).join('')}
  </div>`;

  // 4) Mes a mes
  const nameOf = id => (debts.find(x => x.id === id) || {}).name || '';
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Mes a mes</p><p class="card-sub">Mínimos + abono extra · toca un mes para ver a dónde va cada peso</p></div></div>
    ${sim.timeline.map((t, i) => {
      const tot = Object.values(t.pays).reduce((s,v) => s + v, 0);
      const minsT = Object.values(t.mins).reduce((s,v) => s + v, 0);
      const parts = sim.order.filter(id => (t.pays[id] || 0) > 0.5).map(id => `<div class="mini-row"><span>${escapeAttr(nameOf(id))}</span><b>${fmtMoney(t.pays[id])}${t.pays[id] > (t.mins[id] || 0) + 0.5 ? ' <span class="tag-good">extra</span>' : ''}</b></div>`).join('');
      return `<details class="month-row" ${i===0?'open':''}><summary class="item-row ${i===0?'list-first':''}" style="cursor:pointer;">
          <div class="item-main"><div class="item-name">${monthLabel(t.month)}${t.done.length ? ` · <span style="color:var(--good);">termina ${t.done.map(id => escapeAttr(nameOf(id))).join(', ')}</span>` : ''}</div>
            <div class="item-meta">Mínimos ${fmtMoney(minsT)} · extra ${fmtMoney(tot - minsT)} · queda ${fmtMoney(t.left)}</div></div>
          <div class="item-amounts"><span class="item-amount">${fmtMoney(tot)}</span><span class="item-meta">${fmtMoney(tot * 12 / 52)}/sem</span></div></summary>
        <div style="padding:2px 4px 10px 4px;">${parts}</div></details>`;
    }).join('')}
    <p class="item-meta" style="margin-top:10px;">Es una proyección: supone que cada mes pagan lo mismo y que el interés es anual sobre el saldo. Cada abono que anotan, y cada pago del banco marcado como "Pago de deuda", baja el saldo y el plan se vuelve a calcular.</p>
  </div>`;

  return html + renderPlanExclude(allDebts);
}
function renderPlanExclude(allDebts){
  const mine = allDebts.filter(d => d.owner === 'yo');
  if(!mine.length) return '';
  return `<div class="card">
    <div class="card-head"><div><p class="card-title">Tus deudas en el plan</p><p class="card-sub">Quita las que no quieras incluir (no se borran de tu app)</p></div></div>
    ${mine.map((d,i) => `<label class="check-row ${i===0?'list-first':''}" style="display:flex;gap:10px;align-items:center;padding:8px 0;">
      <input type="checkbox" ${d.excluded?'':'checked'} onchange="toggleExcludeMine('${d.srcId}')" style="width:20px;height:20px;">
      <span style="flex:1;">${escapeAttr(d.name)} <span class="item-meta" style="display:inline;">· ${fmtMoney(d.balance)}</span></span></label>`).join('')}
  </div>`;
}

// Tarjeta para Inicio: el abono de esta semana y a qué deuda va.
function renderPlanHomeCard(){
  const p = planCurrent();
  if(!p.sim || p.sim.stuck || !p.debts.length) return '';
  const target = p.sim.order.find(id => (p.sim.firstMonth[id] || 0) > (p.debts.find(d => d.id === id).min + 0.01));
  const td = target ? p.debts.find(d => d.id === target) : null;
  return `<div class="card clickable" style="cursor:pointer;" onclick="cGo('plan')">
    <div class="card-head" style="margin-bottom:4px;"><div><p class="card-title">Abono a deudas</p><p class="card-sub">${p.mode === 'meta' ? `Para salir en ${p.goal} meses` : 'Con el abono fijo'} · libres ${monthsToDate(p.sim.months)}</p></div><span class="chevron">›</span></div>
    <div class="mini-row"><span>Esta semana (mínimos + extra)</span><b>${fmtMoney(p.sim.budget * 12 / 52)}</b></div>
    <div class="mini-row"><span>Este mes</span><b>${fmtMoney(p.sim.budget)}</b></div>
    ${td ? `<div class="mini-row"><span>El extra va a</span><b style="color:var(--accent);">${escapeAttr(td.name)}</b></div>` : ''}
    <button class="btn" style="width:100%;margin-top:8px;" onclick="event.stopPropagation();planAbonoOpen=true;cGo('plan')">+ Anotar abono</button>
  </div>`;
}
