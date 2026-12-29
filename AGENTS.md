# Brinset engineering handbook

This file is the working guide for people and coding agents changing Brinset. The repository is the source of truth. The root `README.md` is still the create-next-app stub and does not describe the product.

Where this document says a rule is implemented, that behaviour is present in application code or in `supabase/migrations`. Where it says a rule is only agreed, it is a project requirement that is not fully enforced or not present in this repository. Do not treat an unapplied migration as live database state. This repository cannot prove which migrations have been executed on the hosted Supabase project.

## 1. Project overview

Brinset is a phone-first workspace for small shops: fashion vendors, retail stores, gadget shops, cosmetics businesses, food vendors, mini supermarkets, and sellers who also trade on Instagram or WhatsApp.

Implemented scope:

- One owned shop per account (`businesses.owner_id` is unique). That limit does not prevent the same account from holding staff memberships in other businesses.
- Inventory, cart sales, receipts, discounts, credit sales, customers, debts, debt payments, expenses, storefront orders, activity, analytics, close of day, and a public storefront.
- Staff invited by email code, with Active, Paused, and Revoked access.
- Customer archive. An owner can hide a customer from new sales and debts without deleting the row or its sales, debts, or payments.
- An owner can also be active staff at another shop and must choose a workspace when more than one is open.
- Plans `trial`, `starter`, and `pro` are stored on the business. The first 14 days are a free Pro trial with no card. After that, Starter is ₦5,000/month and Pro is ₦10,000/month. Paystack confirms the first card payment. Later months are charged by Brinset with the saved reusable authorisation, including a 7-day retry window. `048_subscription_billing.sql` creates the billing tables. `049_billing_audit_remediation.sql` must be applied after it: a Starter or Pro label without a paid invoice or an explicit `billing_legacy_allowlist` row is not a paid subscription. The allowlist table is created by 049, so rows are inserted only after 049, and `apply_billing_legacy_allowlist()` runs only then, as service role. `050_billing_integrity.sql` is applied after 049. It does not grandfather anyone. The renewal route is `GET /api/billing/renew`. `vercel.json` runs that path once a day at 06:00 UTC (07:00 Lagos) because the current Vercel Hobby project rejects an hourly cron. That daily clock is a temporary hosting limit, not the billing design. Retries stay at +1, +3, and +5 days with a 7-day deadline. A late or repeated run must not create a second Paystack reference for a charge that is still processing. Do not treat this schedule as the production architecture; move it off Hobby before launch.
- A small offline cache can record sales, stock edits, expenses, and debt payments and sync them later.

Not implemented in this repository:

- Owning more than one shop. Do not remove `unique (owner_id)` unless that product change is explicit. Staff memberships in other businesses are separate from this limit and are already supported by the membership and workspace-selection code.
- Separate permission sets for the staff labels Sales, Stock, Cashier, and Helper. Those labels are stored and displayed. Authorisation in the app and in later RLS is owner versus everyone else.
- A hosted test database or a migration runner script. SQL lives in `supabase/migrations` and is applied outside this repo.

## 2. Technology stack

From `package.json` and the app source. Do not add a dependency for something the repo already does.

