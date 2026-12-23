# Nytårsquiz 2026

A live New Year's Eve quiz about the news of 2026, in Danish. The host runs the show from a laptop, and each team answers on one phone. Everyone sees the same question at the same time, and all answers are revealed at the end.

## How it works
- `host.html` is the big screen. It opens with a private host link, which is **not** in this repo.
- `index.html` is the phone page. Teams get there with the QR code on the big screen.
- Supabase keeps everyone in sync. The pages ask for the latest state about once a second.
- Questions and answers live only in the database, never in this repo.

## Run it locally
```bash
python3 -m http.server 4173
```
Then open http://localhost:4173/host.html with the host key added at the end (`#k=...`).

## Files
| File | What it does |
|---|---|
| `common.js` | Connection to Supabase, shared clock |
| `host.js` | Big screen: steps, sound, fireworks, reveal |
| `team.js` | Phone: join, answer, joker, stake |
| `style.css` | All styling |
| `supabase/schema.sql` | Database tables and functions |
| `qrcode.js` | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase, MIT licence |
