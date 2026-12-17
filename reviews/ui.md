# UI review — public/ v1 (pre-retheme) — Design Lead
Scope: visual hierarchy, WCAG AA contrast, design-system consistency, responsive, focus, motion. Line refs = v1 files. Status: [FIXED] = fixed in the v2 retheme.

Findings (`file:line — severity — problem — fix`):
- public/styles.css:27 — high — `--text-faint #5f6b7c` on `--surface-1 #0d1117` is about 3.4:1. It is used for meta, timestamps, kv labels and stat meta, so it fails AA 4.5:1. — Raise it to >=#8090a4 (console) or #5c5248 on paper (office). [FIXED]
- public/styles.css:37,40 — med — `--sev1 #ef4444` and `--sev4 #3b82f6` text on the 15% tinted badge bg land around 4.0-4.4:1 at 11px bold. That is borderline for the most important label. — Lighten the console inks (#f87171/#60a5fa). Office uses solid ink badges with white text (>=4.9:1). [FIXED]
- public/styles.css:67 — med — `--fs-xs 11px` is used for badges, pills, timestamps and the action meta. It is too small for a tired engineer on a laptop. — Make 12px the minimum. [FIXED]
- public/styles.css:198-200 — med — Input focus only changes the border to a 35%-alpha ring, which gives low focus visibility on the dark theme. Links and incident cards have no :focus-visible style at all. — Use a solid two-tone focus ring token `--focus-ring` and add `a:focus-visible` and `.incident-card:focus-visible`. [FIXED]
- public/styles.css:131,167,422,425 — med — Hard-coded rgba/hex colors (header bg, button glows, avatar gradient, commander border) bypass tokens, so a theme swap cannot reach them. — Turn every color into a token. Components read tokens only. [FIXED]
- public/styles.css:12 — med — Tokens live on `:root` only, so there is no theme mechanism. — Scope them via `html[data-theme="office"|"console"]` and document them in the header comment. [FIXED]
- public/styles.css:123-126 — med — Only one breakpoint (900px). Under ~640px the action-form 4-column grid, composer row, stepper labels, status buttons and toast min-width 280px overflow or crowd. — Add a 640px breakpoint: stack forms, hide non-current stepper labels, make toasts full-width, use 40px tap targets. [FIXED]
- public/styles.css:331 — low — The incident title is ellipsized at all widths, so on mobile most of it is lost. — Wrap it on small screens. [FIXED]
- public/styles.css:328 — low — Muted resolved cards use opacity .72. That lowers contrast of all text including badges below AA. — Use desaturate plus strike-through instead of opacity. [FIXED]
- public/styles.css:298,327 — low — Infinite glow and pulse animations run on every active SEV1. Reduced-motion is respected (l.524) but the global `*` rule also kills spinner feedback. — Acceptable. The mascot gets an explicit `animation:none`. A future step is to show a static spinner state.
- public/index.html:22 — low — The modal title is a `div`, which leaves no heading structure in the dialog. Card titles are `div`s too. — Use `h2`. [FIXED]
- public/app.js:411,414 — low — Inline `style="margin-top:12px"` blocks dropping CSP 'unsafe-inline'. — Use the utility class `.mt-3`. [FIXED]
- public/styles.css:164 — low — Disabled buttons use opacity .45, so their label falls below 3:1. — Use .5 plus a not-allowed cursor. This is fine because disabled controls are exempt from WCAG, but it keeps the label legible. [FIXED]
- design.html — low — The design doc showed only one theme. — Add a Themes section, a live toggle, the mascot moods, and the stamp and sticky-note palette. [FIXED]

Hierarchy notes: the SEV1 stat tile and critical card glow work well. The detail page lacked a prominent age/duration. Elapsed time was buried in the 11px mono id line. Duration now sits next to the badge, bold, and in Details.
Verdict: v1 APPROVE-WITH-FIXES. v2 resolves all high/med items. Remaining: verify AA in a real browser using a contrast tool (only computed by hand here).
