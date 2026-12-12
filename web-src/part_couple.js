// =====================================================================
//  EN PAREJA (Nosotros): las finanzas de los dos sin mezclar los datos.
//  - Tus datos (deudas, movimientos) se leen de donde ya están; aquí no se copian ni se cambian.
//  - Los de tu pareja se guardan aparte, en su propia llave ('pareja-data').
//  - Plan de deudas: avalancha (primero la de más interés) y bola de nieve (primero la más pequeña).
// =====================================================================
const COUPLE_KEY = 'pareja-data';
let coupleSeg = 'resumen';          // resumen | plan | ella | compartidos
let coupleCache = null, coupleRaw = null;
let coupleImportBusy = false, coupleImportMsg = null, coupleImportErr = null;
let coupleDebtEdit = null;          // id de la deuda de ella que se está editando ('new' = nueva)
let coupleSharedEdit = null;        // id del gasto compartido que se está editando ('new' = nuevo)
let coupleIncomeOpen = false;
let coupleMovFilter = 'mes';        // mes | todo

function coupleEmpty(){
  return { partnerName:'', debts:[], incomes:[], txs:[], imports:[], shared:[], rules:{},
           plan:{ extra:0, method:'avalanche' }, excludeMine:{},
           pay:{ me:{ amount:0, freq:'week', weekday:5, anchor:'' }, her:{ amount:0, freq:'biweek', weekday:6, anchor:'' } },
           cash:{ amount:null, date:'' }, herExpenses:[], weeks:8, daily:0, budget:{ me:0, her:0 } };
}
function coupleData(){
  let raw = null;
  try{ raw = localStorage.getItem(COUPLE_KEY); }catch(e){}
  if(coupleCache && raw === coupleRaw) return coupleCache;   // se vuelve a leer si cambió (p. ej. al restaurar un respaldo)
  let p = {};
  try{ p = raw ? JSON.parse(raw) : {}; }catch(e){ p = {}; }
  const d = coupleEmpty();
  Object.keys(d).forEach(k => { if(p[k] !== undefined) d[k] = p[k]; });
  d.plan = Object.assign({ extra:0, method:'avalanche' }, p.plan || {});
  const pp = p.pay || {};
  d.pay = { me: Object.assign({ amount:0, freq:'week', weekday:5, anchor:'' }, pp.me || {}),
            her: Object.assign({ amount:0, freq:'biweek', weekday:6, anchor:'' }, pp.her || {}) };
  d.cash = Object.assign({ amount:null, date:'' }, p.cash || {});
  d.budget = Object.assign({ me:0, her:0 }, p.budget || {});
  coupleCache = d; coupleRaw = raw;
  return d;
}
function coupleSave(){
  if(typeof previewMode !== 'undefined' && previewMode) return;
  try{
    coupleRaw = JSON.stringify(coupleCache);
    localStorage.setItem(COUPLE_KEY, coupleRaw);
    setSaveStatus('ok');
  }catch(e){ setSaveStatus('error'); }
}
function partnerName(){ const n = (coupleData().partnerName || '').trim(); return n || 'Ella'; }
function myName(){ return (typeof firstName === 'function' && firstName()) || 'Yo'; }
function openCouple(seg){ if(coupleIsMain()){ cGo(seg || 'resumen'); return; } if(seg) coupleSeg = seg; setTab('couple'); }
function setCoupleSeg(s){ if(coupleIsMain()){ cGo(s); return; } coupleSeg = s; coupleDebtEdit = null; coupleSharedEdit = null; coupleExpEdit = null; render(); window.scrollTo(0,0); }

// ---------------------------------------------------------------- DEUDAS DE LOS DOS
// Todas las deudas del plan en un mismo formato, con su dueño. Las tuyas se leen tal cual de Deudas.
function coupleDebts(){
  const cd = coupleData();
  const mine = (data.debts || []).filter(d => (d.balance || 0) > 0.004).map(d => ({
    id:'m:'+d.id, srcId:d.id, owner:ownerOf(d), name:d.name, balance:+d.balance || 0, rate:+d.rate || 0,
    min:myDebtMin(d), excluded: !!cd.excludeMine[d.id] }));
  const hers = (cd.debts || []).filter(d => (d.balance || 0) > 0.004).map(d => ({
    id:'p:'+d.id, srcId:d.id, owner: d.owner === 'ambos' ? 'ambos' : 'ella', name:d.name, balance:+d.balance || 0,
    rate:+d.rate || 0, min:+d.min || 0, excluded:false }));
  return mine.concat(hers);
}
// Pago mínimo al mes de una de tus deudas: abono semanal, cuota mensual o el próximo pago programado (ej. los de una orden).
function myDebtMin(d){
  if(d.payFreq === 'week' && (+d.weeklyPayment || 0) > 0) return (+d.weeklyPayment) * 52 / 12;
  if((+d.monthlyPayment || 0) > 0) return +d.monthlyPayment;
  const t = todayISO();
  const up = (d.schedule || []).filter(x => x.date >= t).sort((a,b) => a.date.localeCompare(b.date))[0];
  return up ? Math.min(+up.amount || 0, +d.balance || 0) : 0;
}
function ownerLabel(o){ return o === 'yo' ? myName() : o === 'ambos' ? 'Los dos' : partnerName(); }
function ownerColor(o){ return o === 'yo' ? 'var(--s1)' : o === 'ambos' ? 'var(--s3)' : 'var(--s2)'; }

// Simula mes a mes: se paga el mínimo de cada deuda y todo lo demás va a la deuda de turno.
// Cuando una deuda se termina, su mínimo pasa a la siguiente (por eso cada vez se paga más rápido).
// method: 'avalanche' (mayor interés primero) | 'snowball' (menor saldo primero) | 'minimos' (solo mínimos, sin pasar lo que sobra)
function simulateDebts(list, extra, method){
  const ds = list.map(d => ({ id:d.id, name:d.name, owner:d.owner, bal:d.balance, rate:d.rate, min:d.min, paidOff:null, interest:0, startBal:d.balance }));
  const budget = ds.reduce((s,d) => s + d.min, 0) + (method === 'minimos' ? 0 : Math.max(0, extra));
  const order = ds.slice().sort((a,b) => method === 'snowball'
    ? (a.bal - b.bal) || (b.rate - a.rate)
    : (b.rate - a.rate) || (a.bal - b.bal));
  let month = 0, totalInterest = 0, firstMonth = null;
  const MAX = 600;
  while(ds.some(d => d.bal > 0.005) && month < MAX){
    month++;
    ds.forEach(d => { if(d.bal > 0.005){ const i = d.bal * (d.rate / 100) / 12; d.bal += i; d.interest += i; totalInterest += i; } });
    let left = budget;
    const pays = {};
    // 1) mínimos
    ds.forEach(d => { if(d.bal > 0.005){ const p = Math.min(d.min, d.bal, left); d.bal -= p; left -= p; pays[d.id] = (pays[d.id]||0) + p; } });
    // 2) lo que sobra, a la deuda de turno (y si se termina, a la siguiente)
    if(method !== 'minimos'){
      for(const d of order){
        if(left <= 0.005) break;
        if(d.bal > 0.005){ const p = Math.min(d.bal, left); d.bal -= p; left -= p; pays[d.id] = (pays[d.id]||0) + p; }
      }
    }
    if(month === 1) firstMonth = pays;
    ds.forEach(d => { if(d.bal <= 0.005 && d.paidOff === null){ d.bal = 0; d.paidOff = month; } });
    // Si en 24 meses no baja nada (los pagos no cubren el interés), no se termina nunca.
    if(month === 24 && ds.every(d => d.bal >= d.startBal - 0.01 && d.paidOff === null)) break;
  }
  const done = ds.every(d => d.paidOff !== null);
  return { months: done ? month : null, totalInterest, budget, debts: ds, firstMonth: firstMonth || {}, stuck: !done,
           order: order.map(d => d.id) };
}
function monthsToDate(m){
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + m);
  return capFirst(d.toLocaleDateString('es-ES', { month:'long', year:'numeric' }));
}
function fmtMonths(m){
  if(m === null) return 'Nunca';
  const y = Math.floor(m / 12), r = m % 12;
  return [y ? y + (y === 1 ? ' año' : ' años') : '', r ? r + (r === 1 ? ' mes' : ' meses') : ''].filter(Boolean).join(' y ') || '0 meses';
}

// ---------------------------------------------------------------- INGRESOS Y GASTOS PROMEDIO
// Promedio mensual con lo que haya de los últimos 90 días (si hay menos datos, divide entre lo que hay).
function monthlyAvg(items, maxDays){
  maxDays = maxDays || 90;
  const today = new Date(); today.setHours(0,0,0,0);
  const from = addDays(today, -maxDays);
  const inRange = items.filter(x => x.date && isoToDate(x.date) >= from && isoToDate(x.date) <= today);
  if(!inRange.length) return 0;
  const first = inRange.reduce((m,x) => x.date < m ? x.date : m, inRange[0].date);
  const days = Math.max(28, Math.min(maxDays, Math.round((today - isoToDate(first)) / 86400000) + 1));
  return inRange.reduce((s,x) => s + (x.amount || 0), 0) / (days / 30.44);
}
function coupleTxsByCat(cat){ return (coupleData().txs || []).filter(t => t.category === cat); }
function coupleNumbers(){
  const cd = coupleData();
  // Si anotaron cuánto les pagan (pestaña Semanas), se usa eso; si no, el promedio de lo que entró.
  const myPaySet = (+cd.pay.me.amount || 0) > 0, herPaySet = (+cd.pay.her.amount || 0) > 0;
  const myIncome = myPaySet ? itemMonthly(cd.pay.me) : monthlyAvg(allIncomes());
  const myVar = monthlyAvg(allHormiga().concat(allOtherSpend()));
  const myFixed = (data.expenses || []).reduce((s,e) => s + expenseMonthly(e), 0);
  const herIncome = herPaySet ? itemMonthly(cd.pay.her) : monthlyAvg((cd.incomes || []).concat(coupleTxsByCat('income')));
  const herExp = (cd.herExpenses || []).reduce((s,x) => s + itemMonthly(x), 0);
  const herSpend = (cd.herExpenses || []).length ? herExp : monthlyAvg(coupleTxsByCat('gasto').concat(coupleTxsByCat('fixed')));
  // Gastos de la casa: los que ya están en tus gastos fijos no se suman otra vez.
  const sharedTotal = (cd.shared || []).reduce((s,x) => s + (+x.amount || 0), 0);
  const sharedExtra = (cd.shared || []).filter(x => x.inMine === false).reduce((s,x) => s + (+x.amount || 0), 0);
  const debts = coupleDebts().filter(d => !d.excluded);
  const mins = debts.reduce((s,d) => s + d.min, 0);
  const income = myIncome + herIncome;
  const spend = myVar + myFixed + herSpend + sharedExtra;
  // Lo que vence de verdad en las próximas semanas (fijos, gastos de ella, cuotas y pagos programados, sin repetir nada),
  // pasado a un mes. Es la misma cuenta de la pestaña Semanas, para que los números cuadren.
  const goal = coupleWeekGoal();
  const dueMonth = goal.perWeek * 52 / 12;
  const free = income - dueMonth;
  return { myIncome, myVar, myFixed, herIncome, herSpend, sharedTotal, sharedExtra, mins, income, spend, free, debts, myPaySet, herPaySet, dueMonth, goal,
           hasHer: (cd.txs || []).length + (cd.incomes || []).length + (cd.debts || []).length + (cd.herExpenses || []).length > 0 || herPaySet };
}

// ---------------------------------------------------------------- PANTALLA
function renderCoupleTab(){
  const segs = [['resumen','Nosotros'],['semanas','Semanas'],['yo', myName()],['ella', partnerName()],['plan','Deudas'],['compartidos','Casa']];
  let html = `<div class="seg">${segs.map(([k,l]) => `<button class="${coupleSeg===k?'active':''}" onclick="setCoupleSeg('${k}')">${escapeAttr(l)}</button>`).join('')}</div>`;
  if(coupleSeg === 'semanas') html += renderCoupleWeeks();
  else if(coupleSeg === 'yo') html += renderCoupleMe();
  else if(coupleSeg === 'plan') html += renderCouplePlan();
  else if(coupleSeg === 'ella') html += renderCoupleHer();
  else if(coupleSeg === 'compartidos') html += renderCoupleShared();
  else html += renderCoupleSummary();
  return html;
}

