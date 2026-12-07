# Dėdės Baldai — programos (app.dedesbaldai.lt)

All workshop and office apps on one address, one sign-in.

| Address | App |
|---|---|
| `/hub/shopfloor/` | Hub — all apps (behind the hub password) |
| `/builder/` | Spintelių kūrėjas — the new interface, **built** from the `design` repository (see `builder/README.md`) |
| `/builder-old/` | Spintelių kūrėjas as it was before (the single-file page, its sources and tests) — kept to fall back on |
| `/nesting/` | Nesting |
| `/cad/`, `/cad/draft.html` | Braižyklė, DXF redaktorius |
| `/xxl-fix/` | XXL Fix |
| `/cnc/` | CNC Studio — DXF or drawn shapes → .nc for the Volter (profile, pocket, drill, edge round, V-chamfer) |
| `/shopflow-app/` | ShopFlow |
| `/offer/` | Pasiūlymai (office) |
| `/offer-test/` | Pasiūlymai — TEST copy with the STEP import (🧊 STEP failas: materials per panel, price from the real parts, panels.txt for the drawings). Same data as `/offer/`; not in the hub |
| `/brezinys/` | Brėžiniai — the Offer app without prices: cabinets (JSON, STEP, own), Baldai and a Brėžiniai tab with the cabinet builder's drawings (assembly and part sheets, A3/A4 PDF). Same files as the Offer, the address chooses the mode; refresh with `sh tools/sync-brezinys.sh [offer\|offer-test]`; the drawings are the builder's own (`builder-drawlib.js`, made by `python3 offer/render-src/build_drawlib.py builder/index.html offer-test/builder-drawlib.js`) |
| `/hub/crm/` | CRM (office) |
| `/invoices/` | Sąskaitos faktūros (office) |
| `/hub/planas/` | Dienos planas — daily planning agent (office) |
| `/hub/prasymai/` | Prašymai |
| `/hub/workers/` | Darbuotojai (admins) |

Served by GitHub Pages with the custom domain in `CNAME`; DNS at Hostinger:
`CNAME app → gervdalius-droid.github.io`.

This repository is now the place to edit these apps. The old repositories
(`hub`, `builder`, `nesting`, `offer`, `cad`, `xxl-fix`, `shopflow-app`) only
redirect old links here, carrying each device's app settings over once
(`/hub/migrate.html`). Data lives in Supabase (workshop project) — see the
private `db` repository.