| Area | What the repo uses |
|---|---|
| App | Next.js `16.4.6` App Router, React `19.2.4`, TypeScript `strict` |
| Styling | Tailwind CSS v4 (`@tailwindcss/postcss`), `src/app/globals.css` |
| UI | shadcn-style primitives in `src/components/ui` (`button`, `card`, `input`, `label`), `class-variance-authority`, `clsx`, `tailwind-merge`, `radix-ui`, `lucide-react` |
| Forms | `react-hook-form`, `@hookform/resolvers`, Zod `4` |
| Data | `@supabase/supabase-js` and `@supabase/ssr`. No Prisma, no Drizzle, no ORM. |
| Email | Resend HTTP API in `src/features/staff/email.ts`, only when `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are set |
| Payments | Paystack checkout, verification, reusable authorisations, and application-managed renewal in `src/features/billing`. The renewal job is `GET /api/billing/renew`. |
| Images | `html-to-image` for receipt or report images |
| Lint | ESLint 9 with `eslint-config-next` (`eslint.config.mjs`) |
| Font | Plus Jakarta Sans via `next/font` in `src/app/layout.tsx` |

Scripts in `package.json`:

- `npm run dev` — `next dev` (default port 3000)
- `npm run build` — `next build`
- `npm run start` — `next start`
- `npm run lint` — `eslint`

There is no `test` script. The only automated tests are Node’s built-in runner. See section 11.

Next.js config in `next.config.ts` is empty. Routing protection is not a root `middleware.ts` file. Next.js 16 uses `src/proxy.ts`, which calls `updateSession` in `src/lib/supabase/middleware.ts`.

Environment variables read by the app (no `.env.example` is committed):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server only, optional; admin client returns null if missing)
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL`
- `PAYSTACK_SECRET_KEY`
- `PAYSTACK_WEBHOOK_SECRET` (optional; only for the newer `Paystack-Signature` header)
- `CRON_SECRET` or `BILLING_CRON_SECRET` (required for the renewal job)
- `NEXT_PUBLIC_APP_URL` (password reset and Paystack callback fallback)

Never commit secrets. Never send the service-role key to the browser. Never log it.

## 3. Project architecture

```text
src/app/                  routes, layouts, route handlers
src/features/<domain>/    actions, queries, schemas, feature components
src/components/           shared UI, nav, toast, offline shell
src/lib/                  Supabase clients, auth helpers, dates, theme
src/proxy.ts              session and access gate
supabase/migrations/      numbered SQL, 001 through 050
supabase/diagnostics/     read-only SQL, not applied by the app
public/                   PWA manifest, service worker, logos
```

Feature folders that exist: `activity`, `analytics`, `auth`, `billing`, `business`, `customers`, `dashboard`, `debts`, `expenses`, `finance`, `inventory`, `notifications`, `orders`, `sales`, `settings`, `staff`.

How a request is handled:

1. `src/proxy.ts` refreshes the Supabase session and, when `my_access` is available, redirects paused-only, revoked-only, and multi-workspace users.
2. Dashboard layouts call `workspaceGate()` and `getCurrentBusiness()`.
3. Pages and server actions call `getCurrentBusiness()` and then query Supabase with `.eq("business_id", business.id)`.
4. Mutations that change shop data call `refuseInactiveAccess(business.id)` after resolving the business.
5. Money totals that must stay consistent are computed in SQL functions (`record_cart_sale_once`, `void_sale`, `record_debt_payment`, `apply_sale_discount`) or in `src/features/finance/math.ts`. Do not invent a second formula in a component.

Route groups:

- `(auth)` — login, register, forgot password. Light marketing shell.
- `(dashboard)` — inventory, sales, customers, debts, expenses, analytics, activity, staff, settings, storefront, close, notifications, account, onboarding. Shared `layout.tsx` with `AppNav`.
- `app/dashboard` — home. It has its own `layout.tsx` and is not inside the `(dashboard)` group.
- `app/access/paused` and `app/access/ended` — dedicated blocked screens, not the generic error page and not the owner/staff chooser.
- `app/businesses` — workspace picker when more than one active membership exists.
- `app/start` — owner versus staff chooser for someone with no active membership.
- `app/join` — accept a staff invite.
- `app/store/[slug]` — public storefront.
- `app/api/staff-preview` — rate-limited invite preview. It uses the service-role client and `preview_staff_details`.

Path alias: `@/*` maps to `src/*`.

Server mutations are `"use server"` functions that read `FormData`, validate with Zod where a schema exists, and `revalidatePath` after a successful write. They throw `Error` with a short message, or return `{ error }` in the sales flow. Match the style of the file you are editing.

Client components are marked `"use client"` only when they need state, effects, or browser APIs. Do not mark a whole page as a client component just to read data.

## 4. Coding standards

Follow the file you are editing. The repo is not uniform, and a drive-by reformat is a bug.

