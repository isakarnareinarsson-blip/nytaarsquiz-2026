# Notes for Claude
- Plain HTML/CSS/JS, no build step. Hosted on GitHub Pages (public repo), so **never commit questions, answers, names of guests or the host key**.
- Database: private schema `nytaar` in the Supabase project "morten og isak quiz". That project also serves other games, so touch only `nytaar.*` and `public.nytaar_*`.
- Questions: `nytaar.questions`. `active` decides what is in the game, `pos` the order. A game copies its question list when it is created, so press "Nyt spil" after changing questions.
- Host key: `nytaar.config.host_key`.
- Flow: lobby → read (parts appear by themselves, see `readTime` in `host.js`) → timer → closed → ... → intro → reveal → end. The server owns every step, and `version` stops double presses.
- When a js or css file changes, raise `?v=` in both html files so phones don't use an old copy.