function renderCoupleSummary(){
  const cd = coupleData();
  const n = coupleNumbers();
  let html = '';
  if(!cd.partnerName){
    html += `<div class="card">
      <div class="card-head"><div><p class="card-title">Finanzas en pareja</p><p class="card-sub">Tus datos se quedan donde están; los de tu pareja van aparte</p></div></div>
      <div class="field"><label>¿Cómo se llama tu pareja?</label><input type="text" id="cp-name" placeholder="Su nombre"></div>
      <button class="btn btn-solid btn-block" onclick="saveCoupleName()">Empezar</button>
      <p class="item-meta" style="margin-top:10px;">Después agrega sus deudas y sube sus extractos de Bank of America en la pestaña con su nombre.</p>
    </div>`;
  }
  if(cd.partnerName) html += renderCoupleWeekGoalCard();
  const all = n.debts;
  const sumOwner = o => all.filter(d => d.owner === o).reduce((s,d) => s + d.balance, 0);
  const total = all.reduce((s,d) => s + d.balance, 0);
  const sim = all.length ? simulateDebts(all, Math.max(0, cd.plan.extra || 0), cd.plan.method === 'snowball' ? 'snowball' : 'avalanche') : null;
  html += `<div class="card hero-card">
    <p class="hero-label">Deuda de los dos</p>
    <p class="hero-number warn">${fmtMoney(total)}</p>
    ${total > 0 ? `<div class="stack-bar">${['yo','ella','ambos'].map(o => { const v = sumOwner(o); return v > 0 ? `<span style="width:${(v/total*100).toFixed(1)}%;background:${ownerColor(o)};"></span>` : ''; }).join('')}</div>` : ''}
    <div class="legend-row">${['yo','ella','ambos'].map(o => sumOwner(o) > 0 ? `<span><i style="background:${ownerColor(o)};"></i>${escapeAttr(ownerLabel(o))} ${fmtMoney(sumOwner(o))}</span>` : '').join('')}</div>
    ${sim ? `<div class="hero-split">
      <span class="lbl">${sim.stuck ? 'Con lo que pagan hoy, las deudas no bajan' : 'Libres de deudas en'}</span>
      <span class="val" style="color:${sim.stuck ? 'var(--warn)' : 'var(--good)'};">${sim.stuck ? '—' : fmtMonths(sim.months)}</span>
    </div>
    ${!sim.stuck ? `<p class="hero-sub">Para ${monthsToDate(sim.months)}, pagando ${fmtMoney(sim.budget)} al mes con el plan ${cd.plan.method === 'snowball' ? 'bola de nieve' : 'avalancha'}.</p>` : ''}
    <button class="card-link" style="padding:8px 0 0 0;" onclick="setCoupleSeg('plan')">Ver el plan paso a paso ›</button>` : `<p class="hero-sub">No hay deudas con saldo. Agrega las tuyas en Deudas y las de ${escapeAttr(partnerName())} en su pestaña.</p>`}
  </div>`;

  const row = (name, val, color, meta, strong) => `<div class="item-row"><div class="item-main"><div class="item-name" ${strong?'style="font-weight:600;"':''}>${name}</div>${meta?`<div class="item-meta">${meta}</div>`:''}</div><div class="item-amounts"><span class="item-amount" style="${color?'color:'+color+';':''}${strong?'font-weight:600;':''}">${val}</span></div></div>`;
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">El mes de los dos</p><p class="card-sub">Un mes normal, sumando a los dos</p></div></div>
    <div class="stat-list">
      ${row('Entra (' + escapeAttr(myName()) + ')', fmtMoney(n.myIncome), 'var(--good)', n.myPaySet ? 'Según lo que anotaste en Semanas' : 'Promedio de lo que te entró los últimos 3 meses')}
      ${row('Entra (' + escapeAttr(partnerName()) + ')', fmtMoney(n.herIncome), 'var(--good)', n.herPaySet ? 'Según lo que anotaron en Semanas' : n.hasHer ? 'Promedio de sus extractos' : 'Anota cuánto le pagan en Semanas')}
      ${row('Vence de los dos', '−' + fmtMoney(n.dueMonth), '', `Gastos fijos, gastos de ${escapeAttr(partnerName())}, cuotas y pagos programados (promedio de las próximas ${Math.max(5, cd.weeks || 8)} semanas)${(+cd.budget.me||0) + (+cd.budget.her||0) > 0 ? ' y lo que cada uno tiene para gastar' : ''}`)}
      ${(+cd.budget.me || 0) + (+cd.budget.her || 0) > 0 ? '' : `<div class="item-row"><div class="item-main"><div class="item-name">Presupuesto para gastar</div><div class="item-meta">Sin anotar: lo que cada uno tiene por semana para sus cosas. Tu promedio de gastos hormiga y otros es ${fmtMoney(n.myVar * 12 / 52)} por semana.</div></div>
        <div class="item-amounts"><button class="btn" style="padding:7px 11px;font-size:12px;" onclick="goCouplePay()">Anotar</button></div></div>`}
      ${row(n.free >= 0 ? 'Les sobra al mes' : 'Les falta al mes', fmtMoney(Math.abs(n.free)), n.free >= 0 ? 'var(--good)' : 'var(--warn)', n.free > 0 ? 'Eso es lo que podrían poner de más a las deudas.' : '', true)}
    </div>
    ${n.free > 1 && Math.abs((cd.plan.extra || 0) - Math.floor(n.free)) > 1 ? `<button class="btn btn-block" style="margin-top:10px;" onclick="setPlanExtra(${Math.floor(n.free)});setCoupleSeg('plan')">Usar ${fmtMoney(Math.floor(n.free))} extra en el plan</button>` : ''}
    <p class="item-meta" style="margin-top:10px;">Sale de lo mismo que la pestaña Semanas, así que los números cuadran. Tus datos se quedan en tu app y los de ${escapeAttr(partnerName())} en su pestaña; nada se mezcla.</p>
  </div>`;

  if(cd.partnerName) html += renderCoupleMovesCard();
  if((cd.shared || []).length){
    const mine = cd.shared.reduce((s,x) => s + (+x.amount||0) * (+x.myPct||0) / 100, 0);
    html += `<div class="card"><div class="card-head"><p class="card-title">Gastos compartidos</p><button class="card-link" onclick="setCoupleSeg('compartidos')">Ver ›</button></div>
      <div class="mini-row"><span>Total al mes</span><b>${fmtMoney(n.sharedTotal)}</b></div>
      <div class="mini-row"><span>Pones tú</span><b>${fmtMoney(mine)}</b></div>
      <div class="mini-row"><span>Pone ${escapeAttr(partnerName())}</span><b>${fmtMoney(n.sharedTotal - mine)}</b></div></div>`;
  }
  if(cd.partnerName) html += `<div class="card"><div class="mini-row" style="border:none;"><span>Abrir la app en Nosotros</span>
    <b><button class="chip ${coupleIsMain()?'active':''}" onclick="setCoupleHome(true)">Sí</button> <button class="chip ${coupleIsMain()?'':'active'}" onclick="setCoupleHome(false)">No</button></b></div></div>`;
  return html;
}
function saveCoupleName(){
  const el = document.getElementById('cp-name');
  const v = el ? el.value.trim() : '';
  if(!v){ showToast('Escribe su nombre.'); return; }
  coupleData().partnerName = v; coupleSave(); render();
}

// ---------------------------------------------------------------- PLAN DE DEUDAS
function setPlanExtra(v){ const cd = coupleData(); cd.plan.extra = Math.max(0, Math.round(parseMoney(v))); coupleSave(); render(); }
function setPlanMethod(m){ const cd = coupleData(); cd.plan.method = m; coupleSave(); render(); }
function toggleExcludeMine(id){ const cd = coupleData(); if(cd.excludeMine[id]) delete cd.excludeMine[id]; else cd.excludeMine[id] = true; coupleSave(); render(); }

function renderCouplePlan(){
  const cd = coupleData();
  const allDebts = coupleDebts();
  const debts = allDebts.filter(d => !d.excluded);
  const extra = Math.max(0, cd.plan.extra || 0);
  if(!allDebts.length){
    return `<div class="card"><p class="empty-chart">No hay deudas con saldo todavía. Agrega las tuyas en <b>Deudas</b> y las de ${escapeAttr(partnerName())} en su pestaña.</p>
      <div class="btn-row" style="margin-top:10px;"><button class="btn" style="flex:1;" onclick="setTab('debts')">Mis deudas</button><button class="btn" style="flex:1;" onclick="setCoupleSeg('ella')">Deudas de ${escapeAttr(partnerName())}</button></div></div>`;
  }
  const av = simulateDebts(debts, extra, 'avalanche');
  const sn = simulateDebts(debts, extra, 'snowball');
  const mn = simulateDebts(debts, 0, 'minimos');
  const method = cd.plan.method === 'snowball' ? 'snowball' : 'avalanche';
  const sel = method === 'snowball' ? sn : av;
  const n = coupleNumbers();
  const noRate = debts.filter(d => !d.rate).length;
  const noMin = debts.filter(d => !d.min).length;

  let html = `<div class="card">
    <div class="card-head"><div><p class="card-title">¿Cuánto extra pueden poner al mes?</p><p class="card-sub">Además de los mínimos (${fmtMoney(av.budget - extra)} al mes)</p></div></div>
    <div class="field-row"><input type="text" inputmode="decimal" id="plan-extra" value="${extra}" onchange="setPlanExtra(this.value)" style="font-family:var(--mono);font-size:18px;">
      <button class="btn btn-primary" onclick="setPlanExtra(document.getElementById('plan-extra').value)">Calcular</button></div>
    <div class="q-cats" style="margin-top:8px;">${[0,50,100,200,300,500].map(v => `<button class="chip ${extra===v?'active':''}" onclick="setPlanExtra(${v})">+${fmtMoney(v).replace(/\.00$/,'')}</button>`).join('')}
      ${n.free > 1 ? `<button class="chip ${extra===Math.floor(n.free)?'active':''}" onclick="setPlanExtra(${Math.floor(n.free)})">Lo que les sobra (${fmtMoney(Math.floor(n.free)).replace(/\.00$/,'')})</button>` : ''}</div>
  </div>`;

  const box = (key, title, s, tag) => `<button class="plan-box ${method===key?'on':''}" onclick="setPlanMethod('${key}')">
      <span class="pb-tag">${tag}</span>
      <span class="pb-title">${title}</span>
      <span class="pb-big">${s.stuck ? 'Nunca' : fmtMonths(s.months)}</span>
      <span class="pb-sub">${s.stuck ? 'Los pagos no cubren el interés' : monthsToDate(s.months)}</span>
      <span class="pb-sub">Intereses: <b>${fmtMoney(s.totalInterest)}</b></span>
    </button>`;
  html += `<div class="plan-grid">
    ${box('avalanche', 'Avalancha', av, 'Primero la de más interés')}
    ${box('snowball', 'Bola de nieve', sn, 'Primero la más pequeña')}
  </div>`;
  const saved = !mn.stuck && !av.stuck ? mn.totalInterest - av.totalInterest : null;
  html += `<div class="card">
    ${av.stuck ? `<div class="error-box" style="margin-top:0;">Con ${fmtMoney(av.budget)} al mes no alcanza ni para el interés. Suban el extra o revisen los mínimos.</div>` : ''}
    ${!av.stuck ? `<p class="item-meta" style="margin:0;">${mn.stuck ? 'Pagando solo los mínimos, las deudas <b>no se terminarían nunca</b>.' : `Pagando solo los mínimos tardarían <b>${fmtMonths(mn.months)}</b> y pagarían <b>${fmtMoney(mn.totalInterest)}</b> de intereses.`}
      ${saved !== null && saved > 1 ? ` Con la avalancha se ahorran <b style="color:var(--good);">${fmtMoney(saved)}</b> y terminan ${fmtMonths(mn.months - av.months)} antes.` : ''}
      ${Math.abs(sn.totalInterest - av.totalInterest) > 1 && !sn.stuck ? ` La bola de nieve cuesta ${fmtMoney(sn.totalInterest - av.totalInterest)} más en intereses, pero se ven deudas terminadas más rápido (motiva).` : ''}</p>` : ''}
    ${noRate ? `<p class="item-meta" style="margin:8px 0 0 0;color:var(--warn);">${noRate} deuda${noRate===1?'':'s'} sin interés anotado: si tienen interés, pónselo para que el orden sea el correcto.</p>` : ''}
    ${noMin ? `<p class="item-meta" style="margin:8px 0 0 0;">${noMin} deuda${noMin===1?'':'s'} sin pago mínimo: solo reciben plata cuando les llega el turno.</p>` : ''}
  </div>`;

  if(!sel.stuck){
    html += `<div class="card">
      <div class="card-head"><div><p class="card-title">Este mes</p><p class="card-sub">Cuánto ponerle a cada deuda (${fmtMoney(sel.budget)} en total)</p></div></div>
      ${sel.order.map((id, i) => {
        const d = sel.debts.find(x => x.id === id); const src = debts.find(x => x.id === id);
        const pay = sel.firstMonth[id] || 0;
        const isTarget = pay > (src.min + 0.01);
        return `<div class="item-row ${i===0?'list-first':''}">
          <div class="item-main"><div class="item-name">${escapeAttr(d.name)} ${isTarget ? '<span class="tag-good">← aquí va el extra</span>' : ''}</div>
            <div class="item-meta"><i class="own-dot" style="background:${ownerColor(d.owner)};"></i>${escapeAttr(ownerLabel(d.owner))} · debe ${fmtMoney(src.balance)}${src.rate ? ' · ' + src.rate + '%' : ''} · mínimo ${fmtMoney(src.min)}</div></div>
          <div class="item-amounts"><span class="item-amount">${fmtMoney(pay)}</span></div>
        </div>`;
      }).join('')}
    </div>`;

    html += `<div class="card">
      <div class="card-head"><div><p class="card-title">Orden y fecha en que se termina cada una</p><p class="card-sub">Cuando una se acaba, su pago pasa a la siguiente</p></div></div>
      ${sel.debts.slice().sort((a,b) => a.paidOff - b.paidOff).map((d, i) => {
        const pct = sel.months ? Math.max(4, d.paidOff / sel.months * 100) : 0;
        return `<div class="plan-step ${i===0?'list-first':''}">
          <div class="ps-head"><span class="ps-n">${i+1}</span><span class="ps-name">${escapeAttr(d.name)}</span><span class="ps-when">${monthsToDate(d.paidOff)}</span></div>
          <div class="ps-bar"><span style="width:${pct.toFixed(1)}%;background:${ownerColor(d.owner)};"></span></div>
          <div class="item-meta">${escapeAttr(ownerLabel(d.owner))} · ${fmtMoney(d.startBal)} · en ${fmtMonths(d.paidOff)} · intereses ${fmtMoney(d.interest)}</div>
        </div>`;
      }).join('')}
      <p class="item-meta" style="margin-top:10px;">Es una proyección: supone que cada mes pagan lo mismo y que el interés es anual sobre el saldo. Se recalcula sola cuando los pagos del banco restan de las deudas.</p>
    </div>`;
  }

  const mine = allDebts.filter(d => d.owner === 'yo');
  if(mine.length){
    html += `<div class="card">
      <div class="card-head"><div><p class="card-title">Tus deudas en el plan</p><p class="card-sub">Quita las que no quieras incluir (no se borran de tu app)</p></div></div>
      ${mine.map((d,i) => `<label class="check-row ${i===0?'list-first':''}" style="display:flex;gap:10px;align-items:center;padding:8px 0;">
        <input type="checkbox" ${d.excluded?'':'checked'} onchange="toggleExcludeMine('${d.srcId}')" style="width:20px;height:20px;">
        <span style="flex:1;">${escapeAttr(d.name)} <span class="item-meta" style="display:inline;">· ${fmtMoney(d.balance)}</span></span></label>`).join('')}
    </div>`;
  }
  return html;
}

// ---------------------------------------------------------------- SU PESTAÑA (datos de ella)
const COUPLE_CATS = { income:{label:'Ingreso', dir:'in'}, gasto:{label:'Gasto', dir:'out'}, fixed:{label:'Gasto fijo', dir:'out'},
                      debt:{label:'Pago de deuda', dir:'out'}, ignore:{label:'Entre ustedes / propio', dir:'both'} };
function coupleGuessCat(t){
  const d = t.desc || '';
  if(OWN_RE.test(d)) return 'ignore';
  if(t.dir === 'in') return 'income';
  if(/card ?(pmt|payment)|credit ?card|loan|capital one|discover|chase card|amex|american express|synchrony|affirm|klarna|afterpay|navient|nelnet|mohela|sallie|santander consumer|ally auto|car payment/i.test(d)) return 'debt';
  if(/rent|insurance|geico|progressive|state farm|verizon|t-mobile|tmobile|at&t|pseg|con ?ed|spectrum|optimum|xfinity|comcast|netflix|spotify|hulu|disney|apple\.com|google \*|youtube|gym|planet fitness/i.test(d)) return 'fixed';
  return 'gasto';
}
async function handleCoupleFiles(input){
  const files = Array.from(input.files || []);
  if(!files.length) return;
  coupleImportBusy = true; coupleImportMsg = null; coupleImportErr = null; render();
  const found = [], errors = [];
  let endBalance = null;
  for(const f of files){
    try{
      const isPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
      let txs;
      if(isPdf){
        const lines = await pdfToLines(await readFileBuffer(f));
        if(!lines.length){ errors.push(f.name + ': el PDF no tiene texto (parece escaneado)'); continue; }
        const r = parsePdfStatementLines(lines);
        txs = r.txs; if(r.endBalance !== null) endBalance = r.endBalance;
      } else {
        txs = parseStatement(await readFileText(f)).txs;
      }
      if(!txs.length){ errors.push(f.name + ': no encontré movimientos'); continue; }
      found.push(...txs);
    }catch(e){ errors.push(f.name + ': ' + (e && e.message ? e.message : 'no se pudo leer')); }
  }
  const cd = coupleData();
  const have = new Set((cd.txs || []).map(txFingerprint));
  const seenNow = new Set();
  const impId = 'pi' + Date.now();
  let added = 0, dup = 0;
  found.forEach((t, i) => {
    const fp = txFingerprint(t);
    if(have.has(fp) || seenNow.has(fp)){ dup++; return; }
    seenNow.add(fp);
    const tx = { id:'p' + Date.now().toString(36) + '_' + i, date:t.date, desc:t.desc, amount:t.amount, dir:t.dir, imp:impId };
    tx.category = coupleGuessCat(tx);
    const rule = (cd.rules || {})[tx.dir + '|' + merchantKey(tx.desc)];
    if(rule) tx.category = rule;
    cd.txs.push(tx); added++;
  });
  if(found.length){
    const dates = found.map(t => t.date).sort();
    cd.imports.push({ id:impId, date:todayISO(), from:dates[0], to:dates[dates.length-1], added, dup, files:files.length, endBalance });
    coupleSave();
  }
  coupleImportBusy = false;
  coupleImportMsg = found.length ? `${added} movimiento${added===1?'':'s'} nuevo${added===1?'':'s'}${dup ? ` · ${dup} repetido${dup===1?'':'s'} (no se cuentan dos veces)` : ''}. Revisa abajo que cada uno tenga la categoría correcta.` : null;
  coupleImportErr = errors.length ? errors.join(' · ') : null;
  input.value = '';
  render();
}
function undoCoupleImport(id){
  const cd = coupleData();
  cd.txs = cd.txs.filter(t => t.imp !== id);
  cd.imports = cd.imports.filter(x => x.id !== id);
  confirmingDeleteId = null; coupleSave(); render();
}
function setCoupleTxCat(id, cat){
  const cd = coupleData();
  const t = cd.txs.find(x => x.id === id); if(!t) return;
  const key = t.dir + '|' + merchantKey(t.desc);
  cd.rules = cd.rules || {}; cd.rules[key] = cat;
  // Los demás del mismo comercio/persona se cambian solos.
  let n = 0;
  cd.txs.forEach(x => { if(x.dir + '|' + merchantKey(x.desc) === key && x.category !== cat){ x.category = cat; n++; } });
  coupleSave(); render();
  if(n > 1) showToast(`Cambié ${n} movimientos del mismo comercio.`);
}
function removeCoupleTx(id){ const cd = coupleData(); cd.txs = cd.txs.filter(t => t.id !== id); coupleSave(); render(); }

function submitCoupleDebt(){
  const g = id => (document.getElementById(id) || {}).value || '';
  const name = g('cpd-name').trim();
  if(!name){ showToast('Ponle un nombre a la deuda.'); return; }
  const cd = coupleData();
  const item = { name, balance:parseMoney(g('cpd-bal')), rate:parseMoney(g('cpd-rate')), min:parseMoney(g('cpd-min')), owner: g('cpd-owner') === 'ambos' ? 'ambos' : 'ella',
                 day: Math.max(1, Math.min(31, parseInt(g('cpd-day'), 10) || 1)) };
  if(coupleDebtEdit && coupleDebtEdit !== 'new'){
    const i = cd.debts.findIndex(d => d.id === coupleDebtEdit);
    if(i > -1) cd.debts[i] = Object.assign({}, cd.debts[i], item);
  } else cd.debts.push(Object.assign({ id:'pd' + Date.now(), createdAt:todayISO() }, item));
  coupleDebtEdit = null; coupleSave(); render();
}
function removeCoupleDebt(id){ const cd = coupleData(); cd.debts = cd.debts.filter(d => d.id !== id); coupleDebtEdit = null; confirmingDeleteId = null; coupleSave(); render(); }
function submitCoupleIncome(){
  const amt = parseMoney((document.getElementById('cpi-amt') || {}).value);
  const date = (document.getElementById('cpi-date') || {}).value;
  const src = ((document.getElementById('cpi-src') || {}).value || '').trim();
  if(!amt || !date){ showToast('Pon el monto y la fecha.'); return; }
  coupleData().incomes.push({ id:'pin' + Date.now(), amount:amt, date, source:src });
  coupleIncomeOpen = false; coupleSave(); render();
}
function removeCoupleIncome(id){ const cd = coupleData(); cd.incomes = cd.incomes.filter(x => x.id !== id); coupleSave(); render(); }
let coupleRenaming = false;
function renameCouplePartner(){ coupleRenaming = !coupleRenaming; render(); }
function saveCoupleRename(){
  const el = document.getElementById('cp-rename');
  const v = el ? el.value.trim() : '';
  if(!v){ showToast('Escribe su nombre.'); return; }
  coupleData().partnerName = v; coupleRenaming = false; coupleSave(); render();
}

function renderCoupleHer(){
  const cd = coupleData();
  const pn = escapeAttr(partnerName());
  let html = renderCoupleHerPay();
  // Deudas de ella
  const ed = coupleDebtEdit && coupleDebtEdit !== 'new' ? cd.debts.find(d => d.id === coupleDebtEdit) : null;
  const herTotal = cd.debts.reduce((s,d) => s + Math.max(0, +d.balance || 0), 0);
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Deudas de ${pn}</p><p class="card-sub">${fmtMoney(herTotal)} en total</p></div><button class="card-link" onclick="renameCouplePartner()">Cambiar nombre</button></div>
    ${coupleRenaming ? `<div class="field-row" style="margin-bottom:10px;"><input type="text" id="cp-rename" value="${escapeAttr(cd.partnerName||'')}" placeholder="Su nombre"><button class="btn btn-primary" onclick="saveCoupleRename()">Guardar</button></div>` : ''}
    ${cd.debts.length ? cd.debts.map((d,i) => `<div class="item-row ${i===0?'list-first':''}">
        <div class="item-main clickable" onclick="coupleDebtEdit='${d.id}';render()">
          <div class="item-name">${escapeAttr(d.name)}${d.owner==='ambos' ? ' <span class="tag-good" style="color:var(--s3);">de los dos</span>' : ''}</div>
          <div class="item-meta">Debe ${fmtMoney(+d.balance||0)}${d.rate ? ' · ' + d.rate + '% interés' : ' · 0% interés'} · ${fmtMoney(+d.min||0)} el día ${d.day || 1}</div></div>
        ${confirmingDeleteId === d.id ? `<span class="del-confirm"><button class="item-del-yes" onclick="removeCoupleDebt('${d.id}')">Sí, borrar</button><button class="item-del-no" onclick="cancelDelete()">Cancelar</button></span>`
          : `<button class="item-del" onclick="requestDelete('${d.id}')">×</button>`}
      </div>`).join('') : '<div class="empty-note" style="padding-top:0;">Sin deudas anotadas.</div>'}
    ${coupleDebtEdit ? `<div class="add-form">
      <div class="field"><label>Nombre</label><input type="text" id="cpd-name" placeholder="Ej: Tarjeta Bank of America" value="${ed ? escapeAttr(ed.name) : ''}"></div>
      <div class="field-row">
        <div class="field"><label>Saldo que debe hoy</label><input type="text" inputmode="decimal" id="cpd-bal" placeholder="0.00" value="${ed ? ed.balance : ''}"></div>
        <div class="field"><label>Interés % al año</label><input type="text" inputmode="decimal" id="cpd-rate" placeholder="Ej: 24.99" value="${ed && ed.rate ? ed.rate : ''}"></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Pago mínimo al mes</label><input type="text" inputmode="decimal" id="cpd-min" placeholder="0.00" value="${ed && ed.min ? ed.min : ''}"></div>
        <div class="field"><label>Día que se paga</label><input type="number" inputmode="numeric" min="1" max="31" id="cpd-day" placeholder="1-31" value="${ed && ed.day ? ed.day : ''}"></div>
      </div>
      <div class="field-row">
        <div class="field"><label>¿De quién es?</label><select id="cpd-owner"><option value="ella" ${!ed || ed.owner!=='ambos'?'selected':''}>De ${pn}</option><option value="ambos" ${ed && ed.owner==='ambos'?'selected':''}>De los dos</option></select></div>
      </div>
      <p class="item-meta">Tus deudas no se anotan aquí: el plan las toma solas de tu pestaña Deudas.</p>
      <div class="field-row"><button class="btn btn-primary" onclick="submitCoupleDebt()">${ed ? 'Guardar cambios' : 'Añadir deuda'}</button><button class="btn" onclick="coupleDebtEdit=null;render()">Cancelar</button></div>
    </div>` : `<button class="add-toggle-btn" onclick="coupleDebtEdit='new';render()">+ Añadir deuda de ${pn}</button>`}
  </div>`;

  html += renderCoupleHerExpenses();

  // Subir extractos
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Extractos de ${pn}</p><p class="card-sub">Bank of America · PDF o CSV · se guardan aparte de los tuyos</p></div></div>
    ${coupleImportBusy ? `<div class="upload-zone" style="cursor:default;"><span class="ico">${ICONS.import}</span><span class="big">Leyendo extractos…</span><span class="small">Unos segundos con los PDF</span></div>`
      : `<label class="upload-zone" for="couple-input"><span class="ico">${ICONS.import}</span><span class="big">Subir extractos de ${pn}</span><span class="small">Puedes elegir varios meses a la vez</span></label>`}
    <input type="file" id="couple-input" accept=".pdf,application/pdf,.csv,text/csv,text/plain" multiple style="display:none" onchange="handleCoupleFiles(this)">
    ${coupleImportMsg ? `<p class="item-meta note-good" style="margin-top:10px;">${escapeAttr(coupleImportMsg)}</p>` : ''}
    ${coupleImportErr ? `<div class="error-box">${escapeAttr(coupleImportErr)}</div>` : ''}
    <p class="item-meta" style="margin-top:10px;">En bankofamerica.com: <b>Statements & Documents</b> → descarga el PDF de cada mes. Los movimientos repetidos no se cuentan dos veces.</p>
    ${(cd.imports || []).slice().reverse().map((imp,i) => `<div class="item-row ${i===0?'list-first':''}">
      <div class="item-main"><div class="item-name">${fmtShortDate(imp.from)} – ${fmtShortDate(imp.to)}</div><div class="item-meta">Subido el ${fmtShortDate(imp.date)} · ${imp.added} nuevos${imp.dup ? ` · ${imp.dup} repetidos` : ''}</div></div>
      ${confirmingDeleteId === imp.id ? `<span class="del-confirm"><button class="item-del-yes" onclick="undoCoupleImport('${imp.id}')">Sí, deshacer</button><button class="item-del-no" onclick="cancelDelete()">No</button></span>`
        : `<button class="btn" style="padding:7px 11px;font-size:12px;" onclick="requestDelete('${imp.id}')">Deshacer</button>`}
    </div>`).join('')}
  </div>`;

  // Ingresos a mano
  const incs = (cd.incomes || []).slice().sort((a,b) => b.date.localeCompare(a.date));
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Ingresos anotados a mano</p><p class="card-sub">Lo que no sale en el banco (efectivo, propinas…)</p></div></div>
    ${incs.slice(0, 12).map((x,i) => `<div class="item-row ${i===0?'list-first':''}"><div class="item-main"><div class="item-name">${escapeAttr(x.source || 'Ingreso')}</div><div class="item-meta">${fmtShortDate(x.date)}</div></div>
      <div class="item-amounts"><span class="item-amount in">+${fmtMoney(x.amount)}</span></div><button class="item-del" onclick="removeCoupleIncome('${x.id}')">×</button></div>`).join('')}
    ${coupleIncomeOpen ? `<div class="add-form">
      <div class="field-row"><div class="field"><label>Monto</label><input type="text" inputmode="decimal" id="cpi-amt" placeholder="0.00"></div>
      <div class="field"><label>Fecha</label><input type="date" id="cpi-date" value="${todayISO()}"></div></div>
      <div class="field"><label>De dónde</label><input type="text" id="cpi-src" placeholder="Ej: trabajo, propinas"></div>
      <div class="field-row"><button class="btn btn-primary" onclick="submitCoupleIncome()">Añadir</button><button class="btn" onclick="coupleIncomeOpen=false;render()">Cancelar</button></div>
    </div>` : `<button class="add-toggle-btn" onclick="coupleIncomeOpen=true;render()">+ Añadir ingreso</button>`}
  </div>`;

  // Movimientos de ella
  const mk = currentMonthKey();
  const txs = (cd.txs || []).filter(t => coupleMovFilter === 'todo' || t.date.slice(0,7) === mk).sort((a,b) => b.date.localeCompare(a.date));
  const sumCat = c => txs.filter(t => t.category === c).reduce((s,t) => s + t.amount, 0);
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Movimientos de ${pn}</p><p class="card-sub">${coupleMovFilter === 'todo' ? 'Todos' : 'Este mes'} · entró ${fmtMoney(sumCat('income'))} · gastos ${fmtMoney(sumCat('gasto') + sumCat('fixed'))} · deudas ${fmtMoney(sumCat('debt'))}</p></div>
      <button class="card-link" onclick="coupleMovFilter=coupleMovFilter==='todo'?'mes':'todo';render()">${coupleMovFilter === 'todo' ? 'Solo este mes' : 'Ver todos'}</button></div>
    ${txs.length ? txs.slice(0, 150).map((t,i) => `<div class="item-row ${i===0?'list-first':''}" style="align-items:flex-start;">
      <div class="item-main"><div class="item-name">${escapeAttr(niceName(merchantKey(t.desc)) || t.desc)}</div><div class="item-meta">${fmtShortDate(t.date)} · ${escapeAttr(t.desc)}</div></div>
      <div class="item-amounts" style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
        <span class="item-amount ${t.dir==='in'?'in':''}">${t.dir==='in'?'+':'-'}${fmtMoney(t.amount)}</span>
        <select class="cat-select" onchange="setCoupleTxCat('${t.id}', this.value)">${Object.keys(COUPLE_CATS).filter(k => COUPLE_CATS[k].dir === t.dir || COUPLE_CATS[k].dir === 'both').map(k => `<option value="${k}" ${k===t.category?'selected':''}>${COUPLE_CATS[k].label}</option>`).join('')}</select>
      </div></div>`).join('') + (txs.length > 150 ? `<p class="item-meta">Mostrando 150 de ${txs.length}.</p>` : '')
      : `<div class="empty-note" style="padding-top:0;">${(cd.txs||[]).length ? 'Nada este mes. Toca "Ver todos".' : 'Sube sus extractos para ver sus movimientos.'}</div>`}
    <p class="item-meta" style="margin-top:10px;">Marca como <b>Entre ustedes / propio</b> lo que se pasan entre los dos o a la cuenta conjunta, para que no se cuente como gasto ni ingreso.</p>
  </div>`;
  return html;
}

// ---------------------------------------------------------------- GASTOS COMPARTIDOS
function submitCoupleShared(){
  const g = id => (document.getElementById(id) || {}).value || '';
  const name = g('cps-name').trim();
  const amount = parseMoney(g('cps-amt'));
  if(!name || !amount){ showToast('Pon el nombre y el monto.'); return; }
  const pct = Math.max(0, Math.min(100, parseMoney(g('cps-pct')) || 50));
  const cd = coupleData();
  const inMineEl = document.getElementById('cps-inmine');
  const item = { name, amount, myPct:pct, day: Math.max(1, Math.min(31, parseInt(g('cps-day'), 10) || 1)), inMine: inMineEl ? inMineEl.checked : true };
  if(coupleSharedEdit && coupleSharedEdit !== 'new'){
    const i = cd.shared.findIndex(x => x.id === coupleSharedEdit);
    if(i > -1) cd.shared[i] = Object.assign({}, cd.shared[i], item);
  } else cd.shared.push(Object.assign({ id:'ps' + Date.now() }, item));
  coupleSharedEdit = null; coupleSave(); render();
}
function removeCoupleShared(id){ const cd = coupleData(); cd.shared = cd.shared.filter(x => x.id !== id); confirmingDeleteId = null; coupleSharedEdit = null; coupleSave(); render(); }
function renderCoupleShared(){
  const cd = coupleData();
  const pn = escapeAttr(partnerName());
  const list = cd.shared || [];
  const total = list.reduce((s,x) => s + (+x.amount||0), 0);
  const mine = list.reduce((s,x) => s + (+x.amount||0) * (+x.myPct||0) / 100, 0);
  const ed = coupleSharedEdit && coupleSharedEdit !== 'new' ? list.find(x => x.id === coupleSharedEdit) : null;
  return `<div class="mini-grid">
    <div class="mini"><p class="mini-label">Pones tú</p><p class="mini-value">${fmtMoney(mine)}</p><p class="mini-foot">al mes</p></div>
    <div class="mini"><p class="mini-label">Pone ${pn}</p><p class="mini-value">${fmtMoney(total - mine)}</p><p class="mini-foot">al mes</p></div>
  </div>
  <div class="card">
    <div class="card-head"><div><p class="card-title">Gastos de la casa</p><p class="card-sub">Renta, servicios, mercado… y cuánto pone cada uno</p></div></div>
    ${list.length ? list.map((x,i) => `<div class="item-row ${i===0?'list-first':''}">
      <div class="item-main clickable" onclick="coupleSharedEdit='${x.id}';render()"><div class="item-name">${escapeAttr(x.name)}</div>
        <div class="item-meta">Día ${x.day || 1} · tú ${fmtMoney((+x.amount||0) * (+x.myPct||0) / 100)} (${x.myPct}%) · ${pn} ${fmtMoney((+x.amount||0) * (100 - (+x.myPct||0)) / 100)}${x.inMine === false ? ' · <b>se suma aparte</b>' : ' · ya está en tus fijos'}</div></div>
      <div class="item-amounts"><span class="item-amount">${fmtMoney(+x.amount||0)}</span></div>
      ${confirmingDeleteId === x.id ? `<span class="del-confirm"><button class="item-del-yes" onclick="removeCoupleShared('${x.id}')">Sí, borrar</button><button class="item-del-no" onclick="cancelDelete()">Cancelar</button></span>`
        : `<button class="item-del" onclick="requestDelete('${x.id}')">×</button>`}
    </div>`).join('') : '<div class="empty-note" style="padding-top:0;">Todavía no hay gastos compartidos.</div>'}
    ${coupleSharedEdit ? `<div class="add-form">
      <div class="field"><label>Nombre</label><input type="text" id="cps-name" placeholder="Ej: Renta" value="${ed ? escapeAttr(ed.name) : ''}"></div>
      <div class="field-row">
        <div class="field"><label>Monto al mes</label><input type="text" inputmode="decimal" id="cps-amt" placeholder="0.00" value="${ed ? ed.amount : ''}"></div>
        <div class="field"><label>Día de pago</label><input type="number" inputmode="numeric" min="1" max="31" id="cps-day" value="${ed ? (ed.day || 1) : 1}"></div>
      </div>
      <div class="field"><label>¿Qué % pones tú?</label><input type="text" inputmode="decimal" id="cps-pct" value="${ed ? ed.myPct : 50}"></div>
      <label style="display:flex;gap:10px;align-items:center;padding:4px 0 8px 0;"><input type="checkbox" id="cps-inmine" ${!ed || ed.inMine !== false ? 'checked' : ''} style="width:20px;height:20px;"><span>Ya está en mis gastos fijos <span class="item-meta" style="display:inline;">(así no se cuenta dos veces)</span></span></label>
      <p class="item-meta">Desmárcalo si este gasto no está en tu pestaña Deudas y fijos: entonces sí se suma en Semanas y en el mes de los dos.</p>
      <div class="field-row"><button class="btn btn-primary" onclick="submitCoupleShared()">${ed ? 'Guardar cambios' : 'Añadir'}</button><button class="btn" onclick="coupleSharedEdit=null;render()">Cancelar</button></div>
    </div>` : `<button class="add-toggle-btn" onclick="coupleSharedEdit='new';render()">+ Añadir gasto compartido</button>`}
  </div>
  <div class="card"><div class="card-head"><p class="card-title">Total de la casa</p><span class="item-amount">${fmtMoney(total)}/mes</span></div>
    <p class="item-meta" style="margin:0;">Cuando abran la cuenta conjunta, pueden programar estos pagos desde ahí.</p></div>`;
}

// Tarjeta corta en Inicio: solo aparece cuando ya configuraste la parte en pareja.
function renderCoupleHomeCard(){
  const cd = coupleData();
  if(!cd.partnerName) return '';
  const debts = coupleDebts().filter(d => !d.excluded);
  if(!debts.length) return '';
  const s = simulateDebts(debts, Math.max(0, cd.plan.extra || 0), cd.plan.method === 'snowball' ? 'snowball' : 'avalanche');
  const total = debts.reduce((a,d) => a + d.balance, 0);
  return `<div class="card clickable" style="cursor:pointer;" onclick="openCouple('resumen')">
    <div class="card-head" style="margin-bottom:4px;"><div><p class="card-title" style="font-size:15px;">Nosotros · ${escapeAttr(myName())} y ${escapeAttr(partnerName())}</p>
      <p class="card-sub">Deuda de los dos ${fmtMoney(total)}</p></div><span class="chevron">›</span></div>
    <p class="item-meta" style="margin:0;">${s.stuck ? 'Con los pagos de hoy las deudas no bajan. Revisen el plan.' : `Libres de deudas en <b style="color:var(--good);">${fmtMonths(s.months)}</b> (${monthsToDate(s.months)})`}</p>
    <p class="item-meta" style="margin:4px 0 0 0;">Entre los dos deben ganar <b>${fmtMoney(coupleWeekGoal().perWeek)}</b> por semana</p>
  </div>`;
}

// =====================================================================
//  CUÁNDO, CUÁNTO Y CADA CUÁNTO (pagos de los dos, gastos de ella)
// =====================================================================
const CP_FREQS = { week:'Cada semana', biweek:'Cada 2 semanas', month:'Cada mes' };
function itemMonthly(x){
  const a = +x.amount || 0;
  return x.freq === 'week' ? a * 52 / 12 : x.freq === 'biweek' ? a * 26 / 12 : a;
}
function itemWeekly(x){ return itemMonthly(x) * 12 / 52; }
function itemWhen(x){
  if(x.freq === 'month') return `Día ${x.day || 1} de cada mes`;
  if(x.freq === 'biweek') return x.anchor ? `Cada 2 semanas (próximo ${fmtShortDate(nextItemDate(x))})` : `Cada 2 semanas, los ${WEEKDAYS[x.weekday ?? 5]}`;
  return `Cada ${WEEKDAYS[x.weekday ?? 5]}`;
}
// Fechas en que cae un pago o gasto entre s y e (s y e a medianoche).
function itemDates(x, s, e){
  const out = [];
  if(!x) return out;
  if(x.freq === 'month'){
    for(let m = new Date(s.getFullYear(), s.getMonth(), 1); m <= e; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)){
      const last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      const d = new Date(m.getFullYear(), m.getMonth(), Math.min(+x.day || 1, last));
      if(d >= s && d <= e) out.push(d);
    }
    return out;
  }
  const step = x.freq === 'biweek' ? 14 : 7;
  let first;
  if(x.freq === 'biweek' && x.anchor){
    const a = isoToDate(x.anchor);
    const k = Math.ceil(Math.round((s - a) / 86400000) / 14);
    first = addDays(a, k * 14);
  } else {
    const wd = x.weekday ?? 5;
    first = addDays(s, (wd - s.getDay() + 7) % 7);
  }
  for(let d = first; d <= e; d = addDays(d, step)) if(d >= s) out.push(new Date(d));
  return out;
}
function nextItemDate(x){
  const t = new Date(); t.setHours(0,0,0,0);
  const d = itemDates(x, t, addDays(t, 40))[0];
  return d ? dayISO(d) : todayISO();
}

// ---------------------------------------------------------------- GASTOS DE ELLA
let coupleExpEdit = null;   // id del gasto de ella que se edita ('new' = nuevo)
function cpFreqFields(prefix, x){
  const f = x && x.freq ? x.freq : 'month';
  const wd = x && x.weekday != null ? x.weekday : 5;
  return `<div class="field-row">
      <div class="field"><label>¿Cada cuánto?</label><select id="${prefix}-freq" onchange="cpFreqToggle('${prefix}')">${Object.keys(CP_FREQS).map(k => `<option value="${k}" ${k===f?'selected':''}>${CP_FREQS[k]}</option>`).join('')}</select></div>
      <div class="field" id="${prefix}-day-wrap" style="display:${f==='month'?'flex':'none'};"><label>Día del mes</label><input type="number" inputmode="numeric" min="1" max="31" id="${prefix}-day" value="${x && x.day ? x.day : 1}"></div>
      <div class="field" id="${prefix}-wd-wrap" style="display:${f==='week'?'flex':'none'};"><label>Día de la semana</label><select id="${prefix}-wd">${WEEKDAYS.map((w,i) => `<option value="${i}" ${i===+wd?'selected':''}>${capFirst(w)}</option>`).join('')}</select></div>
      <div class="field" id="${prefix}-anc-wrap" style="display:${f==='biweek'?'flex':'none'};"><label>Próxima fecha</label><input type="date" id="${prefix}-anc" value="${x && x.anchor ? x.anchor : todayISO()}"></div>
    </div>`;
}
function cpFreqToggle(prefix){
  const f = (document.getElementById(prefix + '-freq') || {}).value;
  const show = (id, on) => { const el = document.getElementById(id); if(el) el.style.display = on ? 'flex' : 'none'; };
  show(prefix + '-day-wrap', f === 'month'); show(prefix + '-wd-wrap', f === 'week'); show(prefix + '-anc-wrap', f === 'biweek');
}
function cpReadFreq(prefix){
  const g = id => (document.getElementById(prefix + '-' + id) || {}).value || '';
  const freq = CP_FREQS[g('freq')] ? g('freq') : 'month';
  const anc = g('anc');
  return { freq, day: Math.max(1, Math.min(31, parseInt(g('day'), 10) || 1)), weekday: parseInt(g('wd'), 10) || 0,
           anchor: freq === 'biweek' ? (anc || todayISO()) : '', ...(freq === 'biweek' && anc ? { weekday: isoToDate(anc).getDay() } : {}) };
}
function submitCoupleExp(){
  const name = ((document.getElementById('cpe-name') || {}).value || '').trim();
  const amount = parseMoney((document.getElementById('cpe-amt') || {}).value);
  if(!name || !amount){ showToast('Pon el nombre y el monto.'); return; }
  const cd = coupleData();
  const item = Object.assign({ name, amount }, cpReadFreq('cpe'));
  if(coupleExpEdit && coupleExpEdit !== 'new'){
    const i = cd.herExpenses.findIndex(x => x.id === coupleExpEdit);
    if(i > -1) cd.herExpenses[i] = Object.assign({}, cd.herExpenses[i], item);
  } else cd.herExpenses.push(Object.assign({ id:'pe' + Date.now() }, item));
  coupleExpEdit = null; coupleSave(); render();
}
function removeCoupleExp(id){ const cd = coupleData(); cd.herExpenses = cd.herExpenses.filter(x => x.id !== id); confirmingDeleteId = null; coupleExpEdit = null; coupleSave(); render(); }
function renderCoupleHerExpenses(){
  const cd = coupleData();
  const pn = escapeAttr(partnerName());
  const list = cd.herExpenses || [];
  const ed = coupleExpEdit && coupleExpEdit !== 'new' ? list.find(x => x.id === coupleExpEdit) : null;
  const month = list.reduce((s,x) => s + itemMonthly(x), 0);
  return `<div class="card">
    <div class="card-head"><div><p class="card-title">Gastos de ${pn}</p><p class="card-sub">${fmtMoney(month)} al mes · ${fmtMoney(month * 12 / 52)} por semana</p></div></div>
    ${list.length ? list.map((x,i) => `<div class="item-row ${i===0?'list-first':''}">
      <div class="item-main clickable" onclick="coupleExpEdit='${x.id}';render()"><div class="item-name">${escapeAttr(x.name)}</div><div class="item-meta">${itemWhen(x)}</div></div>
      <div class="item-amounts"><span class="item-amount">${fmtMoney(+x.amount||0)}</span><div class="item-weekly">${x.freq==='month' ? fmtMoney(itemWeekly(x))+'/sem' : fmtMoney(itemMonthly(x))+'/mes'}</div></div>
      ${confirmingDeleteId === x.id ? `<span class="del-confirm"><button class="item-del-yes" onclick="removeCoupleExp('${x.id}')">Sí, borrar</button><button class="item-del-no" onclick="cancelDelete()">Cancelar</button></span>`
        : `<button class="item-del" onclick="requestDelete('${x.id}')">×</button>`}
    </div>`).join('') : '<div class="empty-note" style="padding-top:0;">Anota lo que gasta cada semana o cada mes (transporte, comida del trabajo, cuidado personal…).</div>'}
    ${coupleExpEdit ? `<div class="add-form">
      <div class="field-row"><div class="field"><label>Nombre</label><input type="text" id="cpe-name" placeholder="Ej: Uber" value="${ed ? escapeAttr(ed.name) : ''}"></div>
        <div class="field"><label>Monto</label><input type="text" inputmode="decimal" id="cpe-amt" placeholder="0.00" value="${ed ? ed.amount : ''}"></div></div>
      ${cpFreqFields('cpe', ed)}
      <div class="field-row"><button class="btn btn-primary" onclick="submitCoupleExp()">${ed ? 'Guardar cambios' : 'Añadir'}</button><button class="btn" onclick="coupleExpEdit=null;render()">Cancelar</button></div>
    </div>` : `<button class="add-toggle-btn" onclick="coupleExpEdit='new';render()">+ Añadir gasto de ${pn}</button>`}
  </div>`;
}

// =====================================================================
//  SEMANA A SEMANA: lo que entra, lo que sale y lo que queda en la cuenta
// =====================================================================
let coupleWeekOpen = null;      // semana abierta (índice)
let couplePayEdit = false;      // editando "cómo les pagan"
function coupleCashStart(){
  const cd = coupleData();
  if(cd.cash && cd.cash.amount !== null && cd.cash.amount !== '' && cd.cash.date) return { amount:+cd.cash.amount || 0, date:cd.cash.date, set:true };
  const st = data.settings || {};
  return { amount:+st.currentBalance || 0, date: st.balanceDay || todayISO(), set:false };
}
// Todo lo que entra y sale entre ws y we (fechas a medianoche). Solo cuenta lo que viene después del saldo de hoy.
function coupleWeekEvents(ws, we){
  const cd = coupleData();
  const cash = coupleCashStart();
  const after = isoToDate(cash.date);
  const ins = [], outs = [];
  const add = (arr, d, name, amount, owner, kind) => { if(d > after && amount > 0.004) arr.push({ date:d, name, amount:Math.round(amount * 100) / 100, owner, kind }); };
  [['me','yo'],['her','ella']].forEach(([k, owner]) => {
    const p = cd.pay[k];
    if(!((+p.amount || 0) > 0)) return;
    itemDates(p, ws, we).forEach(d => add(ins, d, 'Pago de ' + (owner === 'yo' ? myName() : partnerName()), +p.amount, owner, 'pay'));
  });
  // Tus pagos: gastos fijos, cuotas, abonos semanales y pagos programados (lo que falta de cada uno).
  const wEnd = new Date(we); wEnd.setHours(23,59,59,999);
  // El saldo de hoy ya tiene descontado lo que se pagó hasta hoy, así que para los pagos que vienen solo cuenta
  // lo que se pague después de hoy (o lo que marques con "Ya lo pagué").
  const cut = addDays(after, 1);
  const upToToday = {};
  occurrencesInRange(ws, wEnd, cut).forEach(o => { upToToday[o.key] = o.paid || 0; });
  occurrencesInRange(ws, wEnd).forEach(o => {
    if(o.kind === 'debt'){ const dt = (data.debts || []).find(x => x.id === o.refId); if(!dt || (+dt.balance || 0) <= 0.004) return; }   // deuda ya pagada
    if((data.paidMarks || {})[o.key]) return;
    const paidLater = Math.max(0, (o.paid || 0) - (upToToday[o.key] || 0));
    const d = new Date(o.date); d.setHours(0,0,0,0);
    add(outs, d, o.name, Math.max(0, o.amount - paidLater), 'yo', o.kind);
  });
  (cd.herExpenses || []).forEach(x => itemDates(x, ws, we).forEach(d => add(outs, d, x.name, +x.amount || 0, 'ella', 'expense')));
  (cd.debts || []).filter(x => (+x.balance || 0) > 0.004 && (+x.min || 0) > 0).forEach(x =>
    itemDates({ freq:'month', day:x.day || 1 }, ws, we).forEach(d => add(outs, d, x.name, Math.min(+x.min, +x.balance), x.owner === 'ambos' ? 'ambos' : 'ella', 'debt')));
  (cd.shared || []).filter(x => x.inMine === false).forEach(x =>
    itemDates({ freq:'month', day:x.day || 1 }, ws, we).forEach(d => add(outs, d, x.name, +x.amount || 0, 'ambos', 'expense')));
  // Presupuesto semanal de cada uno para gastar (lo único que no sale de la cuenta de los dos).
  const dd = ws > after ? ws : addDays(after, 1);
  if(dd <= we){
    if((+cd.budget.me || 0) > 0) add(outs, dd, 'Para gastar · ' + myName(), +cd.budget.me, 'yo', 'budget');
    if((+cd.budget.her || 0) > 0) add(outs, dd, 'Para gastar · ' + partnerName(), +cd.budget.her, 'ella', 'budget');
    if((+cd.daily || 0) > 0) add(outs, dd, 'Día a día de los dos', +cd.daily, 'ambos', 'daily');
  }
  ins.sort((a,b) => a.date - b.date); outs.sort((a,b) => a.date - b.date);
  return { ins, outs };
}
function coupleWeeks(n){
  const cash = coupleCashStart();
  let bal = cash.amount;
  const start = startOfUserWeek(new Date());
  const weeks = [];
  for(let i = 0; i < n; i++){
    const ws = addDays(start, i * 7), we = addDays(ws, 6);
    const ev = coupleWeekEvents(ws, we);
    const tin = ev.ins.reduce((s,x) => s + x.amount, 0), tout = ev.outs.reduce((s,x) => s + x.amount, 0);
    // Punto más bajo dentro de la semana (día a día), para avisar antes de que la cuenta quede en rojo.
    let run = bal, low = bal;
    const days = {};
    ev.ins.forEach(x => { const k = dayISO(x.date); days[k] = (days[k] || 0) + x.amount; });
    ev.outs.forEach(x => { const k = dayISO(x.date); days[k] = (days[k] || 0) - x.amount; });
    let lowDay = null;
    Object.keys(days).sort().forEach(k => { run += days[k]; if(run < low){ low = run; lowDay = k; } });
    const startBal = bal;
    bal = Math.round((bal + tin - tout) * 100) / 100;
    weeks.push({ i, ws, we, ins:ev.ins, outs:ev.outs, tin, tout, start:startBal, end:bal, low, lowDay });
  }
  return weeks;
}
function fmtRange(a, b){
  const o = { day:'numeric', month:'short' };
  return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.toLocaleDateString('es-ES', o)}` : `${a.toLocaleDateString('es-ES', o)} – ${b.toLocaleDateString('es-ES', o)}`;
}
function coupleWeeklyIncome(){
  const cd = coupleData();
  const me = (+cd.pay.me.amount || 0) > 0 ? itemWeekly(cd.pay.me) : 0;
  const her = (+cd.pay.her.amount || 0) > 0 ? itemWeekly(cd.pay.her) : 0;
  return { me, her, total: me + her };
}
// Cuánto deben ganar por semana: el promedio de lo que sale en las próximas semanas (con un mes completo como mínimo).
function coupleWeekGoal(){
  const ws = coupleWeeks(Math.max(5, coupleData().weeks || 8));
  const out = ws.reduce((s,w) => s + w.tout, 0) / ws.length;
  const extraW = Math.max(0, coupleData().plan.extra || 0) * 12 / 52;
  const low = ws.reduce((m,w) => w.low < m.low ? { low:w.low, w } : m, { low:Infinity, w:null });
  return { perWeek: out, withPlan: out + extraW, extraW, thisWeek: ws[0] ? ws[0].tout : 0, weeks: ws, low };
}
function renderCoupleWeekGoalCard(){
  const cd = coupleData();
  const g = coupleWeekGoal();
  const inc = coupleWeeklyIncome();
  const diff = inc.total - g.perWeek;
  return `<div class="card hero-card clickable" style="cursor:pointer;" onclick="setCoupleSeg('semanas')">
    <p class="hero-label">Entre los dos deben ganar por semana</p>
    <p class="hero-number">${fmtMoney(g.perWeek)}</p>
    ${inc.total > 0 ? `<div class="hero-split"><span class="lbl">Hoy ganan unos ${fmtMoney(inc.total)}/sem</span>
      <span class="val" style="color:${diff >= 0 ? 'var(--good)' : 'var(--warn)'};">${diff >= 0 ? 'sobran ' : 'faltan '}${fmtMoney(Math.abs(diff))}</span></div>`
      : `<p class="hero-sub">Anota en Semanas cuánto les pagan para comparar.</p>`}
    ${g.low.w && g.low.low < 0 ? `<p class="hero-sub" style="color:var(--warn);">Ojo: la semana del ${fmtRange(g.low.w.ws, g.low.w.we)} la cuenta quedaría en ${fmtMoney(g.low.low)}.</p>` : ''}
    <span class="card-link" style="padding:8px 0 0 0;display:inline-block;">Ver semana a semana ›</span>
  </div>`;
}
function setCoupleDaily(v){ coupleData().daily = Math.max(0, Math.round(parseMoney(v))); coupleSave(); render(); showToast('Día a día agregado a las semanas.'); }
function setCoupleWeeksN(n){ coupleData().weeks = n; coupleSave(); render(); }
function saveCouplePay(){
  const cd = coupleData();
  const g = id => (document.getElementById(id) || {}).value || '';
  const cash = g('cpc-cash');
  if(cash !== ''){ cd.cash = { amount: parseMoney(cash), date: todayISO() }; }
  cd.budget = { me: Math.max(0, parseMoney(g('cpb-me')) || 0), her: Math.max(0, parseMoney(g('cpb-her')) || 0) };
  const meA = parseMoney(g('cpp-me-amt')), herA = parseMoney(g('cpp-her-amt'));
  cd.pay.me = Object.assign({}, cd.pay.me, { amount: meA }, cpReadFreq('cpp-me'), { est: meA > 0 ? false : cd.pay.me.est });
  cd.pay.her = Object.assign({}, cd.pay.her, { amount: herA }, cpReadFreq('cpp-her'), { est: herA > 0 ? false : cd.pay.her.est });
  couplePayEdit = false; coupleSave(); render();
  showToast('Listo. Las semanas se recalcularon.');
}
function renderCoupleWeeks(){
  const cd = coupleData();
  const pn = escapeAttr(partnerName()), mn = escapeAttr(myName());
  const n = cd.weeks || 8;
  const weeks = coupleWeeks(n);
  const cash = coupleCashStart();
  const inc = coupleWeeklyIncome();
  const g = coupleWeekGoal();
  const paySet = inc.total > 0;
  let html = `<button class="pick" style="margin-bottom:12px;border-color:var(--accent);" onclick="setTab('cplan')"><span><b>📊 Plan para salir de deudas</b><br><span class="item-meta" style="margin:0;">Mes a mes: a qué deuda va la plata y cuándo se termina cada una</span></span><span class="chevron">›</span></button>` + payCalendarHtml('weeks');

  // 1) La meta semanal
  const diff = inc.total - g.perWeek;
  html += `<div class="card hero-card">
    <p class="hero-label">Para cubrir todo, entre los dos deben ganar</p>
    <p class="hero-number">${fmtMoney(g.perWeek)}<span style="font-size:15px;font-weight:500;"> /semana</span></p>
    <div class="mini-row"><span>Esta semana vence</span><b>${fmtMoney(g.thisWeek)}</b></div>
    ${g.extraW > 0 ? `<div class="mini-row"><span>Con el extra del plan de deudas (${fmtMoney(cd.plan.extra)}/mes)</span><b>${fmtMoney(g.withPlan)}/sem</b></div>` : ''}
    ${paySet ? `<div class="mini-row"><span>Ganan hoy (${mn} ${fmtMoney(inc.me)} + ${pn} ${fmtMoney(inc.her)})</span><b>${fmtMoney(inc.total)}/sem</b></div>
      <div class="hero-split"><span class="lbl">${diff >= 0 ? 'Les sobra por semana' : 'Les falta por semana'}</span><span class="val" style="color:${diff >= 0 ? 'var(--good)' : 'var(--warn)'};">${fmtMoney(Math.abs(diff))}</span></div>
      ${diff > 1 ? `<p class="hero-sub">Unos ${fmtMoney(diff * 52 / 12)} al mes que pueden ir a las deudas.</p>` : ''}` : `<p class="hero-sub">Anota abajo cuánto le pagan a cada uno para ver si alcanza.</p>`}
    <p class="hero-sub">Es el promedio de lo que vence en las próximas ${Math.max(5, n)} semanas: gastos fijos, cuotas y pagos programados de los dos.</p>
  </div>`;

  // 2) Cómo les pagan y saldo de hoy
  const me = cd.pay.me, her = cd.pay.her;
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Cómo les pagan y cuánto hay hoy</p>
      <p class="card-sub">Saldo ${fmtMoney(cash.amount)} ${cash.set ? 'al ' + fmtShortDate(cash.date) : '(el de tu app)'}</p></div>
      <button class="card-link" onclick="couplePayEdit=!couplePayEdit;render()">${couplePayEdit ? 'Cerrar' : 'Cambiar'}</button></div>
    ${couplePayEdit ? `<div class="add-form" style="margin-top:0;">
      <div class="field"><label>¿Cuánto tienen hoy en la cuenta?</label><input type="text" inputmode="decimal" id="cpc-cash" value="${cash.set ? cash.amount : ''}" placeholder="${cash.amount}"></div>
      <p class="sub-head" style="margin:10px 0 6px 0;">Pago de ${mn}</p>
      <div class="field"><label>Monto de cada pago</label><input type="text" inputmode="decimal" id="cpp-me-amt" value="${me.amount || ''}" placeholder="0.00"></div>
      ${cpFreqFields('cpp-me', me)}
      <p class="sub-head" style="margin:10px 0 6px 0;">Pago de ${pn}</p>
      <div class="field"><label>Monto de cada pago</label><input type="text" inputmode="decimal" id="cpp-her-amt" value="${her.amount || ''}" placeholder="0.00"></div>
      ${cpFreqFields('cpp-her', her)}
      <p class="sub-head" style="margin:10px 0 6px 0;">Presupuesto semanal para gastar</p>
      <p class="item-meta" style="margin:0 0 6px 0;">Lo que cada uno tiene para sus cosas cada semana (comida afuera, antojos, salidas…). Todo lo demás sale de la cuenta de los dos.</p>
      <div class="field-row"><div class="field"><label>${mn}</label><input type="text" inputmode="decimal" id="cpb-me" value="${cd.budget.me || ''}" placeholder="0.00"></div>
        <div class="field"><label>${pn}</label><input type="text" inputmode="decimal" id="cpb-her" value="${cd.budget.her || ''}" placeholder="0.00"></div></div>
      <p class="item-meta">Si un pago varía (horas extra, propinas, tatuajes), pon el que llega normalmente. Lo de más es ganancia.</p>
      <button class="btn btn-solid btn-block" onclick="saveCouplePay()">Guardar y recalcular</button>
    </div>` : `
      <div class="mini-row"><span>${mn}</span><b>${me.amount ? fmtMoney(me.amount) + ' · ' + itemWhen(me) : 'Sin anotar'}</b></div>
      <div class="mini-row"><span>${pn}</span><b>${her.amount ? fmtMoney(her.amount) + ' · ' + itemWhen(her) : 'Sin anotar'}</b></div>
      <div class="mini-row"><span>Para gastar cada semana</span><b>${(+cd.budget.me||0) + (+cd.budget.her||0) > 0 ? `${mn} ${fmtMoney(cd.budget.me)} · ${pn} ${fmtMoney(cd.budget.her)}` : 'Sin anotar'}</b></div>`}
  </div>`;

  // 3) Semana a semana
  const low = weeks.reduce((m,w) => w.low < m.low ? { low:w.low, w } : m, { low:Infinity, w:null });
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Semana a semana</p><p class="card-sub">Toca una semana para ver cada pago</p></div></div>
    <div class="q-cats" style="margin-bottom:8px;">${[4,8,12,26].map(v => `<button class="chip ${n===v?'active':''}" onclick="setCoupleWeeksN(${v})">${v} semanas</button>`).join('')}</div>
    ${low.w && low.low < 0 ? `<div class="error-box" style="margin:0 0 10px 0;">La semana del ${fmtRange(low.w.ws, low.w.we)} la cuenta bajaría a ${fmtMoney(low.low)}. Guarden de las semanas anteriores o muevan un pago flexible.</div>`
      : weeks.length ? `<p class="item-meta note-good" style="margin:0 0 10px 0;">La cuenta no queda en rojo ninguna semana. El punto más bajo: ${fmtMoney(low.low)}.</p>` : ''}
    ${weeks.map(w => {
      const open = coupleWeekOpen === w.i;
      const col = w.end < 0 ? 'var(--warn)' : 'var(--good)';
      const line = x => `<div class="mini-row" style="font-size:13px;"><span><i class="own-dot" style="background:${ownerColor(x.owner)};"></i>${capFirst(x.date.toLocaleDateString('es-ES', { weekday:'short', day:'numeric' }))} · ${escapeAttr(x.name)}</span><b ${x.kind==='pay'?'style="color:var(--good);"':''}>${x.kind==='pay'?'+':'−'}${fmtMoney(x.amount)}</b></div>`;
      return `<div class="cw-row ${w.i===0?'list-first':''}" onclick="coupleWeekOpen=${open ? 'null' : w.i};render()" style="padding:10px 0;border-top:${w.i===0?'none':'1px solid var(--line)'};cursor:pointer;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
          <span class="item-name" style="font-weight:600;">${w.i === 0 ? 'Esta semana' : fmtRange(w.ws, w.we)}</span>
          <span class="item-amount" style="color:${w.tin - w.tout >= 0 ? 'var(--good)' : 'var(--warn)'};font-weight:600;">${w.tin - w.tout >= 0 ? 'Sobra' : 'Falta'} ${fmtMoney(Math.abs(w.tin - w.tout))}</span>
        </div>
        <div class="item-meta" style="display:flex;justify-content:space-between;gap:8px;margin-top:2px;">
          <span>Entra <b style="color:var(--good);">${fmtMoney(w.tin)}</b> · Sale <b>${fmtMoney(w.tout)}</b> · En la cuenta al final <b style="color:${col};">${fmtMoney(w.end)}</b></span>
          <span>${open ? '▲' : '▼'}</span>
        </div>
        ${w.low < 0 && w.end >= 0 ? `<div class="item-meta" style="color:var(--warn);">El ${w.lowDay ? capFirst(isoToDate(w.lowDay).toLocaleDateString('es-ES', { weekday:'short', day:'numeric' })) : ''} baja a ${fmtMoney(w.low)} porque hay cobros antes de que entre el pago${w.ins.length ? ' (' + w.ins.map(x => capFirst(x.date.toLocaleDateString('es-ES', { weekday:'short', day:'numeric' }))).join(', ') + ')' : ''}. Al final de la semana se recupera.</div>` : ''}
        ${open ? `<div style="margin-top:8px;padding:8px 10px;border-radius:10px;background:var(--surface-raised);">
          <div class="mini-row" style="font-size:13px;"><span>Empiezan con</span><b>${fmtMoney(w.start)}</b></div>
          ${w.ins.map(line).join('')}${w.outs.map(line).join('')}
          ${!w.ins.length && !w.outs.length ? '<p class="item-meta" style="margin:0;">Nada esta semana.</p>' : ''}
          <div class="mini-row" style="font-size:13px;"><span>Para cubrir esta semana necesitan</span><b>${fmtMoney(w.tout)}</b></div>
        </div>` : ''}
      </div>`;
    }).join('')}
    <p class="item-meta" style="margin-top:10px;"><i class="own-dot" style="background:${ownerColor('yo')};"></i>${mn} <i class="own-dot" style="background:${ownerColor('ella')};margin-left:10px;"></i>${pn} <i class="own-dot" style="background:${ownerColor('ambos')};margin-left:10px;"></i>Los dos · Lo que ya se pagó no aparece.</p>
    <p class="item-meta" style="margin-top:4px;"><b>Sobra</b> = lo que entra esa semana menos lo que sale (cuotas de deudas incluidas). <b>En la cuenta al final</b> = cómo queda el saldo, sumando lo que sobró de las semanas anteriores.</p>
  </div>`;

  // 4) Por mes
  const months = {};
  weeks.forEach(w => {
    w.ins.forEach(x => { const k = x.date.getFullYear() + '-' + String(x.date.getMonth()+1).padStart(2,'0'); (months[k] = months[k] || { in:0, out:0 }).in += x.amount; });
    w.outs.forEach(x => { const k = x.date.getFullYear() + '-' + String(x.date.getMonth()+1).padStart(2,'0'); (months[k] = months[k] || { in:0, out:0 }).out += x.amount; });
  });
  const mk = Object.keys(months).sort();
  if(mk.length){
    let runM = cash.amount;
    html += `<div class="card"><div class="card-head"><div><p class="card-title">Por mes</p><p class="card-sub">Cuánto sobra cada mes para meterle a las deudas</p></div></div>
      ${mk.map((k,i) => { const m = months[k]; const r = m.in - m.out; runM += r; const d = isoToDate(k + '-01');
        return `<div class="item-row ${i===0?'list-first':''}"><div class="item-main"><div class="item-name">${capFirst(d.toLocaleDateString('es-ES', { month:'long', year:'numeric' }))}</div>
          <div class="item-meta">Entra ${fmtMoney(m.in)} · Sale ${fmtMoney(m.out)} · en la cuenta al final ${fmtMoney(runM)}</div></div>
          <div class="item-amounts"><span class="item-amount" style="color:${r >= 0 ? 'var(--good)' : 'var(--warn)'};">${r >= 0 ? '+' : '−'}${fmtMoney(Math.abs(r))}</span><div class="item-weekly">${r >= 0 ? 'extra para deudas' : 'falta'}</div></div></div>`; }).join('')}
      <p class="item-meta" style="margin-top:8px;"><b>Extra para deudas</b> = lo que entra menos todo lo que sale ese mes (gastos fijos y cuotas mínimas ya descontados). Eso es lo que pueden meterle de más a las deudas. Los meses que no se ven completos (el primero y el último) salen más bajos.</p>
      <button class="btn btn-solid btn-block" style="margin-top:8px;" onclick="setTab('cplan')">📊 Ver a qué deuda va cada mes</button>
      <p class="item-meta" style="margin-top:8px;">Los meses con un pago de más (5 viernes, o 3 pagos cada 2 semanas) son los buenos para abonarle extra a las deudas.</p>
    </div>`;
  }

  html += renderCoupleBasics();
  return html;
}

