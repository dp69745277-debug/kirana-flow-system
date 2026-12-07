# Project memory

## Product intent & audience

- Trade/commerce operations app (likely India-focused): inventory, orders, ledger ("Hisaab"), mandi pricing, settings.
- Users handle retail, wholesale, hybrid, and mandi transaction modes; currency is ₹ (INR).
- Multi-app structure: **owner-app** (primary), **customer-app**, plus referenced admin/partner apps.
- Supabase (queries, RPCs) is the backend; Cashfree used for payments; i18n translations exist.

## Brand personality & voice

- Professional, operations-first, "serious tool" tone — precision and trust over flourish.
- Assistant/user communication in Hinglish (Hindi-English mix).

## Visual design & UX direction

- Crisp, data-dense, spreadsheet-inspired fintech aesthetic; avoid decorative/generic card dashboards and dotted/glowing background effects.
- **Auth:** desktop 2-column split — left dark brand panel with trade numbers & trust points, right clean white form. Mobile: full-width form.
- **Owner-app shell:** 240px sidebar with 1px border, nav grouped (Operations / Money & Ledger / Manage); 56px header with title, search, utility icons. Mobile: 4-tab bottom bar + drawer.
- **Customer-app shell:** bottom tab bar (Shop → Cart → Orders → Khata → Profile); desktop sidebar with crisp emerald active-tab border style; sharp storefront design; tabular-nums "khata" view.
- **Motion layer (both apps, done):** spring-animated sidebar/nav accent pill, page transitions (fade-up on tab/route change), hover-lift with soft shadow (MetricTiles in owner, product cards in customer), drawer slide-in keyframes, staggered entrances, toast pop; CSS ready-animation system in place. All respect `prefers-reduced-motion`.
- **Data views:** sharp 1px-bordered metric strips with tabular-nums ₹ values; spreadsheet-style tables with row dividers and status pills.
- Accent colors by mode: Retail = green, Wholesale = blue, Hybrid = teal, Mandi = amber.

## Decisions, constraints & rationale

- User priority: owner-app polish first, then customer-app — both now done.
- Customer-app motion layer added after explicit user approval ("ha kar do"); build + typecheck pass with zero errors (benign chunk-size warning).
- Standing logic lock: Supabase queries, RPCs, Cashfree flow, translations (`t(...)`), and calculations untouched — presentation changes only.

## Open questions & assumptions

- Exact product name not yet captured in memory.
- Admin/partner apps untouched; same motion treatment offered as next step, not yet confirmed.
- Audience roles/permissions and multi-account model unconfirmed.
- Status pill taxonomy (pending/paid etc.) standardization across modules unverified.