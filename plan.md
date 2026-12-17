# Plan — Incident Management Platform

Goal: working MVP of incident lifecycle in 45 min, built by orchestrated agents. Source of truth: GLOBAL_CONTEXT.md.

## Phases
| # | Phase | Owner | Parallel | Output |
|---|-------|-------|----------|--------|
| 0 | Scope, context, folders, repo | Orchestrator | — | GLOBAL_CONTEXT.md, plan.md, task.md |
| 1 | Foundations | Tech Lead / DevOps Lead / Design Lead | yes (3) | SPEC.md + tests per module, ARCHITECTURE.md / server core, scripts, Docker / design.html |
| 2 | Module build | 1 impl agent per module + Frontend agent | yes (5) | modules/*/routes.js, public/* |
| 3 | Review + verify | Review agent per module, Orchestrator | yes | reviews/*.md, fixes, `npm run check`, health check |
| 4 | Integration + E2E | Orchestrator + E2E reviewer | — | end-to-end smoke script, final review, context update, push |

## Module dependency
store/events (core) <- incidents <- timeline, actions, postmortem (all read incident via store; no cross-module imports). Frontend depends only on HTTP API.

## Quality gates (every module)
1. Module tests green (`node --test modules/<m>`).
2. Review agent: correctness vs SPEC, validation, error codes.
3. `npm run scan` (no secrets) + `npm run health -- --spawn`.
4. Orchestrator updates GLOBAL_CONTEXT status log.

## Risks
- Time: keep vanilla stack, no build step, no DB.
- File conflicts: strict ownership table in GLOBAL_CONTEXT.
