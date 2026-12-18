# WorkloadIQ

**Know exactly how your business is using its people, where work is piling up, and how to distribute it better.**

WorkloadIQ is a multi-tenant SaaS app for tracking employee workload, capacity, overdue work and bottlenecks. It works for any industry.

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · Supabase (Auth + Postgres + Row Level Security) · Stripe · Anthropic Claude (optional) · Resend (optional)

---

## Quick start (local)

Requirements: Node 20+, Docker (for the local Supabase stack).

```bash
npm install
npm run db:start          # starts local Supabase (Postgres, Auth, Studio) in Docker
cp .env.example .env.local
```

`npm run db:start` prints an **API URL**, an **anon key** and a **service_role key**. Put them in `.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
SUPABASE_SERVICE_ROLE_KEY=<service_role key>
CRON_SECRET=<any random string>
```

Then:

```bash
npm run db:reset          # applies supabase/migrations/* in order
npm run dev               # http://localhost:3000
```

Sign up, then either create your company workspace or click **Try demo workspace**. The demo is a separate workspace full of clearly labelled fictional data. It never mixes with a real company.

Local auth emails (sign-up confirmations, password resets) appear in Mailpit at http://127.0.0.1:54324.

### Useful scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server / production build / production server |
| `npm run typecheck` / `lint` | TypeScript and ESLint |
| `npm test` | Unit tests for the workload engine |
| `npm run db:reset` | Recreate the local database from the migrations |
| `npm run db:test` | Run the database security tests (RLS, role checks, plan limits) |
| `npm run db:types` | Regenerate `src/lib/database.types.ts` after schema changes |

---

## Environment variables

`.env.example` lists every variable with comments. Copy it to `.env.local` for local work. In production, set the same variables in your hosting provider. **Never commit `.env.local`.**

Only variables prefixed `NEXT_PUBLIC_` reach the browser. Those are the app URL, the Supabase URL, the anon key and the Google button flag. Every secret (service role, Stripe, Anthropic, Resend, cron) is read only on the server.

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | yes | Public URL. Used for auth redirects, invitation links and Stripe return URLs |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | yes in production | Stripe webhooks, the daily job, workload-threshold notifications |
| `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` | no | Shows the "Continue with Google" button |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | no | WorkloadIQ Intelligence (AI assistant) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_STARTER/GROWTH/BUSINESS` | for paid plans | Billing |
| `RESEND_API_KEY`, `EMAIL_FROM` | no | Email for invitations and notifications |
| `CRON_SECRET` | recommended | Protects `/api/cron/daily` |

---

## Database (Supabase)

### Production setup

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the migrations **in filename order**. Pick one method:
   - **CLI (recommended):** `npx supabase login`, then `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
   - **SQL editor (easiest):** open `supabase/setup.sql`, copy the whole file, paste it into **SQL Editor → New query** and press **Run**. Do this once, on a new, empty project. The file is the migrations below joined together (`npm run db:bundle` regenerates it).
   - **Updating a project you already set up:** run only the migration files added since, e.g. `supabase/migrations/20261221000007_multiple_titles_departments.sql`, the same way. Each is safe to run more than once.
   - **SQL editor, file by file:** paste and run each file in `supabase/migrations/` one at a time, in this order:
     1. `20261218000001_schema.sql`: tables, indexes, constraints
     2. `20261218000002_security.sql`: Row Level Security policies and role helpers
     3. `20261218000003_functions.sql`: RPCs, triggers, notifications, seat limits
     4. `20261218000004_plan_limits.sql`: project limits per plan
3. In **Authentication → URL Configuration**, set the Site URL to your app URL. Add `https://your-domain/**` to the redirect URLs.
4. Copy the URL, anon key and service_role key from **Project Settings → API** into your environment.

### How tenant isolation works

- Every business table has a `company_id`, and **RLS is enabled on every table**. Policies use security-definer helpers (`is_member`, `is_manager`, `is_admin`, `is_owner`) that check the user's membership in that specific company. Users of one company can't read or write another company's rows, even by calling the database API directly.
- Roles are enforced in the database as well as the server:
  - **Employees** see their own tasks and workload.
  - **Managers** can be scoped to departments on the Business plan.
  - **Only the owner** can grant the administrator role, change company settings, manage billing or delete the workspace.
