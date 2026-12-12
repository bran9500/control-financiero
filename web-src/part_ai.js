
// =====================================================================
//  CALENDARIO DE PAGOS · REVISIÓN (incongruencias) · ASISTENTE
//  El asistente responde sin internet lo típico; con una clave de Claude
//  responde cualquier pregunta y lee pantallazos de Affirm, Klarna, etc.
// =====================================================================
const AI_CFG_KEY = 'ai-cfg';
const AI_MODEL = 'claude-sonnet-5-5';
function aiCfg(){ try{ return JSON.parse(localStorage.getItem(AI_CFG_KEY) || '{}') || {}; }catch(e){ return {}; } }
function aiSetCfg(k, v){ const c = aiCfg(); c[k] = v; try{ localStorage.setItem(AI_CFG_KEY, JSON.stringify(c)); }catch(e){} }
function aiHasKey(){ return !!String(aiCfg().key || '').trim(); }
function aiNrm(s){ return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿?¡!.,;:]/g, ' ').replace(/\s+/g, ' ').trim(); }
function aiEsc(s){ return escapeAttr(s); }
function aiCoupleOn(){ return typeof coupleIsMain === 'function' && coupleIsMain(); }
TAB_TITLES.ai = 'Asistente';
if(typeof C_PARENT !== 'undefined') C_PARENT.ai = 'more';

(function(){
  const css = document.createElement('style');
  css.textContent = `
  .cal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;}
  .cal-nav{background:var(--surface-raised);border:1px solid var(--line);color:var(--ink);width:34px;height:34px;border-radius:10px;font-size:16px;cursor:pointer;}
  .cal-title{font-family:var(--serif);font-size:16px;text-align:center;flex:1;}
  .cal-mode{display:flex;gap:4px;margin-bottom:10px;}
  .cal-mode button{flex:1;background:none;border:1px solid var(--line);color:var(--ink-dim);border-radius:10px;padding:7px;font-size:12.5px;cursor:pointer;}
  .cal-mode button.on{border-color:var(--accent);color:var(--accent);}
  .cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;}
  .cal-wd{font-size:10.5px;color:var(--ink-faint);text-align:center;padding-bottom:2px;text-transform:uppercase;}
  .cal-d{background:var(--surface-raised);border:1px solid transparent;border-radius:10px;min-height:52px;padding:4px 2px;display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;min-width:0;}
  .cal-d.out{opacity:.35;}
  .cal-d .n{font-size:12.5px;font-family:var(--mono);line-height:18px;width:22px;height:22px;display:flex;align-items:center;justify-content:center;border-radius:50%;}
  .cal-d.today .n{background:var(--accent);color:var(--on-accent);font-weight:700;}
  .cal-d.sel{border-color:var(--accent);}
  .cal-d.past .n{color:var(--ink-faint);}
  .cal-dots{display:flex;gap:2px;flex-wrap:wrap;justify-content:center;}
  .cal-dots i{width:6px;height:6px;border-radius:50%;display:block;}
  .cal-amt{font-size:9.5px;font-family:var(--mono);color:var(--warn);white-space:nowrap;overflow:hidden;max-width:100%;}
  .cal-amt.in{color:var(--good);}
  .cal-week .cal-d{min-height:88px;}
  .cal-week .cal-amt{font-size:10.5px;}
  .cal-leg{display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:var(--ink-faint);margin:10px 0 0 0;}
  .cal-leg i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:middle;}
  .cal-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line);font-size:13.5px;cursor:pointer;}
  .cal-row .who{font-size:10.5px;padding:1px 6px;border-radius:999px;border:1px solid var(--line);color:var(--ink-dim);margin-left:4px;}
  .ai-msg{padding:10px 12px;border-radius:14px;margin:8px 0;font-size:14px;line-height:1.5;max-width:92%;}
  .ai-msg.u{background:var(--accent);color:var(--on-accent);margin-left:auto;border-bottom-right-radius:4px;}
  .ai-msg.a{background:var(--surface-raised);border:1px solid var(--line);border-bottom-left-radius:4px;}
  .ai-msg .src{display:block;font-size:10.5px;color:var(--ink-faint);margin-top:6px;}
  .ai-msg table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:6px;}
  .ai-msg td{padding:4px 2px;border-top:1px solid var(--line);}
  .ai-msg td:last-child{text-align:right;font-family:var(--mono);}
  .ai-sug{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;margin:8px 0;}
  .ai-in{display:flex;gap:6px;margin-top:8px;}
  .ai-in input{flex:1;}
  .ai-iss{display:flex;gap:10px;padding:10px 0;border-top:1px solid var(--line);font-size:13.5px;line-height:1.45;}
  .ai-iss:first-of-type{border-top:none;}
  .ai-iss i{font-style:normal;flex-shrink:0;}
  .ai-iss .fix{display:block;margin-top:4px;background:none;border:none;color:var(--accent);padding:0;font-size:13px;cursor:pointer;text-decoration:underline;text-underline-offset:3px;}
  .ai-shot{border:1px solid var(--line);border-radius:12px;padding:10px;margin-top:10px;}
  .ai-shot.skip{opacity:.45;}
  .ai-shot select{margin-top:6px;}
  .ai-fab{position:fixed;right:14px;bottom:86px;z-index:30;width:52px;height:52px;border-radius:50%;border:none;background:var(--accent);color:var(--on-accent);font-size:22px;box-shadow:0 4px 14px rgba(0,0,0,.4);cursor:pointer;}
  `;
  document.head.appendChild(css);
})();

