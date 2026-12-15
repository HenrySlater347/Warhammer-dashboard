#!/usr/bin/env python3
"""Pull Warhammer 40k tournament results from Best Coast Pairings (BCP).

Writes three CSV files:
  events.csv    one row per event
  placings.csv  one row per player per event (final placing, faction, wins, battle points)
  games.csv     one row per player per game (opponent, factions, result, score)

BCP's API is undocumented and can change without notice. Keep requests slow
and cache what you've already downloaded (this script caches in ./cache).

Examples:
  python scrape_bcp.py --days 30 --min-players 16
  python scrape_bcp.py --start 2026-09-01 --end 2026-12-15 --team team_players.txt
"""
import argparse, csv, datetime as dt, json, os, sys, time, hashlib
import requests, threading
from concurrent.futures import ThreadPoolExecutor

API = "https://newprod-api.bestcoastpairings.com/v1"
GAME_SYSTEM_40K = "WGMSzfKFYA"  # BCP id for 40k (its label changed from "Warhammer 40k" to "Warhammer 40,000" in 2026)
RESULT = {2: "W", 1: "D", 0: "L"}

class BCP:
    def __init__(self, user_agent, delay=1.0, cache_dir="cache"):
        self.s = requests.Session()
        self.s.headers.update({"client-id": "web-app", "Accept": "application/json",
                               "User-Agent": user_agent})
        self.delay, self.cache_dir = delay, cache_dir
        os.makedirs(cache_dir, exist_ok=True)

    def get(self, path, params, cache=True):
        key = hashlib.sha1((path + json.dumps(params, sort_keys=True)).encode()).hexdigest()
        fn = os.path.join(self.cache_dir, key + ".json")
        if cache and os.path.exists(fn):
            with open(fn) as f:
                return json.load(f)
        for attempt in range(4):
            r = self.s.get(f"{API}/{path}", params=params, timeout=60)
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(5 * (attempt + 1)); continue
            r.raise_for_status(); break
        else:
            r.raise_for_status()
        data = r.json()
        time.sleep(self.delay)
        if cache:
            with open(fn, "w") as f:
                json.dump(data, f)
        return data

    def events(self, start, end):
        out, nk = [], None
        while True:
            p = dict(limit=100, startDate=start, endDate=end, sortKey="eventDate",
                     sortAscending="false", gameType=1)
            if nk: p["nextKey"] = nk
            d = self.get("events", p, cache=False)
            out += d.get("data", [])
            nk = d.get("nextKey")
            if not nk or not d.get("data"): return out

    def placings(self, event_id):
        return self.get(f"events/{event_id}/players", {"placings": "true", "limit": 500}).get("active", [])

    def pairings(self, event_id, rnd):
        out, nk = [], None
        while True:
            p = dict(eventId=event_id, round=rnd, pairingType="Pairing", limit=100)
            if nk: p["nextKey"] = nk
            d = self.get("pairings", p)
            out += d.get("data", [])
            nk = d.get("nextKey")
            if not nk or not d.get("data"): return out

def name(u):
    u = u or {}
    return f"{u.get('firstName','')} {u.get('lastName','')}".strip()

