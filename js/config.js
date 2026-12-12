// Réglages de l'application (aucun secret ici).
export const APP_NAME = 'JITALCRM';
// Identifiant client OAuth Google (public). À créer une fois dans Google Cloud Console
// (type « Application Web », origine JavaScript = l'adresse de l'application).
// Il peut aussi être saisi dans l'application (icône Drive) sans toucher au code.
export const GOOGLE_CLIENT_ID = '';

// Espace commun (Supabase, offre gratuite). URL et clé « anon » sont publiques par conception :
// l'accès réel est protégé côté base (RLS, réservé aux e-mails des membres).
export const SUPABASE_URL = 'https://zujuljrqqvlzxceatecu.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_IeT2KfZiObsvGJ3Cyl1kQQ_dNNjiGcJ';