// ---------------------------------------------------------------- CALENDARIO
const calState = { home:{ mode:'week', off:0, sel:null }, weeks:{ mode:'month', off:0, sel:null } };
function calToday(){ const t = new Date(); t.setHours(0,0,0,0); return t; }
/** Todo lo que se paga (o entra) entre s y e, con su estado. */
function calItems(s, e){
  const out = [];
  const eEnd = new Date(e); eEnd.setHours(23,59,59,999);
  const t0 = calToday();
  occurrencesInRange(s, eEnd).forEach(o => {
    if(o.kind === 'debt'){ const dt = (data.debts || []).find(x => x.id === o.refId); if(!dt || (+dt.balance || 0) <= 0.004) return; }
    const d = new Date(o.date); d.setHours(0,0,0,0);
    const paid = o.remaining <= 0.004;
    const src = o.kind === 'debt' ? (data.debts || []).find(x => x.id === o.refId) : (data.expenses || []).find(x => x.id === o.refId);
    out.push({ date:d, name:o.name, amount:o.amount, left: paid ? 0 : o.remaining, st: paid ? 'paid' : d < t0 ? 'late' : 'due', who:ownerOf(src), kind:o.kind, ref:o.refId, key:o.key });
  });
  if(aiCoupleOn()){
    const cd = coupleData();
    const st = d => d < t0 ? 'past' : 'due';
    (cd.herExpenses || []).forEach(x => itemDates(x, s, e).forEach(d => out.push({ date:d, name:x.name, amount:+x.amount || 0, left:+x.amount || 0, st:st(d), who:'ella', kind:'hexp', ref:x.id })));
    (cd.debts || []).filter(x => (+x.balance || 0) > 0.004 && (+x.min || 0) > 0).forEach(x =>
      itemDates({ freq:'month', day:x.day || 1 }, s, e).forEach(d => out.push({ date:d, name:x.name, amount:Math.min(+x.min, +x.balance), left:Math.min(+x.min, +x.balance), st:st(d), who: x.owner === 'ambos' ? 'ambos' : 'ella', kind:'hdebt', ref:x.id })));
    (cd.shared || []).filter(x => x.inMine === false).forEach(x =>
      itemDates({ freq:'month', day:x.day || 1 }, s, e).forEach(d => out.push({ date:d, name:x.name, amount:+x.amount || 0, left:+x.amount || 0, st:st(d), who:'ambos', kind:'shared', ref:x.id })));
    [['me','yo'],['her','ella']].forEach(([k, who]) => {
      const p = cd.pay && cd.pay[k]; if(!p || !((+p.amount || 0) > 0)) return;
      itemDates(p, s, e).forEach(d => out.push({ date:d, name:'Pago de ' + (who === 'yo' ? myName() : partnerName()), amount:+p.amount, left:0, st:'in', who, kind:'in' }));
    });
  }
  return out.sort((a, b) => a.date - b.date || (a.st === 'in') - (b.st === 'in'));
}
const CAL_COL = { late:'var(--loss, #E25C5C)', due:'var(--warn)', paid:'var(--good)', past:'var(--ink-faint)', in:'var(--s1)' };
function calSet(ctx, k, v){ const S = calState[ctx]; S[k] = v; if(k === 'mode'){ S.off = 0; S.sel = null; } if(k === 'off') S.sel = null; render(); }
function payCalendarHtml(ctx){
  const S = calState[ctx], t0 = calToday();
  let s, e, title, inMonth = null;
  if(S.mode === 'week'){
    s = addDays(startOfUserWeek(t0), S.off * 7); e = addDays(s, 6);
    title = S.off === 0 ? 'Esta semana' : S.off === 1 ? 'La próxima semana' : S.off === -1 ? 'La semana pasada' : fmtRange(s, e);
  } else {
    const m = new Date(t0.getFullYear(), t0.getMonth() + S.off, 1);
    inMonth = m.getMonth();
    s = startOfUserWeek(m);
    const last = new Date(m.getFullYear(), m.getMonth() + 1, 0);
    e = addDays(startOfUserWeek(last), 6);
    title = capFirst(m.toLocaleDateString('es-ES', { month:'long', year:'numeric' }));
  }
  const items = calItems(s, e);
  const byDay = {};
  items.forEach(x => { (byDay[dayISO(x.date)] = byDay[dayISO(x.date)] || []).push(x); });
  if(!S.sel || !byDay[S.sel] && !(S.sel >= dayISO(s) && S.sel <= dayISO(e))){
    const tk = dayISO(t0);
    S.sel = (tk >= dayISO(s) && tk <= dayISO(e)) ? tk : (Object.keys(byDay).sort()[0] || dayISO(s));
  }
  const days = [];
  for(let d = new Date(s); d <= e; d = addDays(d, 1)) days.push(new Date(d));
  const wdNames = days.slice(0, 7).map(d => d.toLocaleDateString('es-ES', { weekday:'short' }).replace('.', '').slice(0, 3));
  const short = v => v >= 1000 ? '$' + (v / 1000).toFixed(1) + 'k' : '$' + Math.round(v);
  const cells = days.map(d => {
    const k = dayISO(d), L = byDay[k] || [];
    const due = L.filter(x => x.st === 'due' || x.st === 'late').reduce((a, x) => a + x.left, 0);
    const inc = L.filter(x => x.st === 'in').reduce((a, x) => a + x.amount, 0);
    const cls = ['cal-d', k === dayISO(t0) ? 'today' : '', d < t0 ? 'past' : '', S.sel === k ? 'sel' : '', inMonth != null && d.getMonth() !== inMonth ? 'out' : ''].join(' ');
    const dots = L.slice(0, S.mode === 'week' ? 6 : 4).map(x => `<i style="background:${CAL_COL[x.st]}"></i>`).join('');
    return `<button class="${cls}" onclick="calSet('${ctx}','sel','${k}')"><span class="n">${d.getDate()}</span>
      ${dots ? `<span class="cal-dots">${dots}</span>` : ''}
      ${due > 0.004 ? `<span class="cal-amt">${short(due)}</span>` : ''}${inc > 0.004 ? `<span class="cal-amt in">+${short(inc)}</span>` : ''}</button>`;
  }).join('');
  const sel = byDay[S.sel] || [];
  const selD = isoToDate(S.sel);
  const selTitle = S.sel === dayISO(t0) ? 'Hoy, ' + selD.toLocaleDateString('es-ES', { day:'numeric', month:'long' }) : capFirst(selD.toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'long' }));
  const whoTag = w => aiCoupleOn() ? `<span class="who">${w === 'yo' ? aiEsc(myName()) : w === 'ella' ? aiEsc(partnerName()) : 'Los dos'}</span>` : '';
  const stTxt = x => x.st === 'paid' ? '<span style="color:var(--good)">Pagado</span>' : x.st === 'late' ? `<span style="color:${CAL_COL.late}">Venció · falta ${fmtMoney(x.left)}</span>` : x.st === 'in' ? `<span style="color:var(--good)">+${fmtMoney(x.amount)}</span>` : x.st === 'past' ? fmtMoney(x.amount) : `<span style="color:var(--warn)">${fmtMoney(x.left)}</span>`;
  const tot = items.filter(x => x.st === 'due' || x.st === 'late').reduce((a, x) => a + x.left, 0);
  const list = sel.length ? sel.map(x => `<div class="cal-row" ${(x.kind === 'debt' || x.kind === 'expense') ? `onclick="goToItem('${x.kind}','${x.ref}')"` : ''}>
      <span>${aiEsc(x.name)}${whoTag(x.who)}</span><b class="num">${stTxt(x)}</b></div>`).join('')
    : `<p class="item-meta" style="margin:8px 0 0 0;">Nada que pagar este día.</p>`;
  return `<div class="card" data-k="cal-${ctx}">
    <div class="cal-mode"><button class="${S.mode === 'week' ? 'on' : ''}" onclick="calSet('${ctx}','mode','week')">Semana</button><button class="${S.mode === 'month' ? 'on' : ''}" onclick="calSet('${ctx}','mode','month')">Mes</button></div>
    <div class="cal-head"><button class="cal-nav" onclick="calSet('${ctx}','off',${S.off - 1})">‹</button>
      <div class="cal-title">${title}<br><span class="item-meta">Por pagar: ${fmtMoney(tot)}</span></div>
      <button class="cal-nav" onclick="calSet('${ctx}','off',${S.off + 1})">›</button></div>
    <div class="cal-grid ${S.mode === 'week' ? 'cal-week' : ''}">${wdNames.map(w => `<div class="cal-wd">${w}</div>`).join('')}${cells}</div>
    <div class="cal-leg"><span><i style="background:${CAL_COL.due}"></i>Por pagar</span><span><i style="background:${CAL_COL.late}"></i>Vencido</span><span><i style="background:${CAL_COL.paid}"></i>Pagado</span>${aiCoupleOn() ? `<span><i style="background:${CAL_COL.in}"></i>Les pagan</span>` : ''}</div>
    <p class="sub-head" style="margin:14px 0 2px 0;">${selTitle}</p>${list}
  </div>`;
}

