
// =====================================================================
//  UN SOLO HOGAR: una lista de deudas y gastos (con etiqueta de a nombre
//  de quién), pagos estimados desde el banco, revisión ampliada y
//  preguntas con botones para lo que falta.
// =====================================================================
function ownerOf(x){ return (x && x.owner) || 'yo'; }
function ownerName(o){ return o === 'ella' ? partnerName() : o === 'ambos' ? 'Los dos' : myName(); }
function ownerSelect(id, cur){
  if(!aiCoupleOn()) return '';
  return `<div class="field"><label>¿A nombre de quién?</label><select id="${id}">${[['yo', myName()], ['ella', partnerName()], ['ambos', 'Los dos']].map(([k, l]) => `<option value="${k}" ${(cur || 'yo') === k ? 'selected' : ''}>${escapeAttr(l)}</option>`).join('')}</select></div>`;
}
function formOwner(id){ const el = document.getElementById(id); return el ? el.value : null; }

// ---- Pasar lo de ella a las listas únicas (una sola vez, sin borrar nada) ----
function householdMerge(){
  if(!aiCoupleOn()) return;
  const cd = coupleData();
  if(cd.merged) return;
  const t = todayISO();
  const nextDay = day => { const d = isoToDate(t); const mk = (y, m) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate())); let x = mk(d.getFullYear(), d.getMonth()); if(x < d) x = mk(d.getFullYear(), d.getMonth() + 1); return dayISO(x); };
  let n = 0;
  (cd.debts || []).forEach(d => {
    data.debts.push({ id:'d' + Date.now() + (n++), name:d.name, balance:+d.balance || 0, rate:+d.rate || 0, dueDate: (+d.min || 0) > 0 ? nextDay(+d.day || 1) : '', payFreq:'month',
      monthlyPayment:+d.min || 0, weeklyPayment:0, weekday:5, flexible:false, owner: d.owner === 'ambos' ? 'ambos' : 'ella', createdAt:d.createdAt || t });
  });
  (cd.herExpenses || []).forEach(x => {
    const wk = x.freq === 'week' || x.freq === 'biweek';
    data.expenses.push({ id:'e' + Date.now() + (n++), name:x.name, amount: x.freq === 'biweek' ? Math.round((+x.amount || 0) / 2 * 100) / 100 : +x.amount || 0,
      dueDay:+x.day || 1, freq: wk ? 'week' : 'month', weekday: x.weekday ?? 5, owner:'ella' });
  });
  (cd.shared || []).filter(x => x.inMine === false).forEach(x => {
    data.expenses.push({ id:'e' + Date.now() + (n++), name:x.name, amount:+x.amount || 0, dueDay:+x.day || 1, freq:'month', weekday:5, owner:'ambos' });
  });
  cd.mergedFrom = { debts: cd.debts || [], herExpenses: cd.herExpenses || [], shared: (cd.shared || []).filter(x => x.inMine === false) };
  cd.debts = []; cd.herExpenses = []; cd.shared = (cd.shared || []).filter(x => x.inMine !== false);
  cd.merged = true;
  coupleSave(); saveData();
}

