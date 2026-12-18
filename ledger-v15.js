export const currencies = ['USD', 'EUR', 'ARS'];
export const cashMovement = type => ['deposit', 'withdrawal', 'payment'].includes(type);
export const locationLabels = { safe: 'Caja de seguridad', bank: 'Caja de ahorros del banco' };

export function usdLocations(records, usdBank = 0) {
  const available = ledger(records, 'USD').cash;
  if (!Number.isSafeInteger(usdBank) || usdBank < 0 || usdBank > available) {
    throw new Error('Lo asignado al banco debe estar entre cero y el disponible en USD.');
  }
  return { bank: usdBank, safe: available - usdBank };
}

export function bankAfterMovement(payload, records, draft) {
  if (draft.currency !== 'USD' || !cashMovement(draft.type)) return payload.usdBank;
  const change = draft.type === 'withdrawal' ? -draft.amount : draft.amount;
  const bank = payload.usdBank + (draft.location === 'bank' ? change : 0);
  const available = ledger(records, 'USD').cash;
  if (bank < 0 || bank > available) {
    throw new Error('El retiro supera el saldo de la ubicación elegida.');
  }
  return bank;
}
export const kinds = {
  deposit: { label: 'Ingreso', icon: 'down', color: 'green' },
  withdrawal: { label: 'Retiro', icon: 'up', color: 'red' },
  loan: { label: 'Préstamo', icon: 'loan', color: 'teal' },
  openingLoan: { label: 'Deuda inicial', icon: 'loan', color: 'teal' },
  payment: { label: 'Cobro', icon: 'return', color: 'green' },
  custodyIn: { label: 'Fondos recibidos', icon: 'down', color: 'teal', custody: true },
  custodyOut: { label: 'Fondos devueltos', icon: 'up', color: 'gold', custody: true },
};
export function day(at = new Date()) {
  return [at.getFullYear(), String(at.getMonth() + 1).padStart(2, '0'),
    String(at.getDate()).padStart(2, '0')].join('-');
}
export function offset(days, at = new Date()) {
  const result = new Date(at);
  result.setDate(result.getDate() + days);
  return day(result);
}
export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && day(new Date(value + 'T12:00:00')) === value;
}
export function cents(input) {
  const clean = input.trim();
  if (!/^\d{1,12}(?:[,.]\d{1,2})?$/.test(clean)) return null;
  const [whole, fraction = ''] = clean.split(/[,.]/);
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return amount > 0 ? amount : null;
}
export function money(value, currency, digits = 0) {
  return currency + ' ' + (value / 100).toLocaleString('es-AR', {
    minimumFractionDigits: digits, maximumFractionDigits: 2,
  });
}
export function dateLabel(value, full = false) {
  return new Date(value + 'T12:00:00').toLocaleDateString('es-AR', {
    day: 'numeric', month: 'short', ...(full ? { year: 'numeric' } : {}),
  });
}
export function ordered(records) {
  return [...records].sort((a, b) => a.date.localeCompare(b.date));
}
export function personKey(name) {
  return name.trim().normalize('NFC').toLocaleLowerCase('es-AR');
}
export function ledger(records, currency, through = '9999-12-31', validate = false) {
  let cash = 0;
  const loans = new Map();
  const holders = new Map();
  for (const record of ordered(records)) {
    if (record.currency !== currency || record.date > through) continue;
    const { type, amount, person } = record;
    if (type === 'deposit') cash += amount;
    if (type === 'withdrawal' || type === 'loan') cash -= amount;
    if (type === 'loan' || type === 'openingLoan') loans.set(record.id, { ...record, remaining: amount });
    if (type === 'payment') {
      const loan = loans.get(record.loanId);
      if (!loan || loan.remaining < amount) throw new Error('El cobro supera el saldo pendiente o es anterior al préstamo.');
      loans.set(loan.id, { ...loan, remaining: loan.remaining - amount });
      cash += amount;
    }
    if (kinds[type].custody) {
      const key = personKey(person);
      const previous = holders.get(key)?.balance ?? 0;
      const balance = previous + (type === 'custodyIn' ? amount : -amount);
      if (balance < 0) throw new Error('La devolución supera el saldo en custodia en esa fecha.');
      if (!Number.isSafeInteger(balance)) throw new Error('El saldo supera el límite admitido.');
      holders.set(key, { name: holders.get(key)?.name ?? person, balance });
    }
    if (validate && cash < 0) throw new Error('El disponible quedaría negativo en esa fecha o en un movimiento posterior.');
    if (!Number.isSafeInteger(cash)) throw new Error('El saldo supera el límite admitido.');
  }
  const pending = [...loans.values()].reduce((sum, loan) => sum + loan.remaining, 0);
  const custody = [...holders.values()].reduce((sum, holder) => sum + holder.balance, 0);
  if (![pending, custody, cash + pending].every(Number.isSafeInteger)) throw new Error('El saldo supera el límite admitido.');
  return { cash, pending, custody, capital: cash + pending, loans, holders };
}
export function append(records, draft) {
  const { type, currency, amount, date, due, person, note, loanId, location } = draft;
  if (!Object.hasOwn(kinds, type) || !currencies.includes(currency)) throw new Error('Elegí un tipo y una moneda válidos.');
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Ingresá un importe mayor a cero, sin separador de miles.');
  if (!validDate(date) || date > day()) throw new Error('Elegí la fecha de hoy o una anterior.');
  if (due && (!validDate(due) || due < date)) throw new Error('El vencimiento debe ser igual o posterior a la fecha del préstamo.');
  if ((type === 'loan' || type === 'openingLoan' || kinds[type].custody) && !person?.trim()) throw new Error('Ingresá el nombre de la persona.');
  const record = { id: globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random(),
    type, currency, amount, date, due: due || '', person: person?.trim() || '', note: note?.trim() || '', loanId: loanId || '' };
  if (cashMovement(type)) {
    if (location !== undefined && !Object.hasOwn(locationLabels, location)) throw new Error('Elegí una ubicación válida.');
    record.location = currency === 'USD' ? location ?? 'safe' : 'safe';
  }
  if (type === 'payment') {
    const loan = records.find(item => item.id === loanId && ['loan', 'openingLoan'].includes(item.type) && item.currency === currency);
    if (!loan) throw new Error('Elegí un préstamo pendiente.');
    record.person = loan.person;
  }
  const updated = [...records, record];
  ledger(updated, currency, undefined, true);
  return updated;
}
export function reviseCustody(records, original, date = null) {
  const record = records.find(item => item.id === original.id);
  if (!record || !kinds[record.type]?.custody) throw new Error('El movimiento ya no está disponible.');
  if (record.date !== original.date || record.amount !== original.amount || record.type !== original.type
      || record.person !== original.person || record.currency !== original.currency) {
    throw new Error('El movimiento cambió. Volvé a abrirlo antes de corregirlo.');
  }
  if (date !== null && (!validDate(date) || date > day())) throw new Error('Elegí la fecha de hoy o una anterior.');
  const next = date === null ? records.filter(item => item.id !== record.id)
    : records.map(item => item.id === record.id ? { ...item, date } : item);
  try {
    ledger(next, record.currency);
  } catch (error) {
    if (error.message.startsWith('La devolución supera')) {
      throw new Error('La corrección dejaría una devolución sin fondos suficientes en la fecha en que se registró.');
    }
    throw error;
  }
  return next;
}
export function summary(records, currency, person) {
  const items = ordered(records).filter(record => record.currency === currency && kinds[record.type].custody
    && personKey(record.person) === personKey(person));
  const total = ledger(records, currency).holders.get(personKey(person))?.balance ?? 0;
  return ['SAVITTAL · Resumen de custodia', 'Titular: ' + person, 'Moneda: ' + currency,
    'Al ' + dateLabel(day(), true), '',
    ...items.map(record => dateLabel(record.date) + ' · ' + kinds[record.type].label + ': '
      + (record.type === 'custodyIn' ? '+ ' : '− ') + money(record.amount, currency)),
    '', 'Saldo en custodia: ' + money(total, currency)].join('\n');
}
