import { append, cents, currencies, dateLabel, day, kinds, ledger, money, offset, ordered, personKey, summary, validDate, bankAfterMovement, cashMovement, locationLabels, usdLocations, reviseCustody } from './ledger-v15.js';

import { canProtect, createCredential, requestKey, seal, unseal, exportBackup, importBackup, maxBackupBytes } from './protection-v15.js';

const icons = {
  home: '<path d="m3 11 9-8 9 8M5 10v10h5v-6h4v6h5V10"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2"/>',
  shield: '<path d="M12 2 4 6v6c0 5 4 8 8 10 4-2 8-5 8-10V6zM9 12l2 2 4-5"/>',
  history: '<path d="M3 11a9 9 0 1 1 2 7m-2-7V5m0 6h6m3-4v6l4 2"/>',
  chart: '<path d="M4 20v-4m5 4v-7m5 7V9m5 11V5M3 12l5-5 5 2 7-7"/>',
  face: '<path d="M8 2H5a3 3 0 0 0-3 3v3m14-6h3a3 3 0 0 1 3 3v3M2 16v3a3 3 0 0 0 3 3h3m8 0h3a3 3 0 0 0 3-3v-3M8 8v2m8-2v2m-4-2v5q0 2-1.5 2M8 16q4 4 8 0"/>',
  eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>',
  hide: '<path d="m3 3 18 18M10 6a10 10 0 0 1 2 0c6 0 10 6 10 6a17 17 0 0 1-4 4M6 7a17 17 0 0 0-4 5s4 6 10 6a10 10 0 0 0 3 0"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2 6m2-12v6h-6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m10 3-1 3-3 1-3 3 2 3 1 4 4 1 2 3 3-2 4-2v-4l2-3-3-3-3-1-1-3z"/>',
  down: '<path d="M17 7 7 17m0-7v7h7"/>', up: '<path d="m7 17 10-10m-7 0h7v7"/>',
  loan: '<circle cx="8" cy="6" r="3"/><path d="M3 17h5l3-4h4l2-3h3l1 2-5 6-7 2-3-1H3z"/>',
  return: '<path d="m9 4-5 5 5 5M4 9h9a5 5 0 0 1 0 10h-3"/>',
  right: '<path d="m9 6 6 6-6 6"/>', left: '<path d="m15 6-6 6 6 6"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  share: '<path d="M12 15V3m-4 4 4-4 4 4M6 10H4v11h16V10h-2"/>',
};
const icon = (name, extra = '') => '<svg class="icon ' + extra + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] ?? icons.right) + '</svg>';
const mark = '<img class="mark" src="./vault-caja-marca.png?v=23" alt="" width="40" height="40">';
const h = value => String(value ?? '').replace(/[&<>"']/g, item => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[item]);
const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
const tabs = [
  ['home', 'Inicio', 'home'], ['debtors', 'Deudores', 'people'], ['custody', 'Custodia', 'shield'],
  ['history', 'Historial', 'history'], ['trend', 'Evolución', 'chart'],
];
const key = 'vault-ledger-v2';
const legacyKey = 'vault-demo-ledger-v1';
let problem = '';
let records = [];
let banknotes = {};
let usdBank = 0;
let hiddenAt = null;
let lockTimer;
const lockDelay = 30_000;
const denominations = {
  USD: [100, '100-small', 50, 20, 10, 5, 2, 1],
  EUR: [500, 200, 100, 50, 20, 10, 5],
};
let store = null;
let accessKey = null;
let pendingCredential = null;
let securityBusy = false;

function validated(records) {
  if (!Array.isArray(records)) throw new Error('Registro inválido');
  currencies.forEach(currency => ledger(records, currency));
  return records;
}
function readPayload(value) {
  if (Array.isArray(value)) return { records: validated(value), banknotes: {}, usdBank: 0 };
  const records = validated(value.records);
  const usdBank = value.usdBank ?? 0;
  usdLocations(records, usdBank);
  return { records, banknotes: value.banknotes ?? {}, usdBank };
}
function loadPayload(payload) {
  records = payload.records;
  banknotes = payload.banknotes;
  usdBank = payload.usdBank;
}
function readStore() {
  const saved = localStorage.getItem(key);
  if (saved === null) return { mode: 'plain', records: [] };
  const entry = JSON.parse(saved);
  if (entry.mode === 'plain') validated(entry.records);
  else if (entry.mode !== 'protected' || !entry.config || !entry.iv || !entry.data) throw new Error('Registro inválido');
  return entry;
}
try {
  store = readStore();
  if (localStorage.getItem(legacyKey) !== null) {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(store));
    localStorage.removeItem(legacyKey);
  }
  if (store.mode === 'plain') loadPayload(readPayload(store));
} catch { problem = 'No se pudieron abrir los datos de este navegador.'; }

const isLocked = () => store?.mode === 'protected' && !accessKey;
const serialize = action => navigator.locks ? navigator.locks.request(key, action) : action();

const state = {
  tab: 'home', currency: 'USD', visible: true, person: '', recordId: '', query: '',
  historyScope: 'all', historyType: '', historyPeriod: 'all', trendScope: 'capital', range: '30',
};
const filterText = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const button = (action, label, content = '', className = '') =>
  '<button type="button" class="' + className + '" data-action="' + action + '" aria-label="' + h(label) + '">' + (content || h(label)) + '</button>';
const option = (value, label, selected) => '<option value="' + h(value) + '"' + (value === selected ? ' selected' : '') + '>' + h(label) + '</option>';
const amountText = (amount, currency = state.currency, digits = 0) => state.visible
  ? (amount < 0 ? '− ' : '') + money(Math.abs(amount), currency, digits) : currency + ' ••••••';
const amountTone = value => !state.visible || !value ? '' : value > 0 ? 'green' : 'red';
const balance = (tag, value, currency = state.currency, digits = 0) =>
  '<' + tag + ' class="' + amountTone(value) + '">' + h(amountText(value, currency, digits)) + '</' + tag + '>';
const balancePair = (title, value, currency = state.currency) => [title, amountText(value, currency), amountTone(value)];
const deltaText = (value, currency = state.currency) => (state.visible && value > 0 ? '+ ' : '') + amountText(value, currency);
const deltaPair = (title, value, currency = state.currency) => [title, deltaText(value, currency), amountTone(value)];
const current = () => ledger(records, state.currency);
const selected = (action, name, value, active) => '<button type="button" class="chip' + (active ? ' selected' : '') + '" data-action="' + action + '" data-value="' + h(value) + '" aria-pressed="' + Boolean(active) + '">' + h(name) + '</button>';
const currenciesHTML = () => '<div class="segmented" aria-label="Moneda">' + currencies.map(currency =>
  selected('currency', currency, currency, state.currency === currency)).join('') + '</div>';
const header = (back = '') => '<header class="header">' + (back
  ? button('back', 'Volver a ' + back, icon('left') + h(back), 'back')
  : '<div class="brand">' + mark + '<span class="savittal-lockup"><strong class="savittal-wordmark" aria-label="SAVITTAL"><span>SAVI</span><span class="savittal-tt"><span>T</span><span>T</span></span><span>AL</span></strong><small class="savittal-subtitle" aria-label="PRIVATE SAVINGS"><span>P</span><span>R</span><span>I</span><span>V</span><span>A</span><span>T</span><span>E</span><span>&nbsp;</span><span>S</span><span>A</span><span>V</span><span>I</span><span>N</span><span>G</span><span>S</span></small></span></div>') + '<div class="header-tools">' +
  button('refresh', 'Recargar SAVITTAL', icon('refresh'), 'icon-button')
  + button('visibility', state.visible ? 'Ocultar importes' : 'Mostrar importes', icon(state.visible ? 'hide' : 'eye'), 'icon-button')
  + (state.tab === 'home' ? button('settings', 'Ajustes', icon('settings'), 'icon-button') : '') + '</div></header>';
const nav = () => '<nav class="nav" aria-label="Pestañas">' + tabs.map(([id, label, image]) =>
  '<button type="button" data-action="tab" data-value="' + id + '"' + (id === state.tab ? ' aria-current="page"' : '') + '>'
  + icon(image) + '<span>' + label + '</span></button>').join('') + '</nav>';
const caption = text => '<p class="muted">' + h(text) + '</p>';
const recordName = record => record.type === 'deposit' || record.type === 'withdrawal' ? record.note || kinds[record.type].label
  : record.type === 'loan' && state.tab === 'home' ? 'Préstamo a ' + record.person : kinds[record.type].label;
const recordValue = record => ['loan','openingLoan','withdrawal','custodyOut'].includes(record.type) ? -record.amount : record.amount;
const recordPrice = record => {
  const value = recordValue(record);
  const plus = ['deposit','payment','custodyIn'].includes(record.type);
  return (state.visible && plus ? '+ ' : '') + amountText(value, record.currency);
};
function row({ action, value, title, subtitle, amount, symbol, color = '', amountColor = '', arrow = true }) {
  const content = '<span class="row-icon ' + color + '">' + icon(symbol) + '</span><span class="row-body"><strong>'
    + h(title) + '</strong>' + (subtitle ? '<small>' + h(subtitle) + '</small>' : '') + '</span><span class="row-amount ' + amountColor + '">'
    + h(amount) + '</span>' + (arrow ? icon('right', 'chevron') : '');
  return action ? '<button type="button" class="row" data-action="' + action + '" data-value="' + h(value) + '">' + content + '</button>'
    : '<div class="row">' + content + '</div>';
}
function recordRow(record, view = 'history') {
  const kind = kinds[record.type];
  const when = record.date === day() ? 'Hoy' : dateLabel(record.date);
  const subtitle = view === 'home' || view === 'person' ? when
    : [record.person, kind.custody ? 'Custodia' : ''].filter(Boolean).join(' · ');
  return row({ action: 'record', value: record.id, title: recordName(record), subtitle,
    amount: recordPrice(record), symbol: kind.icon, color: kind.color, amountColor: amountTone(recordValue(record)), arrow: view !== 'home' });
}
function home() {
  const totals = current();
  const latest = ordered(records).reverse().filter(record => record.currency === state.currency && !kinds[record.type].custody).slice(0, 3);
  const split = state.currency === 'USD' ? usdLocations(records, usdBank) : null;
  const locations = split
    ? '<div class="cash-locations">' + pairs([balancePair(locationLabels.safe, split.safe), balancePair(locationLabels.bank, split.bank)])
      + button('locations', 'Distribuir USD', 'Distribuir USD', 'text-button') + '</div>'
    : '<p class="muted cash-location">' + h(locationLabels.safe) + '</p>';
  return header() + '<div class="section-head"><span class="eyebrow">PATRIMONIO PERSONAL</span>' + currenciesHTML()
    + '</div><section class="capital">' + balance('h1', totals.cash, state.currency, 2) + caption('Ahorros disponibles')
    + locations
    + (denominations[state.currency] ? button('banknotes', 'Billetes', 'Billetes', 'banknote-button') : '')
    + '<div class="home-debt"><span>Deudores</span>' + balance('strong', -totals.pending) + '</div></section>'
    + '<section class="quick" aria-label="Registrar movimiento">' + ['deposit','withdrawal','payment'].map(type => {
      const kind = kinds[type];
      return '<button type="button" data-action="move" data-value="' + type + '">' + icon(kind.icon, kind.color) + h(kind.label) + '</button>';
    }).join('') + '</section>'
    + '<section><div class="section-head"><h2>Últimos movimientos</h2>' + button('all-history', 'Ver todos', '', 'text-button') + '</div>'
    + (latest.map(record => recordRow(record, 'home')).join('') || caption('Todavía no hay movimientos en esta moneda.')) + '</section>';
}
function search(placeholder) {
  return '<label class="search">' + icon('search') + '<input type="search" data-filter="query" placeholder="' + h(placeholder)
    + '" aria-label="' + h(placeholder) + '" value="' + h(state.query) + '"></label>';
}
function people(custody) {
  const title = custody ? 'Custodia' : 'Deudores';
  const totals = current();
  const groups = new Map();
  if (custody) {
    totals.holders.forEach((info, key) => groups.set(key, { name: info.name, amount: info.balance, count: 0 }));
  } else {
    totals.loans.forEach(loan => {
      const key = personKey(loan.person);
      const info = groups.get(key) ?? { name: loan.person, amount: 0, count: 0 };
      info.amount += loan.remaining;
      info.count += loan.remaining > 0 ? 1 : 0;
      groups.set(key, info);
    });
  }
  const group = groups.get(state.person);
  if (group) return personPage(custody, group, totals);
  const matching = [...groups].filter(([, info]) => filterText(info.name).includes(filterText(state.query)));
  return header() + '<h1>' + title + '</h1><section class="hero"><span>' + (custody ? 'Total de fondos en custodia' : 'Total pendiente de cobro')
    + '</span><div>' + balance('strong', custody ? totals.custody : -totals.pending) + currenciesHTML() + '</div></section>'
    + search(custody ? 'Buscar titular' : 'Buscar deudor')
    + '<div class="section-head">' + caption(groups.size + (custody ? (groups.size === 1 ? ' titular' : ' titulares') : (groups.size === 1 ? ' deudor' : ' deudores')))
    + (custody ? button('new-holder', 'Registrar entrada', '', 'text-button') : button('new-debt', 'Registrar deuda', '', 'text-button')) + '</div><div id="results">'
    + (matching.map(([id, info]) => row({ action: 'person', value: id, title: info.name,
      subtitle: custody ? 'Fondos en custodia' : info.count + (info.count === 1 ? ' préstamo pendiente' : ' préstamos pendientes'),
      amount: amountText(custody ? info.amount : -info.amount), amountColor: amountTone(custody ? info.amount : -info.amount), symbol: custody ? 'shield' : 'people' })).join('') || caption('No hay resultados en esta moneda.')) + '</div>';
}
function personPage(custody, group, totals) {
  const related = ordered(records).reverse().filter(record => record.currency === state.currency && personKey(record.person) === state.person);
  const movements = related.filter(record => custody ? kinds[record.type].custody : record.type === 'payment');
  const pending = [...totals.loans.values()].filter(loan => personKey(loan.person) === state.person && loan.remaining > 0);
  return header(custody ? 'Custodia' : 'Deudores') + '<h1>' + h(group.name) + '</h1><section class="hero"><span>'
    + (custody ? 'Saldo en custodia' : 'Saldo pendiente') + '</span>' + balance('strong', custody ? group.amount : -group.amount) + '</section>'
    + (custody ? '<h2>Movimientos de ' + h(group.name) + '</h2>' : '<h2>Préstamos pendientes</h2>'
      + (pending.map(loan => row({ action: 'record', value: loan.id, title: (loan.type === 'openingLoan' ? 'Deuda inicial del ' : 'Préstamo del ') + dateLabel(loan.date),
        subtitle: loan.due ? 'Vence el ' + dateLabel(loan.due) : 'Sin vencimiento', amount: amountText(-loan.remaining), amountColor: amountTone(-loan.remaining),
        symbol: 'loan' })).join('') || caption('Sin préstamos pendientes.')) + '<h2>Cobros registrados</h2>')
    + (movements.map(record => recordRow(record, 'person')).join('') || caption('Todavía no hay cobros registrados.'))
    + (custody ? button('custody-menu', 'Registrar entrada o devolución', '', 'primary')
      + button('share', 'Compartir resumen', icon('share') + 'Compartir resumen', 'secondary')
      : pending.length ? button('person-payment', 'Registrar cobro', '', 'primary') : '');
}
function selectFilter(name, label, values, value) {
  return '<select class="chip filter-select" data-filter="' + name + '" aria-label="' + h(label) + '">'
    + values.map(([id, title]) => option(id, title, value)).join('') + '</select>';
}
function history() {
  const period = state.historyPeriod === 'all' ? '' : offset(-Number(state.historyPeriod));
  const items = ordered(records).reverse().filter(record => record.currency === state.currency
    && (!period || record.date >= period)
    && (!state.historyType || record.type === state.historyType)
    && (state.historyScope === 'all' || Boolean(kinds[record.type].custody) === (state.historyScope === 'custody'))
    && filterText([record.person, record.note, kinds[record.type].label].join(' ')).includes(filterText(state.query)));
  let lastDate = '';
  const results = items.map(record => {
    const dateHeading = lastDate === record.date ? '' : '<h3 class="date">' + h((record.date === day() ? 'Hoy · ' : '') + dateLabel(record.date)) + '</h3>';
    lastDate = record.date;
    return dateHeading + recordRow(record);
  }).join('');
  return header() + '<h1>Historial</h1><div class="chips">' + [['all','Todos'],['capital','Capital propio'],['custody','Custodia']]
    .map(([id, title]) => selected('history-scope', title, id, state.historyScope === id)).join('') + '</div>'
    + search('Buscar por persona o nota') + '<div class="chips">'
    + selectFilter('history-currency', 'Moneda', currencies.map(value => [value, value]), state.currency)
    + selectFilter('history-period', 'Período', [['all','Período'],['7','Últimos 7 días'],['30','Últimos 30 días'],['365','Último año']], state.historyPeriod)
    + selectFilter('history-type', 'Tipo de movimiento', [['','Tipo'], ...Object.entries(kinds).map(([id, item]) => [id, item.label])], state.historyType)
    + '</div><div id="results">' + (results || caption('No hay movimientos con estos filtros.')) + '</div>';
}
function pairs(lines) {
  return '<dl class="pairs">' + lines.map(([label, value, tone = '']) => '<div><dt>' + h(label) + '</dt><dd class="' + tone + '">' + h(value) + '</dd></div>').join('') + '</dl>';
}
function recordPage(record) {
  const kind = kinds[record.type];
  const loan = records.find(item => item.id === record.loanId);
  const effect = [];
  let remaining;
  const metadata = [];
  if (loan) metadata.push(['Préstamo', dateLabel(loan.date) + ' · ' + amountText(loan.amount, loan.currency)]);
  if (record.due) metadata.push(['Vencimiento', dateLabel(record.due, true)]);
  if (record.note) metadata.push(['Nota', record.note]);
  if (record.location && Object.hasOwn(locationLabels, record.location)) metadata.push(['Ubicación', locationLabels[record.location]]);
  if (kind.custody) {
    effect.push(deltaPair('Fondos en custodia', recordValue(record), record.currency));
  } else if (record.type === 'openingLoan') {
    effect.push(deltaPair('Deudores', -record.amount, record.currency));
  } else {
    effect.push(deltaPair('Disponible', recordValue(record), record.currency));
    if (['loan','payment'].includes(record.type)) {
      effect.push(deltaPair('Deudores', record.type === 'loan' ? -record.amount : record.amount, record.currency));
    }
    if (loan) {
      const through = ordered(records);
      const index = through.findIndex(item => item.id === record.id);
      remaining = ledger(through.slice(0, index + 1), record.currency).loans.get(loan.id)?.remaining ?? 0;
      effect.push(balancePair('Saldo pendiente tras el cobro', -remaining, record.currency));
    }
  }
  const title = loan ? (remaining > 0 ? 'Cobro parcial' : 'Cobro total') : kind.label;
  const from = tabs.find(([id]) => id === state.tab)?.[1] ?? 'Historial';
  return header(from) + '<h1>' + h(title) + '</h1><section class="hero"><strong class="' + amountTone(recordValue(record)) + '">' + h(recordPrice(record))
    + '</strong><span>' + h([record.person, dateLabel(record.date, true)].filter(Boolean).join(' · ')) + '</span></section>'
    + (metadata.length ? '<h2>Detalle</h2>' + pairs(metadata) : '') + '<h2>Impacto del movimiento</h2>' + pairs(effect)
    + (kind.custody ? '<div class="record-actions">' + button('edit-custody-date', 'Cambiar fecha', '', 'secondary')
      + button('delete-custody', 'Eliminar movimiento', '', 'danger') + '</div>' : '');
}
function chart(samples, baseline, isCustody) {
  if (!state.visible) return '<div class="chart-empty">Mostrá los importes para ver el gráfico.</div>';
  if (!samples.length) return '<div class="chart-empty">Todavía no hay movimientos en esta moneda.</div>';
  const values = [baseline, ...samples.map(sample => sample.balance)];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const height = 104;
  const pad = 8;
  const spread = high - low || Math.max(100, high / 10);
  const start = new Date(samples[0].date + 'T12:00:00').getTime();
  const end = new Date(samples.at(-1).date + 'T12:00:00').getTime();
  const width = 290;
  const y = value => height - pad - (value - low) / spread * (height - pad * 2);
  const xy = samples.map((sample, index) => {
    const diff = new Date(sample.date + 'T12:00:00').getTime() - start;
    const position = end === start ? (index === 0 ? 0 : 1) : diff / (end - start);
    return [5 + 280 * position, y(sample.balance)];
  });
  const coords = xy.map(pair => pair.join(',')).join(' ');
  const [lastX, lastY] = xy.at(-1);
  const stroke = isCustody ? 'var(--teal)' : 'var(--green)';
  return '<figure class="chart"><div><svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Gráfico del saldo durante el período">'
    + [pad, height / 2, height - pad].map(pos => '<path d="M0 ' + pos + 'H290" stroke="var(--card)" fill="none"/>').join('')
    + '<polygon points="' + coords + ' ' + lastX + ',' + height + ' 5,' + height + '" fill="' + stroke + '" opacity=".13"/>'
    + '<polyline points="' + coords + '" fill="none" stroke="' + stroke + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<circle cx="' + lastX + '" cy="' + lastY + '" r="3.3" fill="' + stroke + '"/></svg>'
    + '<span class="chart-labels"><span>' + h(money(high, state.currency)) + '</span><span>' + h(money(low, state.currency)) + '</span></span></div>'
    + '<figcaption><span>' + h(dateLabel(samples[0].date)) + '</span><span>' + h(dateLabel(samples.at(-1).date)) + '</span></figcaption></figure>';
}
function trend() {
  const isCustody = state.trendScope === 'custody';
  const property = isCustody ? 'custody' : 'cash';
  const totals = current();
  const relevant = ordered(records).filter(record => record.currency === state.currency && Boolean(kinds[record.type].custody) === isCustody);
  const start = state.range === 'all' ? relevant[0]?.date ?? day() : offset(-Number(state.range));
  const startDate = new Date(start + 'T12:00:00');
  const baseline = ledger(records, state.currency, offset(-1, startDate))[property];
  const change = totals[property] - baseline;
  const inPeriod = relevant.filter(record => record.date >= start);
  const samples = relevant.length ? [...new Set([start, ...inPeriod.map(record => record.date), day()])]
    .map(date => ({ date, balance: ledger(records, state.currency, date)[property] })) : [];
  const periodAmounts = [balancePair('Saldo al inicio', baseline)];
  if (isCustody) {
    const sum = type => inPeriod.filter(record => record.type === type).reduce((value, record) => value + record.amount, 0);
    periodAmounts.push(deltaPair('Fondos recibidos', sum('custodyIn')), deltaPair('Fondos devueltos', -sum('custodyOut')));
  } else {
    periodAmounts.push(balancePair('Disponible hoy', totals.cash), balancePair('Deudores', -totals.pending));
  }
  const percent = !isCustody && baseline && change && state.visible ? ' (' + (change > 0 ? '+' : '−')
    + (Math.abs(change) / baseline * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + ' %)' : '';
  return header() + '<h1>Evolución</h1><div class="section-head"><div class="chips">'
    + selected('trend-scope','Capital propio','capital',!isCustody) + selected('trend-scope','Custodia','custody',isCustody)
    + '</div>' + currenciesHTML() + '</div><section class="hero"><span>' + (isCustody ? 'Fondos en custodia' : 'Ahorros disponibles')
    + '</span>' + balance('strong', totals[property]) + '<span class="' + amountTone(change)
    + '">' + h(deltaText(change) + percent + ' en el período') + '</span></section>'
    + '<div class="ranges">' + [['30','1M'],['90','3M'],['180','6M'],['365','1A'],['all','Todo']].map(([id, label]) =>
      selected('range', label, id, state.range === id)).join('') + '</div>'
    + chart(samples, baseline, isCustody) + '<h2>Resumen del período</h2>' + pairs(periodAmounts);
}
function lockedScreen() {
  const label = /iPhone/.test(navigator.userAgent ?? '') ? 'Desbloquear con Face ID' : 'Desbloquear';
  return '<section class="locked" aria-labelledby="vault-lock-title">'
    + '<div class="locked-brand"><small>PATRIMONIO PERSONAL</small></div>'
    + '<img class="vault-lock-icon" src="./vault-caja-marca.png?v=23" alt="" width="205" height="205">'
    + '<div class="locked-content">'
    + '<h1 id="vault-lock-title">Bloqueado</h1>'
    + caption('Verificá tu identidad para continuar.')
    + button('unlock', label, '', 'primary locked-button')
    + '<p id="security-error" class="form-error" role="alert" hidden></p></div>'
    + '<p class="locked-footer">ACCESO PRIVADO</p></section>';
}
function body() {
  if (isLocked()) return lockedScreen();
  if (problem) return header() + '<h1>SAVITTAL</h1>' + caption(problem);
  const record = records.find(item => item.id === state.recordId);
  if (record) return recordPage(record);
  switch (state.tab) {
    case 'debtors': return people(false);
    case 'custody': return people(true);
    case 'history': return history();
    case 'trend': return trend();
    default: return home();
  }
}
function render(keepScroll = true) {
  const main = app.querySelector('main');
  const scroll = keepScroll ? main?.scrollTop ?? 0 : 0;
  const locked = isLocked();
  app.innerHTML = '<main id="screen"' + (locked ? ' class="lock-screen"' : '') + '>' + body() + '</main>' + (locked ? '' : nav());
  renderBackupReminder();
  app.querySelector('main').scrollTop = scroll;
}
const formField = (label, html) => '<label class="field"><span>' + label + '</span>' + html + '</label>';
const input = (name, type, attrs = '') => '<input name="' + name + '" type="' + type + '" ' + attrs + '>';
function openModal(title, contents, symbol = '', color = '') {
  modal.innerHTML = '<header class="dialog-head">' + (symbol ? '<span class="row-icon ' + color + '">' + icon(symbol) + '</span>' : '')
    + '<h2 id="modal-title">' + h(title) + '</h2>' + button('close', 'Cerrar', '×', 'close') + '</header>' + contents;
  if (!modal.open) modal.showModal();
}
function openCustodyCorrection(remove) {
  const record = records.find(item => item.id === state.recordId);
  if (!record || !kinds[record.type]?.custody) return;
  const title = remove ? 'Eliminar movimiento' : 'Cambiar fecha';
  openModal(title, '<form id="custody-correction" data-id="' + h(record.id) + '" data-date="' + record.date
    + '" data-remove="' + remove + '">'
    + caption(kinds[record.type].label + ' · ' + record.person + ' · ' + dateLabel(record.date, true))
    + (remove ? caption('Se quitará este movimiento y se recalculará el saldo del titular.')
      : formField('Fecha correcta', input('date', 'date', 'required value="' + record.date + '" max="' + day() + '"')))
    + '<p class="form-error" role="alert" hidden></p><button type="submit" class="'
    + (remove ? 'danger' : 'primary') + '">' + (remove ? 'Confirmar eliminación' : 'Guardar fecha') + '</button>'
    + button('close', 'Cancelar', '', 'secondary') + '</form>');
}
async function saveCustodyCorrection(event) {
  event.preventDefault();
  const form = event.target;
  const error = form.querySelector('.form-error');
  const submit = form.querySelector('[type="submit"]');
  const original = records.find(item => item.id === form.dataset.id && item.date === form.dataset.date);
  const remove = form.dataset.remove === 'true';
  const date = remove ? null : new FormData(form).get('date');
  submit.disabled = true;
  error.hidden = true;
  try {
    if (!original) throw new Error('El movimiento cambió. Volvé a abrirlo antes de corregirlo.');
    if (!remove && typeof date !== 'string') throw new Error('Elegí una fecha para guardar el cambio.');
    const next = await changePayload(payload => {
      if (!form.isConnected) throw new Error('La corrección se canceló.');
      return { ...payload, records: reviseCustody(payload.records, original, date) };
    });
    if (isLocked()) return;
    loadPayload(next);
    if (remove) state.recordId = '';
    modal.close();
    render(false);
    toast(remove ? 'Movimiento eliminado.' : 'Fecha corregida.');
  } catch (failure) {
    error.textContent = failure instanceof DOMException ? 'No se pudo guardar la corrección.' : failure.message;
    error.hidden = false;
    submit.disabled = false;
  }
}
function openForm(type, prefilled = '') {
  const kind = kinds[type];
  const mode = type === 'payment';
  const isDebt = type === 'loan' || type === 'openingLoan';
  const isCustody = Boolean(kind.custody);
  const available = [...current().loans.values()].filter(loan => loan.remaining > 0 && (!prefilled || personKey(loan.person) === personKey(prefilled)));
  if (mode && !available.length) {
    openModal('Cobro', caption('No hay préstamos pendientes en ' + state.currency + '.') + button('close', 'Volver', '', 'secondary'), kind.icon, kind.color);
    return;
  }
  const form = '<form id="movement" data-type="' + type + '">'
    + (mode ? formField('Préstamo', '<select name="loanId" required>' + available.map(loan => option(loan.id,
      loan.person + ' · ' + dateLabel(loan.date) + (state.visible ? ' · ' + money(loan.remaining, loan.currency) + ' pendientes' : ''), '')).join('') + '</select>') : '')
    + (isDebt || isCustody ? formField(isDebt ? 'Deudor' : 'Titular', input('person', 'text',
      'required maxlength="80" value="' + h(prefilled) + '"' + (type === 'custodyOut' && prefilled ? ' readonly' : '')
      + (isDebt ? ' list="known-people"' : ''))) : '')
    + (isDebt ? '<datalist id="known-people">' + [...new Set([...current().loans.values()].map(loan => loan.person))]
      .map(name => option(name, name, '')).join('') + '</datalist>' : '')
    + formField(mode ? 'Importe a cobrar' : 'Importe', '<div class="amount-field">'
      + (mode ? '<span aria-label="Moneda">' + state.currency + '</span>'
        : '<select name="currency" aria-label="Moneda">' + currencies.map(currency => option(currency, currency, state.currency)).join('') + '</select>')
      + input('amount', 'text', 'required inputmode="decimal" maxlength="15" placeholder="0,00"') + '</div>')
    + (cashMovement(type) ? '<div id="cash-location-field"' + (state.currency === 'USD' ? '' : ' hidden') + '>'
      + formField(type === 'withdrawal' ? 'Retirar de' : 'Guardar en', '<select name="location">'
        + Object.entries(locationLabels).map(([id, label]) => option(id, label, 'safe')).join('') + '</select>') + '</div>' : '')
    + formField('Fecha', input('date', 'date', 'required value="' + day() + '" max="' + day() + '"'))
    + (isDebt ? formField('Vencimiento opcional', input('due', 'date')) : '')
    + formField('Nota opcional', input('note', 'text', 'maxlength="200" placeholder="Agregar detalle"'))
    + '<p class="impact" id="impact"></p><p class="form-error" role="alert" hidden></p>'
    + '<button type="submit" class="primary">' + h(({ openingLoan: 'Registrar deuda', custodyIn: 'Registrar entrada', custodyOut: 'Registrar devolución' })[type]
      ?? ('Registrar ' + kind.label.toLowerCase())) + '</button></form>';
  openModal(type === 'openingLoan' ? 'Registrar deuda' : kind.label, form, kind.icon, kind.color);
  updateImpact();
}
function updateImpact() {
  const form = modal.querySelector('#movement');
  if (!form) return;
  const data = new FormData(form);
  const amount = cents(String(data.get('amount') ?? ''));
  const currency = data.get('currency') ?? state.currency;
  const locationField = form.querySelector('#cash-location-field');
  if (locationField) locationField.hidden = currency !== 'USD';
  const value = amount ? money(amount, currency) : 'el importe';
  const type = form.dataset.type;
  let message = {
    deposit: 'Suma ' + value + ' al disponible.',
    withdrawal: 'Resta ' + value + ' del disponible.',
    loan: 'Pasa ' + value + ' del disponible a préstamos.',
    openingLoan: 'Suma ' + value + ' a los préstamos pendientes sin cambiar el disponible.',
    payment: 'Suma ' + value + ' al disponible y reduce el saldo del préstamo.',
    custodyIn: 'Suma ' + value + ' al saldo del titular en custodia.',
    custodyOut: 'Resta ' + value + ' del saldo del titular en custodia.',
  }[type];
  const loan = current().loans.get(data.get('loanId'));
  if (type === 'payment' && state.visible && loan && amount && amount <= loan.remaining) {
    message = 'Suma ' + value + ' al disponible. Quedan ' + money(loan.remaining - amount, currency) + ' pendientes.';
  }
  form.querySelector('#impact').textContent = message;
}
async function saveMovement(event) {
  event.preventDefault();
  const form = event.target;
  const error = form.querySelector('.form-error');
  const submit = form.querySelector('[type="submit"]');
  const data = new FormData(form);
  const draft = {
    type: form.dataset.type, currency: data.get('currency') ?? state.currency,
    amount: cents(String(data.get('amount') ?? '')), date: data.get('date'), due: data.get('due'),
    person: data.get('person'), note: data.get('note'), loanId: data.get('loanId'),
    location: data.get('location') ?? undefined,
  };
  submit.disabled = true;
  try {
    const next = await changePayload(payload => {
      const records = append(payload.records, draft);
      return { ...payload, records, usdBank: bankAfterMovement(payload, records, draft) };
    });
    if (isLocked()) return;
    loadPayload(next);
    state.currency = draft.currency;
    modal.close();
    render();
    toast('Movimiento registrado.');
  } catch (failure) {
    error.textContent = failure instanceof DOMException ? 'No se pudo guardar en este navegador.' : failure.message;
    error.hidden = false;
    submit.disabled = false;
  }
}
async function changePayload(update) {
  const sessionKey = accessKey;
  return serialize(async () => {
    const latest = readStore();
    let payload;
    let updatedStore;
    if (latest.mode === 'protected') {
      if (!sessionKey || accessKey !== sessionKey) throw new Error('Desbloqueá SAVITTAL para guardar.');
      payload = update(readPayload(await unseal(latest, sessionKey)));
      updatedStore = await seal(payload, sessionKey, latest.config);
      if (accessKey !== sessionKey) throw new Error('SAVITTAL se bloqueó antes de guardar.');
    } else {
      payload = update(readPayload(latest));
      updatedStore = { mode: 'plain', ...payload };
    }
    localStorage.setItem(key, JSON.stringify(updatedStore));
    store = updatedStore;
    return payload;
  });
}
function openLocations() {
  const split = usdLocations(records, usdBank);
  openModal('Distribuir USD', '<form id="locations">'
    + caption('Indicá cuánto tenés en el banco. El resto del disponible queda en la caja de seguridad.')
    + pairs([['Disponible en USD', money(split.safe + split.bank, 'USD', 2)]])
    + formField(locationLabels.bank, input('bank', 'text', 'required inputmode="decimal" maxlength="15" value="' + (split.bank / 100).toFixed(2).replace('.', ',') + '"'))
    + '<p id="safe-portion" class="impact" aria-live="polite"></p>'
    + '<p class="form-error" role="alert" hidden></p><button type="submit" class="primary">Guardar ubicación</button></form>');
  updateLocations();
}
function enteredBank(form) {
  const text = String(new FormData(form).get('bank') ?? '').trim();
  return /^0+(?:[,.]0{1,2})?$/.test(text) ? 0 : cents(text);
}
function updateLocations() {
  const form = modal.querySelector('#locations');
  if (!form) return;
  const bank = enteredBank(form);
  const available = ledger(records, 'USD').cash;
  form.querySelector('#safe-portion').textContent = bank !== null && bank <= available
    ? locationLabels.safe + ': ' + money(available - bank, 'USD', 2)
    : 'Ingresá un importe de cero hasta el disponible en USD.';
}
async function saveLocations(event) {
  event.preventDefault();
  const form = event.target;
  const error = form.querySelector('.form-error');
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const bank = enteredBank(form);
    if (bank === null) throw new Error('Ingresá un importe válido.');
    const next = await changePayload(payload => {
      usdLocations(payload.records, bank);
      return { ...payload, usdBank: bank };
    });
    if (isLocked()) return;
    loadPayload(next);
    modal.close();
    render();
    toast('Ubicación guardada.');
  } catch (failure) {
    error.textContent = failure instanceof DOMException ? 'No se pudo guardar la ubicación.' : failure.message;
    error.hidden = false;
    submit.disabled = false;
  }
}
const billValue = value => value === '100-small' ? 100 : value;
const billLabel = (value, currency) => money(billValue(value) * 100, currency) + (value === '100-small' ? ' · Cara chica' : '');
const banknoteTarget = (payload, currency) => currency === 'USD'
  ? usdLocations(payload.records, payload.usdBank).safe : ledger(payload.records, currency).cash;
function openBanknotes() {
  const currency = state.currency;
  const bills = denominations[currency];
  if (!bills) return;
  const counts = banknotes[currency] ?? {};
  const fields = bills.map(value => '<label class="banknote-row"><span>' + h(billLabel(value, currency))
    + '</span><input type="number" inputmode="numeric" min="0" max="999999" step="1" name="note-' + value
    + '" aria-label="Cantidad de billetes de ' + h(billLabel(value, currency))
    + '" placeholder="0" value="' + h(counts[value] || '') + '"></label>').join('');
  openModal('Billetes · ' + currency, '<form id="banknotes" data-currency="' + currency + '">'
    + caption('Ingresá cuántos billetes tenés de cada denominación.')
    + '<div class="banknote-fields">' + fields + '</div>'
    + '<div id="banknote-totals" aria-live="polite"></div>'
    + '<p class="form-error" role="alert" hidden></p><button type="submit" class="primary">Guardar billetes</button></form>');
  updateBanknotes();
}
function countBanknotes(form) {
  const currency = form.dataset.currency;
  const values = new FormData(form);
  const counts = {};
  let total = 0;
  for (const denomination of denominations[currency]) {
    const input = String(values.get('note-' + denomination) ?? '').trim();
    if (input && !/^\d{1,6}$/.test(input)) throw new Error('Ingresá cantidades enteras entre 0 y 999.999.');
    const count = Number(input);
    if (count) counts[denomination] = count;
    total += billValue(denomination) * count * 100;
  }
  return { currency, counts, total };
}
function banknoteDifference(total, target, currency) {
  const label = 'el saldo en caja de seguridad';
  if (total === target) return 'Coincide con ' + label + '.';
  const difference = money(Math.abs(target - total), currency, 2);
  return total < target ? 'Faltan ' + difference + ' para coincidir con ' + label + '.'
    : 'Sobran ' + difference + ' respecto de ' + label + '.';
}
function updateBanknotes() {
  const form = modal.querySelector('#banknotes');
  if (!form) return;
  const output = form.querySelector('#banknote-totals');
  form.querySelector('.form-error').hidden = true;
  try {
    const { currency, total } = countBanknotes(form);
    const target = banknoteTarget({ records, usdBank }, currency);
    output.innerHTML = pairs([['Total contado', money(total, currency, 2)], [locationLabels.safe, money(target, currency, 2)]])
      + '<p class="impact ' + (total === target ? 'green' : '') + '">' + h(banknoteDifference(total, target, currency)) + '</p>';
  } catch (error) { output.textContent = error.message; }
}
async function saveBanknotes(event) {
  event.preventDefault();
  const form = event.target;
  const error = form.querySelector('.form-error');
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const { currency, counts, total } = countBanknotes(form);
    const next = await changePayload(payload => {
      const target = banknoteTarget(payload, currency);
      if (total !== target) throw new Error(banknoteDifference(total, target, currency));
      return { ...payload, banknotes: { ...payload.banknotes, [currency]: counts } };
    });
    if (isLocked()) return;
    loadPayload(next);
    modal.close();
    toast('Recuento guardado.');
  } catch (failure) {
    error.textContent = failure instanceof DOMException ? 'No se pudo guardar en este navegador.' : failure.message;
    error.hidden = false;
    submit.disabled = false;
  }
}
let toastTimer;
function toast(text) {
  const element = document.querySelector('#toast');
  element.textContent = text;
  element.classList.add('active');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('active'), 2400);
}
function openShare() {
  const holder = current().holders.get(state.person);
  if (!holder) return;
  const message = summary(records, state.currency, holder.name);
  openModal('Compartir resumen', '<p class="muted">Vista previa del mensaje</p><pre id="share-text">' + h(message) + '</pre>'
    + '<a class="primary" href="https://wa.me/?text=' + encodeURIComponent(message) + '" target="_blank" rel="noopener noreferrer">Compartir por WhatsApp</a>'
    + button('copy', 'Copiar texto', '', 'secondary'), 'share');
}
async function copySummary() {
  const message = modal.querySelector('#share-text').textContent;
  try { await navigator.clipboard.writeText(message); toast('Resumen copiado.'); }
  catch {
    const range = document.createRange();
    range.selectNodeContents(modal.querySelector('#share-text'));
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    toast('Seleccioné el resumen para que puedas copiarlo.');
  }
}
let backupURL;
function releaseBackupURL() {
  if (backupURL) URL.revokeObjectURL(backupURL);
  backupURL = undefined;
}
function hasVaultData(payload) {
  return payload.records.length > 0 || Object.values(payload.banknotes).some(counts => Object.keys(counts).length > 0);
}
function validateBackup(payload) {
  if (!payload || !Array.isArray(payload.records) || !payload.banknotes || typeof payload.banknotes !== 'object'
      || Array.isArray(payload.banknotes)) throw new Error('La copia no contiene datos válidos de SAVITTAL.');
  const ids = new Set();
  for (const record of payload.records) {
    if (!record || typeof record.id !== 'string' || !record.id || ids.has(record.id)
        || !Object.hasOwn(kinds, record.type) || !currencies.includes(record.currency)
        || !validDate(record.date) || !Number.isSafeInteger(record.amount) || record.amount <= 0
        || typeof record.person !== 'string' || typeof record.note !== 'string'
        || (record.due && !validDate(record.due))
        || ((kinds[record.type].custody || ['loan', 'openingLoan'].includes(record.type)) && !record.person.trim())) {
      throw new Error('La copia contiene un movimiento inválido.');
    }
    ids.add(record.id);
  }
  for (const [currency, counts] of Object.entries(payload.banknotes)) {
    if (!Object.hasOwn(denominations, currency) || !counts || typeof counts !== 'object' || Array.isArray(counts)
        || Object.entries(counts).some(([bill, count]) => !denominations[currency].some(value => String(value) === bill) || !Number.isInteger(count) || count < 0 || count > 999999)) {
      throw new Error('La copia contiene un recuento de billetes inválido.');
    }
  }
  return readPayload(payload);
}
const vaultBackupReminderKey = 'vault-backup-reminder';
const vaultBackupReminderInterval = 4 * 24 * 60 * 60 * 1000;

