// Chiffrement local : PBKDF2 (identifiant + mot de passe) -> AES-GCM 256.
// Rien ne quitte l'appareil en clair. Sans l'identifiant ET le mot de passe de Francesca,
// les données sont illisibles (y compris pour le propriétaire du projet).
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}
export function unb64(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export function newSalt() {
  return b64(crypto.getRandomValues(new Uint8Array(16)));
}

export async function deriveKey(identifiant, motDePasse, saltB64) {
  // L'identifiant fait partie du secret : il faut les deux pour ouvrir le coffre.
  const secret = identifiant.trim().toLowerCase() + '\u0000' + motDePasse;
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64(saltB64), iterations: 310000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJson(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: b64(iv), ct: b64(ct) };
}

export async function decryptJson(key, { iv, ct }) {
  const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
  return JSON.parse(dec.decode(buf));
}

// Empreinte de l'identifiant : sert uniquement à retrouver le bon coffre sur l'appareil
// (les identifiants ne sont jamais stockés en clair).
export async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode('jitalcrm:' + text.trim().toLowerCase()));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