- Plan limits (seat count, active projects) are enforced by database triggers. A modified client can't bypass them.
- The `subscriptions` table can only be written by the service role, so plans change only through verified Stripe events.
- Invitation tokens are stored only as SHA-256 hashes. An invitation can only be accepted by the email address it was sent to.
- `supabase/tests/rls_test.sql` (`npm run db:test`) tests these rules against a live database.

---

## Stripe billing

Without Stripe configured, the Billing page says billing isn't connected and lists the missing settings. Purchase buttons stay disabled. Nothing pretends to take a payment.

1. In the Stripe dashboard (start in **test mode**), create three products with monthly recurring prices: Starter $49, Growth $99, Business $199. Copy each **price ID** (`price_...`) into `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_GROWTH` and `STRIPE_PRICE_BUSINESS`.
2. Copy the secret key (`sk_test_...`) into `STRIPE_SECRET_KEY`.
3. Add a webhook endpoint at `https://your-domain/api/stripe/webhook` with these events:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`.
   Copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
   - Locally: `stripe listen --forward-to localhost:3000/api/stripe/webhook` prints a `whsec_...` secret to use.
4. Enable the **Customer portal** (Settings → Billing → Customer portal) so owners can update cards and download invoices.
5. `SUPABASE_SERVICE_ROLE_KEY` must be set, because verified updates are saved with it.

How it works:
- **Checkout:** Stripe Checkout handles the first subscription. The plan changes only after Stripe confirms it, through the signed webhook or by re-fetching the checkout session from Stripe when the owner returns.
- **Upgrades and downgrades** between paid plans are prorated. Upgrades use `pending_if_incomplete`, so the new plan applies only once the payment succeeds.
- **Downgrade to Free** cancels at the end of the billing period. Paid features stay until then. Nothing is deleted.
- **Failed payments** keep paid features during `past_due`. When the subscription becomes `unpaid` or is canceled, the workspace falls back to Free limits.
- Plans, prices, seat limits and feature flags live in `src/lib/plans.ts`.

---

## Promo codes

A workspace owner can enter a promo code on **Billing** to use a paid plan for free. No card is needed, and it works even before Stripe is set up. The launch code `IQ2027` gives the **Business plan free for 3 months**.

- **Checks happen in the database:** `redeem_promo_code()` makes sure the caller owns the workspace and that it isn't a demo, the code is active and not used up, the workspace hasn't used this code before, and it has no paid Stripe subscription.
- **Clients can't read the codes:** the `promo_codes` table has no read policies.
- **When the period ends,** the workspace counts as Free straight away (in the app and in the database's seat and project limits), and the daily job writes the Free plan back. Nothing is deleted. If the workspace then has more than 3 active employees, those people stay active, but no new ones can be activated until it's back under the limit.
- **Paying during a promo:** if the owner subscribes, Stripe takes over and the free period ends.

Manage codes in the Supabase **SQL Editor**:

```sql
-- Add a code: Growth plan free for 1 month, first 50 workspaces, redeemable until June 30, 2027
insert into public.promo_codes (code, plan, months, max_redemptions, redeemable_until, description)
values ('SPRING27', 'growth', 1, 50, '2027-06-30 23:59:59+00', 'Spring offer');

-- Stop a code being redeemed (workspaces that already used it keep their free period)
update public.promo_codes set active = false where code = 'IQ2027';