// ---------------------------------------------------------------- CONCEPTOS BÁSICOS
let coupleBasicsOpen = false;
function renderCoupleBasics(){
  const items = [
    ['Entra', 'Los pagos de los dos que llegan esa semana.'],
    ['Sale', 'Todo lo que vence esa semana: renta, carro, servicios, gastos de cada uno y las cuotas de las deudas.'],
    ['Queda', 'Lo que habría en la cuenta al final de la semana, empezando con el saldo de hoy.'],
    ['Deben ganar por semana', 'El promedio de lo que sale. Si ganan eso, cubren todo sin quedar en rojo.'],
    ['Pago mínimo', 'Lo menos que hay que pagarle a una deuda cada mes para estar al día.'],
    ['Extra', 'Lo que les sobra después de todo. Va a la deuda que toca según el plan.'],
    ['Avalancha', 'Primero se paga la deuda con más interés. Es la que ahorra más plata.'],
    ['Bola de nieve', 'Primero la deuda más pequeña. Se ven deudas terminadas más rápido.'],
    ['Para gastar', 'El presupuesto semanal de cada uno para sus cosas. Es lo único que no sale de la cuenta de los dos.'],
    ['Flexible', 'Un pago que se puede mover o bajar una semana apretada (ej. un préstamo familiar sin interés).'],
    ['Interés', 'Lo que cobra una deuda por año. 28% significa que por cada $100 que deben pagan unos $28 al año.']
  ];
  return `<div class="card">
    <div class="card-head clickable" style="cursor:pointer;" onclick="coupleBasicsOpen=!coupleBasicsOpen;render()"><div><p class="card-title">Conceptos básicos</p><p class="card-sub">Qué significa cada cosa</p></div><span class="chevron">${coupleBasicsOpen ? '▲' : '▼'}</span></div>
    ${coupleBasicsOpen ? items.map(([t,d],i) => `<div class="item-row ${i===0?'list-first':''}"><div class="item-main"><div class="item-name">${t}</div><div class="item-meta">${d}</div></div></div>`).join('') : ''}
  </div>`;
}

