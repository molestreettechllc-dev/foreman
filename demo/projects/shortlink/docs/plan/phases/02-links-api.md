# Phase 02: Links API

Status: approved
Branch: phase-02-links-api

## Goal

Clients can create a short link and be redirected by it.

## Milestone

`npm test`

After deploying:

- [ ] A redirect works on the staging host

## Tasks

- [x] 1. Link model and repository. Done when repository tests pass. Files: src/links/repo.ts. Needs: none.
- [x] 2. Slug generator. Done when collisions are retried. Files: src/links/slug.ts. Needs: none.
- [ ] 3. POST /links endpoint. Done when it returns 201 with a slug. Files: src/api/links.ts. Needs: 1, 2.
- [ ] 4. GET /:slug redirect. Done when it returns 302. Files: src/api/redirect.ts. Needs: 1. Workers: retriever, coder, reviewer.
- [ ] 5. Rate limiting. Done when the 101st request in a minute gets 429. Files: src/api/limit.ts. Needs: 3.
- [ ] 6. API reference. Done when openapi.yaml validates. Files: openapi.yaml. Needs: 3, 4.

## Log

### Task 1

Done: repository with create and find.

### Task 2

Done: nanoid slugs with retry.

### Task 3

Done: endpoint added.
Review failed: the target URL is not validated at src/api/links.ts:22, fixed when an invalid URL returns 400.

### Task 4

Blocked: need to know whether expired links return 404 or 410.


## Decisions


## Recap
