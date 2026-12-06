'use strict';
// Serveur de pointage : aucune dépendance, Node 18+.
// Lancement : ADMIN_PASSWORD=... node server.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { TYPES, dayKey, parisToTs, nextTypes, computeDay } = require('./lib');

// Fichier .env facultatif à côté de server.js (lignes CLE=valeur), utile pour un service Windows.
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}

const PORT = Number(process.env.PORT) || 3000;
// Jours (0 = dimanche ... 6 = samedi) où l'arrivée automatique est acceptée. Défaut : lundi à vendredi.
const AUTO_DAYS = (process.env.AUTO_DAYS || '1,2,3,4,5').split(',').map(Number);
const weekdayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', weekday: 'short' });
const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'pointage.json');
const PUBLIC = path.join(__dirname, 'public');

let ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  ADMIN_PASSWORD = crypto.randomBytes(9).toString('base64url');
  console.log(`ADMIN_PASSWORD absent : mot de passe temporaire pour cette exécution : ${ADMIN_PASSWORD}`);
}

// ---------- stockage (fichier JSON, écriture atomique) ----------
let db = { users: [], events: [] };
if (fs.existsSync(DATA_FILE)) db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

function save() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

const newId = () => crypto.randomBytes(6).toString('hex');
const hashPin = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString('hex');
function pinOk(user, pin) {
  const a = Buffer.from(hashPin(String(pin), user.salt), 'hex');
  return crypto.timingSafeEqual(a, Buffer.from(user.pinHash, 'hex'));
}
function setPin(user, pin) {
  if (!/^\d{4,8}$/.test(String(pin))) throw new HttpError(400, 'Le code doit contenir 4 à 8 chiffres');
  user.salt = crypto.randomBytes(16).toString('hex');
  user.pinHash = hashPin(String(pin), user.salt);
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const liveEvents = (userId) => db.events.filter(e => !e.deleted && (!userId || e.userId === userId));
const dayEvents = (userId, day) =>
  liveEvents(userId).filter(e => dayKey(e.ts) === day).sort((a, b) => a.ts - b.ts);

// ---------- anti force brute sur les codes ----------
const fails = new Map(); // userId -> { n, until }
function checkLock(userId) {
  const f = fails.get(userId);
  if (f && f.until > Date.now()) throw new HttpError(429, 'Trop d\'essais, réessayez dans quelques minutes');
}
function noteFail(userId) {
  const f = fails.get(userId) || { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= 5) { f.until = Date.now() + 5 * 60 * 1000; f.n = 0; }
  fails.set(userId, f);
}

// ---------- utilitaires HTTP ----------
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 10000) { reject(new HttpError(413, 'Requête trop grande')); req.destroy(); } });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new HttpError(400, 'JSON invalide')); } });
  });
}
function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}
function requireAdmin(req, res) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Basic ')) {
    const pass = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
    const a = crypto.createHash('sha256').update(pass).digest();
    const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
    if (crypto.timingSafeEqual(a, b)) return true;
  }
  res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Pointage - administration", charset="UTF-8"' });
  res.end('Authentification requise');
  return false;
}

// ---------- rapport mensuel ----------
function monthReport(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new HttpError(400, 'Mois invalide (AAAA-MM)');
  const fmtTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
  return db.users.map(u => {
    const byDay = new Map();
    for (const e of liveEvents(u.id)) {
      const d = dayKey(e.ts);
      if (d.startsWith(month)) (byDay.get(d) || byDay.set(d, []).get(d)).push(e);
    }
    const days = [...byDay.entries()].sort().map(([day, evs]) => {
      evs.sort((a, b) => a.ts - b.ts);
      return {
        day, ...computeDay(evs),
        events: evs.map(e => ({ id: e.id, type: e.type, time: fmtTime.format(new Date(e.ts)), manual: !!e.manual, auto: !!e.auto, reason: e.reason || '' })),
      };
    });
    return { userId: u.id, name: u.name, active: u.active, totalMin: days.reduce((s, d) => s + d.workMin, 0), days };
  });
}

const fmtHM = (min) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise l'injection de formule Excel
  return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