// =====================================================================
//  TU PESTAÑA (igual de simple que la de ella). Tus datos siguen en tu app:
//  aquí se ven resumidos y al tocarlos se abren para editarlos.
// =====================================================================
function myDebtWhen(d){
  if(d.payFreq === 'week' && (+d.weeklyPayment || 0) > 0) return `${fmtMoney(d.weeklyPayment)} cada ${WEEKDAYS[d.weekday ?? 5]}${d.flexible ? ' · flexible' : ''}`;
  const t = todayISO();
  const up = (d.schedule || []).filter(x => x.date >= t).sort((a,b) => a.date.localeCompare(b.date));
  if(up.length && !(+d.monthlyPayment > 0)) return `${fmtMoney(up[0].amount)} el ${fmtShortDate(up[0].date)}${up.length > 1 ? ` (+${up.length - 1} pago${up.length === 2 ? '' : 's'} más)` : ''}`;
  if((+d.monthlyPayment || 0) > 0) return `${fmtMoney(d.monthlyPayment)} el día ${d.dueDate ? isoToDate(d.dueDate).getDate() : '?'}`;
  return 'Sin pago fijo';
}
function coupleEditMine(kind, id){ coupleBackTo = true; goToItem(kind, id); }
function coupleAddMine(seg){ coupleBackTo = true; debtSeg = seg; activeTab = 'debts'; editingItem = null; confirmingDeleteId = null; formOpen = { [seg]: true }; render(); window.scrollTo(0,0); }
let coupleBackTo = false;   // al volver con "atrás" desde Deudas, regresa a Nosotros
function renderCoupleMe(){
  const cd = coupleData();
  const mn = escapeAttr(myName());
  const debts = (data.debts || []).filter(d => (+d.balance || 0) > 0.004);
  const dTotal = debts.reduce((s,d) => s + (+d.balance || 0), 0);
  const ex = data.expenses || [];
  const exMonth = ex.reduce((s,e) => s + expenseMonthly(e), 0);
  const p = cd.pay.me;
  let html = `<div class="card">
    <div class="card-head"><div><p class="card-title">Pago y presupuesto de ${mn}</p></div><button class="card-link" onclick="goCouplePay()">Cambiar</button></div>
    <div class="mini-row"><span>Le pagan</span><b>${p.amount ? fmtMoney(p.amount) + ' · ' + itemWhen(p) : 'Sin anotar'}</b></div>
    <div class="mini-row"><span>Para gastar cada semana</span><b>${(+cd.budget.me||0) > 0 ? fmtMoney(cd.budget.me) : 'Sin anotar'}</b></div>
  </div>`;
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Deudas de ${mn}</p><p class="card-sub">${fmtMoney(dTotal)} en total</p></div></div>
    ${debts.length ? debts.map((d,i) => `<div class="item-row ${i===0?'list-first':''}">
      <div class="item-main clickable" onclick="coupleEditMine('debt','${d.id}')"><div class="item-name">${escapeAttr(d.name)}</div>
        <div class="item-meta">Debe ${fmtMoney(+d.balance)} · ${d.rate ? d.rate + '% interés' : '0% interés'} · ${myDebtWhen(d)}</div></div>
      <span class="chevron">›</span></div>`).join('') : '<div class="empty-note" style="padding-top:0;">Sin deudas.</div>'}
    <button class="add-toggle-btn" onclick="coupleAddMine('debts')">+ Añadir deuda de ${mn}</button>
  </div>`;
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Gastos de ${mn}</p><p class="card-sub">${fmtMoney(exMonth)} al mes · ${fmtMoney(exMonth * 12 / 52)} por semana</p></div></div>
    ${ex.length ? ex.map((e,i) => `<div class="item-row ${i===0?'list-first':''}">
      <div class="item-main clickable" onclick="coupleEditMine('expense','${e.id}')"><div class="item-name">${escapeAttr(e.name)}</div><div class="item-meta">${expenseWhen(e)}</div></div>
      <div class="item-amounts"><span class="item-amount">${fmtMoney(+e.amount||0)}</span><div class="item-weekly">${expenseFreq(e)!=='month' ? fmtMoney(expenseMonthly(e))+'/mes' : fmtMoney((e.amount||0)*12/52)+'/sem'}</div></div>
    </div>`).join('') : '<div class="empty-note" style="padding-top:0;">Sin gastos fijos.</div>'}
    <button class="add-toggle-btn" onclick="coupleAddMine('expenses')">+ Añadir gasto de ${mn}</button>
  </div>`;
  html += `<button class="pick" style="margin-bottom:12px;" onclick="setTab('home')"><span><b>Tu semana completa</b><br><span class="item-meta" style="margin:0;">Pagos de la semana, revisar movimientos, ya lo pagué…</span></span><span class="chevron">›</span></button>`;
  return html;
}
// Lo mismo para ella: su pago y presupuesto, arriba de su pestaña.
function renderCoupleHerPay(){
  const cd = coupleData(), pn = escapeAttr(partnerName()), p = cd.pay.her;
  return `<div class="card">
    <div class="card-head"><div><p class="card-title">Pago y presupuesto de ${pn}</p></div><button class="card-link" onclick="goCouplePay()">Cambiar</button></div>
    <div class="mini-row"><span>Le pagan</span><b>${p.amount ? fmtMoney(p.amount) + ' · ' + itemWhen(p) : 'Sin anotar'}</b></div>
    <div class="mini-row"><span>Para gastar cada semana</span><b>${(+cd.budget.her||0) > 0 ? fmtMoney(cd.budget.her) : 'Sin anotar'}</b></div>
  </div>`;
}

