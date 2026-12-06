'use strict';
// Fonctions pures : calcul des journées et conversion de fuseau horaire.
const TZ = 'Europe/Paris';

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

const TYPES = ['arrivee', 'pause_debut', 'pause_fin', 'depart'];

function dayKey(ts) { return dayFmt.format(new Date(ts)); }

function tzOffset(ts) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ts / 1000) * 1000;
}

// "2026-12-07T08:30" (heure de Paris) -> timestamp UTC en ms
function parisToTs(local) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) throw new Error('Format de date invalide');
  const guess = Date.parse(local + ':00Z');
  if (Number.isNaN(guess)) throw new Error('Date invalide');
  let ts = guess - tzOffset(guess);
  ts = guess - tzOffset(ts);
  return ts;
}

// Actions permises après le dernier événement de la journée.
function nextTypes(dayEvents) {
  const last = dayEvents.length ? dayEvents[dayEvents.length - 1].type : null;
  switch (last) {
    case null: return ['arrivee'];
    case 'arrivee': return ['pause_debut', 'depart'];
    case 'pause_debut': return ['pause_fin'];
    case 'pause_fin': return ['pause_debut', 'depart'];
    default: return [];
  }
}

// Durées en minutes pour une liste d'événements d'un même jour, triée.
function computeDay(events) {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  let workMs = 0, pauseMs = 0, workStart = null, pauseStart = null;
  for (const e of sorted) {
    if (e.type === 'arrivee' || e.type === 'pause_fin') {
      if (e.type === 'pause_fin' && pauseStart !== null) { pauseMs += e.ts - pauseStart; pauseStart = null; }
      workStart = e.ts;
    } else if (e.type === 'pause_debut' || e.type === 'depart') {
      if (workStart !== null) { workMs += e.ts - workStart; workStart = null; }
      if (e.type === 'pause_debut') pauseStart = e.ts;
    }
  }
  const last = sorted.length ? sorted[sorted.length - 1].type : null;
  return {
    workMin: Math.round(workMs / 60000),
    pauseMin: Math.round(pauseMs / 60000),
    complete: last === 'depart',
  };
}

module.exports = { TZ, TYPES, dayKey, parisToTs, nextTypes, computeDay };
