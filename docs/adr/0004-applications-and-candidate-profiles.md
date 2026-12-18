# 0004 — Applications and Candidate profiles on-platform, external Apply targets stay first-class

## Status

Accepted. Supersedes [0001](0001-discovery-only.md).

## Context

0001 made openremote discovery-only: a Job carried an Apply target (external URL or email), and openremote never received or stored applications. Wave 2 adds a company console and employer analytics, and Companies asked to receive applications on openremote itself while many still hire through their own sites or inboxes.

The options considered were:

1. **Stay discovery-only.** Keep 0001; reject in-platform applications. Smallest domain, but Companies cannot measure or manage interest inside openremote and the console has no applicant workflow.
2. **Full applicant-tracking system (ATS).** Pipelines, stages, interviews, notes, messaging, email notifications, multiple reviewers. This turns openremote into a hiring suite and abandons its small, self-hostable, spec-first character.
3. **Applications plus Candidate profiles, bounded.** A Candidate profile reusable across Applications, an Application snapshot with an optional cover letter and a small terminal status set, and simple company review. External Apply targets remain first-class.

Option 3 covers the product need without growing into an ATS.

## Decision

- **Apply targets widen.** A Job must have at least one of: `accepts_applications: true`, `apply_url`, `apply_email`. Any combination is valid. Jobs that only accept external applications behave exactly as in v1; Job detail and the feed surface whichever targets exist.
- **Candidate profile.** One per User, optional until the User applies: `display_name` (required, 1–120), optional `headline` (≤160), `summary` (≤5,000), `skills` (≤50 items, each ≤50 chars, trimmed, deduplicated case-insensitively with original casing preserved), and `website_url` / `linkedin_url` / `github_url` (http/https). `GET /v1/me/candidate-profile` returns 200 or 404; `PUT` upserts; empty strings/null clear optional fields. There are no Employer, Recruiter, or Candidate role nouns; the profile belongs to any User.
- **Applications.** `POST /v1/jobs/{jobId}/applications` (authenticated, optional `cover_letter` ≤5,000) creates a `submitted` Application with a snapshot of the applicant's Candidate profile and email. Unknown, draft, hidden, or suspended-Company Jobs are 404. Not accepting applications, closed or expired Job, already applied (even after withdrawing), or the applicant's own Company's Job are 409. A missing or incomplete Candidate profile is 422 with `path: "profile"`.
- **Statuses and permissions.** `submitted → withdrawn` (by the applicant), and `submitted → rejected | hired` (by a member of the owning Company). `withdrawn`, `rejected`, and `hired` are terminal and final. A User sees only their own Applications (`GET /v1/me/applications`, newest first); Company members list Applications for their Jobs (`GET /v1/jobs/{jobId}/applications?status=…`, non-members 403, hidden Jobs 404); `GET /v1/applications/{applicationId}` is visible to the applicant or Company members and 404 to anyone else (a hidden Job hides the Application from Company members but not from the applicant). No new emails are sent for applications, status changes, or decisions.
- **Feature surface.** The web app adds `/account/profile`, `/account/applications`, `/jobs/:id/apply`, and company-console applicant list and detail views with Withdraw, Reject, and Mark hired actions. Job detail shows Apply affordances for each configured target and an existing-application status banner.
- **Deletion and cascades.** Account deletion removes the User's Candidate profile and their own Applications as part of anonymization. Deleting a Company or a Job cascades to its Applications (and analytics events). Application snapshots stay self-contained so a Company still sees what the applicant submitted while the Application exists.
- **Featured Jobs (adjacent, not an ADR).** Companies may feature one live Job at a time for `FEATURED_JOB_TTL_DAYS` (default 7); featured Jobs lead `newest` ordering only.
- **Analytics (adjacent, not an ADR).** First-party, aggregate-only, cookie-free counts of Job views, external apply clicks, Applications, and Saved jobs via hashed, day-salted visitor keys; no personal profiles. See [v2 spec](../specs/v2.md).

## Consequences

- 0001 is reversed: openremote now stores applications and candidate profile data. 0001's claim that adding applications later is additive held: existing methods, fields, and external-target Jobs keep working unchanged.
- External Apply targets remain first-class, not a legacy path: Jobs can keep using URL and/or email only, and the analytics apply-click beacon tracks external URL and `mailto:` clicks without intercepting the action.
- Privacy surface grows: Candidate profile data and cover letters are personal data. Account deletion and Company/Job deletion must continue to erase or cascade them; profile snapshots are copied at submission so editing a profile does not rewrite history.
- Terminal-only decisions (`rejected`/`hired`) and no notification mail deliberately bound scope. If Companies need multi-stage pipelines, notes, or applicant messaging, that requires a new ADR and new additive entities rather than mutating Application statuses.
- Application uniqueness (`job_id`, `applicant_id`) means a withdrawn applicant cannot re-apply; changing that is a contract change.
- Duplicating a small amount of profile/status logic in the web console is avoided by keeping all rules server-side under the single HTTP contract.