// ---------------------------------------------------------------- MOVIMIENTOS DE LOS DOS (este mes)
let coupleMovAll = false;
function renderCoupleMovesCard(){
  const cd = coupleData();
  const mk = currentMonthKey();
  const SKIP = { ignore:1, own:1 };
  const mine = bankList().filter(t => t.date && t.date.slice(0,7) === mk && !SKIP[t.category])
    .map(t => ({ date:t.date, name: displayName(t), amount:t.amount, dir:t.dir, owner:'yo' }));
  const hers = (cd.txs || []).filter(t => t.date && t.date.slice(0,7) === mk && t.category !== 'ignore')
    .map(t => ({ date:t.date, name: niceName(merchantKey(t.desc)) || t.desc, amount:t.amount, dir:t.dir, owner:'ella' }));
  const all = mine.concat(hers).sort((a,b) => b.date.localeCompare(a.date));
  const tin = all.filter(x => x.dir === 'in').reduce((s,x) => s + x.amount, 0);
  const tout = all.filter(x => x.dir !== 'in').reduce((s,x) => s + x.amount, 0);
  const show = coupleMovAll ? all.slice(0, 80) : all.slice(0, 8);
  return `<div class="card">
    <div class="card-head"><div><p class="card-title">Movimientos de los dos</p><p class="card-sub">Este mes · entró ${fmtMoney(tin)} · salió ${fmtMoney(tout)}</p></div></div>
    ${show.length ? show.map((x,i) => `<div class="item-row ${i===0?'list-first':''}"><div class="item-main"><div class="item-name"><i class="own-dot" style="background:${ownerColor(x.owner)};"></i>${escapeAttr(x.name)}</div><div class="item-meta">${fmtShortDate(x.date)} · ${escapeAttr(ownerLabel(x.owner))}</div></div>
      <div class="item-amounts"><span class="item-amount ${x.dir==='in'?'in':''}">${x.dir==='in'?'+':'−'}${fmtMoney(x.amount)}</span></div></div>`).join('')
      : `<div class="empty-note" style="padding-top:0;">Todavía no hay movimientos este mes.</div>`}
    ${all.length > 8 ? `<button class="card-link" style="padding:8px 0 0 0;" onclick="coupleMovAll=!coupleMovAll;render()">${coupleMovAll ? 'Ver menos' : `Ver los ${all.length}`}</button>` : ''}
    <div class="btn-row" style="margin-top:10px;"><button class="btn" style="flex:1;" onclick="setTab('import')">Subir extracto o captura</button><button class="btn" style="flex:1;" onclick="setCoupleSeg('ella')">Extractos de ${escapeAttr(partnerName())}</button></div>
    <p class="item-meta" style="margin-top:8px;">Cuando tengan la cuenta conjunta, sus movimientos se suben igual y salen aquí.</p>
  </div>`;
}

