# 0001 — Discovery only; applications stay off-platform

## Status

Superseded by [0004](0004-applications-and-candidate-profiles.md)

## Context

openremote is an open-source, self-hostable API for remote jobs. The two obvious product shapes were:

1. A full hiring platform that owns the application workflow (in-platform applications, candidate profiles, hiring stages).
2. A discovery layer: employers publish Jobs, seekers search and view them, and applying happens through the Job's Apply target (external URL or email).

Option 2 keeps the domain small and makes the API useful as a public utility that can sit beside any employer's existing hiring stack.

## Decision

openremote is discovery only. A Job carries an Apply target; openremote never receives or stores applications. Seeker accounts exist for Saved jobs only in v1.

## Consequences

- No application, candidate, or hiring-pipeline concepts in the model.
- Seeker accounts have a small, bounded purpose, which keeps moderation and privacy surface small.
- Adding applications later is additive (new entities referencing Job and User) and does not invalidate existing contracts.
