# Supabase setup without sign-in

Run `schema.sql` in Supabase Dashboard > SQL Editor, or execute it through the Supabase CLI. The app stores payroll periods directly with its public key and does not use Authentication.

Because this is a browser app with no sign-in, anyone who has the deployed app URL can read, create, edit, and delete its payroll periods. Do not use this mode for sensitive or shared data.