- TypeScript is `strict`. Do not silence errors with `any` unless the surrounding file already does and there is no narrower type.
- Prefer server components and server actions over new API routes. The staff-preview route exists because the preview must run before the visitor has a session.
- Colocate domain code under `src/features/<domain>`. Shared chrome stays in `src/components`.
- Zod schemas live next to the feature (`schema.ts`). Staff roles are the const array `staffRoles` in `src/features/staff/schema.ts`.
- Import with the `@/` alias.
- Keep functions small and local. Do not add a utility module for a one-off string.
- Do not add dependencies, feature flags, or compatibility wrappers for hypothetical future requirements.
- Do not rewrite an unrelated screen, nav, or calculation while fixing a bug.
- User-facing errors should say what failed in plain language. Do not leak SQL, service-role details, or another business’s data.
- `src/features/staff/status.ts` and `src/features/staff/invite.ts` are pure and are the place for access and invite decisions that tests can run without Supabase.

Shadcn primitives are thin. Most screens use Tailwind classes directly: `rounded-2xl`, `border-zinc-200`, `bg-white`, `text-zinc-950`, `h-11` controls, brand fills `bg-[#635BFF]`.

## 5. Database standards

Supabase Postgres. The schema is the sequence of files in `supabase/migrations`. Later files replace earlier functions and policies. When you need the current definition, read the latest migration that creates or replaces that object, not the first file that introduced it.

Apply changes as the next numbered file, `050_*.sql` and onward. Do not edit a migration that has already been applied to a shared database. `046_staff_access_lifecycle.sql` uses `create table if not exists`, `create or replace`, `drop function if exists`, and `drop policy if exists` for many statements. Those patterns are not a guarantee that every statement in the file is safe to run again. `create table if not exists` leaves an existing table unchanged, and `drop function` without `cascade` fails if another object depends on that function. The realtime publication block also swallows some errors and continues. Check rerun safety statement by statement before rerunning `046`, `047`, or any other migration. Whether `046` or `047` has been applied to production is not recorded in git. `047_customer_archive.sql` does not replace `is_business_member` and can be applied before or after `046`.

Conventions already in the SQL:

- UUID primary keys, `gen_random_uuid()`.
- `business_id` on tenant tables, foreign key to `businesses(id) on delete cascade`, plus an index.
- Money is `numeric(12,2)`. Do not store money as a float.
- `timestamptz` for instants. `debts.due_date` is a `date`.
- RLS is enabled. New tables need policies and explicit grants. Do not grant to `anon` unless the table is already public (storefront read, invite preview).
- Helper functions that must see rows the caller cannot read are `security definer`. Every `security definer` function defined in migrations `010` through `046` sets `search_path = public`. No migration before `010` defines one. `public.record_sale` in `003` is `security invoker` and does not set `search_path`. `public.prevent_revoked_staff_reactivation` in `046` is not `security definer`; it does set `search_path = public`. The `security definer` functions in `047` set `search_path = pg_catalog, pg_temp` and schema-qualify every application-owned reference.
- `auth.uid()` is the caller. Do not trust a user id passed from the client.
- Owner checks use `businesses.owner_id = auth.uid()`. Staff checks use `is_business_member` or an explicit `staff_members` predicate of `active = true` and `invite_revoked_at is null`.
- Triggers that exist in the repo: `sales_block_delete` (sales cannot be deleted), `staff_revoked_lock` (a revoked joined row cannot be reactivated or cleared), `customers_guard_insert`, `customers_guard_update`, `customers_guard_delete` (customers cannot be deleted, and archive columns can change only through the trusted functions), and `sales_guard_customer_assignment` plus `debts_guard_customer_assignment` (a new customer link must be an unarchived customer in the same business).

Important current functions (latest definition wins):

- `is_business_member`, `staff_can_view_business` — owner, or active non-revoked staff. Latest body of `is_business_member` is in `046` if that migration has been applied, otherwise `010`. `047` calls it and does not replace it.
- `current_membership(p_business_id uuid default null)` — one active workspace. With an id, that business only if the caller can operate it. With null, a row only when exactly one active workspace exists. It must not prefer “any owned shop” and hide staff shops.
- `my_access()` — every owner row as active, plus each staff row as `active`, `paused`, or `revoked`.
- `accept_staff_invite(p_code text)` — binds the invite only when `auth.users.email` matches the invited email and `email_confirmed_at` is set. No client email argument. After `050`, the subscription trigger allows that bind before the person is a member. It does not allow any other staff-row change, and a shop that cannot use staff still rejects the invite.
- `set_staff_access(p_member_id, p_action)` — owner-only pause, resume, or revoke, and an append to `staff_access_events`.
- `archive_customer` and `restore_customer` — owner-only, in `047`. They are the only path that may change `customers.archived_at` or `customers.archived_by`.
- `record_cart_sale_once` — idempotent cart sale (`042`).
- `void_sale` — owner-only void (`029`).
- `record_debt_payment` — payment against a debt (`040`).
- `apply_sale_discount`, `set_sale_customer`, `attach_sale_credit`, `create_sale_debt`, `complete_store_order`.
- `get_owner_products` and `get_owner_sale_item_costs` — cost price is not exposed to staff (`041`).

