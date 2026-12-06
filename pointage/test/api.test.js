'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_FILE = path.join(os.tmpdir(), `pointage-test-${process.pid}.json`);
process.env.ADMIN_PASSWORD = 'secret-test';
process.env.AUTO_DAYS = '0,1,2,3,4,5,6';
const { server } = require('../server');

let base;
const adminAuth = 'Basic ' + Buffer.from('admin:secret-test').toString('base64');
const call = async (method, url, body, auth) => {
  const r = await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: adminAuth } : {}) },
    body: body && JSON.stringify(body),
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
};

test.before(() => new Promise(r => server.listen(0, () => { base = `http://localhost:${server.address().port}`; r(); })));
test.after(() => server.close());

test('parcours complet : arrivée, déjeuner, départ, rapport, CSV', async () => {
  assert.strictEqual((await call('GET', '/api/admin/users')).status, 401);
  const created = await call('POST', '/api/admin/users', { name: 'Awa Test', pin: '1234' }, true);
  assert.strictEqual(created.status, 201);
  const id = created.body.id;

  const bad = await call('POST', '/api/punch', { userId: id, pin: '0000', type: 'arrivee' });
  assert.strictEqual(bad.status, 403);

  // ordre imposé
  assert.strictEqual((await call('POST', '/api/punch', { userId: id, pin: '1234', type: 'depart' })).status, 409);
  for (const type of ['arrivee', 'pause_debut', 'pause_fin', 'depart']) {
    assert.strictEqual((await call('POST', '/api/punch', { userId: id, pin: '1234', type })).status, 201, type);
  }
  assert.strictEqual((await call('POST', '/api/punch', { userId: id, pin: '1234', type: 'arrivee' })).status, 409);

  const st = await call('GET', `/api/status?userId=${id}`);
  assert.deepStrictEqual(st.body.allowed, []);
  assert.strictEqual(st.body.events.length, 4);

  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date()).slice(0, 7);
  const rep = await call('GET', `/api/admin/report?month=${month}`, null, true);
  assert.strictEqual(rep.body[0].days[0].complete, true);

  const csv = await call('GET', `/api/admin/export.csv?month=${month}`, null, true);
  assert.match(csv.body, /Awa Test;/);
  assert.match(csv.body, /TOTAL/);
});

test('correction manuelle : motif obligatoire, suppression conservée en audit', async () => {
  const users = (await call('GET', '/api/admin/users', null, true)).body;
  const id = users[0].id;
  const noReason = await call('POST', '/api/admin/events', { userId: id, type: 'arrivee', datetime: '2026-01-05T08:30', reason: '' }, true);
  assert.strictEqual(noReason.status, 400);
  const ok = await call('POST', '/api/admin/events', { userId: id, type: 'arrivee', datetime: '2026-01-05T08:30', reason: 'oubli de pointage' }, true);
  assert.strictEqual(ok.status, 201);
  const rep = (await call('GET', '/api/admin/report?month=2026-01', null, true)).body;
  const ev = rep[0].days[0].events[0];
  assert.strictEqual(ev.manual, true);
  assert.strictEqual(ev.time, '08:30');
  assert.strictEqual((await call('DELETE', `/api/admin/events/${ev.id}`, { reason: 'erreur' }, true)).status, 200);
  assert.strictEqual((await call('GET', '/api/admin/report?month=2026-01', null, true)).body[0].days.length, 0);
});

test('blocage après 5 codes faux', async () => {
  const id = (await call('GET', '/api/users')).body[0].id;
  let last;
  for (let i = 0; i < 6; i++) last = await call('POST', '/api/punch', { userId: id, pin: '9999', type: 'arrivee' });
  assert.strictEqual(last.status, 429);
});

test('arrivée automatique : jeton, idempotence, journée déjà pointée', async () => {
  const created = await call('POST', '/api/admin/users', { name: 'Poste Auto', pin: '4321' }, true);
  const id = created.body.id;
  assert.strictEqual((await call('POST', '/api/auto-arrival', { token: 'x'.repeat(30) })).status, 403);
  const { body: { token } } = await call('POST', `/api/admin/users/${id}/token`, null, true);
  assert.ok(token.length >= 20);

  const first = await call('POST', '/api/auto-arrival', { token });
  assert.strictEqual(first.status, 201);
  assert.strictEqual(first.body.recorded, true);
  const again = await call('POST', '/api/auto-arrival', { token });
  assert.strictEqual(again.body.recorded, false);   // redémarrage en cours de journée : rien de plus

  const st = await call('GET', `/api/status?userId=${id}`);
  assert.deepStrictEqual(st.body.allowed, ['pause_debut', 'depart']);   // la suite se pointe normalement
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date()).slice(0, 7);
  const rep = (await call('GET', `/api/admin/report?month=${month}`, null, true)).body.find(r => r.userId === id);
  assert.strictEqual(rep.days[0].events[0].auto, true);

  // nouveau jeton : l'ancien est révoqué
  await call('POST', `/api/admin/users/${id}/token`, null, true);
  assert.strictEqual((await call('POST', '/api/auto-arrival', { token })).status, 403);
});
