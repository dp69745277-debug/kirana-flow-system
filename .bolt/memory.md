# Project memory

## Product intent & audience

- Trade/commerce operations app (likely India-focused): inventory, orders, ledger ("Hisaab"), mandi pricing, settings.
- Users handle retail, wholesale, hybrid, and mandi transaction modes; currency is ₹ (INR).
- Multi-app structure: **owner-app** (primary, being polished first per user priority), **customer-app**, plus referenced admin/partner apps.
- Supabase (queries, RPCs) is the backend; Cashfree used for payments; i18n translations exist.

## Brand personality & voice

- Professional, operations-first, "serious tool" tone — precision and trust over flourish.
- Assistant/user communication in Hinglish (Hindi-English mix).

## Visual design & UX direction

- Overall aesthetic: crisp, data-dense, spreadsheet-inspired fintech; avoid decorative/generic card dashboards and dotted/glowing background effects.
- **Auth:** desktop 2-column split — left dark brand panel with trade numbers & trust points, right clean white form. Mobile: full-width form.
- **App shell:** 240px sidebar with 1px border, nav grouped (Operations / Money & Ledger / Manage); 56px header with title, search, utility icons. Mobile: 4-tab bottom bar + drawer.
- **Motion layer (owner-app, done):** spring-animated sidebar accent pill (pattern reused from bottom nav), hover-lift on MetricTiles with soft shadow, drawer slide-in keyframes (previously referenced but missing — now added), page-enter animations, staggered entrances. All respect `prefers-reduced-motion`.
- **Data views:** sharp 1px-bordered metric strips with tabular-nums ₹ values; spreadsheet-style tables with row dividers and status pills.
- Accent colors by mode: Retail = green, Wholesale = blue, Hybrid = teal, Mandi = amber.

## Decisions, constraints & rationale

- User priority: owner-app polish first, before customer-app.
- UI-only restyling completed and verified (typecheck + build pass with zero errors) for both owner-app (motion layer) and customer-app (base polish).
- Standing logic lock: Supabase queries, RPCs, Cashfree flow, translations (`t(...)`), and calculations untouched — presentation changes only.

## Open questions & assumptions

- Exact product name not yet captured in memory.
- Customer-app spring sidebar + hover-lift layer offered but not yet requested; admin/partner apps untouched so far.
- Audience roles/permissions and multi-account model unconfirmed.
- Status pill taxonomy (pending/paid etc.) standardization across modules unverified.