# Supabase + Google setup

1. In Supabase Dashboard, open **SQL Editor** and run `schema.sql`.
2. In Google Cloud Console, create a **Web application** OAuth client.
   - Add the deployed app origin and local development origin, for example `http://localhost:3000`, to **Authorized JavaScript origins**.
   - Add `https://ytuqyvqlnqacixrvusov.supabase.co/auth/v1/callback` to **Authorized redirect URIs**.
3. In Supabase Dashboard > Authentication > Providers > Google, enable Google and paste the OAuth Client ID and Client Secret.
4. In Supabase Dashboard > Authentication > URL Configuration, add every app URL to the redirect allow list. Set the production URL as Site URL.
5. Serve the app from an HTTP(S) origin; Google OAuth will not work when opening `index.html` directly with `file://`.

The public Supabase URL and publishable key are intentionally used in `js/supabase.js`. Do not add a service-role key to browser code.
