#!/usr/bin/env python3
"""Add last week's BCP results to raw/ and rebuild data/.

Run on any day: it pulls events from the most recent full Monday-Sunday week
(or the dates you pass), merges them into raw/, and rebuilds data/*.json.

  python scripts/update_week.py
  python scripts/update_week.py --start 2026-12-14 --end 2026-12-20
"""
import argparse, csv, datetime as dt, gzip, os, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw")

def read(path):
    op = gzip.open if path.endswith(".gz") else open
    with op(path, "rt", newline="", encoding="utf-8") as f:
        r = csv.DictReader(f); return r.fieldnames, list(r)

def write(path, fields, rows):
    op = gzip.open if path.endswith(".gz") else open
    with op(path, "wt", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)

def main():
    today = dt.date.today()
    last_sunday = today - dt.timedelta(days=today.weekday() + 1)
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default=(last_sunday - dt.timedelta(days=6)).isoformat())
    ap.add_argument("--end", default=last_sunday.isoformat())
    a = ap.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "week")
        subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "scrape_bcp.py"), "--start", a.start, "--end", a.end,
                        "--min-players", "16", "--out", out, "--delay", "0.5", "--workers", "2",
                        "--user-agent", os.environ.get("BCP_USER_AGENT", "team-dashboard/1.0")], check=True, cwd=tmp)
        for name, raw in (("events.csv", "events.csv"), ("placings.csv", "placings.csv.gz"), ("games.csv", "games.csv.gz")):
            new_path = os.path.join(out, name)
            if not os.path.exists(new_path) or os.path.getsize(new_path) == 0: continue
            _, new = read(new_path)
            fields, old = read(os.path.join(RAW, raw))
            ids = {r["event_id"] for r in new}
            merged = [r for r in old if r["event_id"] not in ids] + [{k: r.get(k, "") for k in fields} for r in new]
            write(os.path.join(RAW, raw), fields, merged)
            print(f"{raw}: +{len(new)} rows ({len(merged)} total)")
    subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_site_data.py")], check=True)

if __name__ == "__main__":
    main()
