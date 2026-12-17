# Real-life Usability Review — 2am SEV1 walkthrough (Tech Lead, v2)

Scenario: checkout API 500s at 02:07. Alerting pages on-call Priya. Priya declares, pulls in DB + comms,
stakeholders want updates every 30 min, shift changes at 06:00, fix at 06:40, postmortem next week.

## Walkthrough
1. Page -> declare: POST /incidents works, but no link from the alert (no `source`/`alertId`, no dedupe) — duplicate incidents for one outage are likely.
2. Ack: nobody can tell "someone is on it" vs "still unowned". MTTA invisible. **v2: POST /acknowledge + acknowledgedAt + mttaMinutes.**
3. Find the incident at 2am: list has only status/severity filters. **v2: `?q=` search.**
4. Pull in responders: adding the same person twice creates noise. **v2: duplicate name -> 409.** No remove/role-change endpoint; no contact info / paging.
5. Stakeholder comms: writing a status update by hand from timeline + actions is slow and error-prone. **v2: GET /summary plain-text.** Still no push (Slack/email/webhook), no "next update at" reminder.
6. Handoff at 06:00: commander change via PATCH works but emits NO timeline event — the incoming commander can't see who handed over or when. Gap.
7. Severity escalation SEV2 -> SEV1 via PATCH also emits no event — audit trail hole.
8. Resolution: status flow + resolvedAt fine. MTTR measures from createdAt, not from impact start (no `startedAt`).
9. Postmortem: only after resolved (good). No link from action items to postmortem, no "follow-up" vs "mitigation" distinction, no owner notification.
10. Abuse/garbage: unbounded text fields. **v2: max lengths -> 400.**

## Ranked gaps (impact at 2am)
| # | Gap | Severity | v2? |
|---|-----|----------|-----|
| 1 | No acknowledge / MTTA | high | YES |
| 2 | No stakeholder summary | high | YES (pull only; push not addressed) |
| 3 | No timeline event on commander/severity/title change (handoff + escalation audit) | high | no |
| 4 | No notifications / paging / webhooks | high | no (out of MVP) |
| 5 | Can't find incidents by text | med | YES |
| 6 | Duplicate responders, no remove / role change | med | partial (dup 409) |
| 7 | No auth -> author is free text, spoofable | med | no |
| 8 | No alert link / dedupe on declare | med | no |
| 9 | No `startedAt` / impact window; MTTR from declare time | low | no |
| 10 | Unbounded text fields | low | YES |
| 11 | No "next update due" cadence reminder | low | no |

## Recommendation for v3
Emit `update` events for PATCH changes of commander/severity (cheap, high value), add webhook-out on events, add `startedAt`.
