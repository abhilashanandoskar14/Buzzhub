# Confidence score requirements draft (superseded)

**Status:** superseded historical draft. Confidence Score 1.0.0 is implemented locally from the approved replacement specification.

This draft is superseded by the approved Confidence Score 1.0.0 specification in `confidence-score.md`. It is retained only for history.

## Historical decisions that were required

| Area | Required decision |
|---|---|
| AI output schema | Required file formats, sheets/tables, columns, types, row identity and schema version. |
| Extracted values | Which fields are scored and how multiple candidate values are represented. |
| Evidence and source | Required citation, excerpt, page/cell/URL, extraction time and source identity fields. |
| Source-provided confidence | Whether the upstream AI supplies confidence, its scale and calibration, and whether BuzzHub may use it. |
| Deterministic components | Approved measurable components such as completeness or evidence agreement; names and exact algorithms remain unresolved. |
| Component weights | Weights, caps, prerequisites and treatment when a component cannot be evaluated. |
| Source reliability | Approved source classes, reliability ownership, versioning and handling of unknown sources. |
| Agreement and conflict | How corroborating and conflicting evidence affects a field and when a result is Blocked. |
| Missingness and freshness | Required evidence, expiry rules, dates, unavailable fields and stale-source treatment. |
| Thresholds | Exact boundaries and inclusive/exclusive behavior for High, Medium, Low and Blocked. |
| Reviewer overrides | Who may approve/correct/reject/override, required reason fields and whether an override changes the computed score. |
| Aggregation | Field-to-record and record-to-project rules, weighting, missing fields and rounding. |
| Output | Required score, band, component, evidence, reason, reviewer and export columns. |
| Audit evidence | Input/output hashes, model/source/specification versions, component results, decision, reviewer, timestamp and secure references. |

## Golden examples required

At least two anonymized, representative golden examples are required before implementation:

1. A well-supported extraction with the source evidence, every component input, expected score/band, aggregation and output row.
2. A disputed or incomplete extraction with conflicting or missing evidence, expected Blocked/Low behavior, reviewer decision and project aggregation.

Examples must use synthetic or approved anonymized data and include expected intermediate component results, not only a final score.

## Proposed pure-engine boundary

This draft proposed a pure contract under `frontend/src/engines/confidence/`. Confidence Score 1.0.0 now implements that separation: the pure versioned engine returns score explanations without network, storage, clock or AWS access, while protected backend handlers independently authorize, recompute and persist reviewer decisions. The approved behavior is defined in `confidence-score.md`; this historical draft is not an active requirement.

`frontend/src/engines/confidence/contract.ts` intentionally contains types only. Scoring logic must wait for the approved rules and golden examples.
