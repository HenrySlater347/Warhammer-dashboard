#!/usr/bin/env python3
"""Build the JSON files the dashboard page loads.

Reads raw/events.csv, raw/placings.csv.gz, raw/games.csv.gz and team.json,
writes data/meta.json and data/team_games.json.

  python scripts/build_site_data.py
"""
import csv, gzip, json, os, collections, datetime as dt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, OUT = os.path.join(ROOT, "raw"), os.path.join(ROOT, "data")
MIN_TOP_PLAYERS = 32   # top 4 finishes are kept for events this size or bigger

def rows(name):
    p = os.path.join(RAW, name)
    op = gzip.open if p.endswith(".gz") else open
    with op(p, "rt", newline="", encoding="utf-8") as f:
        yield from csv.DictReader(f)

def week(d):
    d = dt.date.fromisoformat(d)
    return (d - dt.timedelta(days=d.weekday())).isoformat()

def main():
    team = json.load(open(os.path.join(ROOT, "team.json")))
    bcp_names = {m["bcp_name"].strip().lower() for m in team["members"] if m.get("bcp_name", "").strip()}

    fw = collections.defaultdict(lambda: [0, 0, 0])   # (week, faction) -> games, wins, draws  (mirrors left out)
    mu = collections.defaultdict(lambda: [0, 0, 0])   # (week, faction, opp) -> games, wins, draws
    team_games = []
    for g in rows("games.csv.gz"):
        if g["player"].strip().lower() in bcp_names:
            team_games.append([g["date"], g["event"], int(g["round"]), g["player"], g["faction"], g["opponent"],
                               g["opp_faction"], g["result"], g["points"], g["opp_points"], g["event_id"]])
        if g["result"] not in ("W", "D", "L") or g["opponent"] == "BYE" or not g["faction"] or not g["opp_faction"]:
            continue
        w = week(g["date"]); win = g["result"] == "W"; draw = g["result"] == "D"
        m = mu[(w, g["faction"], g["opp_faction"])]; m[0] += 1; m[1] += win; m[2] += draw
        if g["faction"] != g["opp_faction"]:
            f = fw[(w, g["faction"])]; f[0] += 1; f[1] += win; f[2] += draw

    weeks = sorted({k[0] for k in fw})
    factions = sorted({k[1] for k in fw})
    wi = {w: i for i, w in enumerate(weeks)}; fi = {f: i for i, f in enumerate(factions)}

    urls = {e["event_id"]: e["url"] for e in rows("events.csv")}
    ev_size = {e["event_id"]: int(e["players"] or 0) for e in rows("events.csv")}
    top, wins_by = [], collections.defaultdict(lambda: [0, 0])  # (week, faction) -> event wins, players
    for p in rows("placings.csv.gz"):
        f = p["faction"]
        if f not in fi or not p["date"]: continue
        w = week(p["date"])
        if w not in wi: continue
        c = wins_by[(w, f)]; c[1] += 1
        if p["placing"] == "1": c[0] += 1
        if p["placing"] and int(p["placing"]) <= 4 and ev_size.get(p["event_id"], 0) >= MIN_TOP_PLAYERS:
            top.append([p["date"], p["event"], int(p["players"]), int(p["placing"]), p["player"], fi[f],
                        urls.get(p["event_id"], "")])
    top.sort(key=lambda r: (r[0], -r[3]), reverse=True)

    meta = dict(
        built=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        source="Best Coast Pairings (BCP): finished 40k singles events with 16+ players",
        weeks=weeks, factions=factions,
        faction_weeks=[[wi[w], fi[f], *v] for (w, f), v in sorted(fw.items())],
        entries=[[wi[w], fi[f], *v] for (w, f), v in sorted(wins_by.items())],
        matchups=[[wi[w], fi[f], fi[o], *v] for (w, f, o), v in sorted(mu.items()) if f in fi and o in fi],
        top_finishes=top,
    )
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "meta.json"), "w") as f: json.dump(meta, f, separators=(",", ":"))
    team_games.sort(reverse=True)
    with open(os.path.join(OUT, "team_games.json"), "w") as f:
        json.dump(dict(columns=["date", "event", "round", "player", "faction", "opponent", "opp_faction",
                                "result", "points", "opp_points", "event_id"], rows=team_games), f, separators=(",", ":"))
    print(f"{len(weeks)} weeks, {len(factions)} factions, {len(meta['matchups'])} matchup rows, "
          f"{len(top)} top finishes, {len(team_games)} team games")

if __name__ == "__main__":
    main()
