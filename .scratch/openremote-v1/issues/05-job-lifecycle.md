# 05: Posting a Job through its lifecycle

**What to build:** Company members create Jobs (draft or published) with required fields enforced (title, description, `remote_type` fully_remote|hybrid, `employment_type`, at least one apply target; optional salary, seniority, tags, `location_restriction` defaulting to worldwide). Editing bumps `updated_at`; closing leaves discovery; published Jobs auto-expire 30 days after publishing via the injected clock. Management listing per Company; public GET by ID with status badge; published Jobs appear newest-first in `GET /v1/jobs`.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Publishing creates a live Job; draft is hidden from public listing and 404 to anonymous GET by ID; invalid payloads (including onsite) return 422 with field errors.
- [ ] Non-members get 403 on create/edit/close/publish and on management listing.
- [ ] Advancing the clock past `expires_at` makes status `expired`, excluded from default listing but retrievable by ID; extending expiry revives it.
- [ ] Closing sets `closed`, excluded from default listing, retrievable by ID; edit bumps `updated_at`.