// ---- Pago estimado desde los extractos ----
function estimatePay(list){
  const t0 = calToday(), from = addDays(t0, -84);
  const L = list.filter(x => (+x.amount || 0) > 50 && isoToDate(x.date) >= from);
  const g = {};
  L.forEach(x => { const k = aiNrm(x.name || '').split(' ').slice(0, 2).join(' '); (g[k] = g[k] || []).push(x); });
  const best = Object.values(g).filter(l => l.length >= 2).sort((a, b) => b.reduce((s, x) => s + x.amount, 0) - a.reduce((s, x) => s + x.amount, 0))[0];
  if(!best || best.length < 2) return null;
  best.sort((a, b) => a.date.localeCompare(b.date));
  const gaps = best.slice(1).map((x, i) => Math.round((isoToDate(x.date) - isoToDate(best[i].date)) / 86400000)).sort((a, b) => a - b);
  const gap = gaps[Math.floor(gaps.length / 2)];
  const freq = gap <= 9 ? 'week' : gap <= 17 ? 'biweek' : 'month';
  const last = best.slice(-4);
  const amount = Math.round(last.reduce((s, x) => s + (+x.amount || 0), 0) / last.length * 100) / 100;
  const wds = {}; best.forEach(x => { const w = isoToDate(x.date).getDay(); wds[w] = (wds[w] || 0) + 1; });
  const weekday = +Object.keys(wds).sort((a, b) => wds[b] - wds[a])[0];
  return { amount, freq, weekday, anchor: best[best.length - 1].date, day: isoToDate(best[best.length - 1].date).getDate(), n: best.length, name: best[0].name };
}
let payAutoKey = '';
function payAutoUpdate(){
  if(!aiCoupleOn()) return;
  const cd = coupleData();
  const key = bankList().length + '|' + (cd.txs || []).length + '|' + JSON.stringify(cd.pay);
  if(key === payAutoKey) return; payAutoKey = key;
  let ch = false;
  const mine = bankByCat('income').map(t => ({ date:t.date, amount:+t.amount || 0, name: typeof displayName === 'function' ? displayName(t) : t.desc }));
  if(!(+cd.pay.me.amount > 0) || cd.pay.me.est){
    const e = estimatePay(mine);
    if(e && (Math.abs((+cd.pay.me.amount || 0) - e.amount) > 0.5 || cd.pay.me.freq !== e.freq)){ cd.pay.me = Object.assign({}, cd.pay.me, { amount:e.amount, freq:e.freq, weekday:e.weekday, anchor:e.anchor, day:e.day, est:true, src:e.name + ' · ' + e.n + ' depósitos' }); ch = true; }
  }
  if(cd.pay.her.est !== false){
    const hers = (cd.txs || []).filter(t => t.category === 'income').map(t => ({ date:t.date, amount:+t.amount || 0, name:t.desc || '' }));
    const e = estimatePay(hers);
    if(e && (Math.abs((+cd.pay.her.amount || 0) - e.amount) > 0.5 || cd.pay.her.freq !== e.freq)){ cd.pay.her = Object.assign({}, cd.pay.her, { amount:e.amount, freq:e.freq, weekday:e.weekday, anchor:e.anchor, day:e.day, est:true, fromBank:true }); ch = true; }
  }
  if(ch){ payAutoKey = ''; coupleSave(); }
}
function setHerPayGuess(freq){
  const cd = coupleData();
  cd.pay.her = Object.assign({}, cd.pay.her, { amount:1150, freq, weekday:6, anchor: freq === 'biweek' ? '2026-12-19' : '', day:19, est:true });
  coupleSave(); render(); showToast('Listo: $1,150 cada 2 sábados (próximo 19 dic). Con sus extractos se ajusta solo.');
}

// ---- Arreglos rápidos que proponen los avisos ----
function aiDismissed(k){ return !!((data.settings || {}).aiDismiss || {})[k]; }
function aiDismiss(k){ data.settings = data.settings || {}; (data.settings.aiDismiss = data.settings.aiDismiss || {})[k] = true; saveData(); render(); showToast('Listo, no lo vuelvo a mostrar.'); }
function hhSetExpense(id, patch){ const e = data.expenses.find(x => x.id === id); if(!e) return; Object.assign(e, patch); saveData(); render(); showToast('Actualizado: ' + e.name); }
function hhSetDebt(id, patch){ const d = data.debts.find(x => x.id === id); if(!d) return; Object.assign(d, patch); saveData(); render(); showToast('Actualizado: ' + d.name); }
function hhChildSupport(id){
  const d = data.debts.find(x => x.id === id); if(!d) return;
  d.balance = 3000; d.monthlyPayment = 0; d.dueDate = ''; d.payFreq = 'month'; d.weeklyPayment = 0;
  const keep = (d.schedule || []).filter(x => !['2026-12-15','2027-01-15','2027-02-15'].includes(x.date) && x.date < todayISO());
  d.schedule = keep.concat(['2026-12-15','2027-01-15','2027-02-15'].map((x, k) => ({ id:'sc' + Date.now() + k, date:x, amount:500 })));
  saveData(); render(); showToast('Listo: atraso en $3,000 con $500 el 15 de dic, ene y feb.');
}
function hhHerBudget(){
  data.expenses.push({ id:'e' + Date.now(), name:'Gastos personales de ' + partnerName(), amount:155, dueDay:1, freq:'week', weekday:5, owner:'ella' });
  saveData(); render(); showToast('Listo: $155 cada viernes para ' + partnerName() + '.');
}
function hhRateFromInput(id){ const v = parseMoney((document.getElementById('rt-' + id) || {}).value); if(!(v > 0)) return showToast('Escribe el % de interés.'); hhSetDebt(id, { rate:v }); }
function hhAddMarket(){
  const a = parseMoney((document.getElementById('mk-amt') || {}).value), f = (document.getElementById('mk-freq') || {}).value || 'week';
  if(!(a > 0)) return showToast('Escribe cuánto gastan en mercado.');
  const dt = (document.getElementById('mk-date') || {}).value || todayISO();
  data.expenses.push(Object.assign({ id:'e' + Date.now(), name:'Mercado', amount:a, dueDay:isoToDate(dt).getDate(), freq:f, weekday:isoToDate(dt).getDay(), owner:'ambos' }, f === 'biweek' ? { anchor:dt } : {}));
  saveData(); render(); showToast('Mercado agregado.');
}
// Quita la repetida y deja la que tiene más datos (interés, pagos programados, pagos del banco).
function hhKeepBest(ids, type){
  const list = ids.map(id => (type === 'debt' ? data.debts : data.expenses).find(x => x.id === id)).filter(Boolean);
  if(list.length < 2) return;
  const score = x => (+x.rate || 0) * 10 + (x.schedule || []).length * 5 + linkedTxs(type, x.id).length * 3 + (x.dueDate || x.dueDay ? 1 : 0);
  list.sort((a, b) => score(b) - score(a));
  const keep = list[0];
  list.slice(1).forEach(x => mergeItems((type === 'debt' ? 'd:' : 'e:') + x.id, (type === 'debt' ? 'd:' : 'e:') + keep.id));
}

