# Project memory

## Product intent & audience

- Trade/commerce operations app (likely India-focused): inventory, orders, ledger ("Hisaab"), mandi pricing, settings.
- Users handle retail, wholesale, hybrid, and mandi transaction modes; currency is ₹ (INR).
- Supabase (queries, RPCs) is the backend; Cashfree used for payments; i18n translations exist.

## Brand personality & voice

- Professional, operations-first, "serious tool" tone — precision and trust over flourish.
- Assistant/user communication in Hinglish (Hindi-English mix).

## Visual design & UX direction

- Overall aesthetic: crisp, data-dense, spreadsheet-inspired; avoid decorative/generic card dashboards.
- **Auth (login/signup):** desktop 2-column split — left dark brand panel with trade summary numbers & trust points, right clean white form. Mobile: full-width clean form.
- **App shell:** 240px compact sidebar with 1px border, nav grouped (Operations / Money & Ledger / Manage); 56px top header with page title, search bar, compact utility icons. Mobile: 4-tab bottom bar + drawer.
- **Data views:** sharp 1px-bordered metric strips with tabular-nums ₹ values; Inventory & Hisaab as spreadsheet-style tables with row dividers and status pills. Avoid generic rounded cards and dotted/glowing background effects.
- Accent colors by mode: Retail = green, Wholesale = blue, Hybrid = teal, Mandi = amber.

## Decisions, constraints & rationale

- UI-only restyling completed and verified (typecheck + build pass with zero errors).
- Logic lock: all Supabase queries, RPCs, Cashflow/Cashfree flow, translations, and calculations must remain untouched — presentation changes only. This is a standing constraint.

## Open questions & assumptions

- Exact product name not yet captured in memory.
- Assumed single-user-per-account India trade context; audience roles/permissions unconfirmed.
- Whether status pill taxonomy (e.g., pending/paid) is standardized across modules is unverified.