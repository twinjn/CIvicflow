// Datenhaltung
const DB = {
  load: () => JSON.parse(localStorage.getItem('cf_db') || '{"cases":[],"flows":[]}'),
  save: (data) => localStorage.setItem('cf_db', JSON.stringify(data))
};
let state = DB.load();

// Hilfen
const $ = (q) => document.querySelector(q);
const $$ = (q) => Array.from(document.querySelectorAll(q));
function uid(){ return Math.random().toString(36).slice(2,9); }
function now(){ return new Date().toISOString(); }

// Tabs
$$('nav button').forEach(b=>b.onclick=()=>{
  $$('.tab').forEach(t=>t.classList.remove('active'));
  document.getElementById(b.dataset.tab).classList.add('active');
});

// Fälle rendern
function renderTable(){
  const rows = state.cases
    .filter(c=>['offen','in_bearbeitung'].includes(c.status))
    .map(c=>`<tr>
      <td>${c.title}</td><td>${c.customer}</td>
      <td>${c.prio}</td><td>${c.status}</td>
      <td>${c.due ? new Date(c.due).toLocaleString() : '-'}</td>
      <td>
        <button data-act="start" data-id="${c.id}">start</button>
        <button data-act="solve" data-id="${c.id}">lösen</button>
        <button data-act="escalate" data-id="${c.id}">eskalieren</button>
      </td>
    </tr>`).join('');
  $('#caseTable').innerHTML = `
    <tr><th>Titel</th><th>Kunde</th><th>Prio</th><th>Status</th><th>Fälligkeit</th><th>Aktion</th></tr>${rows}`;
  $$('#caseTable [data-act]').forEach(b=>b.onclick=onAction);
}

function onAction(e){
  const id = e.target.dataset.id;
  const act = e.target.dataset.act;
  const c = state.cases.find(x=>x.id===id);
  if(!c) return;
  if(act==='start') c.status='in_bearbeitung';
  if(act==='solve'){ c.status='gelöst'; c.solvedAt = now(); c.fcr = !c.touched; }
  if(act==='escalate') c.status='eskaliert';
  c.touched = true;
  runFlows('case_updated', c);
  DB.save(state); renderTable(); renderDashboard();
}

// Neuer Fall
$('#caseForm').onsubmit = (ev)=>{
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const c = {
    id: uid(),
    title: fd.get('title').trim(),
    desc: fd.get('desc')||'',
    prio: fd.get('prio'),
    customer: fd.get('customer').trim(),
    status: 'offen',
    createdAt: now(),
    due: null,
    touched: false,
    fcr: false,
    history: []
  };
  state.cases.unshift(c);
  runFlows('case_created', c);
  DB.save(state);
  ev.target.reset();
  renderTable(); renderDashboard();
};

// Flow Engine
function runFlows(evt, ctx){
  for(const f of state.flows){
    if(f.trigger?.on !== evt) continue;
    let ok = true;
    for(const cond of (f.if||[])){
      const v = ctx[cond.field];
      if(cond.op==='eq' && v!==cond.value) ok=false;
      if(cond.op==='neq' && v===cond.value) ok=false;
    }
    if(!ok) continue;
    for(const a of (f.actions||[])){
      if(a.type==='set_due_in_days'){
        const d = new Date(); d.setDate(d.getDate() + Number(a.value||1));
        ctx.due = d.toISOString();
      }
      if(a.type==='set_status'){ ctx.status = a.value; }
      if(a.type==='notify'){ toast(a.message || 'Hinweis gespeichert'); }
    }
    ctx.history.push({ts:now(), flow:f.name||'unnamed', event:evt});
  }
}

// Designer
function renderFlows(){
  $('#flowList').innerHTML = state.flows.map(f=>`<li>${f.name||'ohne Namen'} – ${f.trigger?.on}</li>`).join('');
}
$('#saveFlow').onclick = ()=>{
  try{
    const obj = JSON.parse($('#flowJson').value);
    state.flows.push(obj); DB.save(state);
    renderFlows(); toast('Regel gespeichert');
  }catch(e){ toast('Fehler in der Regel'); }
};
$('#testFlow').onclick = ()=>{
  try{
    const c = { id:uid(), title:'Test', prio:'high', status:'offen' };
    const obj = JSON.parse($('#flowJson').value);
    state.flows.push(obj); runFlows('case_created', c); state.flows.pop();
    toast(`Test fertig. Status: ${c.status} Fälligkeit: ${c.due||'-'}`);
  }catch(e){ toast('Fehler in der Regel'); }
};

// Dashboard
let chart;
function renderDashboard(){
  const total = state.cases.length;
  const sla = state.cases.filter(c=>c.due && new Date(c.due) < new Date() && c.status!=='gelöst').length;
  const fcr = total ? Math.round(100 * state.cases.filter(c=>c.fcr).length / total) : 0;
  document.getElementById('kpiTotal').textContent = total;
  document.getElementById('kpiSLA').textContent = sla;
  document.getElementById('kpiFCR').textContent = fcr + '%';

  const byDay = {};
  for(const c of state.cases){
    const k = new Date(c.createdAt).toLocaleDateString();
    byDay[k] = (byDay[k]||0) + 1;
  }
  const labels = Object.keys(byDay);
  const data = Object.values(byDay);
  const ctx = document.getElementById('chartCases');
  if(chart) chart.destroy();
  chart = new Chart(ctx, { type:'line', data:{ labels, datasets:[{ label:'Fälle pro Tag', data }] } });
}

// Export Import Reset
document.getElementById('exportBtn').onclick = ()=>{
  const blob = new Blob([JSON.stringify(state,null,2)], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'civicflow-export.json'; a.click();
};
document.getElementById('importFile').onchange = (e)=>{
  const file = e.target.files[0]; if(!file) return;
  const r = new FileReader(); r.onload = ()=>{
    try{ state = JSON.parse(r.result); DB.save(state); renderTable(); renderFlows(); renderDashboard(); toast('Import ok'); }
    catch{ toast('Import Fehler'); }
  }; r.readAsText(file);
};
document.getElementById('resetBtn').onclick = ()=>{ localStorage.removeItem('cf_db'); state = {cases:[], flows:[]}; renderTable(); renderFlows(); renderDashboard(); };

function toast(msg){
  const el = document.createElement('div'); el.textContent = msg;
  el.style.cssText = 'position:fixed;right:12px;bottom:12px;background:#111;color:#fff;padding:8px 12px;border-radius:10px';
  document.body.appendChild(el); setTimeout(()=>el.remove(), 1600);
}

// Seed
if(state.cases.length===0){
  state.cases = [
    {id:uid(), title:'Zugang Bürgerportal', desc:'Passwort zurücksetzen', prio:'med', customer:'Amt A', status:'offen', createdAt:now(), due:null, touched:false, fcr:false, history:[]},
    {id:uid(), title:'Defekter Ausweisautomat', desc:'Störung gemeldet', prio:'high', customer:'Amt B', status:'offen', createdAt:now(), due:null, touched:false, fcr:false, history:[]}
  ];
  DB.save(state);
}
renderTable(); renderFlows(); renderDashboard();

// A11y Umschalter
document.getElementById('a11y').onchange = (e)=>{
  document.documentElement.style.setProperty('--bg', e.target.checked ? '#ffffff' : '#f7f9fc');
  document.documentElement.style.setProperty('--fg', e.target.checked ? '#111111' : '#0f172a');
  document.documentElement.style.setProperty('--line', e.target.checked ? '#222222' : '#e5e7eb');
};