-- Who has used a code
select c.name, r.code, r.plan, r.redeemed_at, r.ends_at
from public.promo_redemptions r join public.companies c on c.id = r.company_id
order by r.redeemed_at desc;
```

Codes are stored in UPPER CASE. Customers can type them in any case.

---

## AI assistant (WorkloadIQ Intelligence)

**Status: beta, free on every plan.** Intelligence is under development, so it is not part of any paid plan. `FREE_BETA_FEATURES` in `src/lib/plans.ts` makes it available to every workspace, and the pricing and billing pages say it's free. To make it paid later, remove `ai_assistant` from that list and add it back to the plans that should include it.

Optional. Without a key, the Intelligence page says that asking questions is coming soon, and still shows data-driven key insights. Every other part of the app works without a key. **Note:** if you set a key while Intelligence is free, every workspace (on any plan) can use the chat, and the Anthropic usage is billed to you.

- Create an API key at [console.anthropic.com](https://console.anthropic.com) (API Keys). If you use the Anthropic CLI, `ant auth login` signs you in to the Console from a browser. Then set `ANTHROPIC_API_KEY` in `.env.local` locally, or in your host's environment in production. The assistant turns on only when this variable is present.
- `AI_MODEL` defaults to `claude-opus-5-5`.
- The key is used only in `/api/ai/chat`, a server route, and is never sent to the browser.
- The assistant is available to managers and above (on every plan while it's in beta). It is rate-limited per user.
- Server-side model fallbacks are enabled. If a request is declined by a safety classifier, Anthropic retries it on a fallback model automatically.
- The assistant receives a summary of the company's workload data (no employee emails). It is instructed to:
  - use only that data and show its numbers;
  - say when information isn't available;
  - never make employment decisions or label people's performance.

---

## Email (optional)

Set `RESEND_API_KEY` and `EMAIL_FROM` (a sender on a domain you've verified in Resend) to email invitations and task assignments. Users can turn email on or off in **Settings → Profile & notifications**.

Without email, invitations show a copyable link to share yourself, and notifications appear in the app.

## Google sign-in (optional)

1. Create an OAuth client in Google Cloud Console. Set the authorized redirect URI to `https://<project-ref>.supabase.co/auth/v1/callback`.
2. Enable the Google provider in Supabase (**Authentication → Providers → Google**) with that client ID and secret.
3. Set `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`.

## Daily job

`/api/cron/daily` does three things:
- creates deadline-approaching and overdue notifications (de-duplicated);
- moves workspaces whose promo period has ended back to the Free plan;
- records each company's daily workload snapshot, which powers trends and history.

It requires `Authorization: Bearer $CRON_SECRET`.
- **Vercel:** `vercel.json` already schedules it daily. Set `CRON_SECRET` in the project and Vercel sends the header automatically.
- **Elsewhere:** call it once a day, for example:
  `curl -H "Authorization: Bearer $CRON_SECRET" https://your-domain/api/cron/daily`

Snapshots are also recorded whenever someone opens the dashboard.

---

## How workload is calculated

- **Workload %** = remaining hours ÷ available hours × 100. Example: 36 h assigned ÷ 40 h available = 90%.
- **Remaining hours** = estimate × (1 − progress). Completed tasks count as 0. Shared tasks are split evenly between assignees.
- Remaining hours are spread across the assignee's working days up to the deadline, skipping their time off (a 40h task due in four weeks adds ~10h to each week, not 40h to this one). Overdue work counts in full today. Tasks without a deadline are spread over a configurable horizon.
- The **Capacity planner** shows this week by week (6 or 12 weeks) for every person, so crunch weeks are visible in advance.
- **Capacity** = each person's weekly hours spread over the company's working days, minus time off.
- **Categories:** 0–49% Low, 50–79% Healthy, 80–99% High, 100%+ Overloaded. These are customizable on the Business plan.
- "Overdue" is derived from the deadline in the company's time zone.

The engine lives in `src/lib/workload/` (`npm test` covers it).

## Job titles and departments

- **Job titles:** a person can have up to 5 (for example "Co-founder" and "CFO"). They are stored in `employees.job_titles`, and `employees.job_title` is kept in step automatically as one line ("Co-founder, CFO") for lists and search.
- **Departments:** each person has a **main department** (`employees.department_id`, shown first) and can **also work in** others (`employee_departments`, which always includes the main one).
  - Someone in several departments counts fully in each department's workload. Company totals count them once.
  - Department filters (workload, capacity, reports) and Smart Distribution's "works in the same department" match any of a person's departments.
  - A manager limited to certain departments can manage anyone who belongs to at least one of them.

---

## Welcome tour and Help

- **Welcome tour:** new accounts see a short tour (up to 20 steps, fewer for employees) the first time they open the app. Finishing or closing it is remembered on the user's account (`tour_completed_at` in the auth user's metadata), so it isn't shown again. Accounts created before the tour existed don't get it automatically.
- **Help page:** under **Help** in the sidebar. Anyone can restart the tour there, and it lists step-by-step guides that open the right page and highlight each thing to click.
- **Adding a guide:** guides live in `src/components/tour/guides.ts`. Each step points at an element marked with `data-tour="…"` (or an input id). If that element isn't on screen, the step is shown as a plain card instead.