// ---------------------------------------------------------------- NOSOTROS COMO PANTALLA PRINCIPAL
function coupleIsMain(){
  try{ return !!coupleData().partnerName && !(typeof prefs !== 'undefined' && prefs && prefs.coupleHome === false); }catch(e){ return false; }
}
function mainTab(){ return coupleIsMain() ? 'couple' : 'home'; }
function setCoupleHome(on){ prefs.coupleHome = !!on; savePrefs(); render(); showToast(on ? 'La app abre en Nosotros.' : 'La app abre en tu semana.'); }

// =====================================================================
//  APP EN PAREJA, SIMPLE: Inicio · Semanas · Personas · Movimientos · Más
//  (se activa cuando la parte en pareja está configurada)
// =====================================================================
let peopleSeg = 'hogar';
// Pantallas de detalle que siguen existiendo y la pestaña de abajo a la que pertenecen.
const C_PARENT = { home:'couple', debts:'people', import:'cmov', mov:'cmov', cplan:'more', ccasa:'more', csum:'more', fx:'more' };
function cActiveParent(){ return C_PARENT[activeTab] || activeTab; }
// Navegación desde los botones viejos de "Nosotros" (setCoupleSeg / openCouple).
function cGo(seg){
  coupleDebtEdit = null; coupleSharedEdit = null; coupleExpEdit = null;
  const map = { resumen:'csum', semanas:'cweeks', plan:'cplan', compartidos:'ccasa' };
  if(seg === 'yo' || seg === 'ella'){ peopleSeg = seg; activeTab = 'people'; }
  else activeTab = map[seg] || 'couple';
  editingItem = null; confirmingDeleteId = null; formOpen = {};
  render(); window.scrollTo(0,0);
}
function goCouplePay(){ couplePayEdit = true; if(coupleIsMain()) cGo('semanas'); else { coupleSeg = 'semanas'; render(); window.scrollTo(0,0); } }
function setPeopleSeg(s){ peopleSeg = s; coupleDebtEdit = null; coupleExpEdit = null; render(); window.scrollTo(0,0); }