// ---------------------------------------------------------------- REVISIÓN (incongruencias)
function aiIssues(){
  const out = [];
  const add = (lvl, t, d, fix, fixLabel, key, extra) => out.push({ lvl, t, d, fix, fixLabel, key, extra });
  const t0 = calToday();
  (data.debts || []).forEach(dt => {
    const bal = +dt.balance || 0; if(bal <= 0.004) return;
    const hasWeek = dt.payFreq === 'week' && (+dt.weeklyPayment || 0) > 0;
    const hasMonth = dt.payFreq !== 'week' && !!dt.dueDate && (+dt.monthlyPayment || 0) > 0;
    const futureSched = (dt.schedule || []).filter(x => x.date >= dayISO(t0));
    if(!hasWeek && !hasMonth && !futureSched.length){
      const why = dt.payFreq !== 'week' && (+dt.monthlyPayment || 0) > 0 && !dt.dueDate ? 'tiene cuota pero no tiene día de pago' : dt.dueDate && !(+dt.monthlyPayment > 0) ? 'tiene día de pago pero no tiene cuota' : 'no tiene ni cuota ni fecha';
      add('bad', `Deuda flotando: ${dt.name}`, `Debes ${fmtMoney(bal)} pero ${why}, así que no aparece en ninguna semana ni en el calendario.`, `goToItem('debt','${dt.id}')`, 'Ponerle fecha y cuota');
    }
    const min = hasWeek ? dt.weeklyPayment * 52 / 12 : (+dt.monthlyPayment || 0);
    if(min > bal * 1.02 && min > 0) add('warn', `${dt.name}: la cuota es más grande que lo que debes`, `Cuota ${fmtMoney(min)} y saldo ${fmtMoney(bal)}. ¿Se actualizó el saldo o es el último pago?`, `goToItem('debt','${dt.id}')`, 'Revisar');
    const schedSum = futureSched.reduce((a, x) => a + (+x.amount || 0), 0);
    if(futureSched.length && Math.abs(schedSum - bal) > Math.max(2, bal * 0.03)) add('warn', `${dt.name}: los pagos programados no cuadran con el saldo`, `Suman ${fmtMoney(schedSum)} y el saldo dice ${fmtMoney(bal)}.`, `goToItem('debt','${dt.id}')`, 'Revisar');
    if(futureSched.length && (hasMonth || hasWeek)) add('warn', `${dt.name}: tiene cuota y además pagos programados`, `Se puede estar contando dos veces en las semanas.`, `goToItem('debt','${dt.id}')`, 'Revisar');
    if(!(+dt.rate > 0) && !/(affirm|klarna|afterpay|zip|sezzle|paypal)/i.test(dt.name) && !(dt.schedule || []).length) add('info', `${dt.name}: sin interés anotado`, `Para el plan de deudas (avalancha) conviene saber el % de interés. Si es 0% (Affirm/Klarna sin interés), está bien.`, null);
  });
  (data.expenses || []).forEach(ex => {
    if(!(+ex.amount > 0)) add('bad', `Gasto fijo sin monto: ${ex.name}`, 'No se está sumando en ninguna semana.', `goToItem('expense','${ex.id}')`, 'Ponerle monto');
    else if(expenseFreq(ex) === 'month' && !ex.dueDay) add('bad', `Gasto fijo sin día: ${ex.name}`, 'No se sabe cuándo cae.', `goToItem('expense','${ex.id}')`, 'Ponerle día');
  });
  // Vencidos sin pagar en las últimas 3 semanas (uno por cada pago, aunque haya vencido varias veces)
  const late = {};
  occurrencesInRange(addDays(t0, -21), addDays(t0, -1)).forEach(o => {
    if(o.remaining <= 0.004) return;
    if(o.kind === 'debt'){ const dt = data.debts.find(x => x.id === o.refId); if(!dt || (+dt.balance || 0) <= 0.004) return; }
    const k = o.kind + o.refId, L = late[k] = late[k] || { o, n:0, sum:0, dates:[] };
    L.n++; L.sum += o.remaining; L.dates.push(fmtShortDate(dayISO(o.date)));
  });
  const LL = Object.values(late);
  if(LL.length){
    const tot = LL.reduce((s, x) => s + x.sum, 0);
    add('bad', `${LL.length} pago${LL.length > 1 ? 's' : ''} vencido${LL.length > 1 ? 's' : ''} sin registrar (${fmtMoney(tot)})`,
      'Si ya los pagaste, sube el extracto o la captura del banco y se marcan solos; si los pagaste en efectivo, usa "Ya lo pagué".', "setTab('import')", 'Subir extracto', null,
      `<div style="margin-top:6px;">${LL.map(({ o, n, sum, dates }) => `<div class="mini-row" style="padding:5px 0;"><span>${escapeAttr(o.name.replace(/ \(pago programado\)$/, ''))} <span class="item-meta">${dates.join(', ')}</span></span><b>${fmtMoney(sum)}</b></div>`).join('')}</div>`);
  }
  try{ aiIssuesExtra(add); }catch(e){ console.log('aiIssuesExtra', e); }
  // Saldo viejo
  const st = data.settings || {};
  if(st.balanceDay){ const days = Math.round((t0 - isoToDate(st.balanceDay)) / 86400000); if(days > 10) add('info', `Tu saldo no se actualiza hace ${days} días`, 'Sube el extracto o una captura del banco para que las semanas salgan bien.', "setTab('import')", 'Subir extracto'); }
  if(aiCoupleOn()){
    const cd = coupleData(), pn = partnerName();
    (cd.debts || []).filter(x => (+x.balance || 0) > 0.004).forEach(x => {
      if(!(+x.min > 0)) add('bad', `Deuda de ${pn} flotando: ${x.name}`, `Debe ${fmtMoney(x.balance)} pero no tiene pago mínimo, así que no sale en las semanas.`, "cGo('ella')", 'Abrir');
    });
    (cd.herExpenses || []).filter(x => !(+x.amount > 0)).forEach(x => add('bad', `Gasto de ${pn} sin monto: ${x.name}`, '', "cGo('ella')", 'Abrir'));
    (cd.shared || []).filter(x => !(+x.amount > 0)).forEach(x => add('bad', `Gasto de la casa sin monto: ${x.name}`, '', "cGo('compartidos')", 'Abrir'));
    ['me','her'].forEach(k => { const p = cd.pay && cd.pay[k]; if(!p || !(+p.amount > 0)) add('warn', `Falta cuánto le pagan a ${k === 'me' ? myName() : pn}`, 'Sin eso no se sabe si alcanza cada semana.', 'goCouplePay()', 'Ponerlo'); });
    try{ const ws = coupleWeeks(8); const red = ws.filter(w => w.low < -0.004);
      if(red.length) add('bad', `${red.length} semana${red.length > 1 ? 's' : ''} quedaría${red.length > 1 ? 'n' : ''} en rojo`, `La primera: ${fmtRange(red[0].ws, red[0].we)}, llega a ${fmtMoney(red[0].low)}.`, "cGo('semanas')", 'Ver semanas'); }catch(e){}
  }
  const ord = { bad:0, warn:1, info:2 };
  return out.sort((a, b) => ord[a.lvl] - ord[b.lvl]);
}
function aiIssuesHtml(list, max){
  const ic = { bad:'🔴', warn:'🟡', info:'ℹ️' };
  const show = max ? list.slice(0, max) : list;
  return show.map(x => `<div class="ai-iss"><i>${ic[x.lvl]}</i><span><b>${aiEsc(x.t)}</b>${x.d ? '<br><span class="item-meta" style="font-size:12.5px;">' + aiEsc(x.d) + '</span>' : ''}${x.extra || ''}<span style="display:flex;gap:14px;flex-wrap:wrap;">${x.fix ? `<button class="fix" onclick="${x.fix}">${x.fixLabel || 'Arreglar'}</button>` : ''}${x.key && x.lvl !== 'bad' ? `<button class="fix" style="color:var(--ink-faint);" onclick="aiDismiss('${x.key}')">Está bien así</button>` : x.key ? `<button class="fix" style="color:var(--ink-faint);" onclick="aiDismiss('${x.key}')">No aplica</button>` : ''}</span></span></div>`).join('')
    + (max && list.length > max ? `<button class="btn btn-block" style="margin-top:10px;" onclick="setTab('ai')">Ver las ${list.length}</button>` : '');
}
function aiHomeCard(){
  const L = aiIssues().filter(x => x.lvl !== 'info');
  return `<div class="card" ${L.length ? 'style="border-color:var(--warn);"' : ''}>
    <div class="card-head" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <p class="card-title" style="font-size:15px;">${L.length ? '🔎 Revisa esto (' + L.length + ')' : '✓ Todo cuadra'}</p>
      <button class="btn" style="padding:7px 12px;font-size:13px;" onclick="setTab('ai')">✨ Preguntar</button></div>
    ${L.length ? aiIssuesHtml(L, 3) : '<p class="item-meta">No encontré pagos sin fecha ni cosas raras. Pregúntale al asistente lo que quieras.</p>'}
  </div>`;
}