function renderBackupReminder() {
  const screen = app.querySelector('#screen');
  if (!screen || isLocked() || problem || !hasVaultData({ records, banknotes }) || screen.querySelector('#vaultBackupReminder')) return;
  let last = 0;
  try { last = Number(localStorage.getItem(vaultBackupReminderKey)) || 0; } catch {}
  if (Date.now() - last < vaultBackupReminderInterval) return;
  screen.insertAdjacentHTML('afterbegin', '<section id="vaultBackupReminder" class="backup-reminder">'
    + '<strong>Copia de seguridad</strong>' + caption('Prepará una copia cifrada para guardar en iCloud Drive.')
    + '<div>' + button('backup-export', 'Preparar copia', '', 'secondary')
    + button('dismiss-backup-reminder', 'Ahora no', '', 'secondary') + '</div></section>');
}

function dismissBackupReminder() {
  try { localStorage.setItem(vaultBackupReminderKey, String(Date.now())); } catch {}
  app.querySelector('#vaultBackupReminder')?.remove();
}

function openBackup() {
  releaseBackupURL();
  openModal('Copia de seguridad', caption('Guardá un archivo cifrado con tus movimientos y recuentos de billetes.')
    + button('backup-export', 'Exportar copia', '', 'primary')
    + button('backup-import', 'Restaurar copia', '', 'secondary'));
}
function openBackupForm(mode) {
  const exporting = mode === 'export';
  const confirmation = !exporting && hasVaultData({ records, banknotes })
    ? '<label class="backup-check"><input type="checkbox" name="replace" required> Reemplazar los datos actuales con los de la copia.</label>'
    : '';
  const password = input('password', 'password', 'required maxlength="256" autocomplete="'
    + (exporting ? 'new-password" minlength="12"' : 'off"'));
  openModal(exporting ? 'Exportar copia' : 'Restaurar copia', '<form id="backup-form" data-mode="' + mode + '">'
    + (exporting ? caption('Elegí una contraseña de al menos 12 caracteres. La vas a necesitar para restaurar la copia.')
      : formField('Archivo de SAVITTAL', input('backup', 'file', 'required accept=".vault,application/octet-stream"')))
    + formField('Contraseña de la copia', password)
    + (exporting ? formField('Repetí la contraseña', input('repeat', 'password', 'required maxlength="256" autocomplete="new-password"')) : '')
    + confirmation + '<p class="form-error" role="alert" hidden></p>'
    + '<button type="submit" class="primary">' + (exporting ? 'Preparar copia' : 'Restaurar datos') + '</button></form>');
}
async function handleBackup(event) {
  event.preventDefault();
  const form = event.target;
  const error = form.querySelector('.form-error');
  const submit = form.querySelector('[type="submit"]');
  const data = new FormData(form);
  const password = String(data.get('password') ?? '');
  submit.disabled = true;
  error.hidden = true;
  try {
    if (form.dataset.mode === 'export') {
      if (password !== data.get('repeat')) throw new Error('Las contraseñas deben coincidir.');
      const sessionKey = accessKey;
      const latest = readStore();
      if (latest.mode === 'protected' && !sessionKey) throw new Error('Desbloqueá SAVITTAL para preparar la copia.');
      const payload = readPayload(latest.mode === 'protected' ? await unseal(latest, sessionKey) : latest);
      const backup = await exportBackup(payload, password);
      if (!form.isConnected || isLocked() || (latest.mode === 'protected' && accessKey !== sessionKey)) return;
      releaseBackupURL();
      backupURL = URL.createObjectURL(new Blob([backup], { type: 'application/octet-stream' }));
      openModal('Copia lista', caption('Guardá el archivo y conservá la contraseña en un lugar seguro.')
        + '<a class="primary" data-action="dismiss-backup-reminder" href="' + h(backupURL) + '" download="SAVITTAL-' + day() + '.vault">Descargar copia</a>'
        + button('backup', 'Volver a Copia de seguridad', '', 'secondary'));
    } else {
      const file = data.get('backup');
      if (!file?.size) throw new Error('Elegí el archivo de SAVITTAL.');
      if (file.size > maxBackupBytes) throw new Error('La copia supera el tamaño admitido.');
      const imported = validateBackup(await importBackup(await file.text(), password));
      if (!form.isConnected || isLocked()) return;
      const next = await changePayload(current => {
        if (!form.isConnected) throw new Error('La restauración se canceló.');
        if (hasVaultData(current) && !data.has('replace')) {
          throw new Error('Hay datos en este dispositivo. Abrí de nuevo Restaurar copia y confirmá el reemplazo.');
        }
        return imported;
      });
      if (isLocked()) return;
      loadPayload(next);
      modal.close();
      go('home');
      toast('Copia restaurada.');
    }
  } catch (failure) {
    error.textContent = failure instanceof DOMException ? 'No se pudo completar la copia de seguridad.' : failure.message;
    error.hidden = false;
    submit.disabled = false;
  }
}
function openSettings() {
  openModal('Ajustes', caption('Los registros se guardan en este dispositivo.')
    + (store?.mode === 'protected'
      ? caption('Bloqueo activo. SAVITTAL se bloquea después de 30 segundos fuera de la app.')
        + button('lock-now', 'Bloquear ahora', '', 'primary')
      : caption('Activá el bloqueo para cifrar tus registros y desbloquear SAVITTAL con la verificación del dispositivo.')
        + button('setup-lock', 'Activar llave de acceso', '', 'primary'))
    + button('backup', 'Copia de seguridad', '', 'secondary')
    + '<p id="security-error" class="form-error" role="alert" hidden></p>', 'settings');
}
function lockVault() {
  clearTimeout(lockTimer);
  hiddenAt = null;
  banknotes = {};
  usdBank = 0;
  pendingCredential = null;
  accessKey = null;
  records = [];
  state.visible = false;
  if (modal.open) modal.close();
  render(false);
}
function securityError(target, failure) {
  const error = document.querySelector('#security-error');
  if (!error) return;
  error.textContent = failure.name === 'NotAllowedError' ? 'La verificación se canceló o no está disponible.' : failure.message;
  error.hidden = false;
  target.disabled = false;
}
async function configureLock(target) {
  if (!canProtect()) { securityError(target, new Error('Este navegador no admite el bloqueo con llave de acceso.')); return; }
  target.disabled = true;
  securityBusy = true;
  try {
    pendingCredential = await createCredential();
    openModal('Confirmar bloqueo', caption('Verificá la llave para activar el cifrado. Necesitarás esa llave para volver a abrir los registros.')
      + button('confirm-lock', 'Verificar y activar', '', 'primary')
      + '<p id="security-error" class="form-error" role="alert" hidden></p>', 'settings');
  } catch (failure) { securityError(target, failure); }
  finally { securityBusy = false; }
}
async function finishLock(target) {
  const config = pendingCredential;
  if (!config) return;
  target.disabled = true;
  securityBusy = true;
  try {
    const nextKey = await requestKey(config);
    await serialize(async () => {
      const latest = readStore();
      if (latest.mode !== 'plain') throw new Error('El bloqueo ya está activo. Volvé a abrir SAVITTAL.');
      const encrypted = await seal(readPayload(latest), nextKey, config);
      localStorage.setItem(key, JSON.stringify(encrypted));
      store = encrypted;
    });
    lockVault();
  } catch (failure) { securityError(target, failure); }
  finally { securityBusy = false; }
}
async function unlockVault(target) {
  const config = store.config;
  target.disabled = true;
  securityBusy = true;
  try {
    const nextKey = await requestKey(config);
    const latest = readStore();
    if (latest.mode !== 'protected' || latest.config.credentialId !== config.credentialId) {
      throw new Error('La llave de SAVITTAL cambió. Volvé a abrir la app.');
    }
    loadPayload(readPayload(await unseal(latest, nextKey)));
    store = latest;
    accessKey = nextKey;
    state.visible = true;
    render(false);
  } catch (failure) {
    securityError(target, failure.name === 'OperationError' ? new Error('No se pudieron descifrar los registros con esta llave.') : failure);
  } finally { securityBusy = false; }
}
function go(tab) {
  state.tab = tab;
  state.person = '';
  state.recordId = '';
  state.query = '';
  render(false);
}
let vaultRefreshing = false;
async function refreshVault() {
  if (vaultRefreshing) return;
  vaultRefreshing = true;
  let timer;
  let onControllerChange;
  const serviceWorker = navigator.serviceWorker;
  const update = async () => {
    const registration = await serviceWorker?.getRegistration();
    if (!registration) return;
    const controller = serviceWorker.controller;
    await registration.update();
    if (!timer || (!registration.installing && !registration.waiting) ||
        !controller || serviceWorker.controller !== controller) return;
    await new Promise(resolve => {
      onControllerChange = resolve;
      serviceWorker.addEventListener('controllerchange', onControllerChange, { once: true });
    });
  };
  try {
    await Promise.race([update(), new Promise(resolve => { timer = setTimeout(resolve, 4000); })]);
  } catch {
    // The current version can still reload offline.
  } finally {
    clearTimeout(timer);
    timer = undefined;
    if (onControllerChange) serviceWorker.removeEventListener('controllerchange', onControllerChange);
    const url = new URL('./', location.href);
    url.searchParams.set('recarga', Date.now());
    location.replace(url.href);
  }
}
document.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const { action, value } = target.dataset;
  switch (action) {
    case 'tab': go(value); return;
    case 'all-history':
      state.historyScope = 'all'; state.historyType = ''; state.historyPeriod = 'all'; go('history'); return;
    case 'refresh':
      openModal('¿Recargar SAVITTAL?', caption('Tus datos guardados se conservan.')
        + button('confirm-refresh', 'Recargar', '', 'primary')
        + button('close', 'Ahora no', '', 'secondary'));
      return;
    case 'confirm-refresh': target.disabled = true; void refreshVault(); return;
    case 'visibility': state.visible = !state.visible; break;
    case 'currency': state.currency = value; break;
    case 'history-scope': state.historyScope = value; state.historyType = ''; break;
    case 'trend-scope': state.trendScope = value; break;
    case 'range': state.range = value; break;
    case 'person': state.person = value; render(false); return;
    case 'record': state.recordId = value; render(false); return;
    case 'back':
      if (state.recordId) state.recordId = '';
      else state.person = '';
      render(false); return;
    case 'close': modal.close(); return;
    case 'move': openForm(value); return;
    case 'person-payment': openForm('payment', [...current().loans.values()].find(loan => personKey(loan.person) === state.person)?.person ?? ''); return;
    case 'new-debt': openForm('openingLoan'); return;
    case 'new-holder': openForm('custodyIn'); return;
    case 'custody-menu':
      openModal('Movimiento en custodia', button('custody-in', 'Registrar entrada', '', 'primary')
        + button('custody-out', 'Registrar devolución', '', 'secondary'), 'shield'); return;
    case 'custody-in': openForm('custodyIn', current().holders.get(state.person)?.name); return;
    case 'custody-out': openForm('custodyOut', current().holders.get(state.person)?.name); return;
    case 'share': openShare(); return;
    case 'copy': void copySummary(); return;
    case 'edit-custody-date': openCustodyCorrection(false); return;
    case 'delete-custody': openCustodyCorrection(true); return;
    case 'locations': openLocations(); return;
    case 'banknotes': openBanknotes(); return;
    case 'dismiss-backup-reminder': dismissBackupReminder(); return;
    case 'backup': openBackup(); return;
    case 'backup-export': openBackupForm('export'); return;
    case 'backup-import': openBackupForm('import'); return;
    case 'settings': openSettings(); return;
    case 'setup-lock': void configureLock(target); return;
    case 'confirm-lock': void finishLock(target); return;
    case 'unlock': void unlockVault(target); return;
    case 'lock-now': lockVault(); return;
    default: return;
  }
  render();
  if (action === 'visibility') app.querySelector('[data-action="visibility"]')?.focus({ preventScroll: true });
});
document.addEventListener('input', event => {
  if (event.target.dataset.filter === 'query') {
    state.query = event.target.value;
    const output = app.querySelector('#results');
    const parsed = new DOMParser().parseFromString(body(), 'text/html');
    output.innerHTML = parsed.querySelector('#results').innerHTML;
  }
  if (event.target.closest('#movement')) updateImpact();
  if (event.target.closest('#banknotes')) updateBanknotes();
  if (event.target.closest('#locations')) updateLocations();
});
document.addEventListener('change', event => {
  const { filter } = event.target.dataset;
  if (filter === 'history-currency') state.currency = event.target.value;
  else if (filter === 'history-type') state.historyType = event.target.value;
  else if (filter === 'history-period') state.historyPeriod = event.target.value;
  else if (event.target.closest('#movement')) { updateImpact(); return; }
  else return;
  render();
});
modal.addEventListener('submit', event => {
  if (event.target.id === 'movement') void saveMovement(event);
  if (event.target.id === 'banknotes') void saveBanknotes(event);
  if (event.target.id === 'locations') void saveLocations(event);
  if (event.target.id === 'custody-correction') void saveCustodyCorrection(event);
  if (event.target.id === 'backup-form') void handleBackup(event);
});
modal.addEventListener('close', () => { releaseBackupURL(); modal.replaceChildren(); });
function checkBackgroundLock() {
  clearTimeout(lockTimer);
  if (hiddenAt === null) return;
  const elapsed = Date.now() - hiddenAt;
  if (elapsed >= lockDelay) lockVault();
  else if (document.visibilityState === 'hidden') {
    lockTimer = setTimeout(checkBackgroundLock, lockDelay - elapsed);
  } else {
    hiddenAt = null;
  }
}
document.addEventListener('visibilitychange', () => {
  if (securityBusy) return;
  if (!document.hidden) renderBackupReminder();
  if (store?.mode === 'protected') {
    if (document.visibilityState === 'hidden' && accessKey && hiddenAt === null) hiddenAt = Date.now();
    checkBackgroundLock();
    return;
  }
  if (document.visibilityState !== 'hidden') return;
  if (modal.open) modal.close();

});
window.addEventListener('storage', event => {
  if ((event.key !== key && event.key !== null) || problem) return;
  try {
    const latest = readStore();
    if (store?.mode === 'protected' && latest.mode !== 'protected') return;
    store = latest;
    if (store.mode === 'protected') { lockVault(); return; }
    loadPayload(readPayload(store));
  } catch { problem = 'No se pudieron volver a abrir los datos.'; }
  if (modal.open) modal.close();
  render();
});
render(false);
window.startDailyRefresh?.({
  key: 'vault-last-refresh-day',
  canReload: () => !modal.open && !securityBusy && !problem,
  reload: () => refreshVault()
});
if (location.protocol === 'file:') {
  toast('Usá el servidor local para probar la PWA.');
} else if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw-v15.js', { scope: './' }).catch(error => console.warn('Vault: modo sin conexión no disponible.', error));
}