// ---------------------------------------------------------------- NOMBRES (para que no se confunda quién es quién)
function namesClash(){
  const a = (myName() || '').trim().toLowerCase(), b = (coupleData().partnerName || '').trim().toLowerCase();
  return !firstName() || a === b;
}
function saveCoupleNames(){
  const me = ((document.getElementById('cn-me') || {}).value || '').trim();
  const her = ((document.getElementById('cn-her') || {}).value || '').trim();
  if(!me || !her){ showToast('Escribe los dos nombres.'); return; }
  if(me.toLowerCase() === her.toLowerCase()){ showToast('Pon un nombre distinto para cada uno.'); return; }
  prefs.name = me; savePrefs();
  coupleData().partnerName = her; coupleSave();
  render(); showToast('Listo: ' + me + ' y ' + her + '.');
}
function renderNamesCard(force){
  if(!force && !namesClash()) return '';
  return `<div class="card" style="border-color:var(--accent);">
    <p class="card-title">¿Quién es quién?</p>
    <p class="item-meta" style="margin:4px 0 10px 0;">"Tú" es la persona dueña de este teléfono: sus datos son los de la app (banco, deudas, gastos fijos). La pareja tiene su propia pestaña.</p>
    <div class="field-row"><div class="field"><label>Tú (este teléfono)</label><input type="text" id="cn-me" value="${escapeAttr(firstName() && !namesClash() ? prefs.name : '')}" placeholder="Ej: Brandon"></div>
      <div class="field"><label>Tu pareja</label><input type="text" id="cn-her" value="${escapeAttr(coupleData().partnerName || '')}" placeholder="Ej: Mari"></div></div>
    <button class="btn btn-solid btn-block" onclick="saveCoupleNames()">Guardar nombres</button>
  </div>`;
}

