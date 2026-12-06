'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parisToTs, dayKey, nextTypes, computeDay } = require('../lib');

const ev = (type, local) => ({ type, ts: parisToTs(local) });

test('conversion heure de Paris : hiver (UTC+1) et été (UTC+2)', () => {
  assert.strictEqual(new Date(parisToTs('2026-12-07T08:30')).toISOString(), '2026-12-07T07:30:00.000Z');
  assert.strictEqual(new Date(parisToTs('2026-07-07T08:30')).toISOString(), '2026-07-07T06:30:00.000Z');
});

test('dayKey utilise le jour de Paris, pas celui d UTC', () => {
  assert.strictEqual(dayKey(Date.parse('2026-12-07T23:30:00Z')), '2026-12-08');
});

test('enchaînement des actions permises', () => {
  assert.deepStrictEqual(nextTypes([]), ['arrivee']);
  assert.deepStrictEqual(nextTypes([{ type: 'arrivee' }]), ['pause_debut', 'depart']);
  assert.deepStrictEqual(nextTypes([{ type: 'arrivee' }, { type: 'pause_debut' }]), ['pause_fin']);
  assert.deepStrictEqual(nextTypes([{ type: 'depart' }]), []);
});

test('journée complète avec déjeuner : 8h30-12h15 / 13h15-17h45 = 9h15 de travail', () => {
  const r = computeDay([
    ev('arrivee', '2026-12-07T08:30'), ev('pause_debut', '2026-12-07T12:15'),
    ev('pause_fin', '2026-12-07T13:15'), ev('depart', '2026-12-07T17:45'),
  ]);
  assert.deepStrictEqual(r, { workMin: 225 + 270, pauseMin: 60, complete: true });
});

test('journée sans départ : marquée incomplète', () => {
  const r = computeDay([ev('arrivee', '2026-12-07T08:30'), ev('pause_debut', '2026-12-07T12:00')]);
  assert.strictEqual(r.complete, false);
  assert.strictEqual(r.workMin, 210);
});
