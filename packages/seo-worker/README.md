# SEO worker

Link previews (WhatsApp, Facebook, LinkedIn, X, Slack) read a page's HTML
without running its JavaScript, so on their own they only ever see the home
page text in `frontend/src/html/head.html`.

This Cloudflare Worker runs in front of `ieeektm.org`. For each HTML page it
fills `<title>` and the description, keywords, Open Graph and Twitter tags with
that page's text from the Admin Dashboard SEO tab (`GET /seo` on the API).
Every other file passes through untouched.

- The SEO text is cached by Cloudflare for 60 seconds, so a save in the
  dashboard reaches link previews within about a minute. Apps like WhatsApp
  and LinkedIn also keep their own copy of a preview for a while.
- If the API is slow (over 1.5 s), down or answers with something unexpected,
  the page is served exactly as before.
- Which page a path is comes from `getSeoPageIdForPath` in
  `packages/schemas/src/seo.ts`. Keep it in step when adding routes.

## Deploy

Needs a Cloudflare account with access to the `ieeektm.org` zone.

```bash
cd packages/seo-worker
npx wrangler@4.20.0 login
npm run deploy
```

The route in `wrangler.toml` sends every `ieeektm.org/*` request through the
worker. To undo it, remove the route in the Cloudflare dashboard
(Workers & Pages → ktm-seo → Settings → Domains & Routes) or run
`npx wrangler@4.20.0 delete`.

## Check it

```bash
curl -s https://ieeektm.org/about | grep -E '<title>|og:title|og:description'
```

The output should show the About page text from the SEO tab, not the home
page's. Preview debuggers such as https://www.opengraph.xyz show the same.