// ---------------------------------------------------------------- INICIO
function setCoupleCash(v){
  const cd = coupleData();
  cd.cash = { amount: parseMoney(v), date: todayISO() };
  coupleSave(); render(); showToast('Saldo de hoy guardado. Las semanas se recalcularon.');
}
function renderCHome(c){
  const cd = coupleData();
  const mn = escapeAttr(myName()), pn = escapeAttr(partnerName());
  let html = renderNamesCard(false);
  const w = coupleWeeks(1)[0];
  const g = coupleWeekGoal();
  const inc = coupleWeeklyIncome();
  const cash = coupleCashStart();
  const leftover = w ? w.end : cash.amount;
  const ok = leftover >= 0 && (!w || w.low >= 0);

  // 1) Esta semana
  html += `<div class="card hero-card">
    <p class="hero-label">Esta semana (${w ? fmtRange(w.ws, w.we) : ''})</p>
    <p class="hero-number ${ok ? 'good' : 'warn'}">${ok ? 'Alcanza' : 'Falta ' + fmtMoney(Math.abs(Math.min(leftover, w ? w.low : 0)))}</p>
    <div class="mini-row"><span>Tienen hoy</span><b>${fmtMoney(cash.amount)}</b></div>
    <div class="mini-row"><span>Entra esta semana</span><b style="color:var(--good);">+${fmtMoney(w ? w.tin : 0)}</b></div>
    <div class="mini-row"><span>Vence esta semana</span><b>−${fmtMoney(w ? w.tout : 0)}</b></div>
    <div class="hero-split"><span class="lbl">Les queda al final de la semana</span><span class="val" style="color:${leftover >= 0 ? 'var(--good)' : 'var(--warn)'};">${fmtMoney(leftover)}</span></div>
  </div>`;

  // 2) La meta de cada semana
  const diff = inc.total - g.perWeek;
  html += `<div class="card clickable" style="cursor:pointer;" onclick="setTab('cweeks')">
    <div class="card-head" style="margin-bottom:4px;"><div><p class="card-title">Deben ganar por semana</p><p class="card-sub">Promedio de lo que vence en las próximas semanas</p></div><span class="chevron">›</span></div>
    <div class="mini-row"><span>Meta entre los dos</span><b>${fmtMoney(g.perWeek)}</b></div>
    ${inc.total > 0 ? `<div class="mini-row"><span>Ganan (${mn} ${fmtMoney(inc.me)} + ${pn} ${fmtMoney(inc.her)})</span><b>${fmtMoney(inc.total)}</b></div>
      <div class="mini-row"><span>${diff >= 0 ? 'Sobra por semana' : 'Falta por semana'}</span><b style="color:${diff >= 0 ? 'var(--good)' : 'var(--warn)'};">${fmtMoney(Math.abs(diff))}</b></div>` : `<p class="item-meta">Anota cuánto les pagan en Personas.</p>`}
    ${g.low.w && g.low.low < 0 ? `<p class="item-meta" style="color:var(--warn);margin:6px 0 0 0;">Ojo: la semana del ${fmtRange(g.low.w.ws, g.low.w.we)} la cuenta quedaría en ${fmtMoney(g.low.low)}.</p>` : ''}
  </div>`;

  html += planHomeCard() + payCalendarHtml('home') + aiHomeCard();

  // 3) Lo que vence: lo tuyo con "Ya lo pagué", lo de ella como lista
  const mineSoon = (c.upcoming || []).filter(u => u.days <= 7);
  const t0 = new Date(); t0.setHours(0,0,0,0);
  const herSoon = coupleWeekEvents(t0, addDays(t0, 7)).outs.filter(x => x.owner !== 'yo');
  html += `<div class="card">
    <div class="card-head" style="margin-bottom:6px;"><div><p class="card-title">Lo que vence</p><p class="card-sub">Próximos 7 días</p></div></div>
    ${mineSoon.length ? `<p class="sub-head" style="margin:4px 0;"><i class="own-dot" style="background:${ownerColor('yo')};"></i>${mn}</p>${mineSoon.map(renderUpcomingRow).join('')}` : ''}
    ${herSoon.length ? `<p class="sub-head" style="margin:10px 0 4px 0;"><i class="own-dot" style="background:${ownerColor('ella')};"></i>${pn} y los dos</p>${herSoon.map(x => `<div class="mini-row"><span>${capFirst(x.date.toLocaleDateString('es-ES', { weekday:'short', day:'numeric' }))} · ${escapeAttr(x.name)}</span><b>${fmtMoney(x.amount)}</b></div>`).join('')}` : ''}
    ${!mineSoon.length && !herSoon.length ? '<p class="empty-note" style="padding-top:0;">Nada vence en los próximos 7 días.</p>' : ''}
  </div>`;

  html += renderLoansDueCard();
  const q = renderQuestionsCard();
  if(q) html += `<button class="pick" style="margin-bottom:12px;border-color:var(--accent);" onclick="setTab('cmov')"><span><b>Hay movimientos por revisar</b><br><span class="item-meta" style="margin:0;">Ponles categoría para que las cuentas den bien</span></span><span class="chevron">›</span></button>`;

  // 4) Saldo y deudas
  const debts = coupleDebts().filter(d => !d.excluded);
  const total = debts.reduce((s,d) => s + d.balance, 0);
  const sim = debts.length ? simulateDebts(debts, Math.max(0, cd.plan.extra || 0), cd.plan.method === 'snowball' ? 'snowball' : 'avalanche') : null;
  html += `<div class="mini-grid">
    <div class="mini"><p class="mini-label">Saldo de hoy</p>
      <input class="mini-input" type="text" inputmode="decimal" value="${cash.amount}" onchange="setCoupleCash(this.value)">
      <p class="mini-foot">Toca para cambiarlo</p></div>
    <div class="mini" onclick="cGo('plan')" style="cursor:pointer;"><p class="mini-label">Deuda de los dos</p>
      <p class="mini-value" style="color:var(--warn);">${fmtMoney(total)}</p>
      <p class="mini-foot">${sim && !sim.stuck ? 'Libres en ' + fmtMonths(sim.months) : 'Ver el plan'}</p></div>
  </div>`;
  return html;
}

// ---------------------------------------------------------------- PERSONAS
function renderCPeople(){
  const segs = [['yo', myName()], ['ella', partnerName()]];
  let html = renderNamesCard(false);
  html += `<div class="seg">${segs.map(([k,l]) => `<button class="${peopleSeg===k?'active':''}" onclick="setPeopleSeg('${k}')"><i class="own-dot" style="background:${ownerColor(k === 'yo' ? 'yo' : 'ella')};"></i>${escapeAttr(l)}${k === 'yo' ? ' <span style="opacity:.6;font-size:11px;">(tú)</span>' : ''}</button>`).join('')}</div>`;
  html += peopleSeg === 'ella' ? renderCoupleHer() : renderCoupleMe();
  html += `<button class="card-link" style="padding:4px 2px 14px 2px;" onclick="document.getElementById('names-anchor').innerHTML=renderNamesCard(true)">Cambiar los nombres</button><div id="names-anchor"></div>`;
  return html;
}

// ---------------------------------------------------------------- MOVIMIENTOS
function renderCMov(){
  const pn = escapeAttr(partnerName()), mn = escapeAttr(myName());
  let html = `<div class="card">
    <div class="card-head"><div><p class="card-title">Subir movimientos</p><p class="card-sub">Extractos en PDF o capturas de la app del banco</p></div></div>
    <div class="btn-row"><button class="btn btn-primary" style="flex:1;" onclick="setTab('import')">De ${mn}<br><span style="font-size:11px;opacity:.75;">TD Bank · cuenta conjunta</span></button>
      <button class="btn" style="flex:1;" onclick="peopleSeg='ella';setTab('people');setTimeout(()=>{const el=document.getElementById('couple-input');if(el)el.scrollIntoView({block:'center'});},150)">De ${pn}<br><span style="font-size:11px;opacity:.75;">Bank of America</span></button></div>
  </div>`;
  html += renderQuestionsCard();
  html += renderCoupleMovesCard();
  html += `<button class="pick" style="margin-bottom:12px;" onclick="setTab('mov')"><span><b>Detalle de los movimientos de ${mn}</b><br><span class="item-meta" style="margin:0;">Ingresos, hormiga, banco y préstamos</span></span><span class="chevron">›</span></button>`;
  return html;
}

// ---------------------------------------------------------------- MÁS (parte de arriba)
function renderCMoreTop(){
  let html = renderAppsBar();
  const pick = (fn, t, sub) => `<button class="pick" style="margin-bottom:10px;" onclick="${fn}"><span><b>${t}</b><br><span class="item-meta" style="margin:0;">${sub}</span></span><span class="chevron">›</span></button>`;
  html += pick("cGo('plan')", '📊 Plan de deudas', 'Mes a mes: a qué deuda va la plata y cuándo se termina cada una');
  html += pick("cGo('compartidos')", 'Gastos de la casa', 'Qué pone cada uno');
  html += pick("cGo('resumen')", 'El mes de los dos', 'Lo que entra, lo que vence y lo que sobra en un mes');
  html += pick("setTab('home')", 'Mi semana (detalle)', 'La vista anterior con todo: metas, gráficas, historial');
  html += `<div class="card"><div class="mini-row" style="border:none;"><span>Usar la app en pareja (Inicio · Semanas · Personas)</span>
    <b><button class="chip active" onclick="setCoupleHome(true)">Sí</button> <button class="chip" onclick="setCoupleHome(false)">No</button></b></div></div>`;
  return html;
}