`staff_access_events` is append-only from the client’s point of view: owners can select, clients are not granted insert. The security-definer function writes the row with `actor_id = auth.uid()`.

Do not weaken RLS to “fix” a screen. If a paused or revoked member can read shop data, the policy is wrong. If an owner cannot read their own shop, the policy is also wrong.

Service role (`src/lib/supabase/admin.ts`) bypasses RLS. Use it only for the invite-accept fallback and owner lookup in activity when the user client cannot see the auth record. Keep those paths narrow.

## 6. Authentication and authorisation

Auth is Supabase email/password plus Google (`src/features/auth`). Session cookies are managed by `@supabase/ssr` in `src/lib/supabase/server.ts`, `client.ts`, and `middleware.ts`.

`src/lib/supabase/middleware.ts` sends anonymous users on app routes to `/login`. Signed-in users on login or register go to `/dashboard`, `/businesses`, or an access screen, depending on membership. Password reset routes are left alone.

Membership states for a joined staff row (`src/features/staff/status.ts`):

| State | Stored as | Effect |
|---|---|---|
| Active | `user_id` set, `active = true`, `invite_revoked_at` null | Can open that workspace |
| Paused | `user_id` set, `active = false`, `invite_revoked_at` null | Same row, same role. No shop access. Resume sets `active = true` |
| Revoked | `invite_revoked_at` set | Permanent. Rejoin only with a new invite row. Trigger blocks silent reactivation |
| Pending | no `user_id`, `active`, not revoked, not expired | Invitation, not a paused membership |
| Expired | no `user_id`, past `invite_expires_at` | Can be invited again |

Invites expire 14 days after creation (`invite_expires_at` default in `036`). Codes are unique. A pending email is unique per business (`staff_pending_email_idx`). One active membership per user per business (`staff_active_user_business_idx`).

`accept_staff_invite` compares `lower(btrim(auth.users.email))` with the invite email and requires `email_confirmed_at`. It does not read a client-supplied email or a verification flag. The JWT email claim is not a fallback. The join screen still collects an email to create the account and to pre-check `check_staff_invite`. That pre-check is not the binding check. If confirm-email is enabled and signup returns no session, join tells the operator to turn confirm-email off, because the current join flow needs a session immediately. With confirm-email off, Supabase still stamps `email_confirmed_at` on create, so the database check still passes for that path.

Workspace selection:

- `getCurrentBusiness()` in `src/features/business/queries.ts` loads `my_access()`, then the `brinset-business` httpOnly cookie (`src/features/business/selection.ts`).
- One active workspace opens directly.
- Several active workspaces and no valid cookie go to `/businesses`. The app must not silently pick the owned shop.
- A paused or revoked membership never opens. Other active memberships stay available.
- Owner of shop A and staff of shop B are two different `business.role` values. Queries must use the selected business id. Staff pages that require `business.role === "owner"` redirect to `/dashboard`.

Owner-only routes in the app today: settings, expenses, analytics, analytics products, notifications, close of day, staff management, voiding a sale, editing products and cost price. Staff nav is a shorter list in `AppNav`.

Paused-only users land on `/access/paused`. Revoked-only users land on `/access/ended`. Someone with no membership stays on `/start`. `AccessWatch` refreshes on an interval and on `staff_members` updates when realtime is available.

`refuseInactiveAccess` denies a mutation when the caller is neither the owner of that business nor an active non-revoked staff member. Call it from new mutations that write shop data. Do not rely on a client redirect.

