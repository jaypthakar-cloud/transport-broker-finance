# Put the app on Vercel

1. Put this project in a private GitHub repository, then sign in to Vercel and choose **Add New → Project**. Import that repository. Vercel detects Next.js automatically; no `vercel.json` is needed.
2. In the project settings, open **Environment Variables**. Add `DATABASE_URL` using the Neon pooled connection string, and add `AUTH_SECRET` using a long random value. Keep both private. Choose Production and Preview if you want both versions to work.
3. Save the variables and choose **Deploy**. When it finishes, open the provided link and sign in.
4. Check `/api/health`; it should return `{"status":"ok","database":"postgres"}`.

The demo account is already in the hosted database. `SEED_EMAIL` and `SEED_PASSWORD` are only needed if you intentionally run `npm run db:seed:remote` yourself. For a new database, run `npm run db:migrate:remote` once from a computer with `DATABASE_URL` set before deploying.

`DATABASE_SSL` (default `require`) and `DATABASE_POOL_MAX` are optional settings. `DATABASE_SSL_CA` is only needed if the database uses a certificate not trusted by Node. The alternative URL names `POSTGRES_URL` and `POSTGRES_PRISMA_URL` can be used instead of `DATABASE_URL`. If you later switch to Supabase Auth, set `AUTH_PROVIDER=supabase`, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; `NEXT_PUBLIC_SITE_URL` is optional for OAuth redirects.

Do not put secrets in variables whose names start with `NEXT_PUBLIC_`, and do not share the database URL or session secret.
