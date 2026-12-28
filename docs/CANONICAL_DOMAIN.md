# Canonical production domain

The canonical RepoFinisher frontend is:

```text
https://portfolio.donmatthews.live
```

It is served by Vercel.

The canonical API is:

```text
https://api.portfolio.donmatthews.live
```

It is served by Contabo through Caddy.

Do not treat `repofinisher.donmatthews.live` as canonical. That legacy hostname currently fails TLS and is not the Vercel production alias for this app. Repository documentation or an old GitHub homepage value is not evidence of an active mapping.

Cloud Run domain-mapping repair workflows are retired. DNS for the frontend stays on Vercel; DNS for the API hostname points at Contabo.
