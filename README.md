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

## AI team
Once the site is built, the founder's **Your AI team** tab has three workers (`src/lib/team.ts`), each a structured Claude call over the plan and the live Softr bookings:
- **Marketing**: social posts, Google Business Profile updates, outreach and review requests
- **Bookings**: confirmations, reminders, thank-yous, and gaps in the schedule
- **Money**: revenue numbers (computed in code from bookings x prices, never by Claude), pricing ideas, admin, launch checklist
- **Ask your team**: a chat where the right worker answers

Workers write drafts only: nothing is sent or posted for the founder; they copy, share or open it in their email app and mark it done.
Workers only read Softr. Reports live in the project's `team` field (last 10 per worker).

| Step | Route |
|---|---|
| Reports and chat | `GET /api/projects/:id/team` |
| Mark a draft done/skipped, save time zone | `PATCH /api/projects/:id/team` |
| Run one worker now | `POST /api/projects/:id/team/run` `{worker}` |
| Ask the team | `POST /api/projects/:id/team/ask` `{message}` |
| Daily run (Vercel Cron, 14:00 UTC) | `GET /api/cron/team` with `Authorization: Bearer $CRON_SECRET` |

Vercel Hobby allows one cron run a day; each live business runs in its own function call and at most once per local day.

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
- Workers sending messages themselves (needs an email/SMS provider such as Resend or Twilio)
- Change requests ("add a service", "change my prices") after launch
- Phone app (Expo) on the same API routes
