// Espace commun (Supabase, offre gratuite). Seuls : nom du projet, lien, commande, avancement, livraison.
// Aucune donnée client ici. L'accès est limité par RLS aux e-mails de la table jitalcrm_membres.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const SKEY = 'jitalcrm.commun.session';
let sess = null;
try { sess = JSON.parse(sessionStorage.getItem(SKEY) || 'null'); } catch { sess = null; }

const save = (s) => { sess = s; if (s) sessionStorage.setItem(SKEY, JSON.stringify(s)); else sessionStorage.removeItem(SKEY); };
const base = () => SUPABASE_URL.replace(/\/$/, '');
const hdr = (tok) => ({ apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + (tok || SUPABASE_ANON_KEY), 'Content-Type': 'application/json' });

export const configured = () => !!(SUPABASE_URL && SUPABASE_ANON_KEY);
export const email = () => sess?.email || '';
export const connected = () => !!sess?.access_token;

async function auth(path, body) {
  const r = await fetch(base() + '/auth/v1/' + path, { method: 'POST', headers: hdr(), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = String(j.msg || j.error_description || j.message || '');
    throw new Error(/invalid login/i.test(m) ? 'E-mail ou mot de passe incorrect.' : /not confirmed/i.test(m) ? 'E-mail pas encore confirmé.' : /signups? not allowed/i.test(m) ? 'Les inscriptions sont fermées : demandez votre accès à Younes.' : 'Connexion refusée.');
  }
  return j;
}
function keep(j, mail) {
  if (!j.access_token) return false;
  save({ access_token: j.access_token, refresh_token: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000 - 60000, email: j.user?.email || mail });
  return true;
}
// Identifiant (prénom) ou e-mail -> e-mail de connexion.
export const identToEmail = (t) => {
  t = String(t || '').trim();
  if (t.includes('@')) return t;
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '') + '@membres.jital.example';
};
export async function login(ident, pw) { const mail = identToEmail(ident); keep(await auth('token?grant_type=password', { email: mail, password: pw }), mail); }
export async function signup(mail, pw) {
  const j = await auth('signup', { email: mail, password: pw });
  return keep(j, mail) ? 'ok' : 'confirm'; // 'confirm' : un e-mail de confirmation a été envoyé
}
export const logout = () => save(null);

async function token() {
  if (!sess) throw new Error('NON_CONNECTE');
  if (Date.now() > sess.exp) {
    try { keep(await auth('token?grant_type=refresh_token', { refresh_token: sess.refresh_token }), sess.email); } catch { save(null); throw new Error('NON_CONNECTE'); }
  }
  return sess.access_token;
}
async function rest(path, opt = {}) {
  const r = await fetch(base() + '/rest/v1/' + path, { ...opt, headers: { ...hdr(await token()), ...(opt.headers || {}) } });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || 'Erreur ' + r.status); }
  return r.status === 204 ? null : r.json().catch(() => null);
}

export const list = () => rest('jitalcrm_projets?select=*&order=maj_le.desc');
export const upsertIgnore = (rows) => rest('jitalcrm_projets', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) });
export const update = (id, patch, par) => rest('jitalcrm_projets?id=eq.' + encodeURIComponent(id), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...patch, maj_par: par || null, maj_le: new Date().toISOString() }) });
export const remove = (id) => rest('jitalcrm_projets?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: { Prefer: 'return=minimal' } });

// Un projet local conclu -> ligne partagée (uniquement les champs autorisés).
export const toRow = (p, par) => ({ id: p.id, nom: p.nom, lien: p.url || null, commande: p.commande || 'aucune', etape: p.etape || 'brief', livraison: p.livraison || 'a_livrer', maj_par: par || null });

// ---- Invitations (lien personnel à usage unique, envoyé sur WhatsApp) ----
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
export async function creerInvitation(prenom, par, jours = 7) {
  const a = new Uint8Array(24); crypto.getRandomValues(a);
  const token = [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
  await rest('jitalcrm_invitations', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ token_hash: await sha(token), prenom, expire_le: new Date(Date.now() + jours * 864e5).toISOString(), cree_par: par || null }) });
  return token;
}
async function fn(body) {
  const r = await fetch(base() + '/functions/v1/jital-invitation', { method: 'POST', headers: hdr(), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erreur || 'Invitation impossible.');
  return j;
}
export const verifierInvitation = (token) => fn({ action: 'verifier', token });
export const rejoindre = (prenom, motDePasse) => fn({ action: 'rejoindre', prenom, motDePasse });
export async function accepterInvitation(token, motDePasse) { const { email: mail } = await fn({ action: 'creer', token, motDePasse }); await login(mail, motDePasse); return mail; }

// ---- Présence (qui est en ligne) : un battement toutes les 20 s ; « en ligne » = vu il y a moins de 60 s ----
export async function monPrenom() { const r = await rest('jitalcrm_membres?select=prenom&email=eq.' + encodeURIComponent(sess.email)); return r?.[0]?.prenom || null; }
export const battement = (prenom) => rest('jitalcrm_presence', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ email: String(sess.email).toLowerCase(), prenom, vu_le: new Date().toISOString() }) });
export const presences = () => rest('jitalcrm_presence?select=prenom,vu_le');

// ---- Copie chiffrée de l'espace privé (illisible sans le mot de passe ; visible seulement par son propriétaire) ----
export const coffreLire = async () => (await rest('jitalcrm_coffres?select=ident,blob,maj_le&email=eq.' + encodeURIComponent(sess.email)))?.[0] || null;
export const coffreEcrire = (ident, blob) => rest('jitalcrm_coffres', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ email: sess.email, ident, blob, maj_le: new Date().toISOString() }) });
