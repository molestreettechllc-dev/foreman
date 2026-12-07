# Questions and decisions

## Q1: Should expired links return 404 or 410?

Status: open
Kind: decision
From: coordinator (phase 02 task 4)
Asked: 2026-03-09
Options: 404 Not Found | 410 Gone

The redirect handler needs this. **410** tells crawlers the link is gone for good; **404** keeps the door open to reviving it. I would pick 410.

## Q2: Add the staging database secret

Status: open
Kind: manual
From: coordinator (phase 02 task 4)
Asked: 2026-03-09

1. Open your hosting dashboard, then Settings and Secrets.
2. Add `DATABASE_URL` with the staging Postgres address.

Done when the secret appears in the list. Do not paste the value here.
