// Agenda: visão do dia por profissional (padrão), semana em grade de horários e mês com totais por dia.
import { state, api, esc, toast, errToast, modal, formModal, pageHeader, listOpts, ln, fmtDate, fmtPhone, todayISO, confirmDialog } from '../core.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DOW = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const SLOT = 30; // minutos por linha
const ROW = 32; // altura da linha em px
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => new Date(`${s}T12:00:00`);
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const fmtMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

// Cor do bloco pelo status, como na agenda do consultório.
function stClass(a) {
  if (a.bloqueio) return 'ag-bloq';
  return ({ Confirmado: 'ag-conf', Compareceu: 'ag-comp', Faltou: 'ag-falt', Desmarcado: 'ag-desm', Remarcado: 'ag-desm' })[a.status] || 'ag-agen';
}
const LEGENDA = [['ag-agen', 'Agendado'], ['ag-conf', 'Confirmado'], ['ag-comp', 'Compareceu'], ['ag-falt', 'Faltou'], ['ag-desm', 'Desmarcado'], ['ag-bloq', 'Bloqueio']];

function span(a) {
  const s = toMin(a.start);
  let e = toMin(a.end);
  if (!a.end || e <= s) e = s + (state.leadSettings.duracao_agendamento || 30);
  return [s, e];
}

// Distribui lado a lado os agendamentos que se sobrepõem na mesma coluna.
function layout(items) {
  const evs = items.map((a) => ({ a, s: span(a)[0], e: span(a)[1] })).sort((x, y) => x.s - y.s || y.e - x.e);
  let cluster = []; let clusterEnd = -1;
  const flush = () => { const lanes = Math.max(...cluster.map((c) => c.lane)) + 1; cluster.forEach((c) => { c.lanes = lanes; }); cluster = []; };
  for (const ev of evs) {
    if (cluster.length && ev.s >= clusterEnd) flush();
    const used = new Set(cluster.filter((c) => c.e > ev.s).map((c) => c.lane));
    let lane = 0; while (used.has(lane)) lane++;
    ev.lane = lane; cluster.push(ev); clusterEnd = Math.max(clusterEnd, ev.e);
  }
  if (cluster.length) flush();
  return evs;
}

