import { deriveKey, newSalt, encryptJson, decryptJson, sha256Hex } from './crypto.js';
import { ico } from './icons.js';
import { APP_NAME } from './config.js';
import * as drive from './drive.js';
import * as commun from './commun.js';

/* ------------------------------------------------------------------ *
 *  JITAL — CRM privé. Un coffre chiffré PAR personne (Andy, Francesca,
 *  Younes…) : chacun est l'administrateur de son compte, personne ne peut
 *  ouvrir le compte d'un autre.
 * ------------------------------------------------------------------ */

const VAULTS_KEY = 'jitalcrm.vaults.v1';
const $ = (s, r = document) => r.querySelector(s);

// ---------- utilitaires ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
// Bouton-icône métallique (infobulle = explication). ia = même chose en lien.
const ib = (icon, label, onclick, cls = '') => h('button', { class: 'ib ' + cls, type: 'button', title: label, 'aria-label': label, onclick }, ico(icon));
const ia = (icon, label, href, cls = '', ext = false) => h('a', { class: 'ib ' + cls, title: label, 'aria-label': label, href, target: ext ? '_blank' : null, rel: ext ? 'noopener noreferrer' : null }, ico(icon));

const uid = () => crypto.randomUUID();
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const fmtDate = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtMoney = (n) => (n || n === 0 ? Math.round(Number(n)).toLocaleString('fr-FR') + ' FCFA' : '—');
const initials = (c) => ((c.prenom || '?')[0] + ((c.nom || '')[0] || '')).toUpperCase();
const fullName = (c) => [c.prenom, c.nom].filter(Boolean).join(' ') || 'Sans nom';
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function safeUrl(u) {
  if (!u) return null;
  const t = /^https?:\/\//i.test(u) ? u : 'https://' + u;
  try { const x = new URL(t); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
}
const hostOf = (u) => u.replace(/^https?:\/\//i, '').replace(/\/$/, '');
const digits = (t) => (t || '').replace(/[^\d+]/g, '');
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 3200);
}

const STATUTS = [{ v: 'prep', l: 'En préparation' }, { v: 'exp', l: 'Expédiée' }, { v: 'liv', l: 'Livrée' }, { v: 'pb', l: 'Problème / retard' }];
const statutLabel = (v) => (STATUTS.find((s) => s.v === v) || STATUTS[0]).l;
const CLIENT_STATUTS = ['Prospect', 'Client', 'VIP', 'Inactif'];
const DEVIS_STATUTS = { brouillon: 'Brouillon', envoye: 'Envoyé', accepte: 'Accepté', refuse: 'Refusé' };
const PROJET_STATUTS = { a_chiffrer: 'À chiffrer', devis: 'Devis envoyé', conclu: 'Conclu' };
// Suivi d'un projet : commande, avancement, livraison (seul le NOM du projet compte : pas de données client).
const ETAPES = [{ v: 'brief', l: 'Brief', ic: 'pen' }, { v: 'maquette', l: 'Maquette', ic: 'layers' }, { v: 'dev', l: 'Développement', ic: 'calc' }, { v: 'ligne', l: 'En ligne', ic: 'globe' }, { v: 'livre', l: 'Livré', ic: 'check' }];
const COMMANDES = { aucune: 'Pas de commande', passee: 'Commande passée', acompte: 'Acompte reçu', soldee: 'Payé en totalité' };
const LIVRAISONS = { a_livrer: 'À livrer', en_cours: 'Livraison en cours', livree: 'Livré au client' };

const DEFAULT_TEMPLATES = [
  { id: 't1', ic: 'check', titre: 'Confirmation de commande', texte: 'Bonjour {prenom}, merci pour votre commande n°{commande} ! Je la prépare avec soin et reviens vers vous dès son expédition. — {signature}' },
  { id: 't2', ic: 'truck', titre: 'Suivi de livraison', texte: 'Bonjour {prenom}, votre commande n°{commande} est en route. Suivi : {suivi}. Livraison prévue : {livraison}. — {signature}' },
  { id: 't3', ic: 'star', titre: 'Après livraison', texte: 'Bonjour {prenom}, votre commande n°{commande} a bien été livrée. Tout est conforme ? N\'hésitez pas à me dire ce que vous en pensez. — {signature}' },
];
// Grille « 10JITAL — Packs Gabon, prix clients » (v2). Prix en FCFA, modifiables dans « Mes tarifs ».
const DEFAULT_CATALOGUE = () => ({
  v: 2, valide: true, appsAjoutees: true, tarifsV: 3, majLe: '2026-12-12', modifGratuites: 1, prixModif: 2000,
  entreprise: { nom: '10JITAL', contact: 'Casablanca • Libreville' },
  acomptePct: 0, validiteJours: 30,
  conditionPaiement: 'Vous ne payez que si vous êtes satisfait.',
  formules: [
    { id: 'p1', ic: 'globe', nom: 'Pack 1 – Landing Page', contenu: 'photos + prix, bouton WhatsApp', prix: 75000, pagesMin: 1, pagesMax: 1, hebAn1: 15000, hebAn2: 15000, delai: 0 },
    { id: 'p2', ic: 'layers', nom: 'Pack 2 – Site Vitrine', contenu: 'Accueil, Produits, À propos, Contact', prix: 120000, pagesMin: 3, pagesMax: 5, hebAn1: 24000, hebAn2: 25000, delai: 0 },
    { id: 'p3', ic: 'cart', nom: 'Pack 3 – Boutique en ligne', contenu: 'Catalogue + panier, commande via WhatsApp', prix: 200000, pagesMin: 0, pagesMax: 0, hebAn1: 33000, hebAn2: 35000, delai: 0 },
    { id: 'p4', ic: 'star', nom: 'Pack 4 – Site Premium', contenu: 'Pack 3 + blog + galerie + référencement Google inclus', prix: 300000, pagesMin: 0, pagesMax: 0, hebAn1: 42000, hebAn2: 45000, delai: 0, seoInclus: true },
  { id: 'a1', ic: 'globe', appli: true, nom: 'Appli 1 – Web seule / Vitrine', contenu: 'le client regarde le catalogue, clique sur le bouton WhatsApp et commande en parlant à quelqu\'un sur WhatsApp', prix: 300000, prixDh: 5000, pagesMin: 0, pagesMax: 0, hebAn1: 0, hebAn2: 0, delai: 0 },
  { id: 'a2', ic: 'cart', appli: true, nom: 'Appli 2 – Réservation / Commande', contenu: 'le client cherche, met dans le panier, met son nom et son adresse, choisit livraison ou retrait, clique sur Commander. Paiement à côté : espèces ou transfert', prix: 550000, prixDh: 9000, pagesMin: 0, pagesMax: 0, hebAn1: 0, hebAn2: 0, delai: 0 },
  { id: 'a3', ic: 'star', appli: true, nom: 'Appli 3 – Complète avec paiement', contenu: 'tout du Pack 2 + paiement en ligne dans l\'appli (Airtel Money / Moov Money / carte) + suivi : Reçue > Préparée > En livraison > Livrée', prix: 900000, prixDh: 15000, pagesMin: 0, pagesMax: 0, hebAn1: 0, hebAn2: 0, delai: 0 },
  ],
  options: [{ id: 'seo', seo: true, nom: 'Référencement SEO (pour être trouvé sur Google)', prix: 60000 }],
});
const TEXTE_MODELE = `Bonjour {prenom} 👋

{presentation}

Merci pour votre confiance ! Suite à notre échange, voici votre proposition :

✨ *Ce qui est prévu*
{options}

🎨 Couleurs et style : {couleurs}
🌐 {hebergement}
🔧 {modifications}

💰 *Prix du site : {total}*
✅ {paiement}

⏳ Cette offre est valable jusqu'au {validite}.

Une question ? Répondez simplement à ce message, je suis là pour vous accompagner.

À très bientôt,
*{signature}*
{entreprise}`;
const TOKENS = ['prenom', 'presentation', 'entreprise', 'formule', 'options', 'couleurs', 'hebergement', 'modifications', 'total', 'paiement', 'validite', 'signature'];

// Exemple « traitable » fourni à chaque nouveau compte : informations remplies, SANS prix.
// L'adresse a été vérifiée sur le compte Vercel (projet « gabon-conect-services »).
function exemple() {
  const clientId = uid();
  return {
    client: { id: clientId, exemple: true, prenom: 'Gabon Connect Service', nom: '', telephone: '', email: '', site: 'https://gabon-conect.vercel.app', adresse: 'Gabon', statut: 'Prospect',
      notes: 'EXEMPLE modifiable : complétez les informations, fixez le prix du projet, puis cliquez sur « conclu » quand c\'est vendu. Vous pouvez le supprimer à tout moment.', creeLe: today(), commandes: [], messages: [] },
    projet: { id: uid(), clientId, exemple: true, nom: 'Gabon Connect Service', url: 'https://gabon-conect.vercel.app', statut: 'a_chiffrer', prix: 0, notes: 'Site déjà en ligne sur Vercel.' },
  };
}

// ---------- coffres chiffrés : un par personne ----------
const S = { key: null, salt: null, vid: null, db: null, idleTimer: null, mode: 'login' };
const readVaults = () => { try { return JSON.parse(localStorage.getItem(VAULTS_KEY) || '{}'); } catch { return {}; } };
const writeVaults = (v) => localStorage.setItem(VAULTS_KEY, JSON.stringify(v));
const emptyDb = (prenom, email) => {
  const ex = exemple();
  return {
    compte: { prenom, email, emailVerifie: false, creeLe: today() },
    clients: [ex.client], projets: [ex.projet], devis: [], notes: [], prospects: [],
    templates: structuredClone(DEFAULT_TEMPLATES), catalogue: DEFAULT_CATALOGUE(),
    reglages: { verrouMinutes: 5, driveDernier: null },
  };
};
// Projets de départ de Younes : Gabon Connect Service et Booking Airlines (une seule fois, uniquement pour son compte).
const INFO_PROJET = 'Projet créé et publié sur Vercel. Première étape (Brief) : commande en cours, on attend le retour du client.';
function migrerProjetsBase() {
  const d = S.db; d.reglages ||= {};
  if (d.reglages.projetsBase1 || String(d.compte?.prenom || '').trim().toLowerCase() !== 'younes') return false;
  const base = [
    { nom: 'Gabon Connect Service', url: 'https://gabon-conect.vercel.app', adresse: 'Libreville, Gabon',
      notes: `${INFO_PROJET}\nSite « Gabon Conect Services — la connexion qui vous propulse » : services complets, solutions efficaces, résultats concrets à Libreville, Gabon.\nCode : GitHub amerouf-pixel/gabon-conect-services · Vercel : gabon-conect-services.` },
    { nom: 'Booking Airlines', url: 'https://booking-airlines.vercel.app', adresse: '',
      notes: `${INFO_PROJET}\nCode : GitHub amerouf-pixel/booking-airlines · Vercel : booking-airlines.` },
  ];
  for (const b of base) {
    let p = d.projets.find((x) => (x.nom || '').toLowerCase() === b.nom.toLowerCase()), c = p && d.clients.find((x) => x.id === p.clientId);
    if (!p) {
      c = { id: uid(), prenom: b.nom, nom: '', telephone: '', email: '', site: b.url, adresse: b.adresse, statut: 'Prospect', notes: '', creeLe: today(), commandes: [], messages: [] };
      d.clients.push(c); p = { id: uid(), clientId: c.id, nom: b.nom, prix: 0, statut: 'a_chiffrer' }; d.projets.push(p);
    }
    Object.assign(p, { exemple: false, url: b.url, statut: p.statut === 'conclu' ? 'conclu' : 'a_chiffrer', etape: 'brief', commande: 'passee', livraison: 'a_livrer', notes: b.notes });
    if (c) Object.assign(c, { exemple: false, site: b.url, adresse: c.adresse || b.adresse, notes: b.notes });
  }
  d.reglages.projetsBase1 = true; return true;
}
function normalizeDb() {
  const d = S.db;
  d.clients ||= []; d.projets ||= []; d.devis ||= []; d.notes ||= []; d.prospects ||= [];
  d.templates ||= structuredClone(DEFAULT_TEMPLATES); d.catalogue ||= DEFAULT_CATALOGUE();
  if (d.catalogue.v !== 2 && !d.catalogue.valide) d.catalogue = DEFAULT_CATALOGUE();
  if (d.catalogue.tarifsV !== 3) {
    const nv = DEFAULT_CATALOGUE();
    for (const f of nv.formules.filter((x) => !x.appli)) { const e = d.catalogue.formules.find((x) => x.id === f.id); if (e) Object.assign(e, { hebAn1: f.hebAn1, hebAn2: f.hebAn2 }); }
    Object.assign(d.catalogue, { tarifsV: 3, majLe: nv.majLe, modifGratuites: 1, prixModif: 2000 });
  }
  if (!d.catalogue.appsAjoutees) { for (const f of DEFAULT_CATALOGUE().formules.filter((x) => x.appli)) if (!d.catalogue.formules.some((x) => x.id === f.id)) d.catalogue.formules.push(f); d.catalogue.appsAjoutees = true; }
  d.reglages ||= { verrouMinutes: 5 }; d.compte ||= { prenom: '', email: '', emailVerifie: false };
}
async function persist() {
  const blob = await encryptJson(S.key, S.db);
  const v = readVaults(); v[S.vid] = { v: 1, salt: S.salt, ...blob }; writeVaults(v);
  planPousser();
}
// Copie chiffrée dans l'espace de l'équipe : on retrouve son compte sur n'importe quel appareil (iPhone, PC…).
let pousserT = null;
function planPousser() { clearTimeout(pousserT); pousserT = setTimeout(pousserCoffre, 2500); }
const stampKey = () => 'jitalcrm.sync.' + S.vid;
async function pousserCoffre() {
  if (!S.vid || !S.ident || !commun.connected()) return;
  try { const blob = readVaults()[S.vid]; if (!blob) return; await commun.coffreEcrire(S.ident, blob); localStorage.setItem(stampKey(), new Date().toISOString()); } catch { /* hors ligne : au prochain enregistrement */ }
}
async function synchroCoffre() {
  try {
    const r = await commun.coffreLire();
    if (r && r.blob?.salt === S.salt && (!localStorage.getItem(stampKey()) || r.maj_le > localStorage.getItem(stampKey()))) {
      if (localStorage.getItem(stampKey())) { // un autre appareil a une version plus récente : on la reprend
        const db = await decryptJson(S.key, r.blob); S.db = db; normalizeDb();
        const v = readVaults(); v[S.vid] = r.blob; writeVaults(v); localStorage.setItem(stampKey(), r.maj_le); route(); return;
      }
    }
    await pousserCoffre();
  } catch { /* pas de copie distante ou hors ligne */ }
}
// Nouvel appareil : on récupère l'espace chiffré avec le même identifiant et le même mot de passe.
async function restaurerDistant(id, pw) {
  if (!commun.configured()) return false;
  try {
    await commun.login(id, pw); const r = await commun.coffreLire(); if (!r) return false;
    const v = readVaults(); v[await sha256Hex(r.ident)] = r.blob; writeVaults(v);
    await openVault(r.ident, pw); return true;
  } catch { return false; }
}
async function openVault(id, pw) {
  // Tolérant : majuscule/minuscule et espaces (le clavier iPhone met une majuscule au début) ne doivent pas bloquer.
  const base = id.trim(), low = base.toLowerCase(), cap = low.charAt(0).toUpperCase() + low.slice(1);
  const vaults = readVaults(); let derniere = null;
  for (const ident of [...new Set([id, base, low, cap])]) {
    const vid = await sha256Hex(ident), v = vaults[vid]; if (!v) continue;
    for (const mdp of [...new Set([pw, pw.trim()])]) {
      try {
        const key = await deriveKey(ident, mdp, v.salt), db = await decryptJson(key, v);
        Object.assign(S, { key, salt: v.salt, vid, db, ident }); S.pwSaisi = mdp; normalizeDb(); if (migrerProjetsBase()) await persist(); return;
      } catch (e) { derniere = e; }
    }
  }
  throw derniere || new Error('x');
}
async function createVault(id, pw, prenom, email) {
  const vid = await sha256Hex(id);
  if (readVaults()[vid]) throw new Error('Cet identifiant existe déjà sur cet appareil.');
  S.ident = id; S.pwSaisi = pw; S.vid = vid; S.salt = newSalt(); S.key = await deriveKey(id, pw, S.salt); S.db = emptyDb(prenom, email);
  await persist();
}
function lockNow() {
  arreterPresence(); S.pw = null; S.pwSaisi = null; S.ident = null; S.key = null; S.db = null; S.vid = null; clearTimeout(S.idleTimer);
  $('#app').hidden = true; if ($('#dlg').open) $('#dlg').close();
  showLock();
}
function armIdle() {
  clearTimeout(S.idleTimer);
  const m = S.db?.reglages?.verrouMinutes;
  if (m > 0) S.idleTimer = setTimeout(lockNow, m * 60000);
}
['pointerdown', 'keydown', 'touchstart'].forEach((e) => addEventListener(e, () => S.db && armIdle(), { passive: true }));

