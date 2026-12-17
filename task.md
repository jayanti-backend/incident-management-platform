# Tasks

Legend: [ ] todo · [~] in progress · [x] done

## Phase 0 — Orchestrator
- [x] T0.1 Inspect env (Node 24, gh auth, empty dir)
- [x] T0.2 GLOBAL_CONTEXT.md, module folders, plan.md, task.md
- [x] T0.3 git init + GitHub repo + collaborator

## Phase 1 — Foundations (parallel)
- [x] T1.1 Tech Lead: SPEC.md + tests for incidents, timeline, actions, postmortem; ARCHITECTURE.md
- [x] T1.2 DevOps Lead: package.json, store, events, app, index, test-helper, healthcheck, secret-scan, Docker, README
- [x] T1.3 Design Lead: design.html (tokens, components, dashboard + detail mocks)

## Phase 2 — Implementation (parallel, one agent each)
- [x] T2.1 incidents module (CRUD, status transitions, responders, stats)
- [x] T2.2 timeline module
- [x] T2.3 actions module
- [x] T2.4 postmortem module
- [x] T2.5 frontend (public/) from design.html

## Phase 3 — Review + verify
- [x] T3.1 Review agent per module -> reviews/<m>.md, fixes applied
- [x] T3.2 `npm run check` green, health check green

## Phase 4 — Integration
- [x] T4.1 E2E smoke (full lifecycle via API) + UI check
- [x] T4.2 Final review, GLOBAL_CONTEXT update, push
- [ ] T4.3 Session exports in conversations/ (user runs /export -> sessN)

## v2 — Reviews, refactor, office theme
- [x] V1 Tech Lead: reviews/code.md, reviews/real-life.md; shared validation, v2 API (q, summary, acknowledge, limits), tests
- [x] V2 DevOps Lead: reviews/security.md, reviews/speed.md; headers/CSP, rate limit, body limit, store perf, bench
- [x] V3 Design Lead: reviews/ui.md, reviews/ux.md; office-cartoon theme (data-theme), UX fixes
- [x] V4 Cross review (independent) + integration verify
- [x] V5 Context update, push, sess2 export (user)
