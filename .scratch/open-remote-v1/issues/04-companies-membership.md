# 04: Companies and membership

**What to build:** A signed-in user creates a Company and becomes its owner; public `GET /v1/companies/{id}` and `GET /v1/companies/{id}/jobs`; owners edit the profile, add an existing user by email as member or owner, remove members; members may leave except the last owner. Users may belong to multiple Companies.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Creating a Company returns it with the creator as owner; public read returns profile (name, website, logo) without private data.
- [ ] Adding a nonexistent email returns 404/422; adding an existing user grants membership with chosen role.
- [ ] Only owners can edit, add, or remove; members get 403; removing/leaving as last owner is rejected with 409.
- [ ] Public company Jobs endpoint returns only live Jobs.
