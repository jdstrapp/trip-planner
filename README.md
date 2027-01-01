# Trip Planner

A private, single-owner trip planner: a website for planning trips, with optional read-only published trips, and an iPhone app for travelling.

- **Live site:** https://jdstrapp.github.io/trip-planner/
- **Status page:** https://jdstrapp.github.io/trip-planner/health

Built with Expo (React Native, one codebase for the website and the iPhone) and TypeScript, Supabase (Postgres with row-level security, Auth, Storage, Edge Functions) and GitHub Pages.

## Layout

```text
src/app/          screens (Expo Router); a file ending .ios.tsx is the iPhone version
src/components/   shared UI
src/config/       public build configuration
src/data/         Supabase client and data access
src/domain/       business rules as plain, tested code
src/features/     one folder for each part of the app
src/providers/    app-wide providers (auth)
src/theme/        visual tokens
src/widgets/      the iPhone Home Screen and Lock Screen widget
tests/            unit tests (Vitest)
supabase/         migrations, Edge Functions, auth config, database tests
scripts/          build helpers (Pages fallback, secret scan), website test sign-in
```

## Environment

| Variable | Where | Secret? |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `.env.local` locally; GitHub repository variable for builds | No, public by design |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | as above (`sb_publishable_...`) | No, public by design |
| `EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`, `EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID` | as above | No, the key is locked to the site |
| `EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY` | EAS environment variable (production) | No, the key is locked to the app |
| `EXPO_PUBLIC_BUILD_SHA` | set by the deploy workflow | No |
| Claude API key, Maps server key, Google Calendar client | Supabase Edge Function secrets only | **Yes**: never in this repository or the web build |

The app refuses to start with anything other than a publishable key, and `npm run build:web` fails if the output contains a secret key, a `service_role` token, a Claude key, a private key or a database password URL.

## Commands

```bash
npm install          # once
npm run web          # local dev server: http://localhost:8081/trip-planner/
npm run check        # typecheck + function syntax + lint + unit tests
npm run build:web    # static export to dist/ + secret scan
npm run test:db      # row-level security tests against the linked Supabase project (rolled back)
```

Database changes are SQL migrations in `supabase/migrations/`, applied with `npx supabase db push --remote`. Auth settings live in `supabase/config.jsonc`; review with `npx supabase config diff` before `npx supabase config push`.

## Deployment

Every push to `main` runs the checks, builds the site and publishes it to GitHub Pages (`.github/workflows/deploy.yml`). Pull requests run the checks only.

Server functions are deployed with `npx supabase functions deploy <name>`.

The iPhone app is built by EAS and sent to TestFlight:

```bash
npx eas-cli build -p ios --profile production --auto-submit
```

## Security model

- Sign-ups are disabled; only the owner account exists.
- Every table has row-level security: a signed-in user can only see and change their own rows. The anonymous role has no table access.
- Published trips are served through a database function that returns only public fields.
- Files live in a private storage bucket, under the owner's own folder.
