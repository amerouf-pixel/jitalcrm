// Sauvegarde sur le Drive PERSONNEL de chacun (dossier caché de l'application, scope « drive.appdata »).
// Seul le coffre déjà chiffré est envoyé : Google ne voit jamais les données en clair.
import { GOOGLE_CLIENT_ID } from './config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const KEY = 'jitalcrm.googleClientId';
let token = null, tokenExp = 0, gis = null;

export const getClientId = () => localStorage.getItem(KEY) || GOOGLE_CLIENT_ID;
export const setClientId = (v) => (v ? localStorage.setItem(KEY, v.trim()) : localStorage.removeItem(KEY));

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return (gis ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = res;
    s.onerror = () => { gis = null; rej(new Error('Connexion à Google impossible (réseau ?).')); };
    document.head.append(s);
  }));
}
export async function getToken() {
  if (token && Date.now() < tokenExp) return token;
  const id = getClientId();
  if (!id) throw new Error('NO_CLIENT_ID');
  await loadGis();
  return new Promise((res, rej) => {
    const tc = window.google.accounts.oauth2.initTokenClient({
      client_id: id, scope: SCOPE,
      callback: (r) => { if (r.error) return rej(new Error(r.error)); token = r.access_token; tokenExp = Date.now() + ((r.expires_in || 3600) - 60) * 1000; res(token); },
      error_callback: (e) => rej(new Error(e?.type === 'popup_closed' ? 'Connexion annulée.' : 'Connexion Google refusée.')),
    });
    tc.requestAccessToken();
  });
}
async function api(path, opts = {}) {
  const t = await getToken();
  const r = await fetch('https://www.googleapis.com' + path, { ...opts, headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) } });
  if (r.status === 401) token = null;
  if (!r.ok) throw new Error('Drive : erreur ' + r.status);
  return r;
}
const fname = (vid) => `jitalcrm-${vid.slice(0, 16)}.json`;
async function findFile(name) {
  const q = encodeURIComponent(`name='${name}' and trashed=false`);
  const r = await api(`/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)`);
  return (await r.json()).files?.[0] || null;
}
// Envoie le coffre chiffré, puis le relit pour vérifier qu'il est identique.
export async function saveVault(vid, text) {
  const name = fname(vid), ex = await findFile(name), b = 'jital' + Math.random().toString(36).slice(2);
  const meta = ex ? { name } : { name, parents: ['appDataFolder'] };
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${b}--`;
  const r = await api(`/upload/drive/v3/files${ex ? '/' + ex.id : ''}?uploadType=multipart&fields=id`, { method: ex ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
  const { id } = await r.json();
  const back = await (await api(`/drive/v3/files/${id}?alt=media`)).text();
  if (back !== text) throw new Error('Vérification de la sauvegarde échouée : rien n\'a été supprimé.');
  return id;
}
export async function loadVault(vid) {
  const f = await findFile(fname(vid));
  return f ? (await api(`/drive/v3/files/${f.id}?alt=media`)).text() : null;
}
