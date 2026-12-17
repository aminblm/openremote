# Glossary

The shared language of open-remote. Terms here are canonical; code, API contracts, and documentation use these names.

## User

An authenticated person account. A User can save Jobs and belong to Companies. Any User can browse and search Jobs without an account; the term User always refers to the account, anonymous visitors are "seekers" in prose only.

## Company

An employer entity that owns Jobs. A Company has a name, an optional website and logo, and one or more members. A Job cannot exist without its Company.

## Membership

The link between a User and a Company, carrying the role `owner` or `member`. Membership — not account type — is what grants posting rights. Every Company has at least one owner; the last owner cannot leave or be removed.

## Job

A remote-eligible posting owned by a Company. A Job has a lifecycle status, an expiry, and an apply target. open-remote does not process applications.

## Remote type

A required property of every Job: `fully_remote` or `hybrid`. Jobs that are not remote-eligible are rejected; there is no onsite value.

## Location restriction

An optional, free-form description of where a Job's remote work is restricted (for example "worldwide", "US only", "UTC±3"). Defaults to `worldwide`.

## Apply target

Where a seeker applies for a Job: an external URL, an email address, or both. open-remote treats it as an opaque destination.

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

A User's own irreversible removal: personal data (email, password, tokens, Saved jobs, Memberships) is erased or anonymized. A sole owner of a Company must transfer ownership or delete the Company first.
