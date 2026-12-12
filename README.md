# FoundIt!

Launch and run a service booking business from your phone. A founder answers a short chat interview, approves a
Claude-written plan, and FoundIt has Claude build their booking site (database, logins, permissions, hosting) in Softr.

## Stack
- Next.js (App Router, TypeScript, Tailwind), mobile-first, installable as a PWA
- Claude API (`claude-opus-5-5`): interview, plan (structured output), and the Softr build via the MCP connector
- Softr MCP server (`https://mcp.softr.io/mcp`) for each founder's app
- Supabase Postgres for FoundIt's own data (falls back to a local JSON file in dev)
- Phase 2: Expo app calling the same `/api` routes

## Run locally
```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev
```

## Flow and API
| Step | Route |
|---|---|
| Create a project | `POST /api/projects` |
| Interview turn | `POST /api/projects/:id/interview` `{message?}` |
| Generate plan / save edits | `POST` / `PUT /api/projects/:id/plan` |
| Approve | `POST /api/projects/:id/approve` |
| Build in Softr (background) | `POST /api/projects/:id/build`, then poll `GET /api/projects/:id` |

## Sign-in
Founders sign in with an emailed link (Supabase Auth, PKCE via `/auth/callback`). Supabase only lets you edit email templates (to send a 6-digit code instead) after setting up custom SMTP. With no Supabase settings (local dev only) everyone gets an
anonymous id. Production refuses to run signed-out.

## Long builds
A Softr build takes longer than one Vercel function run (300s on Hobby). `src/lib/build-runner.ts` runs it in slices:
each run saves Claude's conversation to the project, then calls `/api/projects/:id/build/continue` (HMAC-signed with
`FOUNDIT_SECRET_KEY`) for the next slice. If a run dies, the next status poll resumes from the last checkpoint.

## Deploy (Vercel + Supabase)
1. Supabase: create a project, run `supabase/schema.sql` in the SQL editor.
2. Vercel: import the GitHub repo, add the env vars from `.env.example`, deploy.
3. Supabase Authentication > URL Configuration: set Site URL to the Vercel URL and add `https://<vercel-url>/auth/callback` to Redirect URLs.

## Not done yet
- Change requests ("add a service", "change my prices") after launch
- Phone app (Expo) on the same API routes
