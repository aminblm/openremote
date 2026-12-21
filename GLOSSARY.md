# Glossary

The shared language of openremote. Terms here are canonical; code, API contracts, and documentation use these names.

## User

An authenticated person account. A User can save Jobs and belong to Companies. Any User can browse and search Jobs without an account; the term User always refers to the account, anonymous visitors are "seekers" in prose only.

## OTP (one-time code)

A six-digit numeric code emailed to complete a signup or a new password sign-in. A code belongs to a single-purpose challenge and expires after `OTP_TTL_SECONDS` (default 10 minutes); five wrong codes invalidate the challenge. A resend after the `OTP_RESEND_COOLDOWN_SECONDS` cooldown (default 60 seconds) keeps the same challenge token but replaces the code, resets expiry and attempts, and invalidates the previous code. A mail delivery failure leaves no usable challenge. An OTP is not a session or API token: existing sessions, refresh tokens, personal API tokens and password reset links do not require an OTP. "OTP" and "one-time code" are used interchangeably in code and documentation.

## Company

An employer entity that owns Jobs. A Company has a name, an optional website and logo, and one or more members. A Job cannot exist without its Company.

## Membership

The link between a User and a Company, carrying the role `owner` or `member`. Membership — not account type — is what grants posting rights. Every Company has at least one owner; the last owner cannot leave or be removed.

## Job

A remote-eligible posting owned by a Company. A Job has a lifecycle status, an expiry, and at least one Apply target: openremote's in-platform Application form (when it accepts Applications), an external URL, an email address, or any combination.

## Featured job

A live Job promoted by its Company for a fixed window (`FEATURED_JOB_TTL_DAYS`, default 7 days). A Company may have at most one Job effectively featured at a time. Featured Jobs lead `newest` discovery and feed ordering while the window is open; a Job is effectively featured only while it is live (`published`).

## Remote type

A required property of every Job: `fully_remote` or `hybrid`. Jobs that are not remote-eligible are rejected; there is no onsite value.

## Location restriction

An optional, free-form description of where a Job's remote work is restricted (for example "worldwide", "US only", "UTC±3"). Defaults to `worldwide`.

## Apply target

Where a seeker applies for a Job: an external URL, an email address, openremote's in-platform Application form, or any combination. Every Job must have at least one. External targets are first-class and opaque destinations; openremote never intercepts or inspects what happens beyond the click.

## Candidate profile

A User's reusable application profile: a display name, optional headline, summary, skills, and links. It is required to apply to a Job on openremote and is snapshotted into each Application at submission time, so later edits do not rewrite past Applications.

## Application

A User's submission to a Job that accepts Applications on openremote. It carries a snapshot of the applicant's Candidate profile, an optional cover letter, and a status: `submitted`, `withdrawn`, `rejected`, or `hired`. Withdrawn, rejected, and hired are final. A User may hold at most one Application per Job (even after withdrawing) and cannot apply to their own Company's Job.

## Job status

The lifecycle state of a Job as observed through the API:

- `draft` — created but not visible to the public.
- `published` — visible and live (this includes published Jobs whose expiry is still in the future).
- `expired` — a published Job whose `expires_at` has passed. Still retrievable by ID with a status badge, excluded from default discovery.
- `closed` — closed early by the Company. Still retrievable by ID with a status badge, excluded from default discovery.
- `hidden` — taken down by an Admin. Not publicly retrievable; retained for audit and restorable.

## Saved job

A User's bookmark of a Job. Saving is idempotent; a Saved job disappears when the User's account is deleted or the Company owning the Job is deleted.

## Report

A User's complaint about a Job, with a reason (`spam`, `fraud`, `offensive`, `misleading`, `other`) and an optional comment. A User may hold at most one open Report per Job.

## Admin

A User with moderation privileges: reviewing Reports, hiding and restoring Jobs, and suspending and unsuspending Users. Admin rights are a flag on the User, bootstrapped out of band.

## Suspension

An Admin action on a User that blocks login, invalidates their sessions and API tokens, and removes their Companies' Jobs from public discovery until lifted. Suspension is reversible; account deletion is not.

## Account deletion

A User's own irreversible removal: personal data (email, password, tokens, Saved jobs, Memberships, Candidate profile, and the User's own Applications) is erased or anonymized. A sole owner of a Company must transfer ownership or delete the Company first.