Activity for pause, resume, and revoke is appended in `staff_access_events` and merged in `src/features/activity/queries.ts` as type `staff`. The actor is the signed-in user. If the actor cannot be resolved, the UI says the recorder is unavailable. Do not invent an actor name.

## 7. Business logic

All of the following is scoped by `business_id` from `getCurrentBusiness()`. Do not query across businesses.

### Shop

`businesses` holds name, phone, category, unique slug, address, logo, hero, store headline and description, Instagram, TikTok, website, plan, and trial end. Created in `createBusinessAction`. A second insert for the same owner hits `unique (owner_id)` and is redirected to the dashboard. That constraint limits owned shops to one per account. It does not prevent that account from having staff memberships in other businesses. Trial length in that action is 14 days.

### Products and inventory

`products`: name, price, stock, `low_stock_at` (default 5), `image_url`, `category`, `cost_price`, plus storefront flags added in `014` and `015` (`active` and highlight behaviour). Stock decreases inside the sale functions, not by a separate client write after the sale. Void restores stock once (`stock_restored`). Cost price is owner-only through `get_owner_products` / `get_owner_sale_item_costs` and the inventory UI (`canEditCost`).

### Sales

A sale is a `sales` row plus `sale_items` snapshots (name, quantity, price, and `cost_price` at sale time). `recorded_by` stores the staff or owner user id. `discount` reduces the total and cannot exceed the subtotal. `idempotency_key` makes `record_cart_sale_once` safe to retry.

Payment modes in `src/features/sales/actions.ts`: `paid`, `partial`, and `unpaid`. Partial and unpaid require a customer. Credit creates a debt linked by `sale_id`.

`status` defaults to `completed`. Voided sales use `status = 'voided'`, `voided_at`, `void_reason`, `voided_by`, and `refund_due`. Totals that mean “money from sales” exclude `status = 'voided'`. The delete trigger raises `Sales cannot be deleted. Void the sale instead.`

### Customers

`047_customer_archive.sql` adds `archived_at` and `archived_by`. There is still no email column and no `deleted_at`. Null `archived_at` means the customer can be chosen for a new sale or debt.

```text
customers
  id uuid primary key
  business_id uuid not null -> businesses(id) on delete cascade
  name text not null
  phone text null
  created_at timestamptz not null default now()
  archived_at timestamptz null
  archived_by uuid null
```

Relationships after `047`:

- `debts.customer_id` → `customers(id) on delete restrict`.
- `sales.customer_id` → `customers(id) on delete restrict`.
- `debt_payments.debt_id` → `debts(id) on delete cascade` (`026`). Archiving a customer does not delete these rows.
- `debts.sale_id` links a credit sale to its debt (`022`, `031`). Do not assume its `on delete` behaviour without reading those files.

Permissions in `047`:

- Active members, through `is_business_member`, can select customers, including archived rows.
- Active members can insert a customer and can update only `name` and `phone`, and only while the row is not archived.
- `authenticated` has no table-level update or delete. Update is granted only on `(name, phone)`. Insert is granted only on `(business_id, name, phone)`.
- There is no delete policy. `guard_customer_row` rejects every delete.
- Only the owner can archive or restore, and only by calling `archive_customer` or `restore_customer`. Those security-definer functions insert a one-transaction row in `brinset_internal.customer_archive_grant`. The trigger consumes that row. `authenticated` and `service_role` have no privilege on that table, so they cannot forge the grant or set a GUC to pass the trigger. Before the grant is accepted, `assert_archive_functions_trusted` fails closed unless `archive_customer`, `restore_customer`, `guard_customer_row`, and `guard_customer_assignment` are security definer and owned by the same role as the assert function, and unless `customer_archive_grant` is owned by that same role.
- Archived name and phone are frozen until the owner restores the customer.
- `guard_customer_assignment` runs before insert or update on `sales` and `debts`. It rejects a new `customer_id` when that customer is archived or belongs to another business. `sales.customer_id` may stay null. An update that does not change `customer_id` or `business_id` still succeeds after the customer is archived, so payments, voids, and other historical edits are not blocked.

Application behaviour:

