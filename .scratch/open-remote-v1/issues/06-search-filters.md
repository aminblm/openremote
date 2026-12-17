# 06: Search, filters, and sorting

**What to build:** `GET /v1/jobs` gains keyword full-text search over title/description/tags, filters (`remote_type`, `employment_type`, `tags`, `min_salary`, `location_restriction`), `sort=newest|relevance`, and offset pagination. Default discovery excludes draft, closed, expired, and hidden Jobs and Jobs of Companies with suspended members.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Keyword search matches title/description/tags and ranks with relevance sort; relevance without `q` is a 422.
- [ ] Each filter narrows results as specified; multiple tags use AND semantics; filters combine.
- [ ] Pagination metadata (`total`, `limit`, `offset`) is correct; invalid limit/sort returns 422.