export async function render(view) {
  let mode = lsGet('agendaModo', 'dia');
  let day = todayISO();
  let prof = lsGet('agendaProf', '');
  let appts = [];

  view.innerHTML = `${pageHeader('Agenda', 'Agendamentos da clínica', '<button class="btn" id="bloq">Bloquear horário</button><button class="btn btn-primary" id="novo">+ Agendamento</button>')}
    <div class="ag-bar card"><div class="card-body">
      <div class="ag-nav"><button class="btn" id="prev" aria-label="Anterior">‹</button><button class="btn" id="hoje">Hoje</button><button class="btn" id="next" aria-label="Próximo">›</button>
        <h2 id="title" class="ag-title"></h2></div>
      <div class="ag-tools">
        <select id="prof" aria-label="Profissional"><option value="">Todos os profissionais</option>${listOpts('profissional').map((o) => `<option value="${o.value}">${esc(o.label)}</option>`).join('')}</select>
        <div class="seg" role="group" aria-label="Visão"><button data-mode="dia">Dia</button><button data-mode="semana">Semana</button><button data-mode="mes">Mês</button></div>
      </div>
    </div></div>
    <div class="ag-layout">
      <aside class="ag-side">
        <div class="card"><div class="card-body" id="mini"></div></div>
        <div class="card"><div class="card-body" id="resumo"></div></div>
        <div class="card"><div class="card-body ag-legend">${LEGENDA.map(([c, l]) => `<span><i class="${c}"></i>${l}</span>`).join('')}</div></div>
      </aside>
      <div class="ag-main" id="cal"></div>
    </div>`;
  const $ = (s) => view.querySelector(s);
  $('#prof').value = prof;

  const range = () => {
    if (mode === 'dia') return [day, day];
    if (mode === 'semana') { const s = addDays(day, -parse(day).getDay()); return [s, addDays(s, 6)]; }
    const d = parse(day); const first = iso(new Date(d.getFullYear(), d.getMonth(), 1));
    const start = addDays(first, -parse(first).getDay());
    return [start, addDays(start, 41)];
  };
  const visible = () => appts.filter((a) => !prof || String(a.profissional_id) === prof || a.bloqueio && !a.profissional_id);

  async function load() {
    const [from, to] = range();
    const d = parse(day);
    const monthStart = iso(new Date(d.getFullYear(), d.getMonth(), 1));
    const monthEnd = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    const f = from < monthStart ? from : monthStart; const t = to > monthEnd ? to : monthEnd;
    appts = await api.get('/appointments', { from: f, to: t });
    view.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    if (mode === 'dia') { $('#title').textContent = `${DIAS[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`; drawDay(); }
    else if (mode === 'semana') { $('#title').textContent = `Semana de ${fmtDate(from).slice(0, 5)} a ${fmtDate(to)}`; drawWeek(from); }
    else { $('#title').textContent = `${MESES[d.getMonth()][0].toUpperCase() + MESES[d.getMonth()].slice(1)} de ${d.getFullYear()}`; drawMonth(from); }
    drawMini(); drawResumo();
  }

  // Grade de horários com uma coluna por chave (profissional ou dia).
  function grid(columns, itemsOf, headerOf, dateOf, profOf) {
    const all = columns.flatMap((c) => itemsOf(c));
    let min = 7 * 60; let max = 20 * 60;
    all.forEach((a) => { const [s, e] = span(a); min = Math.min(min, Math.floor(s / 60) * 60); max = Math.max(max, Math.ceil(e / 60) * 60); });
    const rows = (max - min) / SLOT;
    const h = rows * ROW;
    const hours = [];
    for (let m = min; m < max; m += SLOT) hours.push(m);
    const now = new Date(); const nowMin = now.getHours() * 60 + now.getMinutes();
    return `<div class="ag-grid-wrap"><div class="ag-grid" style="--cols:${columns.length}">
      <div class="ag-head ag-corner"></div>${columns.map((c) => `<div class="ag-head">${headerOf(c)}</div>`).join('')}
      <div class="ag-times" style="height:${h}px">${hours.map((m) => `<span style="top:${((m - min) / SLOT) * ROW}px">${m % 60 ? '' : fmtMin(m)}</span>`).join('')}</div>
      ${columns.map((c) => {
        const evs = layout(itemsOf(c));
        const date = dateOf(c);
        const slots = hours.map((m) => `<button class="ag-slot ${m % 60 ? 'half' : ''}" data-slot="${date}|${fmtMin(m)}|${profOf(c) ?? ''}" style="top:${((m - min) / SLOT) * ROW}px" aria-label="Agendar ${fmtMin(m)}"></button>`).join('');
        const blocks = evs.map((ev) => {
          const a = ev.a; const top = ((ev.s - min) / SLOT) * ROW; const height = Math.max(((ev.e - ev.s) / SLOT) * ROW - 2, 22);
          const w = 100 / ev.lanes;
          return `<button class="ag-ev ${stClass(a)} ${height < 40 ? 'short' : ''}" data-ev="${a.id}" style="top:${top}px;height:${height}px;left:calc(${w * ev.lane}% + 2px);width:calc(${w}% - 4px)"
            title="${esc(`${a.start}–${a.end} ${a.bloqueio ? 'Bloqueio' : a.lead_name || ''}`)}">
            <b>${esc(a.bloqueio ? (a.descricao || 'Bloqueio') : a.lead_name || '')}</b><small>${esc(a.start)}–${esc(a.end)}${a.bloqueio ? '' : ` · ${esc(a.status)}`}</small></button>`;
        }).join('');
        const line = date === todayISO() && nowMin >= min && nowMin <= max ? `<div class="ag-now" style="top:${((nowMin - min) / SLOT) * ROW}px"></div>` : '';
        return `<div class="ag-col" style="height:${h}px">${slots}${blocks}${line}</div>`;
      }).join('')}
    </div></div>`;
  }

  function drawDay() {
    const items = visible().filter((a) => a.date === day);
    let profs = listOpts('profissional').map((o) => ({ id: String(o.value), name: o.label }));
    if (prof) profs = profs.filter((p) => p.id === prof);
    const cols = [...profs];
    if (!prof && items.some((a) => !a.profissional_id && !a.bloqueio)) cols.push({ id: '', name: 'Sem profissional' });
    const forCol = (c) => items.filter((a) => (c.id === '' ? !a.profissional_id && !a.bloqueio : String(a.profissional_id) === c.id || (a.bloqueio && !a.profissional_id)));
    $('#cal').innerHTML = cols.length ? grid(cols, forCol, (c) => `<b>${esc(c.name)}</b><small>${forCol(c).filter((a) => !a.bloqueio).length} agendamento(s)</small>`, () => day, (c) => c.id)
      : '<div class="card"><div class="card-body muted">Cadastre os profissionais em Gerenciar › Gerenciar listas › Profissionais.</div></div>';
  }

  function drawWeek(start) {
    const days = [...Array(7)].map((_, i) => addDays(start, i));
    const items = visible();
    $('#cal').innerHTML = grid(days, (d) => items.filter((a) => a.date === d),
      (d) => `<button class="ag-daylink ${d === todayISO() ? 'today' : ''}" data-day="${d}"><b>${DOW[parse(d).getDay()]} ${fmtDate(d).slice(0, 5)}</b><small>${items.filter((a) => a.date === d && !a.bloqueio).length} agend.</small></button>`,
      (d) => d, () => prof || null);
  }

  function drawMonth(start) {
    const d = parse(day);
    const items = visible().filter((a) => !a.bloqueio);
    const cells = [...Array(42)].map((_, i) => {
      const k = addDays(start, i);
      const dayItems = items.filter((a) => a.date === k);
      const count = (s) => dayItems.filter((a) => a.status === s).length;
      const out = parse(k).getMonth() !== d.getMonth();
      return `<button class="ag-mcell ${out ? 'out' : ''} ${k === todayISO() ? 'today' : ''}" data-day="${k}">
        <span class="ag-mday">${parse(k).getDate()}</span>
        ${dayItems.length ? `<strong>${dayItems.length}</strong><small>agendamento(s)</small>
          <span class="ag-dots">${count('Confirmado') ? `<i class="ag-conf"></i>${count('Confirmado')}` : ''}${count('Compareceu') ? `<i class="ag-comp"></i>${count('Compareceu')}` : ''}${count('Faltou') ? `<i class="ag-falt"></i>${count('Faltou')}` : ''}</span>` : ''}
      </button>`;
    });
    $('#cal').innerHTML = `<div class="ag-month">${DOW.map((x) => `<div class="ag-mdow">${x}</div>`).join('')}${cells.join('')}</div>`;
  }

  function drawMini() {
    const d = parse(day);
    const first = new Date(d.getFullYear(), d.getMonth(), 1);
    const start = addDays(iso(first), -first.getDay());
    const busy = new Set(appts.filter((a) => !a.bloqueio).map((a) => a.date));
    $('#mini').innerHTML = `<div class="mini-head"><button class="icon-btn" data-mini="-1" aria-label="Mês anterior">‹</button><b>${MESES[d.getMonth()]} ${d.getFullYear()}</b><button class="icon-btn" data-mini="1" aria-label="Próximo mês">›</button></div>
      <div class="mini-grid">${DOW.map((x) => `<span>${x[0]}</span>`).join('')}${[...Array(42)].map((_, i) => {
        const k = addDays(start, i);
        return `<button data-day="${k}" class="${parse(k).getMonth() !== d.getMonth() ? 'out' : ''} ${k === day ? 'sel' : ''} ${k === todayISO() ? 'today' : ''} ${busy.has(k) ? 'busy' : ''}">${parse(k).getDate()}</button>`;
      }).join('')}</div>`;
  }

  function drawResumo() {
    const items = visible().filter((a) => a.date === day && !a.bloqueio);
    const c = (s) => items.filter((a) => a.status === s).length;
    $('#resumo').innerHTML = `<h4>Resumo de ${fmtDate(day).slice(0, 5)}</h4><dl class="ag-sum">
      <dt>Total</dt><dd>${items.length}</dd><dt>Confirmados</dt><dd>${c('Confirmado')}</dd><dt>Compareceram</dt><dd>${c('Compareceu')}</dd>
      <dt>Faltaram</dt><dd>${c('Faltou')}</dd><dt>A confirmar</dt><dd>${c('Agendado')}</dd></dl>`;
  }

  function detail(a) {
    modal({
      title: a.bloqueio ? 'Bloqueio de agenda' : a.lead_name || 'Agendamento',
      body: `<dl class="dl">${a.bloqueio ? '' : `<dt>Paciente</dt><dd><a href="#/leads/editar/${a.lead_id}">${esc(a.lead_name)}</a></dd><dt>Telefone</dt><dd>${esc(fmtPhone(a.phone, a.ddi)) || '—'}</dd><dt>Origem</dt><dd>${esc(ln(a.origem_id)) || '—'}</dd>`}
        <dt>Data</dt><dd>${fmtDate(a.date)}</dd><dt>Horário</dt><dd>${esc(a.start)} às ${esc(a.end)}</dd>
        <dt>Profissional</dt><dd>${esc(ln(a.profissional_id)) || '—'}</dd>${a.bloqueio ? '' : `<dt>Status</dt><dd><span class="pill ${stClass(a)}">${esc(a.status)}</span></dd>`}
        <dt>Observação</dt><dd>${esc(a.descricao) || '—'}</dd></dl>`,
      buttons: [
        { label: 'Excluir', cls: 'btn-danger-o', onClick: async () => { if (!(await confirmDialog('Excluir este item da agenda?', { danger: true, ok: 'Excluir' }))) return false; await api.del(`/appointments/${a.id}`); load(); } },
        ...(a.bloqueio ? [] : [{ label: 'Alterar status', onClick: () => { statusForm(a); } }]),
        { label: 'Fechar' },
      ],
    });
  }
  function statusForm(a) {
    formModal({ title: 'Status do agendamento', fields: [
      { name: 'status', label: 'Status', type: 'select', noEmpty: true, options: listOpts('status_agendamento').map((o) => ({ value: o.label, label: o.label })) },
      { name: 'confirmado_ia', label: 'Confirmado pela IA', type: 'checkbox' }],
    values: a, onSubmit: async (v) => { await api.put(`/appointments/${a.id}`, v); toast('Agendamento atualizado'); load(); } });
  }
  async function create({ date, start, profissional_id } = {}, bloqueio = false) {
    let leadsOpts = [];
    if (!bloqueio) leadsOpts = (await api.get('/leads')).map((l) => ({ value: l.id, label: `${l.name} — ${fmtPhone(l.phone, l.ddi)}` }));
    formModal({ title: bloqueio ? 'Bloquear horário' : 'Novo agendamento', fields: [
      ...(bloqueio ? [] : [{ name: 'lead_id', label: 'Paciente (lead)', type: 'select', numeric: true, required: true, options: leadsOpts }]),
      { name: 'date', label: 'Data', type: 'date', required: true, col: 4 }, { name: 'start', label: 'Horário inicial', type: 'time', required: true, col: 4 },
      { name: 'end', label: 'Horário final', type: 'time', col: 4, help: 'Em branco: duração padrão' },
      { name: 'profissional_id', label: 'Profissional', type: 'select', numeric: true, options: listOpts('profissional') },
      { name: 'descricao', label: bloqueio ? 'Motivo do bloqueio' : 'Observação', type: 'textarea' }],
    values: { date: date || day, start: start || '', profissional_id: profissional_id || prof || '' },
    onSubmit: async (v) => { await api.post('/appointments', { ...v, bloqueio: bloqueio ? 1 : 0, status: bloqueio ? 'Bloqueio' : 'Agendado' }); toast('Salvo'); load(); } });
  }

  const step = (dir) => {
    if (mode === 'dia') day = addDays(day, dir);
    else if (mode === 'semana') day = addDays(day, 7 * dir);
    else { const d = parse(day); day = iso(new Date(d.getFullYear(), d.getMonth() + dir, 1)); }
    load().catch(errToast);
  };
  view.addEventListener('click', (e) => {
    const ev = e.target.closest('[data-ev]');
    if (ev) { detail(appts.find((a) => a.id === +ev.dataset.ev)); return; }
    const slot = e.target.closest('[data-slot]');
    if (slot) { const [date, start, p] = slot.dataset.slot.split('|'); create({ date, start, profissional_id: p ? +p : '' }).catch(errToast); return; }
    const mini = e.target.closest('[data-mini]');
    if (mini) { const d = parse(day); day = iso(new Date(d.getFullYear(), d.getMonth() + Number(mini.dataset.mini), 1)); load().catch(errToast); return; }
    const dd = e.target.closest('[data-day]');
    if (dd) { day = dd.dataset.day; if (mode !== 'dia' && !dd.closest('#mini')) { mode = 'dia'; lsSet('agendaModo', mode); } load().catch(errToast); return; }
    const md = e.target.closest('[data-mode]');
    if (md) { mode = md.dataset.mode; lsSet('agendaModo', mode); load().catch(errToast); }
  });
  $('#prof').onchange = (e) => { prof = e.target.value; lsSet('agendaProf', prof); load().catch(errToast); };
  $('#prev').onclick = () => step(-1);
  $('#next').onclick = () => step(1);
  $('#hoje').onclick = () => { day = todayISO(); load().catch(errToast); };
  $('#novo').onclick = () => create().catch(errToast);
  $('#bloq').onclick = () => create({}, true).catch(errToast);
  await load();
}
