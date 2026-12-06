# Security Policy

## Supported versions

poi is a single web service at [poinote.app](https://poinote.app/), deployed from the `main` branch.
Only the latest deployment is supported; there are no released versions to patch.

## Reporting a vulnerability

Please do not open a public issue or pull request for a security problem.

Report it privately through GitHub instead:
[Report a vulnerability](https://github.com/naosuke884/poi/security/advisories/new)
(the **Security** tab → **Report a vulnerability**).

Include what you can of:

- the affected page or API endpoint
- steps to reproduce, or a proof of concept
- the impact you expect (for example, reading another user's notes)

You should get a first reply within 7 days. Once the problem is confirmed, it will be fixed and deployed as soon as possible, and you will be credited in the advisory unless you prefer otherwise.

## Scope

In scope: the poi application in this repository (the SolidJS frontend and the Cloudflare Worker API) as served at poinote.app.

Out of scope: vulnerabilities in third-party services poi relies on (Cloudflare, Google sign-in) — report those to their vendors — and denial-of-service or automated scanning against the production site.
