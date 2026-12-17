# 09: Account deletion, ownership transfer, and company deletion

**What to build:** `DELETE /v1/me` with password confirmation anonymizes the account (email, password, admin flag) and erases sessions, API tokens, saved Jobs, and memberships; blocked with 409 while the user is sole owner of any Company. Ownership transfer makes the target an owner and demotes the caller. `DELETE /v1/companies/{id}` (owner only) deletes the Company, its Jobs, memberships, reports, and saved-job links.

**Blocked by:** 05, 07

**Status:** ready-for-agent

- [ ] Sole owner cannot delete account (409); after transferring ownership or deleting the Company, deletion succeeds and old tokens/email stop working.
- [ ] Deleted user's saved Jobs and API tokens are gone; their reports remain visible to admins with anonymized reporter.
- [ ] Deleting a Company removes its Jobs from public reads and from other users' saved lists.
