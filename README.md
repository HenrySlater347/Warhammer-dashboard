# 40k Team Dashboard

A static web page for a Warhammer 40k team. It shows each faction's win rate, weekly trend, matchups and recent top finishes, using results from Best Coast Pairings (BCP). You can filter by person, and see a person's own games when their BCP name is on the roster.

The data covers finished 40k singles events with 16 or more players, from January 2026 onward. A GitHub Action adds the previous week's results every Tuesday.

## What's in the repo

| Path | What it is |
|---|---|
| `index.html`, `app.js`, `style.css` | The page. Plain HTML and JavaScript, no build step. |
| `team.json` | The roster: each person, their BCP name, and their factions. |
| `data/meta.json` | Faction, matchup and top-finish data the page loads. |
| `data/team_games.json` | Game-by-game results for people on the roster. |
| `raw/` | Full results: `events.csv`, `placings.csv.gz`, `games.csv.gz`. |
| `scripts/scrape_bcp.py` | Pulls results from BCP's API. |
| `scripts/build_site_data.py` | Builds `data/` from `raw/` and `team.json`. |
| `scripts/update_week.py` | Pulls last week, merges it into `raw/`, rebuilds `data/`. |
| `.github/workflows/weekly-update.yml` | Runs the weekly update and commits the new data. |

## Put it on GitHub Pages

1. Create a new repository on GitHub and upload everything in this folder. Keep the folder structure, including the hidden `.github` folder. With git:
   ```
   git init
   git add .
   git commit -m "Team dashboard"
   git branch -M main
   git remote add origin https://github.com/<you>/<repo>.git
   git push -u origin main
   ```
2. In the repository, go to **Settings > Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, then choose branch `main` and folder `/ (root)`. Save.
3. Go to **Settings > Actions > General**. Under "Workflow permissions", choose **Read and write permissions** and save. The weekly job needs this to commit new data.
4. After a minute the page is live at `https://<you>.github.io/<repo>/`.

Note: GitHub Pages on a free account requires a public repository.

## Set up the roster

The easiest way is in the page:

1. Click **Edit roster**. Add each person, tick their factions, and type their name exactly as it appears on BCP.
2. Click **Save** to see it in your browser right away.
3. Click **Download team.json**, then replace `team.json` in the repo with it (on GitHub: open `team.json`, click the pencil, paste, commit).

Committing `team.json` starts the workflow, which rebuilds `data/team_games.json` so everyone's own games show up for the whole team. Saved changes that aren't committed only show in your own browser.

`team.json` looks like this:
```json
{
  "team_name": "My 40k Team",
  "members": [
    { "name": "Henry", "bcp_name": "Henry Smith", "factions": ["Necrons", "Orks"] }
  ]
}
```
Faction names must match the names the page uses, such as `Space Marines (Astartes)` or `T'au Empire`.

## Weekly updates

The workflow runs every Tuesday at 11:47 UTC. To run it now, open the **Actions** tab, pick **Weekly BCP update**, and click **Run workflow**.

To update on your own computer instead:
```
pip install requests
python scripts/update_week.py                                   # last full Monday-Sunday week
python scripts/update_week.py --start 2026-12-14 --end 2026-12-20
```

## Preview locally

The page loads JSON files, so it has to be served rather than opened as a file:
```
python -m http.server 8000
```
Then open http://localhost:8000.

## How the numbers are counted

- Win rate is (wins + half of draws) / games.
- Faction win rates leave out mirror matches. Byes and unreported games are left out everywhere.
- The weekly trend skips weeks with fewer than 10 games for that faction. The matchup chart lists opponents with at least 30 games.
- Rank is among factions with at least 50 games in the chosen date range.
- "Chaos", "Imperium" and "Xenos" appear in BCP when a player didn't pick a specific army. They're left out of charts and ranks.

## About the data source

BCP has no official public API. These scripts use the same JSON endpoints that BCP's own website uses, with a slow request rate and a client name of `team-dashboard/1.0`. BCP can change those endpoints at any time. If that happens, the weekly workflow fails and the Actions tab shows the error, while the page keeps showing the data it already has.