---

## Co-owners

Owners can invite someone as a **co-owner** (Settings → Members & invitations → *Invite them as* → **Co-owner**), or make an existing member one from their role menu. Co-owners can do everything the founder can, including billing, members and settings.

- **Free:** owners never use a seat. An employee record linked to an owner's login doesn't count toward the plan's active-employee limit (`seats_used()` in the database is the single place seats are counted; the limit trigger, the Employees page and Billing all use it).
- **Limits:** up to 5 owners per workspace. Only owners can invite or promote co-owners, and only owners can change or remove them.
- **The founder** (the person who created the workspace) can't be demoted or removed, and is the only one who can delete the workspace. Co-owners can leave from their profile settings.
- Turning a co-owner back into a non-owner needs a free seat, because their employee record starts counting again.

---

## Employee view (view as employee)

Owners, admins and managers can see the app the way an employee does: click **View as employee** in the top bar (or **View as …** on an employee's page) and choose either **a specific person** (exactly their tasks, workload and menus; colleagues by name only) or **any employee** (the pages and menus with no one's data).

- A yellow bar shows whose view you're in, with **Switch** and **Exit employee view**.
- It's read-only: buttons and fields on the page are switched off, and every server action refuses to change data while the preview is on. Actions always run with your real role and identity, so a preview can never act as the employee.
- Notifications, settings and billing are your own and aren't part of the preview.
- The choice is kept in an httpOnly cookie (`wiq_view_as`, 8 hours) for that workspace, and it is checked on every request: only managers and above can preview, and only employees of the same workspace. No database change is needed.

---

## Employee accounts

A boss adds someone on **Employees**, opens their page and clicks **Invite to workspace** (role *Employee* is preselected). When the person accepts, their login is linked to that employee profile and they land on **My work**. Employees only see:

- their own tasks (and projects, with figures limited to their tasks), their own workload and time off, notifications and their profile settings;
- colleagues' **names and job titles** where needed (co-assignees, "waiting on", comment authors), never colleagues' emails, hours, skills, workload or time off.

Manager pages (Employees, Workload, Capacity, Distribution, Bottlenecks, Intelligence, Reports, workspace settings) redirect employees to My work, and the database enforces the same limits with Row Level Security.

## My work (everyone's homepage)

Every user linked to an employee profile gets a **My work** page listing their own tasks, most urgent first. Urgency combines the deadline, the priority and whether progress is keeping pace, on a five-step scale from green (*Plenty of time*) to red (*Act now*); each level is also labelled in text, not shown by colour alone. Progress bars show where each task stands, with a marker for where it would be if the work were spread evenly up to the deadline. People can update progress, change status or mark a task done right there. Employees land on this page when they sign in.

## Workspaces in the URL

App pages live under `/w/<workspace-id>/…`, so two browser tabs can show two different workspaces (for example the demo and your real company) without affecting each other. Old links without the prefix still work: they are redirected to the workspace you used last.

## Project layout

```
src/app/(marketing)   landing page and pricing
src/app/(auth)        sign in/up, password reset, invitation acceptance
src/app/onboarding    workspace creation and demo workspace
src/app/(app)         the product: dashboard, employees, tasks, projects, workload,
                      distribution, bottlenecks, intelligence, reports, notifications,
                      settings, billing
src/app/api           AI chat, CSV export, Stripe webhook, daily cron
src/lib/actions       server actions (every one re-checks auth, role, plan and input)
src/lib/workload      workload engine, smart distribution, bottleneck detection
src/lib/billing.ts    Stripe integration
supabase/migrations   database schema, RLS and functions
supabase/tests        database security tests
```

## Deploying

1. Push to a Git provider and import the project into Vercel (or any Node host).
2. Set all environment variables, with `NEXT_PUBLIC_APP_URL` set to your production URL.
3. Apply the migrations to your Supabase project (see above).
4. Configure the Stripe webhook against the production URL.
