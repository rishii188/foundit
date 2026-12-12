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

## Not done yet
- Real sign-in (currently an anonymous cookie id; Supabase Auth next)
- Durable background jobs for builds (currently `after()`; needs a long `maxDuration` host or a queue)
- Launch (publish) button, bookings view, change requests