- The customers page and the sale and debt pickers exclude archived customers. The owner sees an Archived list that links to history.
- `getCustomers` sums `max(amount - paid, 0)` through `outstandingDebt` and skips debts whose `status` is `voided`. The customer list shows that total. It does not list each voided debt.
- Active members edit name and phone from the customer page. The customers-page create action still requires a phone of at least 10 characters and always inserts.
- Debt “Add new” uses `matchCustomerForDebt` in `src/features/customers/rules.ts`. No phone means a new row. One active customer with the same phone digits and the same name is reused. A different name, or more than one match, stops and asks the user to choose. Archived rows are not reused. Stored names and phones are not rewritten.
- `complete_store_order` reuses the oldest unarchived customer whose `phone` equals the order phone exactly (`order by created_at asc`). An archived row is not reused. If none matches, it inserts a new customer. It does not change an existing link. `matchCustomerForStorefront` in `src/features/customers/rules.ts` is not called by that SQL function.
- `getCustomerHistory` requires a UUID. It still loads an archived customer, every debt including voided debts, every `debt_payments` row on those debts, and linked sales. Payment labels match activity: “Partial sale payment received” and “Debt payment received”.

Do not hard-delete a customer. Do not change `sales.customer_id`, debt amounts, or payment rows to resolve a duplicate.

### Debts and payments

`debts`: `amount`, `paid`, `note`, `status` (`open` by default, `voided` when the linked sale is voided), `due_date`, `sale_id`, `customer_id`, `business_id`.

Outstanding on the customer list, and on the customer history page, is the sum of `max(amount - paid, 0)` for that customer's debts whose `status` is not `voided`. Sale-list balances also skip `debt.status === "voided"`.

`debt_payments`: `amount`, `kind` (`initial` or `later`), `debt_id`, `business_id`. `record_debt_payment` is the supported way to record a later payment. Staff can read debts and payments. Debt update and delete policies in `040` are owner-only. Do not re-open “members manage debts” for all operations.

### Expenses

`expenses`: `title`, `category`, `amount`, `business_id`, `created_at`. The expenses page is owner-only. Net profit subtracts these amounts for the same Lagos day or range. They are not COGS.

### Orders and storefront

`orders` are public inserts for a published shop and owner-managed after that. Completion runs through `complete_store_order`, which is what creates the linked sale. Do not insert a second sale for the same order.

### Activity and analytics

Activity merges sales, voids, expenses, orders, debts, payments, customers, staff joins, and `staff_access_events`. Analytics uses `summarizeSales` and `netProfit` over Lagos week and month ranges and excludes voided sales. Product cost for analytics comes from the owner cost function.

### Close of day

`src/app/(dashboard)/close` is owner-only and uses the same day key as the dashboard (`resolveDayKey`).

## 8. Financial integrity

These rules are implemented. Do not replace them with a display-only calculation.

- Revenue for a period is the sum of non-voided `sales.total`. `total` is already net of discount.
- COGS is the sum of `sale_items.cost_price * quantity` for those sales. A null or non-numeric `cost_price` does not become zero cost. It increments `missingUnits` and is omitted from COGS (`summarizeSales`). The UI surfaces a missing-cost warning.
- Operating expenses are `expenses.amount` in the same period. They are not subtracted twice.
- Net profit is `revenue - cogs - expenses` (`netProfit`). It is not “cash collected”.
- Money collected is a separate figure. Analytics tracks `collectedThisWeek` from payments, not from `sales.total` alone, because credit sales are revenue before the cash arrives.
- Outstanding debt is unpaid `amount - paid` on debts that are not voided.
- A void keeps the sale row. It restores stock once, marks linked debts voided, and records `refund_due` for money already collected. It does not delete `sale_items`. Only the owner can void, and a reason is required.
- Historical rows are not rewritten to change a past price, past cost snapshot, or past total. Correct a completed sale by voiding it, or by the existing discount and payment functions. Do not update `sales.total` from a client to “fix” history.
- Idempotent sale writes must keep using `record_cart_sale_once` and the idempotency key. A retry must not create a second sale.
- Partial payments at sale time are `kind = 'initial'`. Later collections are `kind = 'later'`. The unique index `debt_payments_one_initial_idx` allows one initial payment per debt.