// ---------------------------------------------------------------- ASISTENTE SIN INTERNET
function aiFindItem(q){
  const n = ' ' + aiNrm(q) + ' ';
  const cands = [];
  (data.debts || []).forEach(x => cands.push({ kind:'debt', who:'yo', x }));
  (data.expenses || []).forEach(x => cands.push({ kind:'expense', who:'yo', x }));
  if(aiCoupleOn()){ const cd = coupleData();
    (cd.debts || []).forEach(x => cands.push({ kind:'hdebt', who:x.owner === 'ambos' ? 'ambos' : 'ella', x }));
    (cd.herExpenses || []).forEach(x => cands.push({ kind:'hexp', who:'ella', x }));
    (cd.shared || []).forEach(x => cands.push({ kind:'shared', who:'ambos', x })); }
  let best = null, bs = 0;
  cands.forEach(c => {
    const words = aiNrm(c.x.name).split(' ').filter(w => w.length >= 3 && !['plan','pago','de','del','la','el','los'].includes(w));
    let sc = 0; words.forEach(w => { if(n.includes(' ' + w) || n.includes(w + ' ')) sc += w.length; });
    if(n.includes(' ' + aiNrm(c.x.name) + ' ')) sc += 50;
    if(sc > bs){ bs = sc; best = c; }
  });
  return bs >= 3 ? best : null;
}
function aiRange(q){
  const n = aiNrm(q), t0 = calToday();
  if(/pasado manana/.test(n)) return { s:addDays(t0, 2), e:addDays(t0, 2), l:'pasado mañana' };
  if(/\bmanana\b/.test(n)) return { s:addDays(t0, 1), e:addDays(t0, 1), l:'mañana' };
  if(/\bhoy\b/.test(n)) return { s:t0, e:t0, l:'hoy' };
  if(/(proxima semana|semana que viene|siguiente semana)/.test(n)){ const s = addDays(startOfUserWeek(t0), 7); return { s, e:addDays(s, 6), l:'la próxima semana' }; }
  if(/(esta semana|la semana|semana)/.test(n)){ const s = startOfUserWeek(t0); return { s, e:addDays(s, 6), l:'esta semana' }; }
  if(/(proximo mes|mes que viene|siguiente mes)/.test(n)){ const s = new Date(t0.getFullYear(), t0.getMonth() + 1, 1); return { s, e:new Date(s.getFullYear(), s.getMonth() + 1, 0), l:'el próximo mes' }; }
  if(/(este mes|del mes|el mes|mes)/.test(n)) return { s:new Date(t0.getFullYear(), t0.getMonth(), 1), e:new Date(t0.getFullYear(), t0.getMonth() + 1, 0), l:'este mes' };
  const wds = ['domingo','lunes','martes','miercoles','jueves','viernes','sabado'];
  for(let i = 0; i < 7; i++) if(new RegExp('\\b' + wds[i] + '\\b').test(n)){ const d = addDays(t0, (i - t0.getDay() + 7) % 7); return { s:d, e:d, l:'el ' + WEEKDAYS[i] + ' ' + d.getDate() }; }
  const m = n.match(/\b(?:el|dia)\s+(\d{1,2})\b/);
  if(m){ let d = new Date(t0.getFullYear(), t0.getMonth(), +m[1]); if(d < t0) d = new Date(t0.getFullYear(), t0.getMonth() + 1, +m[1]); return { s:d, e:d, l:'el ' + d.getDate() + ' de ' + d.toLocaleDateString('es-ES', { month:'long' }) }; }
  return null;
}
function aiTable(rows){ return `<table>${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table>`; }
function aiWhoLbl(w){ return !aiCoupleOn() ? '' : w === 'yo' ? ' · ' + aiEsc(myName()) : w === 'ella' ? ' · ' + aiEsc(partnerName()) : ' · los dos'; }
function aiLocal(q){
  const n = aiNrm(q), t0 = calToday();
  const it = aiFindItem(q), R = aiRange(q);
  // Revisión
  if(/(revis|problema|incongru|raro|error|flot|sin fecha|mal|que falta)/.test(n) && !it){
    const L = aiIssues();
    return L.length ? `Encontré ${L.length} cosa${L.length > 1 ? 's' : ''} para revisar:` + aiIssuesHtml(L, 6) : 'Todo cuadra: no hay pagos sin fecha, vencidos sin pagar ni repetidos.';
  }
  // Cuándo termino de pagar
  if(/(termin|acab|salgo|libre|quedo sin deuda|liquid)/.test(n)){
    const all = typeof coupleDebts === 'function' ? coupleDebts().filter(d => !d.excluded && (aiCoupleOn() || d.owner === 'yo')) : [];
    const list = it ? all.filter(d => d.srcId === it.x.id) : all;
    if(!list.length) return it ? `${aiEsc(it.x.name)} ya está pagada o no tiene saldo.` : 'No tienes deudas con saldo.';
    const extra = aiCoupleOn() ? Math.max(0, (coupleData().plan || {}).extra || 0) : 0;
    const sim = simulateDebts(list, extra, 'avalanche');
    if(sim.stuck) return 'Con los pagos que tienes anotados no alcanzas a terminar (no cubren el interés, o alguna deuda no tiene pago). Revisa las cuotas.';
    const rows = sim.debts.slice().sort((a, b) => a.paidOff - b.paidOff).map(d => [aiEsc(d.name), monthsToDate(d.paidOff)]);
    return `${it ? 'Terminas ' + aiEsc(it.x.name) : 'Quedas libre de todas'} en <b>${fmtMonths(sim.months)}</b> (${monthsToDate(sim.months)}), pagando ${fmtMoney(sim.budget)} al mes${extra ? ' con el extra de ' + fmtMoney(extra) : ''}.` + (list.length > 1 ? aiTable(rows) : '');
  }
  // Cuánto debo
  if(/(cuanto (le )?debo|deuda total|cuanto debemos|mis deudas|saldo de)/.test(n)){
    if(it && (it.kind === 'debt' || it.kind === 'hdebt')) return `Le ${it.who === 'yo' ? 'debes' : 'deben'} <b>${fmtMoney(+it.x.balance || 0)}</b> a ${aiEsc(it.x.name)}${it.x.rate ? ' (' + it.x.rate + '% de interés)' : ''}.`;
    const mine = (data.debts || []).filter(d => (+d.balance || 0) > 0.004);
    let rows = mine.map(d => [aiEsc(d.name) + aiWhoLbl('yo'), fmtMoney(+d.balance)]);
    let tot = mine.reduce((a, d) => a + (+d.balance || 0), 0);
    if(aiCoupleOn()){ const h = (coupleData().debts || []).filter(d => (+d.balance || 0) > 0.004); rows = rows.concat(h.map(d => [aiEsc(d.name) + aiWhoLbl(d.owner === 'ambos' ? 'ambos' : 'ella'), fmtMoney(+d.balance)])); tot += h.reduce((a, d) => a + (+d.balance || 0), 0); }
    return `En total: <b>${fmtMoney(tot)}</b> en ${rows.length} deuda${rows.length === 1 ? '' : 's'}.` + aiTable(rows);
  }
  // Cuándo pago X / qué pago en tal rango
  const aboutPay = /(pag|venc|toca|cobr|sale|cae|debo pagar)/.test(n);
  if(/cuando/.test(n) && it && aboutPay){
    const L = calItems(t0, addDays(t0, 120)).filter(x => x.ref === it.x.id && x.st !== 'in' && x.st !== 'paid').slice(0, 4);
    if(!L.length) return `${aiEsc(it.x.name)} no tiene pagos en los próximos 4 meses. Si debería tenerlos, le falta la fecha o la cuota.`;
    return `${aiEsc(it.x.name)}${aiWhoLbl(it.who)}: el próximo es el <b>${L[0].date.toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'long' })}</b> por <b>${fmtMoney(L[0].left || L[0].amount)}</b>.` + (L.length > 1 ? aiTable(L.slice(1).map(x => [fmtShortDate(dayISO(x.date)), fmtMoney(x.left || x.amount)])) : '');
  }
  if(aboutPay && (R || /(que|cuales|cuanto|proximo|siguiente)/.test(n)) && !/(gast|compr)/.test(n)){
    const r = R || { s:t0, e:addDays(t0, 13), l:'en las próximas 2 semanas' };
    const L = calItems(r.s, r.e).filter(x => x.st === 'due' || x.st === 'late');
    if(!L.length) return `No hay nada por pagar ${r.l}.`;
    const tot = L.reduce((a, x) => a + x.left, 0);
    return `${capFirst(r.l)} tienes que pagar <b>${fmtMoney(tot)}</b>:` + aiTable(L.map(x => [fmtShortDate(dayISO(x.date)) + ' · ' + aiEsc(x.name) + aiWhoLbl(x.who), fmtMoney(x.left)]));
  }
  // Cuánto falta
  if(/(falta|necesito|hace falta|alcanza|me queda)/.test(n)){
    if(it){
      const L = calItems(t0, addDays(t0, 120)).filter(x => x.ref === it.x.id && (x.st === 'due' || x.st === 'late'));
      const bal = data.settings && +data.settings.currentBalance || 0;
      if(!L.length) return `${aiEsc(it.x.name)} no tiene nada pendiente pronto.`;
      const x = L[0];
      return `Para ${aiEsc(it.x.name)} necesitas <b>${fmtMoney(x.left)}</b> el ${fmtShortDate(dayISO(x.date))}. Tienes ${fmtMoney(bal)} de saldo${bal >= x.left ? ', te alcanza.' : ': te faltan ' + fmtMoney(x.left - bal) + '.'}`;
    }
    if(aiCoupleOn()){
      const w = coupleWeeks(2);
      const a = w[0];
      return `Esta semana entra ${fmtMoney(a.tin)} y sale ${fmtMoney(a.tout)}. Empiezan con ${fmtMoney(a.start)} y terminan con <b>${fmtMoney(a.end)}</b>${a.low < 0 ? `; en algún día baja a ${fmtMoney(a.low)}, o sea que <b>falta ${fmtMoney(-a.low)}</b>.` : ', alcanza.'}` + (w[1] ? ` La próxima semana terminan con ${fmtMoney(w[1].end)}.` : '');
    }
    const c = computeAll();
    return c.shortfall > 0 ? `Te falta ganar <b>${fmtMoney(c.shortfall)}</b> ${PL().art}. Sumando tu saldo, ${c.realGap > 0 ? 'aún te faltan ' + fmtMoney(c.realGap) : 'te sobran ' + fmtMoney(-c.realGap)}.` : `Vas cubierto ${PL().art}: te sobran ${fmtMoney(-c.shortfall)}.`;
  }
  // Cuánto gasté
  if(/(gast|compr)/.test(n)){
    const r = R || { s:new Date(t0.getFullYear(), t0.getMonth(), 1), e:t0, l:'este mes' };
    const eEnd = new Date(r.e); eEnd.setHours(23,59,59,999);
    let L = bankList().filter(t => t.dir === 'out' && !['own','ignore','trading'].includes(t.category)).filter(t => { const d = isoToDate(t.date); return d >= r.s && d <= eEnd; });
    const words = n.replace(/(cuanto|gaste|gastado|he|en|de|del|la|el|los|las|mes|este|esta|semana|hoy|compre|comprado|que)/g, ' ').split(' ').filter(w => w.length >= 3);
    let lbl = '';
    if(words.length){
      const catHit = Object.keys(BANK_CATS).find(k => words.some(w => aiNrm(BANK_CATS[k].label).includes(w)));
      const f = L.filter(t => catHit ? t.category === catHit : words.some(w => aiNrm((typeof displayName === 'function' ? displayName(t) : '') + ' ' + t.desc).includes(w)));
      if(f.length || catHit){ L = f; lbl = ' en ' + (catHit ? BANK_CATS[catHit].label.toLowerCase() : words.join(' ')); }
    }
    const tot = L.reduce((a, t) => a + (+t.amount || 0), 0);
    const by = {}; L.forEach(t => { const k = typeof displayName === 'function' ? displayName(t) : t.desc; by[k] = (by[k] || 0) + (+t.amount || 0); });
    const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return `${capFirst(r.l)} gastaste <b>${fmtMoney(tot)}</b>${lbl} (${L.length} movimiento${L.length === 1 ? '' : 's'} del banco).` + (top.length ? aiTable(top.map(([k, v]) => [aiEsc(k), fmtMoney(v)])) : '');
  }
  // Ingresos
  if(/(gane|ganado|entro|entrado|ingres|cobre|me pagaron|me pagan)/.test(n)){
    const r = R || { s:new Date(t0.getFullYear(), t0.getMonth(), 1), e:t0, l:'este mes' };
    const eEnd = new Date(r.e); eEnd.setHours(23,59,59,999);
    const L = allIncomes().filter(x => { const d = isoToDate(x.date); return d >= r.s && d <= eEnd; });
    return `${capFirst(r.l)} te entró <b>${fmtMoney(L.reduce((a, x) => a + (+x.amount || 0), 0))}</b> (${L.length} ingreso${L.length === 1 ? '' : 's'}).`;
  }
  if(/(saldo|cuanto tengo|cuanta plata|cuanto dinero tengo|cuanto hay)/.test(n)){
    const st = data.settings || {};
    return `Tu saldo es <b>${fmtMoney(+st.currentBalance || 0)}</b>${st.balanceDay ? ' (actualizado el ' + fmtShortDate(st.balanceDay) + ')' : ''}.` + (aiCoupleOn() ? ` Entre los dos: ${fmtMoney(coupleCashStart().amount)}.` : '');
  }
  if(it && n.includes(aiNrm(it.x.name)) && n.split(' ').length <= aiNrm(it.x.name).split(' ').length + 3){
    const x = it.x;
    const nx = calItems(t0, addDays(t0, 120)).find(y => y.ref === x.id && (y.st === 'due' || y.st === 'late'));
    return `<b>${aiEsc(x.name)}</b>${aiWhoLbl(it.who)}` + aiTable([
      (it.kind === 'debt' || it.kind === 'hdebt') ? ['Saldo', fmtMoney(+x.balance || 0)] : ['Monto', fmtMoney(+x.amount || 0)],
      ['Próximo pago', nx ? fmtShortDate(dayISO(nx.date)) + ' · ' + fmtMoney(nx.left) : 'sin fecha'],
    ]);
  }
  return null;
}