function monthCsv(month) {
  const rows = [['Salarié', 'Date', 'Arrivée', 'Début déjeuner', 'Retour déjeuner', 'Départ', 'Temps travaillé', 'Pause', 'Journée complète', 'Correction manuelle']];
  for (const r of monthReport(month)) {
    for (const d of r.days) {
      const times = {};
      for (const e of d.events) times[e.type] = e.time;
      rows.push([r.name, d.day, times.arrivee || '', times.pause_debut || '', times.pause_fin || '', times.depart || '',
        fmtHM(d.workMin), fmtHM(d.pauseMin), d.complete ? 'oui' : 'non', d.events.some(e => e.manual) ? 'oui' : 'non']);
    }
    rows.push([r.name, 'TOTAL', '', '', '', '', fmtHM(r.totalMin), '', '', '']);
  }
  return '﻿' + rows.map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

// ---------- routes ----------
async function route(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;

  // Pages statiques
  if (m === 'GET' && (p === '/' || p === '/index.html')) return serveFile(res, 'index.html');
  if (m === 'GET' && p === '/admin') { if (!requireAdmin(req, res)) return; return serveFile(res, 'admin.html'); }

  // Côté salarié
  if (m === 'GET' && p === '/api/users') {
    return send(res, 200, db.users.filter(u => u.active).map(u => ({ id: u.id, name: u.name })));
  }
  if (m === 'GET' && p === '/api/status') {
    const user = db.users.find(u => u.id === url.searchParams.get('userId') && u.active);
    if (!user) throw new HttpError(404, 'Salarié inconnu');
    const evs = dayEvents(user.id, dayKey(Date.now()));
    return send(res, 200, { allowed: nextTypes(evs), events: evs.map(e => ({ type: e.type, ts: e.ts })) });
  }
  if (m === 'POST' && p === '/api/punch') {
    const { userId, pin, type } = await readBody(req);
    const user = db.users.find(u => u.id === userId && u.active);
    if (!user) throw new HttpError(404, 'Salarié inconnu');
    checkLock(user.id);
    if (!pin || !pinOk(user, pin)) { noteFail(user.id); throw new HttpError(403, 'Code incorrect'); }
    fails.delete(user.id);
    const ts = Date.now();
    const evs = dayEvents(user.id, dayKey(ts));
    if (!TYPES.includes(type) || !nextTypes(evs).includes(type)) throw new HttpError(409, 'Action impossible à ce stade de la journée');
    const event = { id: newId(), userId: user.id, type, ts };
    db.events.push(event); save();
    return send(res, 201, { ok: true, ts, type });
  }

  // Arrivée automatique, appelée par le poste de travail à l'ouverture de session Windows.
  // Elle n'enregistre rien si la journée a déjà un pointage (redémarrage en cours de journée).
  if (m === 'POST' && p === '/api/auto-arrival') {
    const { token } = await readBody(req);
    const h = typeof token === 'string' && token.length >= 20 ? sha256(token) : null;
    const user = h && db.users.find(u => u.active && u.tokenHash && crypto.timingSafeEqual(Buffer.from(u.tokenHash), Buffer.from(h)));
    if (!user) throw new HttpError(403, 'Jeton invalide');
    const ts = Date.now();
    if (!AUTO_DAYS.includes(WEEKDAY[weekdayFmt.format(new Date(ts))])) return send(res, 200, { recorded: false, reason: 'jour non travaillé' });
    if (dayEvents(user.id, dayKey(ts)).length) return send(res, 200, { recorded: false, reason: 'déjà pointé aujourd\'hui' });
    db.events.push({ id: newId(), userId: user.id, type: 'arrivee', ts, auto: true });
    save();
    return send(res, 201, { recorded: true, ts });
  }

  // Côté administration
  if (p.startsWith('/api/admin/')) {
    if (!requireAdmin(req, res)) return;
    if (m === 'GET' && p === '/api/admin/users') {
      return send(res, 200, db.users.map(({ id, name, active }) => ({ id, name, active })));
    }
    if (m === 'POST' && p === '/api/admin/users') {
      const { name, pin } = await readBody(req);
      if (typeof name !== 'string' || !name.trim() || name.length > 80) throw new HttpError(400, 'Nom invalide');
      const user = { id: newId(), name: name.trim(), active: true };
      setPin(user, pin); db.users.push(user); save();
      return send(res, 201, { id: user.id });
    }
    let mm;
    if (m === 'PATCH' && (mm = p.match(/^\/api\/admin\/users\/(\w+)$/))) {
      const user = db.users.find(u => u.id === mm[1]);
      if (!user) throw new HttpError(404, 'Salarié inconnu');
      const body = await readBody(req);
      if (body.pin !== undefined) setPin(user, body.pin);
      if (typeof body.active === 'boolean') user.active = body.active;
      save(); return send(res, 200, { ok: true });
    }
    if (m === 'POST' && (mm = p.match(/^\/api\/admin\/users\/(\w+)\/token$/))) {
      const user = db.users.find(u => u.id === mm[1]);
      if (!user) throw new HttpError(404, 'Salarié inconnu');
      const token = crypto.randomBytes(24).toString('base64url'); // affiché une seule fois, seul son hachage est conservé
      user.tokenHash = sha256(token); save();
      return send(res, 200, { token });
    }
    if (m === 'GET' && p === '/api/admin/report') return send(res, 200, monthReport(url.searchParams.get('month') || ''));
    if (m === 'GET' && p === '/api/admin/export.csv') {
      const month = url.searchParams.get('month') || '';
      return send(res, 200, monthCsv(month), {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="pointage-${month}.csv"`,
      });
    }
    if (m === 'POST' && p === '/api/admin/events') {
      const { userId, type, datetime, reason } = await readBody(req);
      if (!db.users.some(u => u.id === userId)) throw new HttpError(404, 'Salarié inconnu');
      if (!TYPES.includes(type)) throw new HttpError(400, 'Type invalide');
      if (typeof reason !== 'string' || reason.trim().length < 3) throw new HttpError(400, 'Un motif est obligatoire');
      let ts; try { ts = parisToTs(String(datetime)); } catch (e) { throw new HttpError(400, e.message); }
      db.events.push({ id: newId(), userId, type, ts, manual: true, reason: reason.trim().slice(0, 200), createdAt: Date.now() });
      save(); return send(res, 201, { ok: true });
    }
    if (m === 'DELETE' && (mm = p.match(/^\/api\/admin\/events\/(\w+)$/))) {
      const ev = db.events.find(e => e.id === mm[1] && !e.deleted);
      if (!ev) throw new HttpError(404, 'Événement introuvable');
      const { reason } = await readBody(req);
      if (typeof reason !== 'string' || reason.trim().length < 3) throw new HttpError(400, 'Un motif est obligatoire');
      ev.deleted = true; ev.deletedReason = reason.trim().slice(0, 200); ev.deletedAt = Date.now();
      save(); return send(res, 200, { ok: true });
    }
  }
  throw new HttpError(404, 'Introuvable');
}

function serveFile(res, name) {
  const file = path.join(PUBLIC, name);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  route(req, res).catch(err => {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error(err); send(res, 500, { error: 'Erreur interne' });
  });
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Pointage : http://localhost:${PORT}  (administration : /admin)`));
}
module.exports = { server };