`getCustomers` and customer history outstanding totals skip `debts.status = 'voided'`. Voided debts stay visible on the history page with their payments. Sale and analytics paths also skip voided debts. New financial reports should skip `status = 'voided'` unless the screen is explicitly a history of voids.

## 9. Date and timezone handling

The business clock is `Africa/Lagos`, UTC+1, with no daylight saving. Use `src/lib/dates.ts`. Do not use the server’s local zone or `toISOString().slice(0, 10)` on a `Date` that is not already a Lagos date key.

- `lagosDateKey` formats a `Date` as `YYYY-MM-DD` in `Africa/Lagos`.
- `lagosDayRange` turns that key into a half-open UTC interval `[start, end)`. Queries use `.gte("created_at", start).lt("created_at", end)`.
- `resolveDayKey` accepts an existing `YYYY-MM-DD` or falls back to today in Lagos.
- Week starts on Monday (`weekStartKey`). Month ranges use `monthStartKey` and `monthEndKey`.
- Display instants with `formatLagosDateTime` or `formatLagosTime`, or `toLocaleDateString` / `toLocaleString` with `timeZone: "Africa/Lagos"`. Staff invite expiry in the UI uses `en-NG` and `Africa/Lagos`.

`debts.due_date` is a date, not a timestamp. Compare it as a date key, not as a UTC midnight instant.

## 10. UI and UX standards

The product is used on a phone first. Layouts use `px-4`, `md:px-8`, a bottom nav below `md`, and a left rail from `md` up. Primary controls are at least `h-11`. Destructive actions need a confirm dialog, not a lone icon with no label.

Visual language that is actually in the components:

- Plus Jakarta Sans.
- Brand action colour `#635BFF` (`hover` about `#5146ff`).
- Zinc borders and text: `border-zinc-200`, `text-zinc-500` for secondary copy, `text-zinc-950` for titles.
- Cards are `rounded-2xl border bg-white`.
- Status pills: emerald active, amber paused, rose revoked, `#635BFF` at low opacity for pending, zinc for expired.
- Confirm buttons: amber for pause, `#635BFF` for resume, rose for revoke. Do not make revoke the same colour as the primary action.

Dark mode applies only on app paths in `APP_PREFIXES` (`src/lib/theme.ts`). The boot script removes `dark` on marketing, auth, and the public store. Preference is `localStorage` key `brinset-theme`: `light` (default), `dark`, or `system`. `globals.css` remaps `bg-white`, zinc backgrounds, zinc text, and borders under `html.dark`. Do not add a second theme system. If a new authenticated route should follow the dashboard theme, add its prefix to `APP_PREFIXES` and to the matcher in `src/proxy.ts` if it needs a session.

Marketing and access screens that must look right in both themes also set explicit `dark:` classes. Check both. Pastel status backgrounds that are not in the remap list stay light on a dark card unless you add a `dark:` variant.

Accessibility that the existing dialogs already do: `role="dialog"`, `aria-modal`, labelled title, focus on Cancel, Escape closes, disabled while pending. Keep that when you add a dialog. Inputs need a visible label. Do not rely on colour alone for Active versus Paused versus Revoked.

Empty, loading, and error states should be the screen’s own copy, not a generic Next.js error frame. Paused and revoked staff already have dedicated pages. Do not send them to `/start`.

Offline: `OfflineReady`, `SavedList`, and the `offline.ts` modules under sales, inventory, expenses, and debts. If you change a payload shape, update the sync component that posts it. Do not drop unsynced local records on a failed response.

## 11. Testing and quality

Before a behaviour change is called done:

- `npx tsc --noEmit` from the repo root.
- `npm run lint` when you touched component or hook code.
- `npm run build` for route, server-action, or proxy changes.

Unit tests are Node’s test runner, not Jest or Vitest. They are excluded from `tsconfig.json` because they import `./file.ts` for the strip-types runner:

```bash
node --experimental-strip-types --test src/features/staff/status.test.ts src/features/staff/invite.test.ts src/features/customers/rules.test.ts
```