def metric(p, n):
    for m in p.get("metrics") or []:
        if m.get("name") == n: return m.get("value")
    return ""

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=30, help="look back this many days (ignored if --start given)")
    ap.add_argument("--start"); ap.add_argument("--end")
    ap.add_argument("--min-players", type=int, default=16)
    ap.add_argument("--team", help="text file of player names, one per line; only events they played are kept")
    ap.add_argument("--out", default="out")
    ap.add_argument("--delay", type=float, default=1.0, help="seconds between requests, per worker")
    ap.add_argument("--workers", type=int, default=1, help="events fetched in parallel (keep this small)")
    ap.add_argument("--user-agent", default=os.environ.get("BCP_USER_AGENT", "team-dashboard/1.0"))
    a = ap.parse_args()

    end = a.end or dt.date.today().isoformat()
    start = a.start or (dt.date.fromisoformat(end) - dt.timedelta(days=a.days)).isoformat()
    team = None
    if a.team:
        with open(a.team) as f:
            team = {l.strip().lower() for l in f if l.strip() and not l.startswith("#")}

    bcp = BCP(a.user_agent, a.delay)
    evs = bcp.events(start + "T00:00:00Z", end + "T23:59:59Z")
    evs = [e for e in evs if e.get("gameSystemId") == GAME_SYSTEM_40K and e.get("ended")
           and not e.get("teamEvent") and not e.get("hidePlacings")
           and (e.get("totalPlayers") or 0) >= a.min_players]
    print(f"{len(evs)} finished 40k singles events with {a.min_players}+ players, {start} to {end}", file=sys.stderr)

    os.makedirs(a.out, exist_ok=True)
    def one(i_e):
        i, e = i_e
        eid = e["id"]
        print(f"[{i}/{len(evs)}] {e['name']}", file=sys.stderr, flush=True)
        try:
            pls = bcp.placings(eid)
        except Exception as ex:
            print(f"  skipped {eid}: {ex}", file=sys.stderr); return [], [], []
        if team is not None and not any(name(p.get("user")).lower() in team for p in pls):
            return [], [], []
        date = (e.get("eventDate") or "")[:10]
        ev = [dict(event_id=eid, event=e["name"], date=date, country=e.get("country", ""),
                   city=e.get("city", ""), players=e.get("totalPlayers"), rounds=e.get("numberOfRounds"),
                   online=e.get("isOnlineEvent"), url=f"https://www.bestcoastpairings.com/event/{eid}")]
        pl = []
        for p in pls:
            f = p.get("faction") or {}
            pl.append(dict(event_id=eid, event=e["name"], date=date, player=name(p.get("user")),
                           faction=f.get("name", ""), parent_faction=(f.get("parentFaction") or {}).get("name", ""),
                           detachment=(p.get("subFaction") or {}).get("name", ""),
                           placing=p.get("placing"), wins=metric(p, "Wins"),
                           battle_points=metric(p, "Battle Points"), dropped=p.get("dropped"),
                           players=e.get("totalPlayers")))
        # Game results usually live on the player records, not the pairings
        by_player = {p.get("id"): {g.get("gameNum"): g for g in (p.get("total_games") or p.get("games") or [])}
                     for p in pls}
        gm = []
        for rnd in range(1, (e.get("numberOfRounds") or 0) + 1):
            try:
                prs = bcp.pairings(eid, rnd)
            except Exception as ex:
                print(f"  skipped {eid} round {rnd}: {ex}", file=sys.stderr); continue
            for g in prs:
                md = g.get("metaData") or {}
                p1, p2 = g.get("player1"), g.get("player2")
                for me, opp, a_, b_ in ((p1, p2, "p1", "p2"), (p2, p1, "p2", "p1")):
                    if not me: continue
                    mine = by_player.get(me.get("id"), {}).get(rnd, {})
                    theirs = by_player.get((opp or {}).get("id"), {}).get(rnd, {})
                    # the player record is the source of truth; pairing metadata is the fallback
                    res = mine.get("gameResult")
                    if res in (None, ""): res = md.get(f"{a_}-gameResult")
                    try: res = int(float(res))
                    except (TypeError, ValueError): res = None
                    pts = mine.get("gamePoints", "")
                    opp_pts = theirs.get("gamePoints", "")
                    if pts in ("", None): pts = md.get(f"{a_}-gamePoints", "")
                    if opp_pts in ("", None): opp_pts = md.get(f"{b_}-gamePoints", "")
                    ft = md.get(f"{a_}-firstTurn")
                    gm.append(dict(event_id=eid, event=e["name"], date=date, round=rnd,
                        player=name(me), faction=(me.get("army") or me.get("faction") or {}).get("name", ""),
                        opponent=name(opp) if opp else "BYE",
                        opp_faction=((opp or {}).get("army") or (opp or {}).get("faction") or {}).get("name", ""),
                        result=RESULT.get(res, ""), points=pts, opp_points=opp_pts,
                        went_first={True: "Y", False: "N"}.get(ft, ""),
                        mission=md.get("whTerrainLayout") or md.get("terrainLayout") or ""))
        return ev, pl, gm

    ev_rows, pl_rows, gm_rows = [], [], []
    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        for ev, pl, gm in pool.map(one, enumerate(evs, 1)):
            ev_rows += ev; pl_rows += pl; gm_rows += gm

    for fn, rows in (("events.csv", ev_rows), ("placings.csv", pl_rows), ("games.csv", gm_rows)):
        path = os.path.join(a.out, fn)
        with open(path, "w", newline="") as f:
            if rows:
                w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
        print(f"wrote {len(rows)} rows to {path}", file=sys.stderr)

if __name__ == "__main__":
    main()