// ---------- écran de verrouillage ----------
$('#lock-ico').append(h('span', { class: 'ib' }, ico('lock', 36)));
function setMode(m) {
  S.mode = m;
  const create = m === 'create';
  $('#lock-sub').textContent = create ? 'Créez votre espace personnel : votre identifiant, votre mot de passe et votre e-mail.' : 'Espace privé. Entrez votre identifiant et votre mot de passe.';
  $('#lock-btn').replaceChildren(ico(create ? 'check' : 'unlock', 22), h('span', {}, create ? 'Créer mon compte' : 'Déverrouiller'));
  $('#lock-mode').textContent = create ? 'J\'ai déjà un compte' : 'Créer un compte';
  for (const k of ['prenom-wrap', 'email-wrap', 'pw2-wrap']) $('#lock-' + k).hidden = !create;
  $('#lock-prenom').required = $('#lock-email').required = $('#lock-pw2').required = create;
  $('#lock-warn').hidden = !create; $('#lock-forgot').hidden = create; $('#lock-restore').hidden = false;
  $('#lock-pw').autocomplete = create ? 'new-password' : 'current-password';
  $('#lock-err').textContent = '';
}
function showLock() {
  $('#lock').hidden = false;
  $('#lock-form').reset();
  setMode(Object.keys(readVaults()).length ? 'login' : 'create');
  $('#lock-id').focus();
}
$('.lock-links').append(h('button', { class: 'link-btn', type: 'button', id: 'lock-restore' }, 'Restaurer depuis mon Drive'));
$('#lock-mode').addEventListener('click', () => setMode(S.mode === 'create' ? 'login' : 'create'));
$('#lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('#lock-id').value, pw = $('#lock-pw').value, btn = $('#lock-btn'), err = $('#lock-err');
  err.textContent = ''; btn.disabled = true;
  try {
    if (S.mode === 'create') {
      const email = $('#lock-email').value.trim(), prenom = $('#lock-prenom').value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Adresse e-mail invalide.');
      if (pw !== $('#lock-pw2').value) throw new Error('Les deux mots de passe sont différents.');
      if (pw.length < 8) throw new Error('Mot de passe : 8 caractères minimum.');
      if (!(await restaurerDistant(id, pw))) await createVault(id, pw, prenom, email);
    } else {
      await openVault(id, pw).catch(async () => { if (!(await restaurerDistant(id, pw))) throw new Error('Identifiant ou mot de passe incorrect.'); });
    }
    $('#lock').hidden = true; $('#app').hidden = false; armIdle();
    { const inv = sessionStorage.getItem('jital.invit'); if (inv && !/^#\/invitation\//.test(location.hash)) location.hash = inv; }
    S.pw = S.pwSaisi || pw; S.ident = S.ident || id; route(); autoCommun();
  } catch (ex) { err.textContent = ex.message; }
  finally { btn.disabled = false; }
});
// Mot de passe oublié : on ne peut rien récupérer, seulement repartir de zéro (confirmation stricte).
$('#lock-forgot').addEventListener('click', () => {
  const id = $('#lock-id').value.trim();
  if (!id) return ($('#lock-err').textContent = 'Saisissez d\'abord votre identifiant.');
  const rep = prompt(`Mot de passe oublié : les données de « ${id} » ne peuvent pas être récupérées sur cet appareil.\n(Si vous les aviez enregistrées sur votre Drive, utilisez « Restaurer depuis mon Drive ».)\n\nPour effacer ce compte de cet appareil et recommencer, tapez EFFACER :`);
  if (rep !== 'EFFACER') return;
  sha256Hex(id).then((vid) => { const v = readVaults(); delete v[vid]; writeVaults(v); showLock(); toast('Compte effacé de cet appareil.'); });
});
$('#lock-restore').addEventListener('click', async () => {
  const id = $('#lock-id').value.trim(), err = $('#lock-err');
  if (!id) return (err.textContent = 'Saisissez d\'abord votre identifiant, puis restaurez.');
  err.textContent = '';
  try {
    const vid = await sha256Hex(id), text = await drive.loadVault(vid);
    if (!text) return (err.textContent = 'Aucune sauvegarde trouvée sur ce Drive pour cet identifiant.');
    const v = JSON.parse(text); if (!v.salt || !v.iv || !v.ct) throw new Error('Sauvegarde invalide.');
    const all = readVaults(); all[vid] = v; writeVaults(all);
    setMode('login'); toast('Sauvegarde restaurée : entrez votre mot de passe.');
  } catch (ex) { if (ex.message === 'NO_CLIENT_ID') driveSetup(); else err.textContent = ex.message; }
});

// ---------- présence de l'équipe : trois petits voyants discrets (Andy, Francesca, Younes) ----------
const EQUIPE = ['Andy', 'Francesca', 'Younes'];
let presTimer = null, presPoll = null, monNom = null, etatPres = {};
function dessinerPresence() {
  for (const id of ['presence-side', 'presence-top']) {
    const el = $('#' + id); if (!el) continue;
    el.replaceChildren(...EQUIPE.map((n) => {
      const vu = etatPres[n.toLowerCase()], on = vu && Date.now() - new Date(vu).getTime() < 60000;
      const quand = vu ? ' · vu ' + new Date(vu).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      return h('span', { class: 'pres' + (on ? ' on' : ''), title: `${n} : ${on ? 'en ligne' : 'hors ligne' + quand}` }, h('i', { class: 'voyant' }), h('span', { class: 'pn' }, n));
    }));
    if (!commun.connected()) el.title = 'Connectez-vous à l\'espace commun (onglet Équipe) pour voir qui est en ligne';
  }
}
async function majPresence() {
  try { if (!monNom) monNom = await commun.monPrenom(); if (monNom) await commun.battement(monNom);
    etatPres = Object.fromEntries((await commun.presences()).map((r) => [String(r.prenom).toLowerCase(), r.vu_le])); } catch { /* hors ligne ou pas encore membre */ }
  dessinerPresence();
}
function arreterPresence() { clearInterval(presTimer); presTimer = null; etatPres = {}; monNom = null; }
function demarrerPresence() {
  arreterPresence(); dessinerPresence();
  if (!commun.connected()) return;
  majPresence(); presTimer = setInterval(() => { if (document.visibilityState === 'visible' && commun.connected()) majPresence(); }, 20000);
}
// Connexion automatique à l'espace commun (identifiants gardés dans le coffre chiffré, jamais en clair ailleurs).
async function autoCommun() {
  if (!commun.configured()) { demarrerPresence(); return; }
  if (commun.connected()) {
    if (!S.db?.reglages?.communAcces && S.pw && S.ident) await retenirAcces(S.ident, S.pw);
    demarrerPresence(); synchroCoffre(); return;
  }
  const acc = S.db?.reglages?.communAcces;
  const essais = [];
  if (acc) essais.push([acc.ident, acc.pw]);
  // Sinon : même identifiant et même mot de passe que pour déverrouiller (une seule connexion pour tout).
  if (S.pw) { for (const i of [S.db?.compte?.prenom, S.ident]) if (i && !essais.some((e) => e[0] === i && e[1] === S.pw)) essais.push([i, S.pw]); }
  for (const [i, p] of essais) {
    try { await commun.login(i, p); if (!acc || acc.pw !== p || acc.ident !== i) await retenirAcces(i, p); break; } catch { /* essai suivant */ }
  }
  // Premier passage : Andy, Francesca et Younes créent eux-mêmes leur accès, avec le même mot de passe.
  if (!commun.connected() && S.pw) {
    const pre = ['andy', 'francesca', 'younes'].find((n) => [S.db?.compte?.prenom, S.ident].some((x) => x && x.trim().toLowerCase() === n));
    if (pre) { try { await commun.rejoindre(pre, S.pw); await commun.login(pre, S.pw); await retenirAcces(pre, S.pw); } catch { /* compte déjà existant avec un autre mot de passe */ } }
  }
  demarrerPresence();
  if (commun.connected()) synchroCoffre();
}
async function retenirAcces(ident, pw) { S.db.reglages ||= {}; S.db.reglages.communAcces = { ident, pw }; await persist(); }
async function oublierAcces() { if (S.db?.reglages) delete S.db.reglages.communAcces; await persist(); }

// ---------- navigation ----------
const NAV = [
  { r: '#/accueil', ic: 'home', l: 'Accueil' }, { r: '#/clients', ic: 'users', l: 'Clients' }, { r: '#/devis', ic: 'file', l: 'Devis' },
  { r: '#/commandes', ic: 'package', l: 'Commandes' }, { r: '#/commun', ic: 'layers', l: 'Espace commun', c: 'Équipe' }, { r: '#/prospection', ic: 'target', l: 'Prospection', c: 'Prospects' },
  { r: '#/redaction', ic: 'pen', l: 'Rédaction' }, { r: '#/reglages', ic: 'sliders', l: 'Réglages' },
];
function renderNav(active) {
  const side = $('#nav-side'), bot = $('#nav-bottom');
  side.replaceChildren(); bot.replaceChildren();
  for (const n of NAV) {
    const on = active.startsWith(n.r), go = () => { location.hash = n.r; };
    const mk = () => h('div', { class: 'nav-item' }, ib(n.ic, n.l, go, on ? 'on' : ''), h('span', { class: 'cap' + (on ? ' on' : '') }, n.c || n.l));
    side.append(mk()); bot.append(mk());
  }
}
function route() {
  if (!S.db) return;
  const hash = location.hash || '#/accueil';
  const [, base, arg] = hash.split('/');
  renderNav(base === 'client' ? '#/clients' : '#/' + (base || 'accueil'));
  const map = { accueil: vAccueil, clients: vClients, client: () => vClient(arg), devis: () => (arg ? vDevis(arg) : vDevisListe()), tarifs: vCatalogue, commandes: vCommandes, commun: vCommun, invitation: () => vInvitation(arg), prospection: vProspection, redaction: vRedaction, reglages: vReglages };
  $('#view').replaceChildren((map[base] || vAccueil)());
  window.scrollTo(0, 0);
}
if (/^#\/invitation\//.test(location.hash)) sessionStorage.setItem('jital.invit', location.hash);
addEventListener('hashchange', route);
const refresh = async () => { await persist(); route(); };


// ---------- installation sur mobile / PC ----------
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
addEventListener('appinstalled', () => { installEvt = null; renderTop(); toast('JITAL installée ✔'); });
const estInstallee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
async function installerApp() {
  if (installEvt) { installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), dlg = $('#dlg'); dlg.replaceChildren();
  const etapes = ios ? ['Ouvrez cette page dans Safari.', 'Touchez le bouton Partager (carré avec une flèche vers le haut).', 'Choisissez « Sur l\'écran d\'accueil », puis « Ajouter ».']
    : ['Ouvrez cette page dans Chrome (ou Edge).', 'Touchez le menu ⋮ en haut à droite.', 'Choisissez « Installer l\'application » (ou « Ajouter à l\'écran d\'accueil »).'];
  dlg.append(h('div', {}, h('h2', {}, 'Installer JITAL'), h('img', { src: 'icons/icon-192.png', alt: 'JITAL', width: 72, height: 72, style: 'border-radius:18px;display:block;margin:6px 0 10px' }),
    h('ol', { class: 'hint' }, etapes.map((t) => h('li', {}, t))), h('p', { class: 'hint' }, 'L\'icône JITAL apparaîtra ensuite sur votre écran, comme une application.'),
    h('div', { class: 'dlg-actions' }, ib('check', 'Compris', () => dlg.close(), 'ok'))));
  dlg.showModal();
}

// Boutons discrets en haut : enregistrer sur Drive / réinitialiser / verrouiller
function renderTop() {
  $('#top-actions').replaceChildren(
    ...(estInstallee() ? [] : [ib('download', 'Installer l\'application sur mobile', installerApp, 'sm quiet')]),
    ib('cloudUp', 'Enregistrer sur mon Drive', driveSave, 'sm quiet'),
    ib('lock', 'Verrouiller', lockNow, 'sm quiet'));
}
renderTop();
$('#btn-lock-slot').append(ib('lock', 'Verrouiller', lockNow));
if (!estInstallee()) $('.lock-card').append(h('div', { style: 'text-align:center;margin-top:14px' }, ib('download', 'Installer l\'application sur mobile', installerApp, 'sm quiet')));

// ---------- Drive : enregistrer / réinitialiser ----------
function driveSetup() {
  const dlg = $('#dlg'); dlg.replaceChildren();
  const inp = h('input', { value: drive.getClientId(), placeholder: 'xxxxxxxx.apps.googleusercontent.com', 'aria-label': 'Identifiant client Google' });
  dlg.append(h('div', {}, h('h2', {}, 'Connecter Google Drive'),
    h('p', { class: 'hint' }, 'Une seule fois : l\'identifiant client OAuth Google de l\'application (Google Cloud Console → Identifiants → « ID client OAuth » de type Application Web, origine = l\'adresse de JITAL, API Google Drive activée). Chacun se connecte ensuite avec son propre compte Google.'),
    h('label', {}, 'Identifiant client Google', inp),
    h('div', { class: 'dlg-actions' }, ib('x', 'Annuler', () => dlg.close()), ib('check', 'Enregistrer', () => { drive.setClientId(inp.value); dlg.close(); toast('Enregistré : cliquez à nouveau sur l\'icône Drive.'); }, 'ok'))));
  dlg.showModal();
}
async function driveUpload() {
  await persist();
  await drive.saveVault(S.vid, JSON.stringify(readVaults()[S.vid]));
  S.db.reglages.driveDernier = new Date().toISOString(); await persist();
}
async function driveSave() {
  try { toast('Connexion à votre Drive…'); await driveUpload(); toast('Enregistré sur votre Drive ✔'); }
  catch (ex) { if (ex.message === 'NO_CLIENT_ID') driveSetup(); else toast(ex.message); }
}
function driveReset() {
  const dlg = $('#dlg'); dlg.replaceChildren();
  dlg.append(h('div', { style: 'text-align:center' },
    h('div', { style: 'display:flex;justify-content:center;margin-bottom:12px' }, h('span', { class: 'ib gold lg' }, ico('reset', 26))),
    h('h2', {}, 'Réinitialiser cet appareil ?'),
    h('p', {}, 'Toutes les informations vont être enregistrées sur votre Drive, puis supprimées de cet appareil (téléphone ou PC).'),
    h('p', { class: 'hint' }, 'La suppression n\'a lieu qu\'après vérification que la copie sur Drive est complète. Pour tout retrouver : « Restaurer depuis mon Drive » sur l\'écran de connexion.'),
    h('div', { class: 'dlg-actions', style: 'justify-content:center;margin-top:16px' },
      ib('x', 'Annuler', () => dlg.close(), 'lg'),
      ib('check', 'Confirmer : enregistrer sur Drive et supprimer ici', async () => {
        dlg.close();
        try {
          toast('Enregistrement sur Drive…'); await driveUpload();
          const v = readVaults(); delete v[S.vid]; writeVaults(v);
          lockNow(); toast('Tout est sur votre Drive et effacé de cet appareil ✔');
        } catch (ex) { if (ex.message === 'NO_CLIENT_ID') driveSetup(); else toast('Rien n\'a été supprimé. ' + ex.message); }
      }, 'ok lg'))));
  dlg.showModal();
}

// ---------- formulaire générique ----------
function openForm({ title, fields, values = {}, onSave, danger }) {
  const dlg = $('#dlg'); dlg.replaceChildren();
  const form = h('form', { method: 'dialog' }), grid = h('div', { class: 'form-grid' }), inputs = {};
  for (const f of fields) {
    let inp;
    if (f.type === 'select') inp = h('select', {}, f.options.map((o) => h('option', { value: o.v ?? o, selected: (o.v ?? o) === (values[f.k] ?? f.def) }, o.l ?? o)));
    else if (f.type === 'textarea') inp = h('textarea', { value: values[f.k] ?? '' });
    else inp = h('input', { type: f.type || 'text', value: values[f.k] ?? f.def ?? '', inputmode: f.mode, step: f.step });
    if (f.req) inp.required = true;
    inputs[f.k] = inp;
    grid.append(h('label', { class: f.full ? 'full' : '' }, f.label, inp));
  }
  const actions = h('div', { class: 'dlg-actions' },
    danger && h('span', { style: 'margin-right:auto' }, ib('trash', 'Supprimer', async () => { if (confirm(danger.msg)) { dlg.close(); await danger.fn(); } }, 'dng')),
    ib('x', 'Annuler', () => dlg.close()),
    h('button', { class: 'ib ok', type: 'submit', title: 'Enregistrer', 'aria-label': 'Enregistrer' }, ico('check')));
  form.append(h('h2', {}, title), grid, actions);
  form.addEventListener('submit', async (e) => { e.preventDefault(); const out = {}; for (const k in inputs) out[k] = inputs[k].value.trim(); dlg.close(); await onSave(out); });
  dlg.append(form); dlg.showModal(); Object.values(inputs)[0]?.focus();
}

// ---------- données ----------
const getClient = (id) => S.db.clients.find((c) => c.id === id);
const allOrders = () => S.db.clients.flatMap((c) => (c.commandes || []).map((o) => ({ ...o, client: c })));
const getDevis = (id) => S.db.devis.find((d) => d.id === id);

// ---------- accueil ----------

// ---------- notes (accueil) : privées, dans le coffre chiffré ----------
function editNote(n) {
  openForm({ title: n ? 'Modifier la note' : 'Nouvelle note', fields: [{ k: 'texte', label: 'Note', type: 'textarea', full: true, req: true }], values: n ? { texte: n.texte } : {},
    onSave: async (v) => {
      S.db.notes = S.db.notes || [];
      if (n) { n.texte = v.texte.trim(); n.modifieLe = today(); } else S.db.notes.unshift({ id: uid(), texte: v.texte.trim(), date: today() });
      await refresh(); toast('Note enregistrée ✔');
    } });
}
async function supprimerNote(n) {
  if (!confirm('Supprimer cette note ?')) return;
  S.db.notes = (S.db.notes || []).filter((x) => x.id !== n.id); await refresh(); toast('Note supprimée');
}
function sectionNotes() {
  const notes = S.db.notes || [];
  return h('section', { class: 'card glass' }, h('h2', {}, h('span', {}, 'Notes'), ib('plus', 'Ajouter une note', () => editNote(null), 'pri sm')),
    notes.length ? h('div', { class: 'list' }, notes.map((n) => h('div', { class: 'row static' },
      h('div', { class: 'grow' }, h('div', { style: 'white-space:pre-wrap' }, n.texte), h('div', { class: 's' }, fmtDate(n.date) + (n.modifieLe ? ' · modifiée ' + fmtDate(n.modifieLe) : ''))),
      h('div', { class: 'actions' }, ib('edit', 'Modifier la note', () => editNote(n), 'sm'), ib('trash', 'Supprimer la note', () => supprimerNote(n), 'dng sm')))))
      : h('div', { class: 'empty' }, ico('pen', 28), ib('plus', 'Ajouter une première note', () => editNote(null), 'pri')));
}

// ---------- récapitulatif des tarifs (accueil) : reflète toujours les tarifs en vigueur ----------
function sectionTarifs() {
  const cat = S.db.catalogue, sites = cat.formules.filter((f) => !f.appli), applis = cat.formules.filter((f) => f.appli);
  const nomCourt = (n) => n.replace(/^(Pack|Appli) \d+ – /, '');
  const table = (titre, liste, avecHeb) => h('div', { class: 'tarif-bloc' }, h('h3', {}, titre),
    h('table', { class: 'tarifs' }, h('thead', {}, h('tr', {}, h('th', {}, 'Pack'), h('th', {}, 'Prix'), avecHeb && h('th', {}, 'Hébergement (1re année offerte)'))),
      h('tbody', {}, liste.map((f) => h('tr', {}, h('td', {}, nomCourt(f.nom)), h('td', { class: 'pr' }, fmtMoney(f.prix)),
        avecHeb && h('td', {}, f.hebAn2 ? 'puis ' + fmtMoney(f.hebAn2) + ' / an' : '—'))))));
  const seo = cat.options.find((o) => o.seo);
  return h('section', { class: 'card glass tarifs-card' },
    h('h2', {}, h('span', {}, 'Tarifs en vigueur', cat.majLe && h('span', { class: 'maj' }, ' · mis à jour le ' + fmtDate(cat.majLe))), ib('tag', 'Modifier mes tarifs', () => (location.hash = '#/tarifs'), 'sm')),
    h('div', { class: 'grid two' }, table('Sites web', sites, true), table('Applications', applis, false)),
    h('div', { class: 'tarif-pied' }, seo && h('span', {}, `Option ${seo.nom.split(' (')[0]} : ${fmtMoney(seo.prix)}`), cat.conditionPaiement && h('span', {}, cat.conditionPaiement), cat.prixModif ? h('span', {}, modifsTxt()) : null,
      applis.length ? h('span', {}, 'Applications : hébergement payant, frais Google Play et Apple à la charge du client.') : null));
}

// ---------- Francesca : saisie en vrac -> tri -> nouveau client + commande ----------
const FR_CHAMPS = [['prenom', 'Prénom'], ['nom', 'Nom'], ['telephone', 'Téléphone'], ['email', 'E-mail'], ['adresse', 'Adresse']];
function trierInfos(texte) {
  const r = { prenom: '', nom: '', telephone: '', email: '', adresse: '', offre: '', notes: '' }, reste = [];
  const lignes = String(texte || '').split(/\r?\n|;/).map((l) => l.trim()).filter(Boolean);
  const cle = { prenom: /^(pr[ée]nom)$/i, nom: /^(nom|nom de famille)$/i, telephone: /^(t[ée]l[ée]?phone|t[ée]l|tel|mobile|whatsapp|num[ée]ro|n°)$/i, email: /^(e-?mail|mail|courriel)$/i,
    adresse: /^(adresse|ville|quartier|lieu|livraison)$/i, offre: /^(offre|pack|projet|besoin|demande|commande)$/i };
  for (let l of lignes) {
    const m = l.match(/^([^:=\-]{2,20})\s*[:=]\s*(.+)$/);
    if (m) { const k = Object.keys(cle).find((x) => cle[x].test(m[1].trim())); if (k) { r[k] = r[k] ? r[k] + ', ' + m[2].trim() : m[2].trim(); continue; } }
    const mail = l.match(/[^\s@,]+@[^\s@,]+\.[^\s@,]+/);
    if (mail && !r.email) { r.email = mail[0]; l = l.replace(mail[0], '').replace(/^[\s,:-]+|[\s,:-]+$/g, ''); if (!l) continue; }
    const tel = l.match(/\+?\d[\d\s().\-]{6,}\d/);
    if (tel && tel[0].replace(/\D/g, '').length >= 8 && !r.telephone) { r.telephone = tel[0].trim(); l = l.replace(tel[0], '').replace(/^[\s,:-]+|[\s,:-]+$/g, ''); if (!l) continue; }
    reste.push(l);
  }
  const adr = /\b(rue|avenue|av\.?|bd|boulevard|quartier|immeuble|lot|route|villa|r[ée]sidence|libreville|casablanca|port-gentil|franceville|oyem|rabat|marrakech|ville|bp|b\.p)\b/i;
  const autres = [];
  for (const l of reste) {
    if (!r.adresse && (adr.test(l) || /\d/.test(l) && /,/.test(l))) { r.adresse = l; continue; }
    if (!r.nom && !r.prenom && /^[A-Za-zÀ-ÿ'’\-]+(\s+[A-Za-zÀ-ÿ'’\-]+){0,3}$/.test(l)) { const w = l.split(/\s+/); r.prenom = w[0]; r.nom = w.slice(1).join(' '); continue; }
    autres.push(l);
  }
  // L'offre souhaitée : repérée par mots-clés, sinon laissée à choisir.
  const texteBas = (r.offre + ' ' + lignes.join(' ')).toLowerCase();
  r.offreId = '';
  const f = S.db.catalogue.formules;
  const num = (texteBas.match(/(?:pack|appli(?:cation)?)\s*([1-4])/) || [])[1];
  const appli = /appli/.test(texteBas);
  const parMot = [['landing', 'p1'], ['vitrine', appli ? 'a1' : 'p2'], ['boutique', 'p3'], ['premium', 'p4'], ['paiement en ligne', 'a3'], ['r[ée]servation', 'a2']].find(([k]) => new RegExp(k).test(texteBas));
  const cand = num ? f.find((x) => x.id === (appli ? 'a' : 'p') + num) : parMot && f.find((x) => x.id === parMot[1]);
  if (cand) r.offreId = cand.id;
  r.notes = autres.join('\n');
  return r;
}
function sectionFrancesca() {
  const cfg = (S.db.reglages.franc ||= { vrac: '', trie: null, onglet: 'infos' });
  const sauve = () => persist();
  const corps = h('div', {});
  const onglet = (id, lib, ic) => h('button', { type: 'button', class: 'tabbtn' + (cfg.onglet === id ? ' on' : ''), onclick: () => { cfg.onglet = id; dessine(); sauve(); } }, ico(ic, 16), lib);
  function dessine() {
    const bar = h('div', { class: 'tabbar' }, onglet('infos', '1 · Informations', 'pen'), onglet('trie', '2 · Trié', 'check'), cfg.derniere && getClient(cfg.derniere.clientId) ? onglet('commande', '3 · Commande et devis', 'package') : null);
    if (cfg.onglet === 'commande' && cfg.derniere && getClient(cfg.derniere.clientId)) { corps.replaceChildren(panneauCommande()); }
    else if (cfg.onglet === 'infos') {
      const ta = h('textarea', { class: 'fr-vrac', placeholder: 'Collez ici tout ce que vous savez du client, dans le désordre : nom, prénom, adresse, téléphone, e-mail, ce qu\'il souhaite…', 'aria-label': 'Informations du client en vrac', value: cfg.vrac || '', oninput: (e) => { cfg.vrac = e.target.value; }, onblur: sauve });
      corps.replaceChildren(ta, h('div', { class: 'actions' },
        btn('check', 'Trier les informations', () => { if (!(cfg.vrac || '').trim()) return toast('Écrivez d\'abord les informations du client.'); cfg.trie = trierInfos(cfg.vrac); cfg.onglet = 'trie'; dessine(); sauve(); }, 'pri'),
        btn('trash', 'Effacer', () => { cfg.vrac = ''; ta.value = ''; sauve(); }, 'ghost')));
    } else {
      const t = cfg.trie;
      if (!t) { corps.replaceChildren(h('div', { class: 'empty' }, ico('check', 28), h('p', { class: 's' }, 'Rien à classer pour le moment : saisissez les informations puis cliquez sur Trier.'))); }
      else {
        const champ = (k, lab, type = 'text') => h('label', {}, lab, h('input', { type, value: t[k] || '', 'aria-label': lab, oninput: (e) => { t[k] = e.target.value; }, onblur: sauve }));
        const sel = h('select', { 'aria-label': 'Offre souhaitée', onchange: (e) => { t.offreId = e.target.value; sauve(); } },
          h('option', { value: '' }, 'À définir'), S.db.catalogue.formules.map((f) => h('option', { value: f.id, selected: f.id === t.offreId ? true : null }, f.nom)));
        const notes = h('textarea', { 'aria-label': 'Autres informations', value: t.notes || '', oninput: (e) => { t.notes = e.target.value; }, onblur: sauve });
        corps.replaceChildren(h('div', { class: 'form fr-form' },
          champ('prenom', 'Prénom'), champ('nom', 'Nom'), champ('telephone', 'Téléphone', 'tel'), champ('email', 'E-mail', 'email'),
          h('label', { class: 'full' }, 'Adresse', h('input', { value: t.adresse || '', 'aria-label': 'Adresse', oninput: (e) => { t.adresse = e.target.value; }, onblur: sauve })),
          h('label', { class: 'full' }, 'Offre souhaitée (sans tarif)', sel), h('label', { class: 'full' }, 'Autres informations', notes)),
          h('div', { class: 'actions' }, btn('send', 'Envoyer : créer le client et la commande', creer, 'ok')));
      }
    }
    holder.replaceChildren(bar, corps);
  }
  async function creer() {
    const t = cfg.trie; if (!t) return;
    if (!(t.prenom || t.nom || '').trim()) return toast('Indiquez au moins un prénom ou un nom.');
    const f = S.db.catalogue.formules.find((x) => x.id === t.offreId), offre = f ? f.nom : 'Offre à définir';
    const c = { id: uid(), prenom: (t.prenom || '').trim(), nom: (t.nom || '').trim(), telephone: (t.telephone || '').trim(), email: (t.email || '').trim(), site: '', adresse: (t.adresse || '').trim(),
      statut: 'Prospect', notes: (t.notes || '').trim(), creeLe: today(), commandes: [], messages: [] };
    const n = S.db.clients.reduce((a, x) => a + (x.commandes || []).length, 0) + 1;
    c.commandes.push({ id: uid(), numero: 'CMD-' + String(n).padStart(3, '0'), montant: 0, description: offre, dateCommande: today(), livraison: '', statut: 'prep', suivi: '' });
    S.db.clients.push(c);
    S.db.projets.push({ id: uid(), clientId: c.id, nom: offre + ' – ' + fullName(c), url: '', statut: 'a_chiffrer', prix: 0, etape: 'brief', commande: 'passee', livraison: 'a_livrer', notes: '' });
    cfg.vrac = ''; cfg.trie = null; cfg.onglet = 'commande'; cfg.derniere = { clientId: c.id, orderId: c.commandes[0].id, offreId: t.offreId || '', devisId: '' };
    await persist(); toast('Client et première commande créés ✔'); dessine();
  }

  // Première commande : choisir l'offre -> le message du devis s'affiche -> copier, WhatsApp ou e-mail.
  const btn = (ic, lib, onclick, cls = '') => h('button', { type: 'button', class: 'btn-txt ' + cls, onclick }, ico(ic, 20), h('span', {}, lib));
  function panneauCommande() {
    const dr = cfg.derniere, c = getClient(dr.clientId);
    const cat = S.db.catalogue;
    const prepare = () => { // devis (créé une seule fois) mis à jour avec l'offre choisie
      const f = cat.formules.find((x) => x.id === dr.offreId); if (!f) return null;
      let d = S.db.devis.find((x) => x.id === dr.devisId);
      if (!d) { const n = S.db.devis.filter((x) => x.numero.startsWith('DEV-' + new Date().getFullYear())).length + 1;
        d = { id: uid(), numero: `DEV-${new Date().getFullYear()}-${String(n).padStart(3, '0')}`, clientId: c.id, date: today(), validite: addDays(today(), cat.validiteJours || 30), options: [], hebergement: 'annuel', remisePct: 0, prixImpose: 0,
          acomptePct: cat.acomptePct ?? 0, couleurs: '', texteMode: 'modele', texte: TEXTE_MODELE, inclureTableau: true, statut: 'brouillon', _apercu: true }; }
      d.formuleId = f.id; d.pages = f.pagesMax > 0 ? (f.pagesMin || 1) : 0; d.options = [];
      return { d, k: calc(d), f };
    };
    const ta = h('textarea', { class: 'fr-msg', 'aria-label': 'Message du devis', oninput: () => { dr.messageModifie = true; } });
    const info = h('p', { class: 'hint' });
    const majMessage = () => { const r = prepare(); if (!r) { ta.value = ''; ta.placeholder = '1. Choisissez l\'offre ci-dessus : le message du devis apparaît ici.'; return; } ta.value = devisMessage(r.d, c, r.k); dr.messageModifie = false; };
    const pick = h('div', { class: 'pick-grid' });
    const dessinePick = () => pick.replaceChildren(...cat.formules.map((x) => h('button', { type: 'button', class: 'card-pick' + (x.id === dr.offreId ? ' on' : ''), title: x.contenu || x.nom,
      onclick: () => { dr.offreId = x.id; dessinePick(); majMessage(); sauve(); } },
      h('span', { class: 'ib lg ' + (x.id === dr.offreId ? 'pri' : '') }, ico(x.ic || 'globe', 26)), h('span', { class: 'nm' }, x.nom), h('span', { class: 'pr' }, fmtMoney(x.prix)))));
    dessinePick(); majMessage();
    // Enregistre le devis et la commande avec l'offre choisie, puis exécute l'action demandée.
    async function valider() {
      const r = prepare(); if (!r) { toast('Choisissez d\'abord l\'offre souhaitée.'); return null; }
      const { d, k, f } = r; delete d._apercu; if (!S.db.devis.includes(d)) { S.db.devis.push(d); dr.devisId = d.id; }
      const o = c.commandes.find((x) => x.id === dr.orderId); if (o) o.description = f.nom;
      const pj = S.db.projets.find((x) => x.clientId === c.id); if (pj) pj.nom = f.nom + ' – ' + fullName(c);
      d.fige = k; await persist(); return r;
    }
    const texte = (r) => (ta.value.trim() ? ta.value : devisMessage(r.d, c, r.k));
    async function copier() {
      const r = await valider(); if (!r) return;
      try { await navigator.clipboard.writeText(texte(r)); } catch { ta.select(); document.execCommand('copy'); }
      toast('Message copié : collez-le dans WhatsApp ✔');
    }
    async function expedier(canal) {
      const r = await valider(); if (!r) return;
      try { await envoyer(c, canal, texte(r), 'Devis ' + r.d.numero); if (r.d.statut === 'brouillon') r.d.statut = 'envoye'; await persist(); info.textContent = `Devis ${r.d.numero} envoyé (${canal}).`; toast('Devis prêt : envoyez-le dans l\'application ouverte ✔'); }
      catch (ex) { toast(ex.message); }
    }
    const d0 = S.db.devis.find((x) => x.id === dr.devisId);
    if (d0) info.textContent = `Devis ${d0.numero} : ${DEVIS_STATUTS[d0.statut].toLowerCase()}.`;
    return h('div', { class: 'fr-cmd' },
      h('div', { class: 'fr-ok' }, ico('check', 20), h('span', {}, `Commande enregistrée pour ${fullName(c)}`), btn('users', 'Fiche du client', () => (location.hash = '#/client/' + c.id), 'ghost')),
      h('div', { class: 'fr-step' }, h('b', {}, '1'), ' Choisissez l\'offre souhaitée par le client'), pick,
      h('div', { class: 'fr-step' }, h('b', {}, '2'), ' Vérifiez le message du devis (vous pouvez le modifier)'), ta,
      h('div', { class: 'fr-step' }, h('b', {}, '3'), ' Envoyez-le au client'),
      h('div', { class: 'fr-btns' }, btn('chat', 'Envoyer par WhatsApp', () => expedier('WhatsApp'), 'wa'), btn('mail', 'Envoyer par e-mail', () => expedier('E-mail'), 'ml'), btn('file', 'Copier le message', copier, 'ghost')),
      info);
  }
  const holder = h('div', {});
  dessine();
  return h('section', { class: 'card glass fr-card' }, h('h2', {}, 'Francesca'), holder);
}

function vAccueil() {
  $('#top-title').textContent = 'Bonjour ' + (S.db.compte.prenom || '') + ' 👋';
  const orders = allOrders(), enCours = orders.filter((o) => o.statut !== 'liv'), mois = today().slice(0, 7);
  const msgMois = S.db.clients.flatMap((c) => c.messages || []).filter((m) => (m.date || '').startsWith(mois)).length;
  const devisAttente = S.db.devis.filter((d) => d.statut === 'envoye').length;
  const aSuivre = [...enCours].sort((a, b) => (a.livraison || '9999').localeCompare(b.livraison || '9999')).slice(0, 8);
  const aChiffrer = S.db.projets.filter((p) => p.statut !== 'conclu').slice(0, 6);
  const recents = S.db.clients.flatMap((c) => (c.messages || []).map((m) => ({ ...m, client: c }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const stat = (icon, cls, n, label, go) => h('button', { class: 'card glass stat', title: label, 'aria-label': label + ' : ' + n, style: 'cursor:pointer;text-align:left;font:inherit;color:inherit', onclick: () => (location.hash = go) },
    h('span', { class: 'ib ' + cls }, ico(icon)), h('span', { class: 'stat-t' }, h('span', { class: 'n' }, n), h('span', { class: 'stat-l' }, label)));
  return h('div', {},
    h('div', { class: 'grid stats' }, stat('users', '', S.db.clients.length, 'Clients', '#/clients'), stat('file', 'gold', devisAttente, 'Devis en attente', '#/devis'),
      stat('package', 'pri', enCours.length, 'Commandes en cours', '#/commandes'), stat('alert', 'dng', orders.filter((o) => o.statut === 'pb').length, 'À surveiller', '#/commandes'), stat('chat', 'ok', msgMois, 'Messages ce mois', '#/clients')),
    h('div', { style: 'height:14px' }), sectionFrancesca(), h('div', { style: 'height:14px' }),
    h('div', { class: 'grid two' },
      h('section', { class: 'card glass' }, h('h2', {}, h('span', {}, 'Projets à traiter'), ib('plus', 'Nouveau client', newClient, 'pri sm')),
        aChiffrer.length ? h('div', { class: 'list' }, aChiffrer.map((p) => projetRow(p, getClient(p.clientId) || {}))) : h('div', { class: 'empty' }, ico('globe', 28), ib('plus', 'Ajouter un premier client', newClient, 'pri'))),
      h('section', { class: 'card glass' }, h('h2', {}, 'À suivre (livraisons)'),
        aSuivre.length ? h('div', { class: 'list' }, aSuivre.map(orderRow)) : h('div', { class: 'empty' }, ico('truck', 28)))),
    h('div', { style: 'height:14px' }),
    h('div', { class: 'grid two compact' },
      h('section', { class: 'card glass' }, h('h2', {}, 'Derniers messages'),
      recents.length ? h('div', { class: 'list' }, recents.map((m) => h('button', { class: 'row', onclick: () => (location.hash = '#/client/' + m.client.id) },
        h('div', { class: 'avatar' }, initials(m.client)),
        h('div', { class: 'grow' }, h('div', { class: 't' }, fullName(m.client)), h('div', { class: 's' }, `${m.titre} · ${m.canal} · ${fmtDate(m.date)}`))))) : h('div', { class: 'empty' }, ico('chat', 28))),
      sectionNotes()),
    h('div', { style: 'height:14px' }), sectionTarifs());
}
function orderRow(o) {
  return h('button', { class: 'row', onclick: () => (location.hash = '#/client/' + o.client.id) }, h('div', { class: 'avatar' }, initials(o.client)),
    h('div', { class: 'grow' }, h('div', { class: 't' }, `${fullName(o.client)} · n°${o.numero || '—'}`), h('div', { class: 's' }, `${o.description || 'Commande'} · livraison ${fmtDate(o.livraison)}`)),
    h('span', { class: 'pill ' + o.statut }, statutLabel(o.statut)));
}

// ---------- projets (sites des clients) ----------
// Discret : le lien en ligne (ex. Vercel) est souligné en bleu, cliquable.
function projetRow(p, c) {
  const url = safeUrl(p.url);
  return h('div', { class: 'row static' }, h('span', { class: 'ib sm' }, ico('globe')),
    h('div', { class: 'grow' },
      h('div', { class: 't' }, p.nom, p.exemple && h('span', { class: 'tag-ex' }, 'exemple')),
      h('div', { class: 's' }, url ? h('a', { class: 'lnk', href: url, target: '_blank', rel: 'noopener noreferrer', title: 'Ouvrir le site en ligne' }, hostOf(url)) : 'Pas encore en ligne', ' · ', p.prix > 0 ? fmtMoney(p.prix) : 'prix à fixer'),
      avancement(p), p.notes && h('div', { class: 's note-proj', title: 'Cliquer sur le crayon pour lire ou modifier la note' }, '📝 ' + p.notes)),
    h('span', { class: 'pill ' + p.statut, title: p.statut === 'conclu' ? 'Marché conclu : destiné à toute l\'équipe (espace commun)' : 'Reste privé tant que le client n\'a pas confirmé' }, PROJET_STATUTS[p.statut] || PROJET_STATUTS.a_chiffrer),
    h('div', { class: 'actions' }, ib('pen', p.notes ? 'Modifier ou supprimer la note du projet' : 'Ajouter une note au projet', () => noteProjet(p), 'sm'), ib('edit', 'Modifier le projet', () => editProjet(c, p), 'sm'), p.statut !== 'conclu' && ib('check', 'Marquer comme conclu (vendu)', () => conclure(c, p), 'ok sm')));
}

// Note d'un projet : visible sur la ligne du projet, modifiable ou supprimable.
function noteProjet(p) {
  openForm({ title: p.notes ? 'Note du projet' : 'Ajouter une note', fields: [{ k: 'notes', label: p.nom, type: 'textarea', full: true }], values: { notes: p.notes || '' },
    onSave: async (v) => { p.notes = (v.notes || '').trim(); await refresh(); toast(p.notes ? 'Note enregistrée ✔' : 'Note supprimée'); },
    danger: p.notes ? { msg: 'Supprimer la note de ce projet ?', fn: async () => { p.notes = ''; await refresh(); toast('Note supprimée'); } } : null });
}
// Avancement : 5 points (survol = étape). Cliquer sur un point fixe l'étape ; livraison et commande en infobulle.
function avancement(p) {
  const cur = Math.max(0, ETAPES.findIndex((e) => e.v === (p.etape || 'brief')));
  return h('div', { class: 'steps', title: `${COMMANDES[p.commande || 'aucune']} · ${LIVRAISONS[p.livraison || 'a_livrer']}` },
    ETAPES.map((e, i) => h('button', { type: 'button', class: 'dot' + (i <= cur ? ' on' : ''), title: 'Avancement : ' + e.l, 'aria-label': 'Avancement : ' + e.l,
      onclick: async (ev) => { ev.stopPropagation(); p.etape = e.v; if (e.v === 'livre') p.livraison = 'livree'; await refresh(); } })),
    h('span', { class: 'steps-l' }, ETAPES[cur].l));
}
const PROJET_FIELDS = [
  { k: 'nom', label: 'Nom du projet', req: true, full: true }, { k: 'url', label: 'Adresse en ligne (ex. mon-site.vercel.app)', mode: 'url', full: true },
  { k: 'prix', label: 'Prix (FCFA)', type: 'number', step: '1', mode: 'numeric' }, { k: 'statut', label: 'État', type: 'select', options: Object.entries(PROJET_STATUTS).map(([v, l]) => ({ v, l })), def: 'a_chiffrer' },
  { k: 'etape', label: 'Avancement', type: 'select', options: ETAPES.map((e) => ({ v: e.v, l: e.l })), def: 'brief' },
  { k: 'commande', label: 'Commande', type: 'select', options: Object.entries(COMMANDES).map(([v, l]) => ({ v, l })), def: 'aucune' },
  { k: 'livraison', label: 'Livraison', type: 'select', options: Object.entries(LIVRAISONS).map(([v, l]) => ({ v, l })), def: 'a_livrer' },
  { k: 'notes', label: 'Notes', type: 'textarea', full: true },
];
function editProjet(c, p) {
  openForm({
    title: p ? 'Modifier le projet' : 'Nouveau projet', fields: PROJET_FIELDS, values: p ? { ...p, prix: p.prix || '' } : {},
    onSave: async (v) => { v.prix = +v.prix || 0; if (p) Object.assign(p, v); else S.db.projets.push({ id: uid(), clientId: c.id, ...v }); await refresh(); toast('Projet enregistré ✔'); },
    danger: p && { msg: 'Supprimer ce projet ?', fn: async () => { S.db.projets = S.db.projets.filter((x) => x !== p); await refresh(); } },
  });
}
async function conclure(c, p) {
  if (!(p.prix > 0)) { toast('Fixez d\'abord le prix du projet.'); return editProjet(c, p); }
  p.statut = 'conclu'; p.concluLe = today(); if (c.statut === 'Prospect') c.statut = 'Client';
  await refresh(); toast('Projet conclu ✔'); publierCommun([p]);
}

// ---------- clients ----------
const CLIENT_FIELDS = [
  { k: 'prenom', label: 'Prénom', req: true }, { k: 'nom', label: 'Nom' },
  { k: 'telephone', label: 'Téléphone', type: 'tel', mode: 'tel' }, { k: 'email', label: 'Adresse e-mail', type: 'email' },
  { k: 'site', label: 'Site web', mode: 'url', full: true }, { k: 'adresse', label: 'Adresse de livraison', full: true },
  { k: 'statut', label: 'Statut', type: 'select', options: CLIENT_STATUTS, def: 'Client' }, { k: 'notes', label: 'Notes', type: 'textarea', full: true },
];
function newClient() {
  const fields = [CLIENT_FIELDS[0], CLIENT_FIELDS[1], CLIENT_FIELDS[2], CLIENT_FIELDS[3], { k: 'projet', label: 'Nom du projet', full: true }, ...CLIENT_FIELDS.slice(4)];
  openForm({ title: 'Nouveau client', fields, onSave: async (v) => {
    const { projet, ...rest } = v;
    const c = { id: uid(), ...rest, creeLe: today(), commandes: [], messages: [] };
    S.db.clients.push(c);
    if (projet) S.db.projets.push({ id: uid(), clientId: c.id, nom: projet, url: c.site || '', statut: 'a_chiffrer', prix: 0, etape: 'brief', commande: 'aucune', livraison: 'a_livrer' });
    await persist(); location.hash = '#/client/' + c.id; toast('Client ajouté ✔');
  } });
}
function vClients() {
  $('#top-title').textContent = 'Clients';
  const list = h('div', { class: 'list' });
  const search = h('input', { type: 'search', placeholder: 'Rechercher : nom, téléphone, e-mail, n° de commande…', 'aria-label': 'Rechercher un client' });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const rows = S.db.clients.filter((c) => !q || [c.prenom, c.nom, c.telephone, c.email, c.site, c.adresse, ...(c.commandes || []).map((o) => o.numero)].join(' ').toLowerCase().includes(q))
      .sort((a, b) => fullName(a).localeCompare(fullName(b), 'fr'));
    list.replaceChildren(...(rows.length ? rows.map((c) => h('button', { class: 'row', onclick: () => (location.hash = '#/client/' + c.id) },
      h('div', { class: 'avatar' }, initials(c)),
      h('div', { class: 'grow' }, h('div', { class: 't' }, fullName(c), c.exemple && h('span', { class: 'tag-ex' }, 'exemple')), h('div', { class: 's' }, [c.telephone, c.email].filter(Boolean).join(' · ') || 'Pas de coordonnées')),
      h('span', { class: 'pill exp' }, c.statut || 'Client'))) : [h('div', { class: 'empty' }, ico('users', 28), S.db.clients.length ? 'Aucun résultat' : ib('plus', 'Nouveau client', newClient, 'pri'))]));
  };
  search.addEventListener('input', draw); draw();
  return h('div', {}, h('div', { class: 'bar' }, search, ib('plus', 'Nouveau client', newClient, 'pri')), list);
}

// ---------- fiche client ----------
function vClient(id) {
  const c = getClient(id);
  if (!c) { location.hash = '#/clients'; return h('div'); }
  c.commandes ||= []; c.messages ||= [];
  $('#top-title').textContent = fullName(c);
  const site = safeUrl(c.site), kv = (k, v) => [h('dt', {}, k), h('dd', {}, v || '—')];
  const mesDevis = S.db.devis.filter((d) => d.clientId === c.id), mesProjets = S.db.projets.filter((p) => p.clientId === c.id);
  const infos = h('section', { class: 'card glass' },
    h('h2', {}, 'Coordonnées', ib('edit', 'Modifier le client', () => openForm({
      title: 'Modifier le client', fields: CLIENT_FIELDS, values: c,
      onSave: async (v) => { Object.assign(c, v); await refresh(); toast('Enregistré ✔'); },
      danger: { msg: `Supprimer ${fullName(c)}, ses projets et tout son historique ?`, fn: async () => { S.db.clients = S.db.clients.filter((x) => x !== c); S.db.devis = S.db.devis.filter((d) => d.clientId !== c.id); S.db.projets = S.db.projets.filter((p) => p.clientId !== c.id); location.hash = '#/clients'; await persist(); toast('Client supprimé'); } },
    }), 'sm')),
    h('dl', { class: 'kv' }, kv('Téléphone', c.telephone), kv('E-mail', c.email), kv('Site', site ? h('a', { class: 'lnk', href: site, target: '_blank', rel: 'noopener noreferrer' }, hostOf(site)) : c.site),
      kv('Adresse', c.adresse), kv('Statut', c.statut), kv('Depuis', fmtDate(c.creeLe)), kv('Notes', c.notes)),
    h('div', { class: 'actions', style: 'margin-top:14px' },
      c.telephone && ia('phone', 'Appeler', 'tel:' + digits(c.telephone), 'sm ok'),
      c.email && ia('mail', 'Écrire un e-mail', 'mailto:' + c.email, 'sm'),
      site && ia('globe', 'Ouvrir son site', site, 'sm', true),
      ib('file', 'Nouveau devis pour ce client', () => newDevis(c.id), 'sm gold')));
  const projets = h('section', { class: 'card glass' }, h('h2', {}, 'Projets', ib('plus', 'Nouveau projet', () => editProjet(c), 'pri sm')),
    mesProjets.length ? h('div', { class: 'list' }, mesProjets.map((p) => projetRow(p, c))) : h('div', { class: 'empty' }, ico('globe', 28)));
  const cmds = h('section', { class: 'card glass' },
    h('h2', {}, 'Commandes & livraison', ib('plus', 'Nouvelle commande', () => editOrder(c), 'pri sm')),
    c.commandes.length ? h('div', { class: 'list' }, [...c.commandes].reverse().map((o) => h('button', { class: 'row', onclick: () => editOrder(c, o) },
      h('div', { class: 'grow' }, h('div', { class: 't' }, `n°${o.numero || '—'} · ${o.description || 'Commande'}`),
        h('div', { class: 's' }, `${fmtMoney(o.montant)} · livraison ${fmtDate(o.livraison)}${o.suivi ? ' · suivi ' + o.suivi : ''}`)),
      h('span', { class: 'pill ' + o.statut }, statutLabel(o.statut))))) : h('div', { class: 'empty' }, ico('package', 28)));
  const devisCard = h('section', { class: 'card glass' }, h('h2', {}, 'Devis', ib('plus', 'Nouveau devis', () => newDevis(c.id), 'gold sm')),
    mesDevis.length ? h('div', { class: 'list' }, [...mesDevis].reverse().map(devisRow)) : h('div', { class: 'empty' }, ico('file', 28)));
  return h('div', {}, h('div', { class: 'bar' }, ib('back', 'Tous les clients', () => (location.hash = '#/clients'), 'sm')),
    h('div', { class: 'grid two' }, infos, projets), h('div', { style: 'height:14px' }), h('div', { class: 'grid two' }, devisCard, cmds), h('div', { style: 'height:14px' }),
    h('div', { class: 'grid two' }, composer(c), historique(c)));
}
function editOrder(c, o) {
  openForm({
    title: o ? 'Modifier la commande' : 'Nouvelle commande', values: o || { dateCommande: today() },
    fields: [{ k: 'numero', label: 'N° de commande', req: true }, { k: 'montant', label: 'Montant (FCFA)', type: 'number', step: '1', mode: 'numeric' },
      { k: 'description', label: 'Contenu de la commande', full: true }, { k: 'dateCommande', label: 'Date de commande', type: 'date' }, { k: 'livraison', label: 'Livraison prévue', type: 'date' },
      { k: 'statut', label: 'Statut de livraison', type: 'select', options: STATUTS, def: 'prep' }, { k: 'suivi', label: 'N° / lien de suivi' }],
    onSave: async (v) => { if (o) Object.assign(o, v); else c.commandes.push({ id: uid(), ...v }); await refresh(); toast('Commande enregistrée ✔'); },
    danger: o && { msg: 'Supprimer cette commande ?', fn: async () => { c.commandes = c.commandes.filter((x) => x !== o); await refresh(); } },
  });
}

// ---------- envoi de messages (3 canaux) ----------
const CANAUX = [{ v: 'WhatsApp', ic: 'chat' }, { v: 'SMS', ic: 'sms' }, { v: 'E-mail', ic: 'mail' }];
function canalUrl(c, canal, texte, sujet) {
  if (canal === 'E-mail') { if (!c.email) throw new Error('Ajoutez une adresse e-mail à ce client.'); return `mailto:${c.email}?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(texte)}`; }
  if (!c.telephone) throw new Error('Ajoutez un téléphone à ce client.');
  if (canal === 'WhatsApp') return `https://wa.me/${digits(c.telephone).replace(/^\+/, '').replace(/^00/, '')}?text=${encodeURIComponent(texte)}`;
  return `sms:${digits(c.telephone)}?&body=${encodeURIComponent(texte)}`;
}
async function envoyer(c, canal, texte, titre, extra = {}) {
  const url = canalUrl(c, canal, texte, titre); // lève une erreur si coordonnée manquante
  c.messages ||= []; c.messages.push({ id: uid(), date: today(), canal, titre, texte, commande: extra.commande || '' });
  await persist();
  const a = h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }); document.body.append(a); a.click(); a.remove();
}
function fillTemplate(txt, c, o) {
  const m = { prenom: c.prenom || '', nom: c.nom || '', commande: o?.numero || '', suivi: o?.suivi || 'à venir', livraison: o?.livraison ? fmtDate(o.livraison) : 'prochainement', montant: o ? fmtMoney(o.montant) : '', signature: S.db.compte.prenom || '' };
  return txt.replace(/\{(\w+)\}/g, (x, k) => (k in m ? m[k] : x));
}
function canalChips(get, set) {
  const box = h('div', { class: 'seg' });
  const draw = () => box.replaceChildren(...CANAUX.map((x) => ib(x.ic, x.v, () => { set(x.v); draw(); }, get() === x.v ? 'on' : '')));
  draw(); return box;
}
function composer(c) {
  let tIdx = 0, canal = 'WhatsApp';
  const sel = h('select', { 'aria-label': 'Commande concernée' }, h('option', { value: '' }, 'Aucune commande précise'), [...c.commandes].reverse().map((o) => h('option', { value: o.id }, `n°${o.numero} — ${o.description || 'Commande'}`)));
  if (c.commandes.length) sel.value = c.commandes[c.commandes.length - 1].id;
  const area = h('textarea', { 'aria-label': 'Texte du message' }), tabs = h('div', { class: 'seg' });
  const order = () => c.commandes.find((x) => x.id === sel.value);
  const refill = () => { area.value = fillTemplate(S.db.templates[tIdx].texte, c, order()); };
  const drawTabs = () => tabs.replaceChildren(...S.db.templates.map((t, i) => ib(t.ic || ['check', 'truck', 'star'][i] || 'chat', t.titre, () => { tIdx = i; drawTabs(); refill(); }, i === tIdx ? 'on' : '')));
  sel.addEventListener('change', refill); drawTabs(); refill();
  return h('section', { class: 'card glass' }, h('h2', {}, 'Message'), tabs, h('label', {}, 'Commande concernée', sel), h('label', {}, 'Message (modifiable avant envoi)', area),
    h('div', { class: 'actions', style: 'justify-content:space-between' }, canalChips(() => canal, (v) => (canal = v)),
      ib('send', 'Envoyer', async () => {
        if (!area.value.trim()) return toast('Le message est vide.');
        try { await envoyer(c, canal, area.value.trim(), S.db.templates[tIdx].titre, { commande: order()?.numero }); route(); toast('Prêt : envoyez-le dans l\'application ouverte ✔'); } catch (ex) { toast(ex.message); }
      }, 'pri lg')));
}
function historique(c) {
  return h('section', { class: 'card glass' }, h('h2', {}, 'Historique'),
    c.messages.length ? h('div', { class: 'list' }, [...c.messages].reverse().map((m) => h('div', { class: 'row static' },
      h('div', { class: 'grow' }, h('div', { class: 't' }, `${m.titre} · ${m.canal}`), h('div', { class: 's' }, `${fmtDate(m.date)}${m.commande ? ' · cmd ' + m.commande : ''}`),
        h('div', { style: 'white-space:pre-wrap;margin-top:6px;font-size:.88rem' }, m.texte))))) : h('div', { class: 'empty' }, ico('clock', 28)));
}

// ---------- espace commun (Supabase gratuit) : nom du projet + commande / avancement / livraison ----------
let communTimer = null;
async function publierCommun(projets) {
  if (!commun.connected()) return;
  try { await commun.upsertIgnore(projets.map((p) => commun.toRow(p, S.db.compte.prenom))); toast('Partagé avec l\'équipe ✔'); } catch { /* hors ligne : sera publié via l'espace commun */ }
}

// Invitation WhatsApp : lien personnel à usage unique (valable 7 jours). Rien n'est envoyé automatiquement ; le numéro n'est pas gardé.
function inviter() {
  if (!commun.connected()) return toast('Connectez-vous d\'abord à l\'espace commun pour inviter.');
  const base = location.origin + location.pathname.replace(/index\.html$/, '');
  openForm({ title: 'Inviter un membre', values: {},
    fields: [{ k: 'prenom', label: 'Prénom (Andy, Francesca…)', req: true },
      { k: 'pays', label: 'Pays du numéro WhatsApp', type: 'select', def: '212', options: [{ v: '212', l: 'Maroc (+212)' }, { v: '241', l: 'Gabon (+241)' }, { v: '', l: 'Autre pays (saisir avec +indicatif)' }] },
      { k: 'tel', label: 'Numéro WhatsApp', type: 'tel', mode: 'tel', req: true, full: true }],
    onSave: async (v) => {
      // Maroc : le 0 initial se retire (06… -> +212 6…). Gabon : le numéro se garde tel qu'affiché par WhatsApp (05 51… -> +241 05 51…).
      const brut = digits(v.tel); let num;
      if (brut.startsWith('+') || brut.startsWith('00')) num = brut.replace(/^\+/, '').replace(/^00/, '');
      else if (!v.pays) return toast('Autre pays : saisissez le numéro avec +indicatif.');
      else num = v.pays + (v.pays === '212' ? brut.replace(/^0/, '') : brut);
      if (num.length < 10 || num.length > 15) return toast('Numéro invalide : vérifiez le pays et le numéro.');
      let token; try { token = await commun.creerInvitation(v.prenom.trim(), S.db.compte.prenom); } catch (ex) { return toast(ex.message); }
      const lien = `${base}#/invitation/${token}`;
      const txt = `Salut ${v.prenom} ! Voici JITAL, notre outil : ${lien}\n\nLe lien est personnel et ne marche qu'une fois (7 jours).\n1) Ouvre-le et crée ton espace (ton identifiant + ton mot de passe à toi) : il reste privé, personne d'autre n'y a accès.\n2) Choisis ensuite ton mot de passe pour l'espace commun (projets conclus de l'équipe).\n\nSur téléphone, tu peux l'installer comme une application (bouton Installer).\n— ${S.db.compte.prenom || ''}`;
      const w = window.open(`https://wa.me/${num}?text=${encodeURIComponent(txt)}`, '_blank', 'noopener');
      if (!w) toast('Autorisez l\'ouverture de fenêtres pour WhatsApp.'); else toast('WhatsApp ouvert : relisez puis envoyez.');
    } });
}
// Page ouverte depuis le lien d'invitation : choix du mot de passe de l'espace commun.
function vInvitation() {
  // Plus de lien à usage unique : l'accès à l'équipe se crée tout seul au déverrouillage.
  sessionStorage.removeItem('jital.invit'); setTimeout(() => { location.hash = '#/accueil'; }, 0);
  return h('section', { class: 'card glass' }, h('h2', {}, 'Bienvenue sur JITAL'), h('p', { class: 's' }, 'Ouverture…'));
}
function vCommun() {
  $('#top-title').textContent = 'Espace commun';
  clearInterval(communTimer);
  const box = h('div', { class: 'grid' });
  if (!commun.configured()) return h('div', { class: 'empty' }, 'Espace commun non configuré.');
  if (!commun.connected()) {
    const mail = h('input', { type: 'email', placeholder: 'identifiant (prénom) ou e-mail', value: S.db.compte.prenom || '', autocomplete: 'username', 'aria-label': 'Identifiant ou e-mail' });
    const pw = h('input', { type: 'password', placeholder: 'mot de passe de l\'espace commun', autocomplete: 'current-password', 'aria-label': 'Mot de passe' });
    const err = h('div', { class: 'err' });
    const go = (fn) => async () => { err.textContent = ''; try { const r = await fn(mail.value.trim(), pw.value); if (r === 'confirm') { err.textContent = 'Compte créé : confirmez l\'e-mail reçu, puis connectez-vous.'; return; } await retenirAcces(mail.value.trim(), pw.value); demarrerPresence(); route(); } catch (ex) { err.textContent = ex.message; } };
    box.append(h('section', { class: 'card glass' }, h('h2', {}, 'Équipe'),
      h('p', { class: 's' }, 'Réservé à Andy, Francesca et Younes. Seuls le nom du projet, le lien, la commande, l\'avancement et la livraison sont partagés — jamais les clients.'),
      h('div', { class: 'form' }, h('label', {}, 'Identifiant', mail), h('label', {}, 'Mot de passe', pw), err,
        h('div', { class: 'actions' }, ib('unlock', 'Se connecter', go(commun.login), 'pri'), ib('send', 'Inviter un membre sur WhatsApp', inviter)),
        h('p', { class: 's' }, 'Pas encore d\'accès ? Demandez une invitation WhatsApp à Younes.'))));
    return box;
  }
  const liste = h('div', { class: 'list' });
  const nom = () => S.db.compte.prenom || commun.email();
  const sel = (map, val, onch, label) => h('select', { 'aria-label': label, title: label, onchange: (e) => onch(e.target.value) }, Object.entries(map).map(([v, l]) => h('option', { value: v, selected: v === val ? true : null }, l)));
  async function charge() {
    try {
      const rows = await commun.list();
      liste.replaceChildren(...(rows.length ? rows.map((r) => {
        const url = safeUrl(r.lien);
        const patch = (k) => async (v) => { try { await commun.update(r.id, { [k]: v }, nom()); charge(); } catch (ex) { toast(ex.message); } };
        const cur = Math.max(0, ETAPES.findIndex((e) => e.v === (r.etape || 'brief')));
        return h('div', { class: 'row static' }, h('span', { class: 'ib sm' }, ico('globe')),
          h('div', { class: 'grow' }, h('div', { class: 't' }, r.nom),
            h('div', { class: 's' }, url ? h('a', { class: 'lnk', href: url, target: '_blank', rel: 'noopener noreferrer' }, hostOf(url)) : 'Pas encore en ligne', r.maj_par ? ` · modifié par ${r.maj_par}` : ''),
            h('div', { class: 'steps' }, ETAPES.map((e, i) => h('button', { type: 'button', class: 'dot' + (i <= cur ? ' on' : ''), title: 'Avancement : ' + e.l, 'aria-label': 'Avancement : ' + e.l, onclick: () => patch('etape')(e.v) })), h('span', { class: 'steps-l' }, ETAPES[cur].l)),
            h('div', { class: 'actions', style: 'margin-top:6px' }, sel(COMMANDES, r.commande || 'aucune', patch('commande'), 'Commande'), sel(LIVRAISONS, r.livraison || 'a_livrer', patch('livraison'), 'Livraison'))),
          h('span', { class: 'pill conclu' }, 'Conclu'));
      }) : [h('div', { class: 'empty' }, ico('layers', 28))]));
    } catch (ex) { if (ex.message === 'NON_CONNECTE') return route(); liste.replaceChildren(h('div', { class: 'empty' }, 'Accès refusé ou hors ligne : ' + ex.message)); }
  }
  const conclus = S.db.projets.filter((p) => p.statut === 'conclu');
  box.append(h('section', { class: 'card glass' },
    h('h2', {}, 'Marchés conclus', h('span', { class: 's' }, ' · ' + commun.email())),
    liste,
    h('div', { class: 'actions' },
      conclus.length && ib('upload', 'Partager mes projets conclus avec l\'équipe', async () => { await publierCommun(conclus); charge(); }),
      ib('send', 'Inviter un membre sur WhatsApp', inviter),
      ib('back', 'Se déconnecter de l\'espace commun', async () => { commun.logout(); await oublierAcces(); arreterPresence(); dessinerPresence(); route(); }, 'quiet'))));
  charge(); communTimer = setInterval(() => { if (location.hash.startsWith('#/commun')) charge(); else clearInterval(communTimer); }, 8000);
  return box;
}

// ---------- commandes ----------
function vCommandes() {
  $('#top-title').textContent = 'Commandes';
  const orders = allOrders().sort((a, b) => (b.dateCommande || '').localeCompare(a.dateCommande || ''));
  return h('div', { class: 'grid two' }, STATUTS.map((s) => { const items = orders.filter((o) => o.statut === s.v);
    return h('section', { class: 'card glass' }, h('h2', {}, s.l, h('span', { class: 'pill ' + s.v }, items.length)), items.length ? h('div', { class: 'list' }, items.map(orderRow)) : h('div', { class: 'empty' }, ico('package', 26))); }));
}

/* ===================== DEVIS ===================== */
function calc(d) {
  const cat = S.db.catalogue, f = cat.formules.find((x) => x.id === d.formuleId), lignes = [];
  if (f) lignes.push({ lib: `${f.nom}${f.pagesMax > 0 ? ' — ' + d.pages + ' page' + (d.pages > 1 ? 's' : '') : ''}${f.contenu ? ' : ' + f.contenu : ''}`, qte: 1, pu: f.prix });
  for (const o of d.options) { const opt = cat.options.find((x) => x.id === o.id); if (opt && !(opt.seo && f?.seoInclus)) lignes.push({ lib: opt.nom, qte: o.qte, pu: opt.prix }); }
  lignes.forEach((l) => (l.total = l.qte * l.pu));
  const sous = lignes.reduce((a, l) => a + l.total, 0);
  let total = sous - Math.round((sous * (d.remisePct || 0)) / 100);
  if (d.prixImpose > 0) total = d.prixImpose;
  const acompte = Math.round((total * (d.acomptePct || 0)) / 100);
  // L'hébergement est présenté à part du prix du site (comme sur la grille).
  const heb = f?.appli ? { txt: 'Hébergement payant ; frais Google Play et Apple à la charge du client.', court: '—' }
    : !f || d.hebergement === 'aucun' ? { txt: 'Hébergement : non inclus.', court: '—' }
    : { txt: `Hébergement : 1re année OFFERTE, puis ${fmtMoney(f.hebAn2)} par an.`, court: 'offert 1 an, puis ' + fmtMoney(f.hebAn2) + ' / an' };
  const paiement = d.acomptePct > 0 ? `Acompte de ${fmtMoney(acompte)} (${d.acomptePct} %) à la commande, le solde à la livraison.` : (cat.conditionPaiement || '');
  return { lignes, sous, remise: sous - total, total, acompte, heb, paiement, formuleNom: f?.nom || '',
    optionsTxt: lignes.map((l) => '• ' + l.lib + (l.qte > 1 ? ' × ' + l.qte : '')).join('\n') };
}
const modifsTxt = () => { const c = S.db.catalogue; return c.prixModif ? `Modifications après livraison : ${c.modifGratuites > 1 ? 'les ' + c.modifGratuites + ' premières sont GRATUITES' : 'la 1re modification est GRATUITE'}, ensuite ${fmtMoney(c.prixModif)} par modification.` : ''; };
// Présentation personnelle en tête du devis (« 10JITAL » s'écrit avec un 1, un 0, puis JITAL).
function presentation() {
  const nom = S.db.compte.prenom || '', ent = S.db.catalogue.entreprise?.nom || APP_NAME;
  return /^francesca$/i.test(nom.trim()) ? `C'est votre conseillère Francesca de chez ${ent}.` : `C'est ${nom || 'votre contact'} de chez ${ent}, votre contact pour ce projet.`;
}
function resolveText(txt, d, c, k) {
  const m = { prenom: c.prenom || '', nom: c.nom || '', formule: k.formuleNom, total: fmtMoney(k.total), acompte: fmtMoney(k.acompte), acomptePct: d.acomptePct,
    hebergement: k.heb.txt, modifications: modifsTxt(), paiement: k.paiement, validite: fmtDate(d.validite), numero: d.numero, couleurs: d.couleurs || 'à définir ensemble', signature: S.db.compte.prenom || '', options: k.optionsTxt, entreprise: S.db.catalogue.entreprise?.nom || APP_NAME, presentation: presentation() };
  return txt.replace(/\{(\w+)\}/g, (x, key) => (key in m ? m[key] : x));
}
function devisMessage(d, c, k) {
  let t = resolveText(d.texte || '', d, c, k);
  if (d.texteMode === 'libre' && d.inclureTableau) t += '\n\n' + k.lignes.map((l) => `• ${l.lib}${l.qte > 1 ? ' × ' + l.qte : ''} : ${fmtMoney(l.total)}`).join('\n') + `\nPrix du site : ${fmtMoney(k.total)}\n${k.heb.txt}\n${k.paiement}`;
  return t;
}
function devisRow(d) {
  const c = getClient(d.clientId) || {}, k = d.fige || calc(d);
  return h('button', { class: 'row', onclick: () => (location.hash = '#/devis/' + d.id) }, h('span', { class: 'ib gold sm' }, ico('file')),
    h('div', { class: 'grow' }, h('div', { class: 't' }, `${d.numero} · ${fullName(c)}`), h('div', { class: 's' }, `${k.formuleNom || 'Devis'} · ${fmtMoney(k.total)} · ${fmtDate(d.date)}`)),
    h('span', { class: 'pill ' + d.statut }, DEVIS_STATUTS[d.statut]));
}
function vDevisListe() {
  $('#top-title').textContent = 'Devis';
  const list = [...S.db.devis].sort((a, b) => b.date.localeCompare(a.date) || b.numero.localeCompare(a.numero));
  return h('div', {}, h('div', { class: 'bar' }, ib('plus', 'Nouveau devis', () => newDevis(), 'gold lg'), ib('tag', 'Mes formules, options et tarifs', () => (location.hash = '#/tarifs'), 'lg')),
    !S.db.catalogue.valide && bannerTarifs(),
    list.length ? h('div', { class: 'list' }, list.map(devisRow)) : h('div', { class: 'empty' }, ico('file', 30)));
}
const bannerTarifs = () => h('div', { class: 'banner' }, ico('alert', 24), h('span', { style: 'flex:1' }, 'Les tarifs sont des exemples : vérifiez-les avant d\'envoyer un devis.'), ib('tag', 'Vérifier mes tarifs', () => (location.hash = '#/tarifs'), 'gold sm'));
function newDevis(clientId) {
  if (!S.db.clients.length) { toast('Ajoutez d\'abord un client.'); return (location.hash = '#/clients'); }
  const cat = S.db.catalogue;
  openForm({ title: 'Nouveau devis', fields: [{ k: 'clientId', label: 'Pour quel client ?', type: 'select', full: true, def: clientId, options: S.db.clients.map((c) => ({ v: c.id, l: fullName(c) })) }],
    onSave: async (v) => {
      const n = S.db.devis.filter((x) => x.numero.startsWith('DEV-' + new Date().getFullYear())).length + 1;
      const f = cat.formules[0];
      const d = { id: uid(), numero: `DEV-${new Date().getFullYear()}-${String(n).padStart(3, '0')}`, clientId: v.clientId, date: today(), validite: addDays(today(), cat.validiteJours || 30),
        formuleId: f?.id, pages: f?.pagesMin || 0, options: [], hebergement: 'annuel', remisePct: 0, prixImpose: 0, acomptePct: cat.acomptePct ?? 0, couleurs: '',
        texteMode: 'modele', texte: TEXTE_MODELE, inclureTableau: true, statut: 'brouillon' };
      S.db.devis.push(d); await persist(); location.hash = '#/devis/' + d.id;
    } });
}
function devisDoc(d, c, k) {
  const ent = S.db.catalogue.entreprise, texte = resolveText(d.texte || '', d, c, k);
  const rows = k.lignes.map((l) => `<tr><td>${esc(l.lib)}</td><td class="r">${l.qte}</td><td class="r">${esc(fmtMoney(l.pu))}</td><td class="r">${esc(fmtMoney(l.total))}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${esc(d.numero)}</title><style>
body{font-family:system-ui,Segoe UI,Roboto,sans-serif;color:#18223a;max-width:780px;margin:30px auto;padding:0 20px;line-height:1.5}
h1{margin:0;font-size:1.6rem} .top{display:flex;justify-content:space-between;border-bottom:3px solid #2f6bff;padding-bottom:12px;margin-bottom:20px}
.m{color:#62708b;font-size:.9rem} pre{white-space:pre-wrap;font:inherit;background:#f5f7fb;padding:16px;border-radius:12px}
table{width:100%;border-collapse:collapse;margin:16px 0} th,td{padding:8px;border-bottom:1px solid #dde3ee;text-align:left} .r{text-align:right}
.tot td{font-weight:800;font-size:1.1rem;border-top:2px solid #18223a} button{padding:10px 18px;font:inherit;border-radius:10px;border:1px solid #2f6bff;background:#2f6bff;color:#fff;cursor:pointer}
@media print{button{display:none}}</style></head><body>
<div class="top"><div><h1>${esc(ent.nom || APP_NAME)}</h1><div class="m">${esc(ent.contact)}</div></div><div style="text-align:right"><b>Devis ${esc(d.numero)}</b><div class="m">${esc(fmtDate(d.date))}<br>Valable jusqu'au ${esc(fmtDate(d.validite))}</div></div></div>
<p class="m">Pour : <b style="color:#18223a">${esc(fullName(c))}</b>${c.email ? ' · ' + esc(c.email) : ''}${c.telephone ? ' · ' + esc(c.telephone) : ''}</p>
<pre>${esc(texte)}</pre>
${d.inclureTableau ? `<table><thead><tr><th>Désignation</th><th class="r">Qté</th><th class="r">Prix unitaire</th><th class="r">Total</th></tr></thead><tbody>${rows}
${k.remise ? `<tr><td colspan="3" class="r">${k.remise > 0 ? 'Remise' : 'Ajustement'}</td><td class="r">${esc(fmtMoney(-k.remise))}</td></tr>` : ''}
<tr class="tot"><td colspan="3" class="r">Prix du site</td><td class="r">${esc(fmtMoney(k.total))}</td></tr>
<tr><td colspan="4" class="m">${esc(k.heb.txt)}</td></tr>
${k.paiement ? `<tr><td colspan="4" class="m">${esc(k.paiement)}</td></tr>` : ''}</tbody></table>` : ''}
<button onclick="window.print()">Imprimer / Enregistrer en PDF</button></body></html>`;
}
function vDevis(id) {
  const d = getDevis(id); if (!d) { location.hash = '#/devis'; return h('div'); }
  const c = getClient(d.clientId) || {}, cat = S.db.catalogue;
  d.hebergement ||= 'annuel';
  $('#top-title').textContent = d.numero + ' · ' + fullName(c);
  let canal = 'WhatsApp', t;
  const touch = () => { clearTimeout(t); t = setTimeout(persist, 400); };
  const pickers = h('div', {}), summary = h('div', {});
  const redraw = () => { touch(); drawPickers(); drawSummary(); };

  function drawPickers() {
    const f = cat.formules.find((x) => x.id === d.formuleId);
    pickers.replaceChildren(h('div', {},
      h('div', { class: 'seg-label' }, 'Pack'),
      h('div', { class: 'pick-grid' }, cat.formules.map((x) => h('button', { type: 'button', class: 'card-pick' + (x.id === d.formuleId ? ' on' : ''), title: x.contenu || x.nom, onclick: () => {
        d.formuleId = x.id; d.pages = x.pagesMax > 0 ? Math.min(x.pagesMax, Math.max(x.pagesMin || 1, d.pages || 0)) : 0; redraw(); } },
        h('span', { class: 'ib lg ' + (x.id === d.formuleId ? 'pri' : '') }, ico(x.ic || 'globe', 26)), h('span', { class: 'nm' }, x.nom), h('span', { class: 'pr' }, fmtMoney(x.prix))))),
      f && f.pagesMax > 0 && f.pagesMax > (f.pagesMin || 1) ? [h('div', { class: 'seg-label' }, `Nombre de pages (${f.pagesMin} à ${f.pagesMax})`),
        h('div', { class: 'stepper', style: 'margin-bottom:14px' }, ib('minus', 'Moins de pages', () => { d.pages = Math.max(f.pagesMin || 1, d.pages - 1); redraw(); }, 'sm'), h('b', {}, d.pages),
          ib('plus', 'Plus de pages', () => { d.pages = Math.min(f.pagesMax, d.pages + 1); redraw(); }, 'sm'))] : null,
      !f?.appli && h('div', { class: 'seg-label' }, 'Hébergement'),
      !f?.appli && h('div', { class: 'seg' }, [['aucun', 'x', 'Sans hébergement'], ['annuel', 'cloudUp', 'Avec hébergement (1re année offerte)']]
        .map(([v, icn, l]) => ib(icn, l, () => { d.hebergement = v; redraw(); }, d.hebergement === v ? 'on' : ''))),
      h('div', { class: 'seg-label' }, 'Options'),
      h('div', { class: 'list', style: 'margin-bottom:14px' }, cat.options.filter((o) => !(o.seo && f?.seoInclus)).map((o) => {
        const sel = d.options.find((x) => x.id === o.id);
        const toggle = () => { d.options = sel ? d.options.filter((x) => x !== sel) : [...d.options, { id: o.id, qte: 1 }]; redraw(); };
        return h('div', { class: 'opt' + (sel ? ' on' : '') }, h('button', { type: 'button', class: 'ib sm ' + (sel ? 'ok' : ''), title: sel ? 'Retirer' : 'Ajouter', 'aria-label': (sel ? 'Retirer ' : 'Ajouter ') + o.nom, onclick: toggle }, ico(sel ? 'check' : 'plus')),
          h('div', { class: 'grow' }, h('div', {}, o.nom), h('div', { class: 's' }, fmtMoney(o.prix))));
      })),
      f?.seoInclus && h('p', { class: 'hint' }, 'Référencement Google déjà inclus dans ce pack.'),
      h('div', { class: 'form-grid' },
        h('label', { class: 'full' }, 'Couleurs et style du site', h('input', { value: d.couleurs, placeholder: 'ex. bleu nuit et or', oninput: (e) => { d.couleurs = e.target.value; touch(); } })),
        h('label', {}, 'Remise (%)', h('input', { type: 'number', min: 0, max: 100, value: d.remisePct || 0, oninput: (e) => { d.remisePct = +e.target.value || 0; touch(); drawSummary(); } })),
        h('label', {}, 'Prix final imposé (FCFA, vide = automatique)', h('input', { type: 'number', min: 0, value: d.prixImpose || '', oninput: (e) => { d.prixImpose = +e.target.value || 0; touch(); drawSummary(); } })),
        h('label', {}, 'Acompte (%) — 0 = paiement après satisfaction', h('input', { type: 'number', min: 0, max: 100, value: d.acomptePct, oninput: (e) => { d.acomptePct = +e.target.value || 0; touch(); drawSummary(); } })),
        h('label', {}, 'Valable jusqu\'au', h('input', { type: 'date', value: d.validite, oninput: (e) => { d.validite = e.target.value; touch(); } })))));
  }

  const k0 = () => calc(d);
  function drawSummary() {
    const k = k0();
    summary.replaceChildren(h('section', { class: 'card glass sticky' }, h('h2', {}, 'Chiffrage', h('span', { class: 'pill ' + d.statut }, DEVIS_STATUTS[d.statut])),
      k.lignes.map((l) => h('div', { class: 'sum-line' }, h('span', {}, l.lib + (l.qte > 1 ? ' × ' + l.qte : '')), h('b', {}, fmtMoney(l.total)))),
      k.remise ? h('div', { class: 'sum-line' }, h('span', { class: 'l' }, k.remise > 0 ? 'Remise' : 'Ajustement'), h('b', {}, fmtMoney(-k.remise))) : null,
      h('div', { class: 'sum-line tot' }, h('span', {}, 'Prix du site'), h('span', { class: 'grad' }, fmtMoney(k.total))),
      h('div', { class: 'sum-line' }, h('span', { class: 'l' }, 'Hébergement'), h('b', {}, k.heb.court)),
      d.acomptePct > 0 ? h('div', { class: 'sum-line' }, h('span', { class: 'l' }, `Acompte ${d.acomptePct} %`), h('b', {}, fmtMoney(k.acompte))) : h('div', { class: 'sum-line' }, h('span', { class: 'l' }, 'Paiement'), h('b', {}, 'après satisfaction')),
      h('div', { class: 'actions', style: 'margin-top:14px;justify-content:space-between' }, canalChips(() => canal, (v) => (canal = v)),
        h('div', { class: 'actions' }, ib('eye', 'Aperçu / imprimer / PDF', preview, 'sm'), ib('send', 'Envoyer le devis au client', envoyerDevis, 'pri lg'))),
      h('div', { class: 'actions', style: 'margin-top:12px' },
        ib('undo', 'Remettre en brouillon', () => setStatut('brouillon'), 'sm'), ib('check', 'Devis accepté par le client : marché conclu', () => accepterDevis(), 'ok sm'), ib('x', 'Devis refusé', () => setStatut('refuse'), 'dng sm'),
        h('span', { style: 'margin-left:auto' }, ib('trash', 'Supprimer ce devis', async () => { if (confirm('Supprimer ce devis ?')) { S.db.devis = S.db.devis.filter((x) => x !== d); await persist(); location.hash = '#/devis'; } }, 'dng sm')))));
  }
  const setStatut = async (s) => { d.statut = s; await persist(); drawSummary(); toast('Devis : ' + DEVIS_STATUTS[s].toLowerCase()); };
  // Règle : un devis reste PRIVÉ tant que le client n'a pas confirmé. Accepté = marché conclu = destiné à toute l'équipe.
  const accepterDevis = () => {
    const mine = S.db.projets.filter((p) => p.clientId === c.id), k = k0();
    openForm({ title: 'Devis accepté : quel projet est conclu ?',
      fields: [{ k: 'projetId', label: 'Projet', type: 'select', full: true, def: mine[0]?.id || 'new', options: [...mine.map((p) => ({ v: p.id, l: p.nom })), { v: 'new', l: '+ Nouveau projet' }] },
        { k: 'nom', label: 'Nom du nouveau projet (si « Nouveau »)', full: true }],
      onSave: async (v) => {
        let p = S.db.projets.find((x) => x.id === v.projetId);
        if (!p) { if (!v.nom) return toast('Indiquez le nom du projet.'); p = { id: uid(), clientId: c.id, nom: v.nom, url: '', etape: 'brief', livraison: 'a_livrer' }; S.db.projets.push(p); }
        Object.assign(p, { statut: 'conclu', prix: k.total, commande: p.commande && p.commande !== 'aucune' ? p.commande : 'passee', concluLe: today() });
        d.statut = 'accepte'; d.fige = k; d.projetId = p.id; if (c.statut === 'Prospect') c.statut = 'Client';
        await persist(); drawSummary(); toast('Marché conclu ✔'); publierCommun([p]);
      } });
  };
  const preview = () => { const w = window.open(URL.createObjectURL(new Blob([devisDoc(d, c, k0())], { type: 'text/html' })), '_blank'); if (!w) toast('Autorisez l\'ouverture de fenêtres pour l\'aperçu.'); };
  const envoyerDevis = async () => {
    if (!cat.valide) { toast('Vérifiez d\'abord vos tarifs (icône tarifs).'); return (location.hash = '#/tarifs'); }
    if (!d.texte.trim() && !d.inclureTableau) return toast('Le devis est vide : écrivez un texte ou gardez le tableau.');
    const k = k0();
    try { await envoyer(c, canal, devisMessage(d, c, k), 'Devis ' + d.numero); d.fige = k; if (d.statut === 'brouillon') d.statut = 'envoye'; await persist(); drawSummary(); toast('Devis prêt : envoyez-le dans l\'application ouverte ✔'); }
    catch (ex) { toast(ex.message); }
  };

  // Texte de l'offre : prérempli (modifiable) ou page blanche
  const area = h('textarea', { style: 'min-height:260px', 'aria-label': 'Texte de l\'offre', value: d.texte, oninput: (e) => { d.texte = e.target.value; touch(); } });
  const modes = h('div', { class: 'seg' }), tokens = h('div', { class: 'actions', style: 'margin-bottom:10px;gap:6px' });
  const drawModes = () => {
    modes.replaceChildren(
      ib('file', 'Texte prérempli : je change juste les couleurs ou les prix', () => setTexte('modele'), d.texteMode === 'modele' ? 'on' : ''),
      ib('pen', 'Page blanche : j\'écris mon propre texte', () => setTexte('libre'), d.texteMode === 'libre' ? 'on' : ''),
      ib('calc', d.inclureTableau ? 'Tableau des prix inclus (cliquer pour retirer)' : 'Tableau des prix non inclus (cliquer pour l\'ajouter)', () => { d.inclureTableau = !d.inclureTableau; touch(); drawModes(); }, d.inclureTableau ? 'gold' : ''));
    tokens.replaceChildren(...TOKENS.map((tk) => h('button', { type: 'button', class: 'chip-tok', title: 'Insérer {' + tk + '} : se remplit automatiquement', onclick: () => {
      const a = area, s = a.selectionStart ?? a.value.length; a.setRangeText('{' + tk + '}', s, a.selectionEnd ?? s, 'end'); d.texte = a.value; touch(); a.focus(); } }, '{' + tk + '}')));
  };
  const setTexte = (mode) => {
    if (mode === d.texteMode) { if (mode === 'modele' && confirm('Remettre le texte prérempli d\'origine ? Vos modifications seront perdues.')) { d.texte = TEXTE_MODELE; area.value = d.texte; touch(); } return; }
    if (d.texte.trim() && !confirm(mode === 'libre' ? 'Effacer le texte prérempli pour écrire le vôtre ?' : 'Remplacer votre texte par le texte prérempli ?')) return;
    d.texteMode = mode; d.texte = mode === 'libre' ? '' : TEXTE_MODELE; area.value = d.texte; touch(); drawModes(); area.focus();
  };
  drawModes(); drawPickers(); drawSummary();

  return h('div', {}, h('div', { class: 'bar' }, ib('back', 'Tous les devis', () => (location.hash = '#/devis'), 'sm'), c.id && ib('users', 'Voir la fiche client', () => (location.hash = '#/client/' + c.id), 'sm')),
    !cat.valide && bannerTarifs(),
    h('div', { class: 'grid two' },
      h('div', { class: 'grid' }, h('section', { class: 'card glass' }, h('h2', {}, 'Le site'), pickers),
        h('section', { class: 'card glass' }, h('h2', {}, 'Texte de l\'offre', modes), h('p', { class: 'hint' }, 'Les mots entre { } se remplissent tout seuls (prix, options, hébergement…). Vous pouvez tout modifier ou tout effacer.'), tokens, area)),
      summary));
}
function vCatalogue() {
  $('#top-title').textContent = 'Mes tarifs';
  const w = structuredClone(S.db.catalogue), box = h('div', {});
  const num = (obj, key, ph, cls = '') => h('label', { class: cls }, ph, h('input', { type: 'number', min: 0, value: obj[key] || 0, oninput: (e) => (obj[key] = +e.target.value || 0) }));
  const txt = (obj, key, ph, cls = '') => h('label', { class: cls }, ph, h('input', { value: obj[key] || '', oninput: (e) => (obj[key] = e.target.value) }));
  const draw = () => box.replaceChildren(
    h('section', { class: 'card glass' }, h('h2', {}, 'Mon entreprise'), h('div', { class: 'form-grid' }, txt(w.entreprise, 'nom', 'Nom affiché sur les devis'), txt(w.entreprise, 'contact', 'Contact / villes'),
      num(w, 'acomptePct', 'Acompte par défaut (%) — 0 = paiement après satisfaction'), num(w, 'validiteJours', 'Validité du devis (jours)'), txt(w, 'conditionPaiement', 'Phrase de paiement (si pas d\'acompte)', 'full'))),
    h('div', { style: 'height:14px' }),
    h('section', { class: 'card glass' }, h('h2', {}, 'Packs', ib('plus', 'Ajouter un pack', () => { w.formules.push({ id: uid(), ic: 'globe', nom: 'Nouveau pack', contenu: '', prix: 0, pagesMin: 0, pagesMax: 0, hebAn1: 0, hebAn2: 0, delai: 0 }); draw(); }, 'pri sm')),
      w.formules.map((f) => h('div', { class: 'cat-row', style: 'display:block' },
        h('div', { class: 'form-grid' }, txt(f, 'nom', 'Nom du pack'), num(f, 'prix', 'Prix du site (FCFA)'), txt(f, 'contenu', 'Contenu', 'full'),
          num(f, 'pagesMin', 'Pages min (0 = sans choix)'), num(f, 'pagesMax', 'Pages max'), num(f, 'hebAn1', 'Hébergement 1re année (FCFA)'), num(f, 'hebAn2', 'Hébergement par an dès la 2e année (FCFA)'),
          h('label', {}, 'Référencement Google inclus', h('select', { onchange: (e) => (f.seoInclus = e.target.value === '1') }, h('option', { value: '0', selected: !f.seoInclus }, 'Non'), h('option', { value: '1', selected: !!f.seoInclus }, 'Oui')))),
        h('div', { class: 'actions', style: 'justify-content:flex-end' }, ib('trash', 'Supprimer ce pack', () => { w.formules = w.formules.filter((x) => x !== f); draw(); }, 'dng sm'))))),
    h('div', { style: 'height:14px' }),
    h('section', { class: 'card glass' }, h('h2', {}, 'Options', ib('plus', 'Ajouter une option', () => { w.options.push({ id: uid(), nom: 'Nouvelle option', prix: 0 }); draw(); }, 'pri sm')),
      w.options.map((o) => h('div', { class: 'cat-row opts' }, txt(o, 'nom', 'Nom'), num(o, 'prix', 'Prix (FCFA)'), h('span'), ib('trash', 'Supprimer cette option', () => { w.options = w.options.filter((x) => x !== o); draw(); }, 'dng sm')))));
  draw();
  return h('div', {}, h('div', { class: 'bar' }, ib('back', 'Retour aux devis', () => (location.hash = '#/devis'), 'sm'),
    ib('check', 'Valider mes tarifs', async () => { w.valide = true; w.v = 2; w.majLe = today(); S.db.catalogue = w; await persist(); toast('Tarifs enregistrés ✔'); location.hash = '#/devis'; }, 'ok lg')),
    !S.db.catalogue.valide && h('div', { class: 'banner' }, ico('alert', 24), 'Vérifiez ces tarifs, puis validez.'), box);
}

/* ===================== PROSPECTION ===================== */
function parseCsv(text) {
  const first = text.split('\n')[0] || '', sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  const head = (rows.shift() || []).map((x) => x.trim().toLowerCase());
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, (r[i] || '').trim()])));
}
function normalizeProspect(r, source) {
  const pick = (...ks) => { for (const k of ks) if (r[k] != null && String(r[k]).trim()) return String(r[k]).trim(); return ''; };
  const nom = pick('nom', 'name', 'title', 'entreprise', 'business', 'business_name'); if (!nom) return null;
  return { id: uid(), nom, source, categorie: pick('categorie', 'catégorie', 'category', 'type', 'activite', 'activité'), ville: pick('ville', 'city', 'locality'), pays: pick('pays', 'country'),
    telephone: pick('telephone', 'téléphone', 'phone', 'tel', 'phone_number'), adresse: pick('adresse', 'address', 'full_address'), site: pick('site', 'website', 'site_web', 'url', 'websiteuri'),
    maps: safeUrl(pick('maps', 'maps_url', 'google_maps_url', 'googlemapsuri', 'link')) || '', statut: 'nouveau', ajouteLe: today() };
}
async function importProspects(items, source) {
  const seen = new Set(S.db.prospects.map((p) => (p.nom + '|' + digits(p.telephone)).toLowerCase()));
  let ok = 0, avecSite = 0, doublons = 0;
  for (const r of items) {
    const p = normalizeProspect(r, source); if (!p) continue;
    if (p.site) { avecSite++; continue; }
    const k = (p.nom + '|' + digits(p.telephone)).toLowerCase(); if (seen.has(k)) { doublons++; continue; }
    seen.add(k); S.db.prospects.push(p); ok++;
  }
  await refresh(); toast(`${ok} prospect(s) ajouté(s) · ${avecSite} ignoré(s) car ils ont un site · ${doublons} doublon(s)`);
}
function vProspection() {
  $('#top-title').textContent = 'Prospection';
  const P = S.db.prospects, nouveaux = P.filter((p) => p.statut === 'nouveau'), acontacter = P.filter((p) => p.statut === 'a_contacter');
  const setStatut = async (p, st) => { p.statut = st; await refresh(); };
  const toClient = async (p) => {
    const c = { id: uid(), prenom: p.nom, nom: '', telephone: p.telephone, email: '', site: '', adresse: [p.adresse, p.ville, p.pays].filter(Boolean).join(', '), statut: 'Prospect',
      notes: `Prospect trouvé via ${p.source}${p.categorie ? ' — ' + p.categorie : ''}. Sans site web.`, creeLe: today(), commandes: [], messages: [] };
    S.db.clients.push(c); p.statut = 'converti'; await persist(); location.hash = '#/client/' + c.id; toast('Ajouté aux clients (Prospect) ✔');
  };
  const pRow = (p, actions) => h('div', { class: 'row static' }, h('div', { class: 'avatar' }, (p.nom[0] || '?').toUpperCase()),
    h('div', { class: 'grow' }, h('div', { class: 't' }, p.nom), h('div', { class: 's' }, [p.categorie, p.ville, p.pays, p.telephone].filter(Boolean).join(' · ') || 'Pas de détails'), h('div', { class: 's' }, `Source : ${p.source} · aucun site web`)),
    h('div', { class: 'actions' }, p.maps && ia('pin', 'Voir sur Google Maps', p.maps, 'sm', true), actions));
  const file = h('input', { type: 'file', accept: '.csv,.json,text/csv,application/json', hidden: true });
  const sourceName = h('input', { value: 'JitalServe', 'aria-label': 'Nom de la source' });
  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    try { const t = await f.text(); const items = f.name.toLowerCase().endsWith('.json') ? [].concat((() => { const j = JSON.parse(t); return j.results || j.items || j; })()) : parseCsv(t); await importProspects(items, sourceName.value.trim() || 'Import'); }
    catch { toast('Fichier illisible (CSV ou JSON attendu).'); }
  });
  const metier = h('input', { placeholder: 'ex. restaurant, salon de coiffure, garage', 'aria-label': 'Activité' }), lieu = h('input', { value: 'Libreville, Gabon', 'aria-label': 'Lieu' });
  const openMaps = () => { if (!metier.value.trim()) return toast('Indiquez un type d\'activité.'); window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${metier.value.trim()} ${lieu.value.trim()}`), '_blank', 'noopener,noreferrer'); };
  const addManual = () => openForm({ title: 'Ajouter un prospect', fields: [{ k: 'nom', label: 'Nom de l\'entreprise', req: true, full: true }, { k: 'categorie', label: 'Activité' }, { k: 'telephone', label: 'Téléphone', type: 'tel' },
    { k: 'ville', label: 'Ville' }, { k: 'pays', label: 'Pays', def: 'Gabon' }, { k: 'adresse', label: 'Adresse', full: true }, { k: 'maps', label: 'Lien Google Maps', full: true }],
    onSave: async (v) => { const p = normalizeProspect(v, 'Saisie manuelle'); if (p) { S.db.prospects.push(p); await refresh(); toast('Prospect ajouté ✔'); } } });
  return h('div', {},
    h('div', { class: 'grid two' },
      h('section', { class: 'card glass' }, h('h2', {}, 'Suggestions', h('span', { class: 'pill exp' }, nouveaux.length)),
        nouveaux.length ? h('div', { class: 'list' }, nouveaux.map((p) => pRow(p, [ib('check', 'Je vais le contacter', () => setStatut(p, 'a_contacter'), 'ok sm'), ib('x', 'Écarter', () => setStatut(p, 'ecarte'), 'dng sm')]))) : h('div', { class: 'empty' }, ico('target', 28), 'Importez une recherche ou cherchez sur Google Maps')),
      h('div', { class: 'grid' },
        h('section', { class: 'card glass' }, h('h2', {}, 'Importer (JitalServe, Maps…)'),
          h('p', { class: 'hint' }, 'Fichier CSV ou JSON. Seuls les commerces SANS site web sont gardés ; doublons ignorés.'), h('label', {}, 'Source', sourceName),
          h('div', { class: 'actions' }, ib('upload', 'Importer un fichier', () => file.click(), 'pri lg'), file),
          h('p', { class: 'hint' }, 'Colonnes reconnues : nom/name, categorie/category, ville/city, pays/country, telephone/phone, adresse/address, site/website, maps/google_maps_url.')),
        h('section', { class: 'card glass' }, h('h2', {}, 'Google Maps'), h('div', { class: 'form-grid' }, h('label', {}, 'Activité', metier), h('label', {}, 'Lieu', lieu)),
          h('div', { class: 'actions' }, ib('pin', 'Chercher sur Google Maps', openMaps, 'lg'), ib('plus', 'Ajouter un prospect à la main', addManual, 'sm')),
          h('p', { class: 'hint' }, 'Fiche sans bouton « Site Web » = prospect idéal.')))),
    h('div', { style: 'height:14px' }),
    h('section', { class: 'card glass' }, h('h2', {}, 'À contacter', h('span', { class: 'pill liv' }, acontacter.length)),
      acontacter.length ? h('div', { class: 'list' }, acontacter.map((p) => pRow(p, [ib('users', 'Créer la fiche client', () => toClient(p), 'pri sm'), ib('undo', 'Remettre dans les suggestions', () => setStatut(p, 'nouveau'), 'sm')]))) : h('div', { class: 'empty' }, ico('users', 26))),
    h('p', { class: 'note' }, 'Ne contactez que des professionnels, présentez-vous clairement et arrêtez dès qu\'on refuse (loi gabonaise n°001/2011 sur les données personnelles, modifiée en 2023).'));
}

/* ===================== RÉDACTION ===================== */
function vRedaction() {
  $('#top-title').textContent = 'Rédaction';
  const titre = h('input', { placeholder: 'Titre', 'aria-label': 'Titre' });
  const txt = h('textarea', { style: 'min-height:220px', placeholder: 'Écrivez ici…', 'aria-label': 'Texte' });
  const clientSel = h('select', { 'aria-label': 'Client lié' }, h('option', { value: '' }, 'Aucun client lié'), S.db.clients.map((c) => h('option', { value: c.id }, fullName(c))));
  const saved = h('div', { class: 'list' });
  const draw = () => saved.replaceChildren(...(S.db.notes.length ? [...S.db.notes].reverse().map((n) => h('div', { class: 'row static' },
    h('div', { class: 'grow' }, h('div', { class: 't' }, n.titre || 'Sans titre'), h('div', { class: 's' }, `${fmtDate(n.date)}${n.clientId && getClient(n.clientId) ? ' · ' + fullName(getClient(n.clientId)) : ''}`), h('div', { style: 'white-space:pre-wrap;margin-top:6px;font-size:.88rem' }, n.texte)),
    h('div', { class: 'actions' }, ib('edit', 'Reprendre ce texte', () => { titre.value = n.titre; txt.value = n.texte; clientSel.value = n.clientId || ''; scrollTo(0, 0); }, 'sm'),
      ib('trash', 'Supprimer', async () => { if (confirm('Supprimer ce texte ?')) { S.db.notes = S.db.notes.filter((x) => x !== n); await refresh(); } }, 'dng sm')))) : [h('div', { class: 'empty' }, ico('pen', 28))]));
  draw();
  return h('div', { class: 'grid two' },
    h('section', { class: 'card glass' }, h('h2', {}, 'Nouveau texte'), h('label', {}, 'Titre', titre), h('label', {}, 'Client lié', clientSel), h('label', {}, 'Texte', txt),
      h('div', { class: 'actions' },
        ib('save', 'Enregistrer', async () => { if (!txt.value.trim()) return toast('Le texte est vide.'); S.db.notes.push({ id: uid(), titre: titre.value.trim(), texte: txt.value, clientId: clientSel.value, date: today() }); await refresh(); toast('Texte enregistré ✔'); }, 'ok'),
        ib('spark', 'Brouillon par l\'IA (bientôt)', () => toast('L\'assistant IA sera branché à une prochaine étape.'), 'gold'),
        ib('copy', 'Copier', async () => { try { await navigator.clipboard.writeText(txt.value); toast('Copié ✔'); } catch { toast('Copie impossible.'); } }))),
    h('section', { class: 'card glass' }, h('h2', {}, 'Textes enregistrés'), saved));
}

/* ===================== RÉGLAGES ===================== */
function vReglages() {
  $('#top-title').textContent = 'Réglages';
  const tplCards = S.db.templates.map((t, i) => {
    const titre = h('input', { value: t.titre }), texte = h('textarea', { value: t.texte, style: 'min-height:100px' });
    return h('div', { style: 'margin-bottom:14px' }, h('label', {}, `Message ${i + 1}`, titre), h('label', {}, 'Texte', texte), ib('save', 'Enregistrer ce message', async () => { t.titre = titre.value.trim() || t.titre; t.texte = texte.value; await persist(); toast('Message enregistré ✔'); }, 'ok sm'));
  });
  const verrou = h('select', { 'aria-label': 'Verrouillage automatique' }, [[1, '1 minute'], [5, '5 minutes'], [15, '15 minutes'], [0, 'Jamais']].map(([v, l]) => h('option', { value: v, selected: v === S.db.reglages.verrouMinutes }, l)));
  verrou.addEventListener('change', async () => { S.db.reglages.verrouMinutes = +verrou.value; await persist(); armIdle(); toast('Enregistré ✔'); });
  const exportBackup = () => { const blob = new Blob([JSON.stringify(readVaults()[S.vid])], { type: 'application/json' }); const a = h('a', { href: URL.createObjectURL(blob), download: `sauvegarde-jitalcrm-${today()}.json` }); document.body.append(a); a.click(); a.remove(); };
  const imp = h('input', { type: 'file', accept: 'application/json', hidden: true });
  imp.addEventListener('change', async () => {
    const f = imp.files[0]; if (!f) return;
    try { const v = JSON.parse(await f.text()); if (!v.salt || !v.iv || !v.ct) throw 0;
      const vid = S.vid; if (!confirm('Remplacer les données de CE compte par cette sauvegarde ? (Elle doit avoir été faite avec les mêmes identifiant et mot de passe.)')) return;
      const all = readVaults(); all[vid] = v; writeVaults(all); lockNow(); toast('Sauvegarde importée : reconnectez-vous.'); } catch { toast('Fichier de sauvegarde invalide.'); }
  });
  const changePw = () => openForm({ title: 'Changer identifiant / mot de passe', fields: [{ k: 'id', label: 'Nouvel identifiant', req: true, full: true }, { k: 'pw', label: 'Nouveau mot de passe (8 caractères min.)', type: 'password', req: true, full: true }],
    onSave: async (v) => {
      if (v.pw.length < 8) return toast('8 caractères minimum.');
      const nvid = await sha256Hex(v.id), all = readVaults(); if (nvid !== S.vid && all[nvid]) return toast('Cet identifiant existe déjà sur cet appareil.');
      delete all[S.vid]; writeVaults(all); S.vid = nvid; S.salt = newSalt(); S.key = await deriveKey(v.id, v.pw, S.salt); await persist(); toast('Identifiants changés ✔');
    } });
  const supprimerCompte = () => { if (prompt('Supprimer CE compte de cet appareil ? (Les copies sur Drive ne sont pas touchées.)\nTapez SUPPRIMER pour confirmer :') === 'SUPPRIMER') { const all = readVaults(); delete all[S.vid]; writeVaults(all); lockNow(); toast('Compte supprimé de cet appareil.'); } };
  const dd = S.db.reglages.driveDernier;
  return h('div', { class: 'grid two' },
    h('section', { class: 'card glass' }, h('h2', {}, 'Les 3 messages'), h('p', { class: 'hint' }, 'Modèles provisoires. Variables : {prenom} {nom} {commande} {suivi} {livraison} {montant} {signature}'), tplCards),
    h('div', { class: 'grid' },
      h('section', { class: 'card glass' }, h('h2', {}, 'Mon compte'),
        h('dl', { class: 'kv', style: 'margin-bottom:14px' }, h('dt', {}, 'Prénom'), h('dd', {}, S.db.compte.prenom || '—'), h('dt', {}, 'E-mail'), h('dd', {}, S.db.compte.email || '—'),
          h('dt', {}, 'Rôle'), h('dd', {}, 'Administrateur de son propre compte'), h('dt', {}, 'Confirmation'), h('dd', {}, S.db.compte.emailVerifie ? 'E-mail confirmé ✔' : 'À activer (nécessite le serveur, étape suivante)')),
        h('label', {}, 'Verrouillage automatique', verrou),
        h('div', { class: 'actions' }, ib('tag', 'Mes tarifs de devis', () => (location.hash = '#/tarifs'), 'gold'), ib('sliders', 'Changer identifiant / mot de passe', changePw), ib('lock', 'Verrouiller', lockNow), ib('trash', 'Supprimer mon compte de cet appareil', supprimerCompte, 'dng')),
        h('p', { class: 'note' }, 'Données chiffrées (AES-256) sur cet appareil avec votre identifiant et votre mot de passe. Personne d\'autre ne peut les lire.')),
      h('section', { class: 'card glass' }, h('h2', {}, 'Sauvegarde'),
        h('p', { class: 'hint' }, dd ? 'Dernière sauvegarde Drive : ' + new Date(dd).toLocaleString('fr-FR') : 'Pas encore sauvegardé sur Drive.'),
        h('div', { class: 'actions' }, ib('cloudUp', 'Enregistrer sur mon Drive', driveSave, 'pri'), ib('sliders', 'Identifiant client Google', driveSetup, 'sm'),
          ib('download', 'Exporter un fichier chiffré', exportBackup, 'sm'), ib('upload', 'Importer un fichier chiffré', () => imp.click(), 'sm'), imp))));
}

// ---------- démarrage ----------
document.title = APP_NAME;
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
showLock();