/** Avisos nuevos: repetidos con botones, cosas del banco, preguntas que faltan. */
function aiIssuesExtra(add){
  const t0 = calToday();
  // Repetidos (mismo nombre)
  [['debt', (data.debts || []).filter(d => (+d.balance || 0) > 0.004)], ['expense', data.expenses || []]].forEach(([type, arr]) => {
    const g = {}; arr.forEach(x => { const k = aiNrm(x.name); if(k) (g[k] = g[k] || []).push(x); });
    Object.values(g).filter(l => l.length > 1).forEach(l => {
      const key = 'dup:' + type + ':' + l.map(x => x.id).sort().join(',');
      if(aiDismissed(key)) return;
      const sig = x => type === 'debt' ? [Math.round(+x.balance || 0), x.dueDate ? isoToDate(x.dueDate).getDate() : x.weekday, Math.round(+x.monthlyPayment || +x.weeklyPayment || 0)].join('|') : [Math.round(+x.amount || 0), x.freq, x.dueDay, x.weekday].join('|');
      const same = l.every(x => sig(x) === sig(l[0]));
      const ids = JSON.stringify(l.map(x => x.id)).replace(/"/g, "'");
      if(same) add('bad', `${l[0].name} está repetida (${l.length} veces)`, type === 'debt' ? `Mismo saldo (${fmtMoney(+l[0].balance || 0)}), mismo día y misma cuota: se está contando ${l.length} veces.` : `Mismo monto y mismo día: se está contando ${l.length} veces.`, `hhKeepBest(${ids},'${type}')`, 'Quitar la repetida', key);
      else add('warn', `"${l[0].name}" está ${l.length} veces con datos distintos`, l.map(x => type === 'debt' ? fmtMoney(+x.balance || 0) + ' · ' + myDebtWhen(x) : fmtMoney(+x.amount || 0) + ' · ' + expenseWhen(x)).join('  |  ') + '. Si son lo mismo, únelas; si son distintas, cámbiales el nombre.', `sheet={type:'mergeInto', ref:'${type === 'debt' ? 'd' : 'e'}:${l[1].id}'};render()`, 'Unir', key);
    });
  });
  // Cobros del banco que se repiten y no están anotados
  try{
    detectRecurring().filter(r => !r.tracked).forEach(r => {
      const key = 'rec:' + r.key; if(aiDismissed(key)) return;
      add('warn', `En el banco: ${r.name} se cobra seguido y no está anotado`, `~${fmtMoney(r.amount)} cerca del día ${r.day} (${r.months} meses). Si es un pago fijo, agrégalo para que entre en las cuentas.`, `addRecurringAsExpense('${escapeAttr(r.key)}')`, 'Agregar como gasto fijo', key);
    });
  }catch(e){}
  // Monto distinto al que cobra el banco
  (data.expenses || []).forEach(e => {
    const L = linkedTxs('expense', e.id).sort((a, b) => b.date.localeCompare(a.date));
    if(!L.length) return;
    const last = +L[0].amount || 0, amt = +e.amount || 0;
    const per = expenseFreq(e) === 'week' ? 1 : 1;
    if(per && amt > 0 && Math.abs(last - amt) > Math.max(2, amt * 0.1)){
      const key = 'amt:' + e.id + ':' + last; if(aiDismissed(key)) return;
      add('warn', `${e.name}: el banco cobró ${fmtMoney(last)}, anotado ${fmtMoney(amt)}`, `Último cobro el ${fmtShortDate(L[0].date)}.`, `hhSetExpense('${e.id}',{amount:${last}})`, 'Actualizar a ' + fmtMoney(last), key);
    }
  });
  // Anotado pero sin verse en el banco
  const bl = bankList();
  const oldest = bl.reduce((m, t) => t.date < m ? t.date : m, '9999');
  if(bl.length && isoToDate(oldest) <= addDays(t0, -45)){
    (data.expenses || []).forEach(e => {
      const L = linkedTxs('expense', e.id).filter(x => isoToDate(x.date) >= addDays(t0, -45));
      const seen = L.length || bl.some(t => t.dir === 'out' && isoToDate(t.date) >= addDays(t0, -45) && typeof nameMatches === 'function' && nameMatches(t.desc, e.name));
      if(seen) return;
      const key = 'unseen:' + e.id; if(aiDismissed(key)) return;
      add('info', `${e.name}: no lo veo en el banco hace más de un mes`, 'Puede que lo pagues en efectivo, con otra cuenta, o que ya no exista. Si ya no lo pagas, bórralo.', `goToItem('expense','${e.id}')`, 'Revisar', key);
    });
  }
  (data.debts || []).filter(d => (+d.balance || 0) < -0.004).forEach(d => {
    if(aiDismissed('neg:' + d.id) || (/meta/i.test(d.name) && !aiDismissed('capt12dic'))) return;
    add('warn', `${d.name}: saldo negativo (${fmtMoney(+d.balance)})`, 'Seguramente ya está pagada (se pagó un poco de más). Márcala como saldada para que no siga sumando cuotas.', `confirmPaidDebt('${d.id}')`, 'Marcar saldada', 'neg:' + d.id);
  });
  if(!aiDismissed('capt12dic') && todayISO() < '2027-02-01')
    add('bad', 'Faltan las deudas de tus capturas de Affirm y Klarna', 'Las leí de los pantallazos que mandaste: TikTok Shop, Amazon, FK Irons y Meta (Affirm) y 10 planes de Klarna, con sus fechas y montos. Revísalas y guárdalas.', 'hhLoadCapturas()', 'Revisar y cargar', 'capt12dic');
  // ---- Preguntas que faltan (con botones) ----
  const ex = data.expenses || [], db = data.debts || [];
  ex.filter(e => /ethan|child|manutenc/i.test(e.name) && expenseFreq(e) === 'month').forEach(e => {
    const key = 'weekly:' + e.id; if(aiDismissed(key)) return;
    const w = (+e.amount || 0) >= 300 ? Math.round((+e.amount || 0) / 4 * 100) / 100 : (+e.amount || 0);
    add('bad', `${e.name}: ¿es semanal?`, `Está como ${fmtMoney(+e.amount)} una vez al mes, así que toda esa plata cae en una sola semana. Si son ${fmtMoney(w)} cada semana, elige el día:`,
      null, null, key, `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px;">${[5,6,0,1,2,3,4].map(d => `<button class="chip" onclick="hhSetExpense('${e.id}',{freq:'week',amount:${w},weekday:${d}})">${capFirst(WEEKDAYS[d]).slice(0,3)}</button>`).join('')}</div>`);
  });
  db.filter(d => /child|manutenc|ethan/i.test(d.name) && (+d.balance || 0) > 0).forEach(d => {
    const sch = (d.schedule || []).map(x => x.date);
    const ok = Math.abs((+d.balance || 0) - 3000) < 1 && ['2026-12-15','2027-01-15','2027-02-15'].every(x => sch.includes(x));
    if(ok || aiDismissed('cs3000:' + d.id)) return;
    add('bad', `${d.name}: atraso de $3,000 con $500 el 15`, `En la app dice ${fmtMoney(+d.balance)} y ${myDebtWhen(d)}. Me dijiste que el atraso es $3,000 y que pagas $500 el 15 de diciembre, enero y febrero (aparte de los $236 semanales).`, `hhChildSupport('${d.id}')`, 'Poner $3,000 y los 3 pagos de $500', 'cs3000:' + d.id);
  });
  if(aiCoupleOn()){
    const pm = coupleData().pay.me, ws = (typeof prefs !== 'undefined' && prefs.weekStart != null) ? prefs.weekStart : 1;
    if((+pm.amount || 0) > 0 && pm.freq === 'week' && pm.weekday != null && +pm.weekday !== ws && !aiDismissed('wkstart:' + pm.weekday))
      add('warn', `Tu pago entra los ${WEEKDAYS[pm.weekday]}, pero tu semana empieza el ${WEEKDAYS[ws]}`, 'Por eso en Semanas sale que "a mitad de semana baja": los cobros caen antes que tu pago. Si la semana empieza el día que entra la plata, se ve más claro.', `prefs.weekStart=${pm.weekday};savePrefs();render();showToast('Tu semana ahora empieza el ${WEEKDAYS[pm.weekday]}.')`, 'Empezar la semana el ' + WEEKDAYS[pm.weekday], 'wkstart:' + pm.weekday);
  }
  if(aiCoupleOn()){
    const rent = ex.find(e => /renta|rent\b|arriendo/i.test(e.name));
    if(rent && (+rent.amount || 0) < 1200 && !aiDismissed('rent1200:' + rent.id)) add('warn', `Renta: ${fmtMoney(+rent.amount)}`, 'Ahora la renta es de los dos ($1,200 al mes). Si es así, actualízala para que no falte en las cuentas.', `hhSetExpense('${rent.id}',{amount:1200,owner:'ambos'})`, 'Poner $1,200', 'rent1200:' + rent.id);
  }
  if(!ex.some(e => /mercado|comida|grocer|supermerc|despensa/i.test(e.name)) && !aiDismissed('market')){
    add('bad', 'Falta el mercado', 'No hay ningún gasto de mercado anotado, así que las semanas salen mejor de lo que son.', null, null, 'market',
      `<div class="field-row" style="margin-top:6px;"><input id="mk-amt" type="text" inputmode="decimal" placeholder="Monto" style="max-width:100px;"><select id="mk-freq"><option value="biweek">Cada 2 semanas</option><option value="week">Cada semana</option><option value="month">Cada mes</option></select></div><div class="field-row" style="margin-top:6px;"><label style="align-self:center;white-space:nowrap;">Próxima vez</label><input id="mk-date" type="date" value="${dayISO(addDays(calToday(), (6 - calToday().getDay() + 7) % 7 || 7))}"><button class="btn btn-solid" style="padding:8px 12px;" onclick="hhAddMarket()">Agregar</button></div>`);
  }
  db.filter(d => /oportun/i.test(d.name) && (+d.balance || 0) > 0 && Math.abs((+d.rate || 0) - 28) > 0.01).forEach(d => {
    if(aiDismissed('op28:' + d.id)) return;
    add('warn', `Oportun: dice ${+d.rate || 0}% de interés`, 'Me dijiste que Oportun cobra 28%. Con el interés correcto el plan pone primero la deuda que más cuesta.', `hhSetDebt('${d.id}',{rate:28})`, 'Poner 28%', 'op28:' + d.id);
  });
  db.filter(d => (+d.balance || 0) > 0 && !(+d.rate > 0) && /capital|card|tarjeta|discover|chase|amex|credit|citi|synchrony/i.test(d.name)).forEach(d => {
    if(aiDismissed('rate:' + d.id)) return;
    add('warn', `${d.name}: ¿cuánto interés cobra?`, 'Dice 0%, pero una tarjeta casi siempre cobra 20–30%. Está en el estado de cuenta como "APR".', null, null, 'rate:' + d.id,
      `<div class="field-row" style="margin-top:6px;"><input id="rt-${d.id}" type="text" inputmode="decimal" placeholder="Ej: 29.99" style="max-width:110px;"><button class="btn btn-solid" style="padding:8px 12px;" onclick="hhRateFromInput('${d.id}')">Guardar %</button></div>`);
  });
  if(aiCoupleOn()){
    const cdb = coupleData();
    if(!(+cdb.budget.her > 0) && !ex.some(e => ownerOf(e) === 'ella' && /gasto|personal|semana|mari/i.test(e.name)) && !aiDismissed('herbudget'))
      add('bad', `Faltan los gastos personales de ${partnerName()}`, 'Le das $155 cada semana para todos sus gastos personales. Si no está anotado, las semanas salen mejor de lo que son.', 'hhHerBudget()', 'Poner $155 cada viernes', 'herbudget');
    db.filter(d => /capital/i.test(d.name) && ownerOf(d) === 'yo' && (+d.balance || 0) > 0).slice(0, 1).forEach(d => {
      if(aiDismissed('cap1her:' + d.id)) return;
      add('warn', `${d.name}: ¿es la tarjeta de ${partnerName()}?`, 'Me dijiste que la Capital One es de ella. Así sale con su nombre (igual entra en las mismas cuentas).', `hhSetDebt('${d.id}',{owner:'ella'})`, 'Es de ' + partnerName(), 'cap1her:' + d.id);
    });
    const her = coupleData().pay.her;
    if(!(+her.amount > 0) && !aiDismissed('herpay')) add('bad', `Falta cuánto le pagan a ${partnerName()}`, `Cada 2 semanas, los sábados (el próximo el 19 de diciembre). Pongo $1,150 de estimado (dijo entre $1,100 y $1,200) hasta que suban sus extractos.`, "setHerPayGuess('biweek')", 'Poner $1,150 cada 2 sábados', 'herpay');
  }
}

// Deudas leídas por Claude de las capturas de Affirm y Klarna que mandó Brandon (12 dic 2026).
const CAPTURAS_12DIC = {"plataforma": "", "planes": [{"plataforma": "Affirm", "nombre": "TikTok Shop", "saldo_pendiente": 374.68, "pagos": [{"fecha": "2026-12-21", "monto": 124.89}, {"fecha": "2027-01-04", "monto": 124.89}, {"fecha": "2027-01-18", "monto": 124.9}], "de": "yo"}, {"plataforma": "Affirm", "nombre": "Amazon (plan $436.92)", "saldo_pendiente": 218.46, "pagos": [{"fecha": "2026-12-21", "monto": 109.23}, {"fecha": "2027-01-04", "monto": 109.23}], "de": "yo"}, {"plataforma": "Affirm", "nombre": "FK Irons (máquina de tatuar)", "saldo_pendiente": 85.06, "pagos": [{"fecha": "2026-12-28", "monto": 85.06}], "coincide_con_nombre": ["Tatto machine", "Tattoo machine", "FK Irons"], "de": "yo"}, {"plataforma": "Affirm", "nombre": "Meta", "saldo_pendiente": 216.16, "pagos": [{"fecha": "2027-01-05", "monto": 16.63}, {"fecha": "2027-02-05", "monto": 16.63}, {"fecha": "2027-03-05", "monto": 16.63}, {"fecha": "2027-04-05", "monto": 16.63}, {"fecha": "2027-05-05", "monto": 16.63}, {"fecha": "2027-06-05", "monto": 16.63}, {"fecha": "2027-07-05", "monto": 16.63}, {"fecha": "2027-08-05", "monto": 16.63}, {"fecha": "2027-09-05", "monto": 16.63}, {"fecha": "2027-10-05", "monto": 16.63}, {"fecha": "2027-11-05", "monto": 16.63}, {"fecha": "2027-12-05", "monto": 16.63}, {"fecha": "2028-01-05", "monto": 16.6}], "coincide_con_nombre": ["Meta lens", "Meta"], "nota": "13 pagos mensuales, fechas completadas", "de": "yo"}, {"plataforma": "Klarna", "nombre": "Amazon (plan $74)", "saldo_pendiente": 55.37, "pagos": [{"fecha": "2027-01-01", "monto": 18.45}, {"fecha": "2027-01-15", "monto": 18.46}, {"fecha": "2027-01-29", "monto": 18.46}], "de": "ella"}, {"plataforma": "Klarna", "nombre": "Marshalls (plan $53)", "saldo_pendiente": 40.02, "pagos": [{"fecha": "2027-01-01", "monto": 13.34}, {"fecha": "2027-01-15", "monto": 13.34}, {"fecha": "2027-01-29", "monto": 13.34}], "de": "ella"}, {"plataforma": "Klarna", "nombre": "Victoria's Secret (plan $97)", "saldo_pendiente": 67.07, "pagos": [{"fecha": "2026-12-18", "monto": 22.35}, {"fecha": "2027-01-01", "monto": 22.36}, {"fecha": "2027-01-15", "monto": 22.36}], "de": "ella"}, {"plataforma": "Klarna", "nombre": "Amazon (plan $71)", "saldo_pendiente": 34.69, "pagos": [{"fecha": "2026-12-18", "monto": 17.34}, {"fecha": "2027-01-01", "monto": 17.35}], "de": "ella"}, {"plataforma": "Klarna", "nombre": "Lyft (plan $50 A)", "saldo_pendiente": 25.0, "pagos": [{"fecha": "2026-12-18", "monto": 12.5}, {"fecha": "2027-01-01", "monto": 12.5}], "de": "ella"}, {"plataforma": "Klarna", "nombre": "Uber (plan $55)", "saldo_pendiente": 41.25, "pagos": [{"fecha": "2026-12-25", "monto": 13.75}, {"fecha": "2027-01-08", "monto": 13.75}, {"fecha": "2027-01-22", "monto": 13.75}], "de": "ella"}, {"plataforma": "Klarna", "nombre": "Lyft (plan $50 B)", "saldo_pendiente": 37.5, "pagos": [{"fecha": "2026-12-25", "monto": 12.5}, {"fecha": "2027-01-08", "monto": 12.5}, {"fecha": "2027-01-22", "monto": 12.5}], "de": "ella"}, {"plataforma": "Klarna", "nombre": "Uber (plan $41)", "saldo_pendiente": 20.0, "pagos": [{"fecha": "2026-12-25", "monto": 10.0}, {"fecha": "2027-01-08", "monto": 10.0}], "de": "ella"}, {"plataforma": "Klarna", "nombre": "Lyft (plan $52)", "saldo_pendiente": 9.52, "pagos": [{"fecha": "2026-12-25", "monto": 9.52}], "nota": "falta la última cuota, no se veía", "de": "ella"}, {"plataforma": "Klarna", "nombre": "otros pagos que no se veían", "saldo_pendiente": 118.92, "pagos": [{"fecha": "2026-12-25", "monto": 60.95}, {"fecha": "2027-01-15", "monto": 57.97}], "nota": "Klarna dice $449.34 en total; estos $118.92 no salían en las capturas. Fechas aproximadas: manda las capturas que faltan para corregirlo", "de": "ella"}], "avisos": ["Klarna: en las capturas no se veían todas las cuotas. Puse $118.92 como 'otros pagos' para que el total cuadre con los $449.34 que dice Klarna."]};
function hhLoadCapturas(){ aiShotsLoad(JSON.parse(JSON.stringify(CAPTURAS_12DIC))); aiShots.srcKey = 'capt12dic'; setTab('ai'); setTimeout(() => { const el = document.querySelector('.ai-shot'); if(el) el.scrollIntoView({ block:'center' }); }, 150); }

// ---- Pantalla única: Deudas y gastos del hogar ----
let hhFilter = 'todos';
function renderHousehold(){
  if(peopleSeg === 'ella') return `<button class="card-link" style="padding:4px 2px 12px 2px;" onclick="peopleSeg='hogar';render()">‹ Volver a deudas y gastos</button>` + renderCoupleHer();
  const cd = coupleData(), mn = escapeAttr(myName()), pn = escapeAttr(partnerName());
  const pass = x => hhFilter === 'todos' || ownerOf(x) === hhFilter;
  const debts = (data.debts || []).filter(d => (+d.balance || 0) > 0.004).filter(pass);
  const ex = (data.expenses || []).filter(pass);
  const dTot = debts.reduce((s, d) => s + (+d.balance || 0), 0), eMon = ex.reduce((s, e) => s + expenseMonthly(e), 0);
  const dot = o => `<i class="own-dot" style="background:${ownerColor(o === 'yo' ? 'yo' : o)};"></i>`;
  const tag = o => aiCoupleOn() ? `<span class="item-meta" style="margin-left:4px;">${dot(o)}${escapeAttr(ownerName(o))}</span>` : '';
  const payRow = (p, name) => `<div class="mini-row"><span>${name}</span><b>${(+p.amount || 0) > 0 ? fmtMoney(+p.amount) + ' · ' + itemWhen(p) + (p.est ? ' <span style="color:var(--ink-faint)">(estimado)</span>' : '') : 'Sin anotar'}</b></div>${p.est && p.src ? `<p class="item-meta" style="margin:0 0 4px 0;">Sale de: ${escapeAttr(p.src)}. Si no es tu sueldo o el monto no cuadra, toca Cambiar y pon el real.</p>` : ''}`;
  let html = renderNamesCard(false);
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Lo que entra</p><p class="card-sub">Todo cae en la misma cuenta</p></div><button class="card-link" onclick="goCouplePay()">Cambiar</button></div>
    ${payRow(cd.pay.me, mn)}${payRow(cd.pay.her, pn)}
    <p class="item-meta" style="margin-top:6px;">El estimado sale de los depósitos que se repiten en los extractos y se ajusta solo cada vez que suben uno.</p>
  </div>`;
  html += `<div class="chips">${[['todos', 'Todo'], ['yo', myName()], ['ella', partnerName()], ['ambos', 'Los dos']].map(([k, l]) => `<button class="chip ${hhFilter === k ? 'active' : ''}" onclick="hhFilter='${k}';render()">${escapeAttr(l)}</button>`).join('')}</div>`;
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Deudas</p><p class="card-sub">${fmtMoney(dTot)} en total · ${debts.length} deuda${debts.length === 1 ? '' : 's'}</p></div><button class="card-link" onclick="setTab('cplan')">Plan ›</button></div>
    ${debts.length ? debts.map((d, i) => `<div class="item-row ${i === 0 ? 'list-first' : ''}">
      <div class="item-main clickable" onclick="coupleEditMine('debt','${d.id}')"><div class="item-name">${escapeAttr(d.name)}${tag(ownerOf(d))}</div>
        <div class="item-meta">Debe ${fmtMoney(+d.balance)} · ${d.rate ? d.rate + '% interés' : '0% interés'} · ${myDebtWhen(d)}</div></div>
      <span class="chevron">›</span></div>`).join('') : '<div class="empty-note" style="padding-top:0;">Sin deudas.</div>'}
    <button class="add-toggle-btn" onclick="coupleAddMine('debts')">+ Añadir deuda</button>
  </div>`;
  html += `<div class="card">
    <div class="card-head"><div><p class="card-title">Gastos fijos</p><p class="card-sub">${fmtMoney(eMon)} al mes · ${fmtMoney(eMon * 12 / 52)} por semana</p></div></div>
    ${ex.length ? ex.map((e, i) => `<div class="item-row ${i === 0 ? 'list-first' : ''}">
      <div class="item-main clickable" onclick="coupleEditMine('expense','${e.id}')"><div class="item-name">${escapeAttr(e.name)}${tag(ownerOf(e))}</div><div class="item-meta">${expenseWhen(e)}</div></div>
      <div class="item-amounts"><span class="item-amount">${fmtMoney(+e.amount || 0)}</span><div class="item-weekly">${expenseFreq(e) !== 'month' ? fmtMoney(expenseMonthly(e)) + '/mes' : fmtMoney((e.amount || 0) * 12 / 52) + '/sem'}</div></div>
    </div>`).join('') : '<div class="empty-note" style="padding-top:0;">Sin gastos fijos.</div>'}
    <button class="add-toggle-btn" onclick="coupleAddMine('expenses')">+ Añadir gasto fijo</button>
  </div>`;
  html += `<button class="pick" style="margin-bottom:10px;" onclick="peopleSeg='ella';render();scrollTo(0,0)"><span><b>Extractos de ${pn}</b><br><span class="item-meta" style="margin:0;">Bank of America · sus movimientos</span></span><span class="chevron">›</span></button>`;
  html += `<button class="card-link" style="padding:4px 2px 14px 2px;" onclick="document.getElementById('names-anchor').innerHTML=renderNamesCard(true)">Cambiar los nombres</button><div id="names-anchor"></div>`;
  return html;
}

// Botón de borrar dentro de la edición (con confirmación).
function editDeleteHtml(kind, id, word){
  if(confirmingDeleteId === id) return `<div style="border:1px solid var(--warn);border-radius:12px;padding:10px;margin-top:10px;">
    <p class="item-meta" style="margin:0 0 8px 0;">¿Borrar ${word === 'deuda' ? 'esta deuda' : 'este gasto'}? Los pagos del banco conectados quedan sin conectar.</p>
    <div class="field-row">${kind === 'debts' ? `<button class="btn" onclick="confirmPaidDebt('${id}')">Ya la pagué ✓</button>` : ''}<button class="btn" style="border-color:var(--warn);color:var(--warn);" onclick="confirmDelete('${kind}','${id}')">Sí, borrar</button><button class="btn" onclick="cancelDelete()">No</button></div></div>`;
  return `<button class="btn btn-block" style="margin-top:10px;border-color:var(--warn);color:var(--warn);" onclick="requestDelete('${id}')">🗑 Borrar ${word === 'deuda' ? 'esta deuda' : 'este gasto'}</button>`;
}
