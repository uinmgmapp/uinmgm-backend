// Public connection settings. App Backend lives for now inside the core Supabase project (uinmgm-core, Singapore),
// in its own locked area: every call goes through vb_ database functions that check App Backend staff and the
// authenticator step. The publishable key is safe in a public site. Never put a secret or service_role key here.
export const CONFIG = {
  supabaseUrl: 'https://gsibxpqwdtjjpnlimkvn.supabase.co',
  supabaseKey: 'sb_publishable_SOEBI8-cVA8cpxLAkS3ZAQ_GD0VxYra',
  workplaceUrl: 'https://uinmgmapp.github.io/',
};
if (/^sb_secret_|service_role/.test(CONFIG.supabaseKey)) {
  throw new Error('A secret key is in config.ts. Remove it and rotate it in Supabase.');
}