// ---------------------------------------------------------------- CLAUDE
const aiWait = {}; let aiSeq = 0;
window.aiDone = function(id, code, text){
  const w = aiWait[id]; if(!w) return; delete aiWait[id];
  if(code >= 200 && code < 300){
    try{ const j = JSON.parse(text); w.res((j.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim()); }catch(e){ w.rej(new Error('Respuesta rara de Claude')); }
  } else {
    let m = ''; try{ m = JSON.parse(text).error.message; }catch(e){ m = String(text || '').slice(0, 160); }
    w.rej(new Error(code === 0 ? 'No hay internet.' : code === 401 ? 'La clave de Claude no es válida.' : code === 429 ? 'Claude está ocupado o se acabó el saldo de la clave. Prueba en un rato.' : code === 400 && /credit/i.test(m) ? 'La clave no tiene saldo. Recárgala en console.anthropic.com.' : 'Error ' + code + ': ' + m));
  }
};
function aiCall(messages, system, maxTokens){
  const cfg = aiCfg();
  const body = JSON.stringify({ model: cfg.model || AI_MODEL, max_tokens: maxTokens || 1500, system, messages });
  return new Promise((res, rej) => {
    if(!aiHasKey()) return rej(new Error('Falta la clave de Claude (abajo, en "Claude").'));
    const id = 'a' + (++aiSeq);
    aiWait[id] = { res, rej };
    setTimeout(() => { if(aiWait[id]){ delete aiWait[id]; rej(new Error('Claude se demoró demasiado.')); } }, 120000);
    if(window.Android && Android.aiPost){ Android.aiPost(id, String(cfg.key).trim(), body); return; }
    fetch('https://api.anthropic.com/v1/messages', { method:'POST', headers:{ 'content-type':'application/json', 'x-api-key':String(cfg.key).trim(), 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true' }, body })
      .then(r => r.text().then(t => window.aiDone(id, r.status, t))).catch(() => window.aiDone(id, 0, ''));
  });
}
/** Todo lo que Claude necesita saber de las finanzas, en un JSON compacto. */
function aiContext(){
  const t0 = calToday(), r2 = v => Math.round((+v || 0) * 100) / 100;
  const st = data.settings || {};
  const ctx = {
    hoy: dayISO(t0), dia_semana: WEEKDAYS[t0.getDay()], moneda: 'USD', yo: myName ? myName() : '',
    frecuencia_de_pago: PL().label, saldo_banco: r2(st.currentBalance), saldo_actualizado: st.balanceDay || null,
    deudas: (data.debts || []).map(d => ({ id:d.id, nombre:d.name, de: ownerName(ownerOf(d)), saldo:r2(d.balance), interes_pct:+d.rate || 0, frecuencia:d.payFreq === 'week' ? 'semanal' : 'mensual',
      cuota: d.payFreq === 'week' ? r2(d.weeklyPayment) : r2(d.monthlyPayment), dia: d.payFreq === 'week' ? WEEKDAYS[d.weekday ?? 5] : (d.dueDate ? isoToDate(d.dueDate).getDate() : null),
      pagos_programados:(d.schedule || []).map(s => [s.date, r2(s.amount)]) })),
    gastos_fijos: (data.expenses || []).map(e => ({ nombre:e.name, de: ownerName(ownerOf(e)), monto:r2(e.amount), cuando:expenseWhen(e) })),
    proximos_90_dias: calItems(addDays(t0, -14), addDays(t0, 90)).map(x => [dayISO(x.date), x.name, x.who, x.st === 'in' ? r2(x.amount) : r2(x.left || x.amount), { paid:'pagado', late:'vencido', due:'pendiente', past:'pasó', in:'ingreso' }[x.st]]),
    revision: aiIssues().map(x => x.t + (x.d ? ' — ' + x.d : '')),
    banco_ultimos_60_dias: bankList().filter(t => isoToDate(t.date) >= addDays(t0, -60)).slice(-250).map(t => [t.date, (typeof displayName === 'function' ? displayName(t) : t.desc).slice(0, 40), t.dir === 'in' ? r2(t.amount) : -r2(t.amount), t.category || ''])
  };
  try{ ctx.plan_de_deudas = planSummaryForAI(); }catch(e){}
  try{ const c = computeAll(); ctx.periodo_actual = { necesita: r2(c.need), entro: r2(c.incomeThisWeek), disponible: r2(c.availableThisWeek), falta_ganar: r2(c.shortfall), con_saldo_falta: r2(c.realGap) }; }catch(e){}
  if(aiCoupleOn()){
    const cd = coupleData();
    ctx.pareja = { nombre: partnerName(), deudas_de_ella:(cd.debts || []).map(d => ({ nombre:d.name, saldo:r2(d.balance), minimo:r2(d.min), dia:d.day, interes_pct:+d.rate || 0, de:d.owner })),
      gastos_de_ella:(cd.herExpenses || []).map(x => ({ nombre:x.name, monto:r2(x.amount), cuando:itemWhen(x) })),
      gastos_casa:(cd.shared || []).map(x => ({ nombre:x.name, monto:r2(x.amount), dia:x.day })),
      pagos:{ yo:cd.pay && cd.pay.me, ella:cd.pay && cd.pay.her }, saldo_hoy: coupleCashStart().amount };
    try{ ctx.semanas = coupleWeeks(8).map(w => ({ desde:dayISO(w.ws), hasta:dayISO(w.we), entra:r2(w.tin), sale:r2(w.tout), empieza:r2(w.start), termina:r2(w.end), punto_mas_bajo:r2(w.low) })); }catch(e){}
  }
  return JSON.stringify(ctx);
}
const AI_SYS = `Eres el asistente de finanzas dentro de la app "Control Financiero" de Brandon. Respondes en español latino, claro y corto (de 1 a 6 frases, o una lista corta), como hablando con él. Solo usa los DATOS que te paso; si algo no está en los datos, dilo y explica qué le falta anotar en la app. No inventes cifras. Haz las cuentas con cuidado. Montos en dólares con 2 decimales. Si ves una incongruencia relacionada (pago sin fecha, cuota mayor al saldo, semanas en rojo, cosas repetidas), menciónala en una línea. Puedes usar **negritas** y listas con "- ".`;
function aiFmt(t){
  return aiEsc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^- (.*)$/gm, '• $1').replace(/\n/g, '<br>');
}

// ---------------------------------------------------------------- PANTALLA
let aiMsgs = [], aiBusy = false, aiAlways = false, aiShots = null, aiKeyOpen = false;
const AI_SUGS = ['¿Qué tengo que pagar esta semana?', '¿Cuánto me falta esta semana?', '¿Cuánto debo en total?', '¿Cuándo termino de pagar todo?', '¿Hay algo raro?', '¿Cuánto gasté este mes?'];
function aiAsk(q, forceClaude){
  q = String(q || (document.getElementById('ai-q') || {}).value || '').trim();
  if(!q || aiBusy) return;
  aiMsgs.push({ r:'u', h:aiEsc(q), t:q });
  const local = (!forceClaude && !aiAlways) ? aiLocal(q) : null;
  if(local){ aiMsgs.push({ r:'a', h:local, src:'local', q }); render(); aiScroll(); return; }
  if(!aiHasKey()){
    aiMsgs.push({ r:'a', h:'No tengo esa respuesta sin internet. Pon tu clave de Claude abajo y te respondo cualquier pregunta. Mientras, prueba algo como: ' + AI_SUGS.slice(0, 3).map(aiEsc).join(' · '), src:'local' });
    render(); aiScroll(); return;
  }
  aiBusy = true; render(); aiScroll();
  const hist = aiMsgs.filter(m => m.t || m.src === 'claude').slice(-10).map(m => ({ role:m.r === 'u' ? 'user' : 'assistant', content:m.t || m.raw || '' })).filter(m => m.content);
  hist[hist.length - 1] = { role:'user', content:'DATOS (JSON):\n' + aiContext() + '\n\nPREGUNTA: ' + q };
  aiCall(hist, AI_SYS, 1200).then(txt => { aiMsgs.push({ r:'a', h:aiFmt(txt), raw:txt, src:'claude' }); })
    .catch(e => { aiMsgs.push({ r:'a', h:'⚠ ' + aiEsc(e.message), src:'err' }); })
    .finally(() => { aiBusy = false; render(); aiScroll(); });
}
function aiScroll(){ setTimeout(() => { const el = document.getElementById('ai-end'); if(el) el.scrollIntoView({ block:'end', behavior:'smooth' }); }, 60); }
function aiSaveKey(){
  const k = ((document.getElementById('ai-key') || {}).value || '').trim();
  const m = ((document.getElementById('ai-model') || {}).value || '').trim();
  aiSetCfg('key', k); aiSetCfg('model', m || AI_MODEL); aiKeyOpen = false; render();
  showToast(k ? 'Clave guardada en este teléfono.' : 'Clave borrada.');
}
function aiTest(){
  aiCall([{ role:'user', content:'Responde solo: listo' }], 'Responde en una palabra.', 20)
    .then(t => showToast('Claude responde: ' + t)).catch(e => showToast(e.message));
}

// ---- Pantallazos de Affirm, Klarna, tarjetas, etc.
const AI_SHOT_SYS = `Lees capturas de pantalla de apps de pagos a plazos y deudas (Affirm, Klarna, Afterpay, Zip, Sezzle, tarjetas de crédito, préstamos) y devuelves SOLO un JSON válido, sin texto extra.
Formato: {"plataforma":"Affirm|Klarna|…","planes":[{"nombre":"Comercio o deuda","total_plan":number|null,"saldo_pendiente":number,"pagos":[{"fecha":"AAAA-MM-DD","monto":number}],"pagos_restantes":number|null,"frecuencia":"semanal|cada 2 semanas|mensual|otra","interes_pct":number|null,"coincide_con_id":"id de una deuda existente o null","nota":"string corta o vacía"}],"avisos":["string"]}
Reglas:
- Hoy es {HOY}. Fechas sin año: usa la próxima fecha futura (o la más cercana si dice "Paid/Pagado").
- "pagos" = SOLO los pagos que FALTAN (no los ya pagados ni el "Processed"), en orden. Si la captura muestra cuántos pagos faltan y la frecuencia pero no todos, complétalos con la misma frecuencia y monto y pon en nota "fechas completadas".
- Si un mismo comercio aparece con planes distintos (distinto total, ej. "3 de 4 ($74)" y "4 de 4 ($71)"), son planes DIFERENTES: sepáralos y pon el total en el nombre, ej. "Amazon (plan $74)".
- En listas tipo "Próximos" de Klarna, cada fila es una cuota: agrupa las cuotas por plan (comercio + total). "3 de 4" significa que esa es la cuota 3 de 4; el saldo del plan = suma de sus cuotas que faltan.
- saldo_pendiente = "Remaining"/"restante" si aparece; si no, suma de pagos.
- Varias capturas pueden ser del mismo plan (detalle + lista): no lo dupliques.
- coincide_con_id: compara con la lista de DEUDAS EXISTENTES (mismo comercio y plataforma, monto parecido). Si no estás seguro, null.
- Si algo no se lee bien, ponlo en avisos.`;
function aiShotPick(){ const i = document.getElementById('ai-shot-in'); if(i){ i.value = ''; i.click(); } }
async function aiShotFiles(input){
  const files = Array.from(input.files || []); input.value = '';
  if(!files.length) return;
  if(!aiHasKey()){ showToast('Para leer pantallazos pon primero tu clave de Claude.'); return; }
  aiShots = { busy:true, items:[], avisos:[] }; render();
  try{
    const imgs = [];
    for(const f of files.slice(0, 10)) imgs.push(await imageToJpegB64(f));
    const existing = (data.debts || []).map(d => ({ id:d.id, nombre:d.name, saldo:+d.balance || 0, de:'yo' }))
      .concat(aiCoupleOn() ? (coupleData().debts || []).map(d => ({ id:'p:' + d.id, nombre:d.name, saldo:+d.balance || 0, de:d.owner || 'ella' })) : []);
    const content = imgs.map(b => ({ type:'image', source:{ type:'base64', media_type:'image/jpeg', data:b } }));
    content.push({ type:'text', text:'DEUDAS EXISTENTES: ' + JSON.stringify(existing) + '\nLee las capturas y devuelve el JSON.' });
    const txt = await aiCall([{ role:'user', content }], AI_SHOT_SYS.replace('{HOY}', todayISO()), 4000);
    const j = JSON.parse(txt.replace(/^[^{]*/, '').replace(/[^}]*$/, ''));
    aiShotsLoad(j, existing);
  }catch(e){ aiShots = { busy:false, err:e.message || String(e), items:[] }; }
  render();
}
function aiExistingDebts(){ return (data.debts || []).map(d => ({ id:d.id, nombre:d.name, saldo:+d.balance || 0, de:ownerOf(d) })); }
/** Convierte el JSON (de Claude o pegado) en propuestas para revisar. */
function aiShotsLoad(j, existing){
  existing = existing || aiExistingDebts();
  const plat0 = j.plataforma || '';
  const plats = new Set();
  aiShots = { busy:false, plat:'', avisos:j.avisos || [], items:(j.planes || []).map((p, i) => {
    const plat = p.plataforma || plat0; if(plat) plats.add(plat);
    const pays = (p.pagos || []).filter(x => x && x.fecha && +x.monto > 0).map(x => ({ date:String(x.fecha).slice(0, 10), amount:Math.round(+x.monto * 100) / 100 }));
    let match = p.coincide_con_id && existing.some(e => e.id === p.coincide_con_id) ? p.coincide_con_id : '';
    const tryName = n => { if(match || !n) return; const nm = aiNrm(n); const f = existing.find(e => aiNrm(e.nombre) === nm || aiNrm(e.nombre) === aiNrm(plat + ' ' + n) || aiNrm(e.nombre) === aiNrm(plat + ' · ' + n)); if(f) match = f.id; };
    tryName(p.nombre); (p.coincide_con_nombre ? [].concat(p.coincide_con_nombre) : []).forEach(tryName);
    const ex = existing.find(e => e.id === match);
    const owner = p.de || (ex ? ex.de : 'yo');
    return { i, name: (plat && !aiNrm(p.nombre).includes(aiNrm(plat)) ? plat + ' · ' : '') + p.nombre, bal: Math.round((+p.saldo_pendiente || pays.reduce((a, x) => a + x.amount, 0)) * 100) / 100,
      pays, left:p.pagos_restantes, freq:p.frecuencia || '', rate:+p.interes_pct || 0, note:p.nota || '', match, owner: ['yo','ella','ambos'].includes(owner) ? owner : 'yo', act: match ? 'update' : 'new' };
  }) };
  aiShots.plat = [...plats].join(' y ');
}
function aiPasteLoad(){
  const t = ((document.getElementById('ai-paste') || {}).value || '').trim();
  if(!t) return showToast('Pega el texto que te dio Claude.');
  try{ aiShotsLoad(JSON.parse(t.replace(/^[^{]*/, '').replace(/[^}]*$/, ''))); render(); showToast('Revisa y toca "Guardar en la app".'); }
  catch(e){ showToast('No pude leer ese texto. Cópialo completo, desde { hasta }.'); }
}
function aiShotSet(i, k, v){ const it = aiShots && aiShots.items.find(x => x.i === i); if(it){ it[k] = v; if(k === 'match') it.act = v ? 'update' : 'new'; render(); } }
function aiShotApply(){
  if(!aiShots) return;
  let up = 0, nw = 0;
  const t = todayISO();
  aiShots.items.forEach(it => {
    if(it.act === 'skip') return;
    const future = it.pays.filter(p => p.date >= t);
    {
      let d = it.act === 'update' ? data.debts.find(x => x.id === it.match) : null;
      if(!d){ d = { id:'d' + Date.now() + it.i, name:it.name, balance:0, rate:it.rate || 0, dueDate:'', payFreq:'month', weeklyPayment:0, weekday:5, flexible:false, monthlyPayment:0, createdAt:t }; data.debts.push(d); nw++; } else up++;
      d.balance = it.bal; d.owner = it.owner;
      if(it.rate) d.rate = it.rate;
      if(future.length){
        // Las fechas exactas del plan reemplazan la cuota fija (así no se cuenta doble).
        d.schedule = (d.schedule || []).filter(s => s.date < t).concat(future.map((p, k) => ({ id:'sc' + Date.now() + it.i + '_' + k, date:p.date, amount:p.amount })));
        d.monthlyPayment = 0; d.weeklyPayment = 0; d.payFreq = 'month'; d.dueDate = '';
      }
      d.source = 'captura ' + (aiShots.plat || '') + ' ' + t;
    }
  });
  if(aiShots.srcKey){ data.settings = data.settings || {}; (data.settings.aiDismiss = data.settings.aiDismiss || {})[aiShots.srcKey] = true; }
  saveData(); aiShots = null; render();
  showToast(`Listo: ${up} actualizada${up === 1 ? '' : 's'}, ${nw} nueva${nw === 1 ? '' : 's'}.`);
}
function aiShotsHtml(){
  if(!aiShots) return '';
  if(aiShots.busy) return `<p class="item-meta" style="margin-top:10px;">Claude está leyendo las capturas… (puede tardar unos segundos)</p>`;
  if(aiShots.err) return `<p class="item-meta" style="margin-top:10px;color:var(--warn);">⚠ ${aiEsc(aiShots.err)}</p>`;
  if(!aiShots.items.length) return `<p class="item-meta" style="margin-top:10px;">No encontré planes ni deudas en esas capturas.</p>`;
  const opts = (sel) => `<option value="">— Nueva deuda —</option>` + (data.debts || []).filter(d => (+d.balance || 0) > 0.004).map(d => `<option value="${d.id}" ${sel === d.id ? 'selected' : ''}>${aiEsc(d.name)} (${fmtMoney(+d.balance)})</option>`).join('')
    + (aiCoupleOn() ? (coupleData().debts || []).map(d => `<option value="p:${d.id}" ${sel === 'p:' + d.id ? 'selected' : ''}>${aiEsc(partnerName())}: ${aiEsc(d.name)} (${fmtMoney(+d.balance || 0)})</option>`).join('') : '');
  return `<p class="sub-head">Lo que encontré${aiShots.plat ? ' en ' + aiEsc(aiShots.plat) : ''}</p>
    ${aiShots.items.map(it => {
      const ex = it.match ? (it.match.startsWith('p:') ? (coupleData().debts || []).find(d => 'p:' + d.id === it.match) : data.debts.find(d => d.id === it.match)) : null;
      const diff = ex ? Math.round((it.bal - (+ex.balance || 0)) * 100) / 100 : 0;
      return `<div class="ai-shot ${it.act === 'skip' ? 'skip' : ''}">
        <div style="display:flex;justify-content:space-between;gap:8px;"><b>${aiEsc(it.name)}</b><b class="num">${fmtMoney(it.bal)}</b></div>
        <p class="item-meta">${it.pays.length ? it.pays.length + ' pago' + (it.pays.length > 1 ? 's' : '') + ': ' + it.pays.slice(0, 4).map(p => fmtShortDate(p.date) + ' ' + fmtMoney(p.amount)).join(' · ') + (it.pays.length > 4 ? '…' : '') : 'Sin fechas'}${it.note ? ' · ' + aiEsc(it.note) : ''}</p>
        ${ex ? `<p class="item-meta" style="color:${Math.abs(diff) > 0.5 ? 'var(--warn)' : 'var(--good)'};">${Math.abs(diff) > 0.5 ? 'En la app dice ' + fmtMoney(+ex.balance || 0) + ' → cambia ' + (diff > 0 ? '+' : '') + fmtMoney(diff) : 'Coincide con lo que tienes'}</p>` : '<p class="item-meta" style="color:var(--accent);">Deuda nueva: no está en la app</p>'}
        <select onchange="aiShotSet(${it.i},'match',this.value)">${opts(it.match)}</select>
        ${aiCoupleOn() ? `<select onchange="aiShotSet(${it.i},'owner',this.value)">${[['yo', myName()], ['ella', partnerName()], ['ambos', 'Los dos']].map(([k, l]) => `<option value="${k}" ${it.owner === k ? 'selected' : ''}>Es de: ${aiEsc(l)}</option>`).join('')}</select>` : ''}
        <button class="fix" style="background:none;border:none;color:var(--ink-dim);text-decoration:underline;margin-top:6px;padding:0;cursor:pointer;" onclick="aiShotSet(${it.i},'act','${it.act === 'skip' ? (it.match ? 'update' : 'new') : 'skip'}')">${it.act === 'skip' ? 'Incluir' : 'No guardar esta'}</button>
      </div>`; }).join('')}
    ${(aiShots.avisos || []).map(a => `<p class="item-meta">⚠ ${aiEsc(a)}</p>`).join('')}
    <button class="btn btn-solid btn-block" style="margin-top:12px;" onclick="aiShotApply()">Guardar en la app</button>
    <button class="btn btn-block" style="margin-top:6px;" onclick="aiShots=null;render()">Cancelar</button>`;
}

function renderAiTab(){
  const L = aiIssues();
  const cfg = aiCfg();
  const chat = aiMsgs.map(m => `<div class="ai-msg ${m.r}">${m.h}${m.r === 'a' ? `<span class="src">${m.src === 'claude' ? '✨ Claude' : m.src === 'err' ? '' : 'Sin internet'}${m.src === 'local' && m.q && aiHasKey() ? ` · <a href="#" onclick="event.preventDefault();aiMsgs.pop();aiMsgs.pop();aiAsk(${aiEsc(JSON.stringify(m.q))},true)">preguntarle a Claude</a>` : ''}</span>` : ''}</div>`).join('');
  return `<div class="card">
      <p class="card-title">✨ Pregúntale a tu app</p>
      <p class="item-meta" style="margin:4px 0 0 0;">Cuándo pagas algo, cuánto te falta, cuánto debes, cuánto gastaste… ${aiHasKey() ? 'Lo que no sepa sin internet se lo pregunta a Claude.' : 'Con tu clave de Claude responde cualquier pregunta.'}</p>
      ${chat ? `<div style="margin-top:8px;">${chat}</div>` : ''}
      ${aiBusy ? '<div class="ai-msg a">Pensando…</div>' : ''}
      <div class="ai-sug">${AI_SUGS.map(s => `<button class="chip" onclick="aiAsk(${aiEsc(JSON.stringify(s))})">${aiEsc(s)}</button>`).join('')}</div>
      <div class="ai-in"><input id="ai-q" type="text" placeholder="Escribe tu pregunta…" onkeydown="if(event.key==='Enter')aiAsk()"><button class="btn btn-solid" onclick="aiAsk()">Enviar</button></div>
      ${aiHasKey() ? `<label style="display:flex;gap:8px;align-items:center;margin-top:10px;"><input type="checkbox" style="width:auto" ${aiAlways ? 'checked' : ''} onchange="aiAlways=this.checked;render()"> Responder siempre con Claude</label>` : ''}
      ${aiMsgs.length ? `<button class="link" style="background:none;border:none;color:var(--ink-faint);text-decoration:underline;margin-top:8px;padding:0;" onclick="aiMsgs=[];render()">Borrar conversación</button>` : ''}
      <div id="ai-end"></div>
    </div>
    <div class="card">
      <p class="card-title">🔎 Revisión</p>
      ${L.length ? aiIssuesHtml(L) : '<p class="item-meta">Todo cuadra: nada flotando, nada vencido sin pagar, nada repetido.</p>'}
    </div>
    <div class="card">
      <p class="card-title">📷 Leer pantallazos de deudas</p>
      <p class="item-meta" style="margin:4px 0 10px 0;">Affirm, Klarna, Afterpay, tarjetas, préstamos… Sube una o varias capturas (lista de próximos pagos o el detalle de cada plan). Claude saca el saldo y las fechas, te dice si hay deudas nuevas o si cambió algo, y tú confirmas antes de guardar.</p>
      <input type="file" id="ai-shot-in" accept="image/*" multiple style="display:none" onchange="aiShotFiles(this)">
      <button class="btn btn-solid btn-block" onclick="aiShotPick()" ${aiHasKey() ? '' : 'disabled style="opacity:.5"'}>Elegir capturas</button>
      ${aiHasKey() ? '' : '<p class="item-meta" style="margin-top:8px;">Necesita la clave de Claude (abajo).</p>'}
      ${aiShotsHtml()}
      <details style="margin-top:12px;"><summary class="item-meta" style="cursor:pointer;">Pegar datos que te dio Claude en el chat</summary>
        <textarea id="ai-paste" style="width:100%;min-height:90px;margin-top:8px;background:var(--surface-raised);border:1px solid var(--line);color:var(--ink);border-radius:10px;padding:10px;font-size:12px;" placeholder='{"planes":[...]}'></textarea>
        <button class="btn btn-block" style="margin-top:6px;" onclick="aiPasteLoad()">Revisar</button></details>
    </div>
    <div class="card">
      <p class="card-title">Claude ${aiHasKey() ? '<span style="color:var(--good);font-size:13px;">· conectado</span>' : ''}</p>
      ${aiHasKey() && !aiKeyOpen ? `<p class="item-meta" style="margin:4px 0 10px 0;">Clave guardada en este teléfono (…${aiEsc(String(cfg.key).trim().slice(-4))}). Modelo: ${aiEsc(cfg.model || AI_MODEL)}.</p>
        <div class="field-row"><button class="btn" onclick="aiTest()">Probar</button><button class="btn" onclick="aiKeyOpen=true;render()">Cambiar</button></div>` : `
      <p class="item-meta" style="margin:4px 0 10px 0;">1) Entra a <b>console.anthropic.com</b>, crea una cuenta y recarga saldo (con $5 te alcanza para mucho: cada pregunta cuesta centavos). 2) En "API Keys" crea una clave y pégala aquí. Tus datos de la app se mandan a Claude solo cuando preguntas o lees capturas. La clave queda solo en este teléfono (no entra en el respaldo).</p>
      <div class="field"><label>Clave (sk-ant-…)</label><input id="ai-key" type="password" value="${aiEsc(cfg.key || '')}" placeholder="sk-ant-..."></div>
      <div class="field" style="margin-top:8px;"><label>Modelo</label><input id="ai-model" type="text" value="${aiEsc(cfg.model || AI_MODEL)}"></div>
      <button class="btn btn-solid btn-block" style="margin-top:10px;" onclick="aiSaveKey()">Guardar</button>`}
    </div>`;
}