`status.test.ts` covers membership status, pause versus pending, and routing for owner-only, staff-only, owner plus staff, several staff shops, paused, and revoked. `invite.test.ts` covers a confirmed matching email, a different email, a missing email, an unconfirmed email, an expired invite, and a reused invite. `rules.test.ts` covers debt and storefront customer matching, payment labels, and history id checks.

Add tests next to the pure function you change. Do not point tests at the live Supabase project. Do not claim a migration ran because the file exists.

There is no Playwright suite in this repository. UI changes need a manual pass at phone width and desktop, in light and dark, on the screen you changed.

## 12. Production standards

- Authorisation is enforced in RLS and in server actions. A hidden button is not a permission.
- New writes go through the existing SQL function when one already protects stock, money, or membership. Do not duplicate that logic in TypeScript and forget the database.
- Do not delete sales or customers. Do not update historical totals, cost snapshots, payment rows, or existing customer links to change the past.
- Do not grant `anon` or `public` access to shop data. Public store reads are the existing shop and in-stock product policies only.
- Invite acceptance must keep using the confirmed `auth.users` email. Do not pass the form email into `accept_staff_invite`.
- Pause, resume, and revoke must not delete the membership row, the user, or historical sales.
- One membership’s pause or revoke must not update any other `business_id`.
- Service-role code stays on the server. If the admin client is null, fail the operation. Do not fall back to a broader query.
- Rate-limit public invite lookups the way `src/app/api/staff-preview/route.ts` and `guard_staff_preview` already do.
- Paystack amounts are kobo (`starter` 500000, `pro` 1000000, card check 10000), currency `NGN`. Verify the transaction server-side before changing `plan`. Do not trust the browser redirect or `Origin`. The callback host is `NEXT_PUBLIC_APP_URL` only. Webhooks must verify `x-paystack-signature` or `Paystack-Signature` against the raw body. The classic header has no timestamp; do not reject it for age, because Paystack retries are delayed and still valid. The same event id is deduped, and applying one reference twice does not grant a second period. An uncertain charge keeps its Paystack reference until `transaction/verify` resolves it. Cancelling a renewal does not abandon a charge that already started. A replaced checkout that is paid later activates the shop only when the period is missing or already over, and only one successful subscription payment may claim that period. A second success is refunded, or stored in `billing_refunds` as `needs_reconciliation` when the refund is not confirmed. Renewal charges use the stored reusable authorisation and the email Paystack confirmed. Ordinary clients cannot update billing columns, read `billing_email` or `paystack_customer_code`, or insert invoices. Table SELECT on `businesses` is column grants, because a column revoke does not override a table grant. Anonymous storefront reads use the anon policy on the public columns. Authenticated reads of `businesses` are the owner or an active member. The logged-in storefront reads `storefront_shops`, which omits owner and subscription columns. Phone and address stay on that view because the shop page shows them. Shop writes are also rejected in Postgres when the subscription cannot be read or the shop cannot operate, including writes made by security-definer sale, order, stock, and staff functions. `048_subscription_billing.sql`, `049_billing_audit_remediation.sql`, and `050_billing_integrity.sql` are applied outside this repo. `048` is not safely rerunnable after `049`. Run `supabase/diagnostics/billing_preflight.sql` first. It does not change data.
- Performance: list queries already use `limit` and business indexes. Do not load every sale of a shop into the browser. Filter voided rows in the query when the screen is a total.
- Errors from Supabase should be turned into a short message. A missing RPC (`PGRST202`) on staff access is an unapplied migration, not a success.
- When a function's argument list changes, the migration that replaces it should drop the old signature, or PostgREST can keep the previous overload. That does not make the rest of the file safe to rerun. Check every statement before rerunning any migration.

## Working on a change

1. Read the feature folder and the latest migration that defines the table or function.
2. Change the smallest surface that fixes the task.
3. If the database contract changes, add one new migration file. Do not rewrite `001` through `047` in place once they have been applied. `046` is still the single script for the staff lifecycle until it is applied. `047` is the single script for customer archive and can run before or after `046`. Do not rerun either file, or any other migration, until its statements have been checked for rerun safety.
4. Run the checks in section 11 that match the change.
5. Say clearly what was not executed against the hosted database.

Do not commit or push unless the task explicitly asks for it.
