# uinmgm App Backend

The uinmgm team's own console: setup invitations for customer companies, the app and module price list,
company status, and (next) support tickets. Served at https://uinmgmapp.github.io/uinmgm-backend/.

- Its own sign-in (a separate session store), apart from Workplace and the platforms. Only people on the
  App Backend staff list get in, and an authenticator app is required.
- For now it lives inside the uinmgm-core Supabase project, in the locked `vendor` schema. Customer logins
  can't reach it: the tables have no grants, and every `vb_` function checks App Backend staff and the
  authenticator step.
- `backend-login` (Edge Function in uinmgm-core) makes a customer admin's login with a temporary password.
- Never put a secret or service_role key in this site.
