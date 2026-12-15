/* 40k Team Dashboard: plain JS, no build step. Loads data/meta.json, data/team_games.json and team.json. */
(function () {
  "use strict";
  const ROSTER_KEY = "team-roster-v1";
  const MIN_WEEK_GAMES = 10;      // weeks with fewer games for a faction are left out of its trend line
  const MIN_MATCHUP_GAMES = 30;   // matchups with fewer games are left out of the matchup chart
  const GENERIC = new Set(["Chaos", "Imperium", "Xenos"]); // BCP labels with no specific army; left out of charts

  const S = { meta: null, games: null, fileRoster: null, roster: null, person: "", faction: "", range: "all" };
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") n.className = v; else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v);
    }
    for (const k of kids) if (k != null) n.append(k);
    return n;
  };
  const SVGNS = "http://www.w3.org/2000/svg";
  const sv = (tag, attrs, text) => {
    const n = document.createElementNS(SVGNS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    return n;
  };
  const pct = (x) => (x == null || isNaN(x) ? "–" : (x * 100).toFixed(1) + "%");
  const int = (x) => Number(x || 0).toLocaleString();
  const rate = (g, w, d) => (g ? (w + 0.5 * d) / g : null);
  const weekOf = (iso) => { const d = new Date(iso + "T00:00:00Z"); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day); return d.toISOString().slice(0, 10); };
  const fmtWeek = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

  // ---------- data ----------
  async function load() {
    const [meta, games, roster] = await Promise.all([
      fetch("data/meta.json").then((r) => r.json()),
      fetch("data/team_games.json").then((r) => r.json()).catch(() => ({ rows: [] })),
      fetch("team.json").then((r) => r.json()).catch(() => ({ team_name: "My 40k Team", members: [] })),
    ]);
    S.meta = meta; S.games = games; S.fileRoster = roster;
    const saved = localStorage.getItem(ROSTER_KEY);
    S.roster = saved ? JSON.parse(saved) : structuredClone(roster);
    const F = meta.factions.length;
    S.fw = Array.from({ length: F }, () => []);
    for (const r of meta.faction_weeks) S.fw[r[1]].push(r);
    S.mu = Array.from({ length: F }, () => []);
    for (const r of meta.matchups) S.mu[r[1]].push(r);
    S.en = Array.from({ length: F }, () => []);
    for (const r of meta.entries) S.en[r[1]].push(r);
    S.fIndex = Object.fromEntries(meta.factions.map((f, i) => [f, i]));
    readHash();
  }

  function weekBounds() {
    const W = S.meta.weeks.length;
    if (S.range === "all") return [0, W - 1];
    return [Math.max(0, W - Number(S.range)), W - 1];
  }

  function factionStats(fi, lo, hi) {
    let g = 0, w = 0, d = 0, wins = 0, entries = 0;
    for (const r of S.fw[fi]) if (r[0] >= lo && r[0] <= hi) { g += r[2]; w += r[3]; d += r[4]; }
    for (const r of S.en[fi]) if (r[0] >= lo && r[0] <= hi) { wins += r[2]; entries += r[3]; }
    return { g, w, d, l: g - w - d, rate: rate(g, w, d), eventWins: wins, entries };
  }

  function allStats(lo, hi) {
    const out = S.meta.factions.map((name, i) => ({ name, i, ...factionStats(i, lo, hi) }));
    const total = out.reduce((s, x) => s + x.g, 0);
    const ranked = out.filter((x) => x.g >= 50 && !GENERIC.has(x.name)).sort((a, b) => b.rate - a.rate);
    ranked.forEach((x, k) => (x.rank = k + 1));
    out.forEach((x) => (x.share = total ? x.g / total : 0));
    return { list: out, ranked: ranked.length };
  }

  function personGames(member, lo, hi) {
    const name = (member.bcp_name || "").trim().toLowerCase();
    if (!name) return null;
    const a = S.meta.weeks[lo], b = S.meta.weeks[hi];
    return S.games.rows.filter((r) => r[3].toLowerCase() === name && weekOf(r[0]) >= a && weekOf(r[0]) <= b);
  }
  function record(rows) {
    const c = { W: 0, D: 0, L: 0 };
    const events = new Set();
    for (const r of rows) { if (c[r[7]] != null) c[r[7]]++; events.add(r[10]); }
    const g = c.W + c.D + c.L;
    return { ...c, g, rate: rate(g, c.W, c.D), events: events.size };
  }

  // ---------- URL state ----------
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    S.person = p.get("person") || ""; S.faction = p.get("faction") || ""; S.range = p.get("range") || "all";
  }
  function writeHash() {
    const p = new URLSearchParams();
    if (S.person) p.set("person", S.person);
    if (S.faction) p.set("faction", S.faction);
    if (S.range !== "all") p.set("range", S.range);
    history.replaceState(null, "", "#" + p.toString());
  }

  // ---------- filters ----------
  function member(name) { return S.roster.members.find((m) => m.name === name); }
  function teamFactions() { return [...new Set(S.roster.members.flatMap((m) => m.factions || []))].filter((f) => f in S.fIndex); }

  function renderFilters() {
    $("team-name").textContent = S.roster.team_name || "40k Team Dashboard";
    document.title = (S.roster.team_name || "40k Team") + " dashboard";
    const ps = $("f-person"); ps.replaceChildren(el("option", { value: "", text: "Whole team" }));
    for (const m of S.roster.members) ps.append(el("option", { value: m.name, text: m.name }));
    if (S.person && !member(S.person)) S.person = "";
    ps.value = S.person;

    const fs = $("f-faction"); fs.replaceChildren();
    const m = member(S.person);
    let opts;
    if (m && (m.factions || []).length) opts = m.factions.filter((f) => f in S.fIndex);
    else { fs.append(el("option", { value: "", text: m ? "No faction assigned" : "Team overview" })); opts = S.meta.factions.filter((f) => !GENERIC.has(f)); }
    for (const f of opts) fs.append(el("option", { value: f, text: f }));
    if (!opts.includes(S.faction)) S.faction = m && opts.length ? opts[0] : (opts.includes(S.faction) ? S.faction : "");
    fs.value = S.faction;

    for (const b of $("f-range").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.range === S.range));
  }

  // ---------- tooltip ----------
  const tip = () => $("tooltip");
  function showTip(evt, lines) {
    const t = tip(); t.replaceChildren();
    for (const [cls, text, color] of lines) {
      const row = el("div", { class: cls });
      if (color) row.append(el("span", { class: "key", style: "background:" + color }));
      row.append(document.createTextNode(text));
      t.append(row);
    }
    t.hidden = false;
    let x, y;
    if (evt.clientX != null && evt.type !== "focus") { x = evt.clientX; y = evt.clientY; }
    else { const r = evt.target.getBoundingClientRect(); x = r.right; y = r.top; }
    const w = t.offsetWidth, h = t.offsetHeight;
    t.style.left = Math.min(window.innerWidth - w - 8, x + 14) + "px";
    t.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, y - h / 2)) + "px";
  }
  const hideTip = () => (tip().hidden = true);

  // ---------- charts ----------
  function cssVar(name) { return getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(name).trim(); }

  // Horizontal bars diverging from a 50% win rate
  function divergingBars(rows, opts = {}) {
    const rowH = 26, labelW = 200, valW = 120, padT = 22, w = opts.width || 1080;
    const h = padT + rows.length * rowH + 8;
    let span = 0.1;
    for (const r of rows) span = Math.max(span, Math.abs(r.value - 0.5));
    const stepT = span > 0.15 ? 0.1 : 0.05;
    span = Math.ceil(span / stepT - 1e-9) * stepT;
    const x0 = labelW, x1 = w - valW;
    const sx = (v) => x0 + ((v - (0.5 - span)) / (2 * span)) * (x1 - x0);
    const svg = sv("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", role: "img", "aria-label": opts.label || "Win rate chart" });
    const ticks = [];
    for (let t = 0.5 - span; t <= 0.5 + span + 1e-9; t += stepT) ticks.push(Math.round(t * 100) / 100);
    for (const t of ticks) {
      svg.append(sv("line", { x1: sx(t), x2: sx(t), y1: padT - 4, y2: h - 4, class: t === 0.5 ? "ref" : "gridline" }));
      svg.append(sv("text", { x: sx(t), y: 12, "text-anchor": "middle" }, Math.round(t * 100) + "%"));
    }
    rows.forEach((r, i) => {
      const y = padT + i * rowH;
      const g = sv("g", { class: "row", tabindex: "0" });
      const a = sx(Math.min(r.value, 0.5)), b = sx(Math.max(r.value, 0.5));
      const hit = sv("rect", { x: 0, y, width: w, height: rowH, class: "hit" });
      g.append(hit);
      g.append(sv("rect", { x: a, y: y + 5, width: Math.max(2, b - a), height: rowH - 10, rx: 3, class: r.value >= 0.5 ? "bar-pos" : "bar-neg" }));
      g.append(sv("text", { x: labelW - 10, y: y + rowH / 2 + 4, "text-anchor": "end", class: "lbl" + (r.team ? " team" : "") }, r.label + (r.team ? " ●" : "")));
      g.append(sv("text", { x: x1 + 8, y: y + rowH / 2 + 4, class: "val" }, pct(r.value) + "  ·  " + int(r.games)));
      const lines = () => [["tv", pct(r.value)], ["", r.label], ["tk", int(r.games) + " games" + (r.extra ? " · " + r.extra : "")]];
      g.addEventListener("pointermove", (e) => showTip(e, lines()));
      g.addEventListener("pointerleave", hideTip);
      g.addEventListener("focus", (e) => showTip(e, lines()));
      g.addEventListener("blur", hideTip);
      if (opts.onClick) { g.style.cursor = "pointer"; g.addEventListener("click", () => opts.onClick(r)); g.addEventListener("keydown", (e) => { if (e.key === "Enter") opts.onClick(r); }); }
      svg.append(g);
    });
    return svg;
  }

  // Weekly win-rate line with crosshair
  function trendLine(points, label) {
    const w = 640, h = 240, m = { l: 40, r: 12, t: 12, b: 26 };
    const valid = points.filter((p) => p.value != null);
    let lo = 0.4, hi = 0.6;
    for (const p of valid) { lo = Math.min(lo, p.value); hi = Math.max(hi, p.value); }
    lo = Math.floor(lo * 20) / 20; hi = Math.ceil(hi * 20) / 20;
    const sx = (i) => m.l + (points.length < 2 ? 0 : (i / (points.length - 1)) * (w - m.l - m.r));
    const sy = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (h - m.t - m.b);
    const svg = sv("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", role: "img", "aria-label": label });
    for (let v = lo; v <= hi + 1e-9; v += 0.05) {
      svg.append(sv("line", { x1: m.l, x2: w - m.r, y1: sy(v), y2: sy(v), class: Math.abs(v - 0.5) < 1e-9 ? "ref" : "gridline" }));
      svg.append(sv("text", { x: m.l - 6, y: sy(v) + 4, "text-anchor": "end" }, Math.round(v * 100) + "%"));
    }
    const step = Math.max(1, Math.ceil(points.length / 8));
    points.forEach((p, i) => { if (i % step === 0 || i === points.length - 1) svg.append(sv("text", { x: sx(i), y: h - 8, "text-anchor": i === points.length - 1 ? "end" : (i === 0 ? "start" : "middle") }, fmtWeek(p.week))); });
    let d = "", pen = false;
    points.forEach((p, i) => { if (p.value == null) { pen = false; return; } d += (pen ? "L" : "M") + sx(i).toFixed(1) + "," + sy(p.value).toFixed(1); pen = true; });
    svg.append(sv("path", { d, class: "line" }));
    const last = [...points].reverse().find((p) => p.value != null);
    if (last) svg.append(sv("circle", { cx: sx(points.indexOf(last)), cy: sy(last.value), r: 4, class: "dot" }));
    const xh = sv("line", { y1: m.t, y2: h - m.b, class: "xhair", visibility: "hidden" });
    const hd = sv("circle", { r: 4, class: "dot", visibility: "hidden" });
    svg.append(xh, hd);
    const overlay = sv("rect", { x: m.l, y: m.t, width: w - m.l - m.r, height: h - m.t - m.b, fill: "transparent", tabindex: "0" });
    let cur = points.length - 1;
    const show = (i, evt) => {
      cur = i; const p = points[i];
      xh.setAttribute("x1", sx(i)); xh.setAttribute("x2", sx(i)); xh.setAttribute("visibility", "visible");
      if (p.value != null) { hd.setAttribute("cx", sx(i)); hd.setAttribute("cy", sy(p.value)); hd.setAttribute("visibility", "visible"); } else hd.setAttribute("visibility", "hidden");
      showTip(evt, [["tv", p.value == null ? "Too few games" : pct(p.value)], ["tk", "Week of " + fmtWeek(p.week)], ["tk", int(p.games) + " games", cssVar("--series-1")]]);
    };
    overlay.addEventListener("pointermove", (e) => {
      const r = svg.getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * w;
      const i = Math.max(0, Math.min(points.length - 1, Math.round(((x - m.l) / (w - m.l - m.r)) * (points.length - 1))));
      show(i, e);
    });
    overlay.addEventListener("pointerleave", () => { xh.setAttribute("visibility", "hidden"); hd.setAttribute("visibility", "hidden"); hideTip(); });
    overlay.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") show(Math.max(0, cur - 1), { target: overlay, type: "focus" });
      if (e.key === "ArrowRight") show(Math.min(points.length - 1, cur + 1), { target: overlay, type: "focus" });
    });
    overlay.addEventListener("focus", () => show(cur, { target: overlay, type: "focus" }));
    overlay.addEventListener("blur", hideTip);
    svg.append(overlay);
    return svg;
  }

  function table(cols, rows, opts = {}) {
    const t = el("table", { class: "data" });
    const tr = el("tr");
    for (const c of cols) tr.append(el("th", { class: c.num ? "num" : "", text: c.label }));
    t.append(el("thead", null, tr));
    const tb = el("tbody");
    for (const r of rows) {
      const row = el("tr", opts.onClick ? { class: "clickable", tabindex: "0" } : null);
      cols.forEach((c, i) => {
        const v = r[i];
        const td = el("td", { class: c.num ? "num" : "" });
        if (v instanceof Node) td.append(v); else td.textContent = v == null ? "" : String(v);
        row.append(td);
      });
      if (opts.onClick) { row.addEventListener("click", () => opts.onClick(r)); row.addEventListener("keydown", (e) => { if (e.key === "Enter") opts.onClick(r); }); }
      tb.append(row);
    }
    t.append(tb);
    return opts.scroll ? el("div", { class: "scroll" }, t) : t;
  }

  function card(title, span, body, tableView, note) {
    const head = el("div", { class: "card-head" }, el("h2", { text: title }));
    const c = el("section", { class: "card span-" + span }, head);
    if (note) c.append(el("p", { class: "sub", style: "margin:-6px 0 10px", text: note }));
    const holder = el("div"); holder.append(body); c.append(holder);
    if (tableView) {
      let showing = false;
      const b = el("button", { class: "linkbtn", type: "button", text: "Show table" });
      b.addEventListener("click", () => { showing = !showing; holder.replaceChildren(showing ? tableView() : body); b.textContent = showing ? "Show chart" : "Show table"; });
      head.append(b);
    }
    return c;
  }

  function tile(k, v, n) { return el("div", { class: "tile" }, el("div", { class: "k", text: k }), el("div", { class: "v", text: v }), n ? el("div", { class: "n", text: n }) : null); }
  function resCell(r) { return el("span", { class: "res", text: r }); }
  function link(url, text) { return url ? el("a", { href: url, target: "_blank", rel: "noopener", text }) : text; }

  // ---------- views ----------
  function render() {
    renderFilters(); writeHash(); hideTip();
    const main = $("main"); main.replaceChildren();
    const [lo, hi] = weekBounds();
    const rangeText = fmtWeek(S.meta.weeks[lo]) + " to " + fmtWeek(S.meta.weeks[hi]);
    if (S.faction) factionView(main, lo, hi, rangeText); else teamView(main, lo, hi, rangeText);
  }

  function teamView(main, lo, hi, rangeText) {
    const all = allStats(lo, hi);
    const tf = new Set(teamFactions());
    const members = S.roster.members;
    let teamRec = { W: 0, D: 0, L: 0, g: 0 };
    for (const m of members) { const pg = personGames(m, lo, hi); if (pg) { const r = record(pg); teamRec.W += r.W; teamRec.D += r.D; teamRec.L += r.L; teamRec.g += r.g; } }
    main.append(el("div", { class: "section-label", text: "Team overview · weeks " + rangeText }));
    main.append(el("div", { class: "tiles" },
      tile("People on the roster", String(members.length)),
      tile("Factions covered", String(tf.size), "of " + S.meta.factions.length + " in the data"),
      tile("Team record", teamRec.g ? `${teamRec.W}-${teamRec.D}-${teamRec.L}` : "–", teamRec.g ? "W-D-L in " + int(teamRec.g) + " games" : "Add BCP names in the roster"),
      tile("Team win rate", pct(rate(teamRec.g, teamRec.W, teamRec.D)), teamRec.g ? "draws count as half" : null),
    ));
    const grid = el("div", { class: "grid", style: "margin-top:16px" });
    const rows = [];
    for (const m of members) {
      const pg = personGames(m, lo, hi); const pr = pg ? record(pg) : null;
      const fl = (m.factions || []).length ? m.factions : [""];
      for (const f of fl) {
        const st = f && f in S.fIndex ? all.list[S.fIndex[f]] : null;
        rows.push([m.name, f || "Not assigned", st ? pct(st.rate) : "–", st ? int(st.g) : "–", st && st.rank ? st.rank + " / " + all.ranked : "–",
          pr && pr.g ? `${pr.W}-${pr.D}-${pr.L}` : "–", pr && pr.g ? pct(pr.rate) : "–", m.name, f]);
      }
    }
    const tcols = [{ label: "Person" }, { label: "Faction" }, { label: "Faction win rate", num: 1 }, { label: "Faction games", num: 1 }, { label: "Rank", num: 1 }, { label: "Own record", num: 1 }, { label: "Own win rate", num: 1 }];
    grid.append(card("Roster", 12, rows.length ? table(tcols, rows, { onClick: (r) => { S.person = r[7]; S.faction = r[8]; render(); } }) : el("p", { class: "empty", text: "No one on the roster yet. Use Edit roster to add people and assign factions." }), null, "Click a row to open that person's page."));
    const bars = all.list.filter((x) => x.g >= 50 && !GENERIC.has(x.name)).sort((a, b) => b.rate - a.rate)
      .map((x) => ({ label: x.name, value: x.rate, games: x.g, team: tf.has(x.name), extra: pct(x.share) + " of games", name: x.name }));
    grid.append(card("Faction win rates, all players", 12,
      divergingBars(bars, { label: "Win rate by faction", onClick: (r) => { S.person = ""; S.faction = r.name; render(); } }),
      () => table([{ label: "Faction" }, { label: "Win rate", num: 1 }, { label: "Games", num: 1 }, { label: "Share of games", num: 1 }], bars.map((b) => [b.label, pct(b.value), int(b.games), b.extra.split(" ")[0]]), { scroll: true }),
      "Factions your team plays are marked ●. Blue is above 50%, red below. Click a faction for detail."));
    main.append(grid);
  }

  function factionView(main, lo, hi, rangeText) {
    const fi = S.fIndex[S.faction];
    const all = allStats(lo, hi);
    const st = all.list[fi];
    const m = member(S.person);
    main.append(el("div", { class: "section-label", text: (m ? m.name + " · " : "") + S.faction + " · weeks " + rangeText }));
    const tiles = el("div", { class: "tiles" },
      tile("Faction win rate", pct(st.rate), `${int(st.w)}-${int(st.d)}-${int(st.l)} W-D-L`),
      tile("Games played", int(st.g), pct(st.share) + " of all games"),
      tile("Win rate rank", st.rank ? st.rank + " of " + all.ranked : "–", "factions with 50+ games"),
      tile("Event wins", int(st.eventWins), int(st.entries) + " entries"),
    );
    main.append(tiles);

    if (m) {
      const pg = personGames(m, lo, hi);
      if (pg && pg.length) {
        const r = record(pg);
        main.append(el("div", { class: "section-label", text: m.name + "'s own results" }));
        main.append(el("div", { class: "tiles" },
          tile("Record", `${r.W}-${r.D}-${r.L}`, "W-D-L"),
          tile("Win rate", pct(r.rate), "vs. faction " + pct(st.rate)),
          tile("Games", int(r.g)),
          tile("Events", int(r.events)),
        ));
      } else if (!m.bcp_name) {
        main.append(el("p", { class: "sub", style: "margin-top:10px", text: "Add " + m.name + "'s BCP name in the roster to show their own games." }));
      }
    }

    const grid = el("div", { class: "grid", style: "margin-top:16px" });
    const byWeek = new Map(S.fw[fi].map((r) => [r[0], r]));
    const pts = [];
    for (let i = lo; i <= hi; i++) { const r = byWeek.get(i); const g = r ? r[2] : 0; pts.push({ week: S.meta.weeks[i], games: g, value: g >= MIN_WEEK_GAMES ? rate(g, r[3], r[4]) : null }); }
    grid.append(card("Win rate by week", 7, trendLine(pts, S.faction + " win rate by week"),
      () => table([{ label: "Week of" }, { label: "Win rate", num: 1 }, { label: "Games", num: 1 }], pts.slice().reverse().map((p) => [p.week, p.value == null ? "–" : pct(p.value), int(p.games)]), { scroll: true }),
      "Dashed line is 50%. Weeks with fewer than " + MIN_WEEK_GAMES + " games are left out."));

    const agg = new Map();
    for (const r of S.mu[fi]) if (r[0] >= lo && r[0] <= hi) { const a = agg.get(r[2]) || [0, 0, 0]; a[0] += r[3]; a[1] += r[4]; a[2] += r[5]; agg.set(r[2], a); }
    const mrows = [...agg.entries()].filter(([o, a]) => a[0] >= MIN_MATCHUP_GAMES && o !== fi && !GENERIC.has(S.meta.factions[o]))
      .map(([o, a]) => ({ label: S.meta.factions[o], value: rate(a[0], a[1], a[2]), games: a[0], extra: `${a[1]}-${a[2]}-${a[0] - a[1] - a[2]} W-D-L` }))
      .sort((a, b) => b.value - a.value);
    const best = mrows.slice(0, 3).map((r) => r.label).join(", ");
    const worst = mrows.slice(-3).reverse().map((r) => r.label).join(", ");
    grid.append(el("section", { class: "card span-5" }, el("h2", { text: "Quick read" }),
      el("p", { text: `${S.faction} won ${pct(st.rate)} of ${int(st.g)} games in this period, ranked ${st.rank || "–"} of ${all.ranked} factions.` }),
      mrows.length ? el("p", { text: "Best matchups: " + best + "." }) : null,
      mrows.length ? el("p", { text: "Hardest matchups: " + worst + "." }) : null,
      el("p", { class: "sub", text: "Matchups need at least " + MIN_MATCHUP_GAMES + " games to be listed." })));

    grid.append(card("Matchups: " + S.faction + " vs. each faction", 12,
      mrows.length ? divergingBars(mrows, { label: S.faction + " win rate by opponent" }) : el("p", { class: "empty", text: "Not enough games in this period." }),
      () => table([{ label: "Opponent" }, { label: "Win rate", num: 1 }, { label: "Games", num: 1 }, { label: "W-D-L", num: 1 }], mrows.map((r) => [r.label, pct(r.value), int(r.games), r.extra.split(" ")[0]]), { scroll: true }),
      "Bar length is the win rate's distance from 50%. The number after it is games played."));

    if (m) {
      const pg = personGames(m, lo, hi);
      if (pg && pg.length) {
        grid.append(card(m.name + "'s games", 12, table(
          [{ label: "Date" }, { label: "Event" }, { label: "Round", num: 1 }, { label: "Faction" }, { label: "Opponent" }, { label: "Opponent faction" }, { label: "Result" }, { label: "Score", num: 1 }],
          pg.map((r) => [r[0], r[1], r[2], r[4], r[5], r[6], resCell(r[7] || "–"), (r[8] === "" ? "–" : r[8]) + " – " + (r[9] === "" ? "–" : r[9])]), { scroll: true })));
      }
    }

    const a = S.meta.weeks[lo];
    const top = S.meta.top_finishes.filter((r) => r[5] === fi && weekOf(r[0]) >= a).slice(0, 40);
    grid.append(card("Recent top 4 finishes (events with 32+ players)", 12,
      top.length ? table([{ label: "Date" }, { label: "Event" }, { label: "Players", num: 1 }, { label: "Placing", num: 1 }, { label: "Player" }],
        top.map((r) => [r[0], link(r[6], r[1]), r[2], r[3], r[4]]), { scroll: true }) : el("p", { class: "empty", text: "No top 4 finishes in this period." })));
    main.append(grid);
  }

  // ---------- roster editor ----------
  function rosterRow(m) {
    const tr = el("tr");
    const name = el("input", { type: "text", value: m.name || "", "aria-label": "Name" });
    const bcp = el("input", { type: "text", value: m.bcp_name || "", "aria-label": "BCP name" });
    const fs = el("div", { class: "checks", role: "group", "aria-label": "Factions" });
    const order = [...(m.factions || []).filter((f) => f in S.fIndex), ...S.meta.factions.filter((f) => !(m.factions || []).includes(f))];
    for (const f of order) { if (GENERIC.has(f)) continue; const cb = el("input", { type: "checkbox", value: f }); if ((m.factions || []).includes(f)) cb.checked = true; fs.append(el("label", null, cb, document.createTextNode(" " + f))); }
    const rm = el("button", { type: "button", class: "btn", text: "Remove" });
    rm.addEventListener("click", () => tr.remove());
    tr.append(el("td", null, name), el("td", null, bcp), el("td", null, fs), el("td", null, rm));
    tr._get = () => ({ name: name.value.trim(), bcp_name: bcp.value.trim(), factions: [...fs.querySelectorAll("input:checked")].map((o) => o.value) });
    return tr;
  }
  function openRoster() {
    $("r-team").value = S.roster.team_name || "";
    const body = $("r-body"); body.replaceChildren();
    for (const m of S.roster.members) body.append(rosterRow(m));
    $("roster").showModal();
  }
  function readRoster() {
    return { team_name: $("r-team").value.trim() || "My 40k Team", members: [...$("r-body").children].map((tr) => tr._get()).filter((m) => m.name) };
  }

  function wire() {
    $("f-person").addEventListener("change", (e) => { S.person = e.target.value; S.faction = ""; render(); });
    $("f-faction").addEventListener("change", (e) => { S.faction = e.target.value; render(); });
    $("f-range").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { S.range = b.dataset.range; render(); } });
    $("open-roster").addEventListener("click", openRoster);
    $("r-add").addEventListener("click", () => $("r-body").append(rosterRow({ name: "", bcp_name: "", factions: [] })));
    $("r-save").addEventListener("click", () => { S.roster = readRoster(); localStorage.setItem(ROSTER_KEY, JSON.stringify(S.roster)); render(); });
    $("r-reset").addEventListener("click", () => { localStorage.removeItem(ROSTER_KEY); S.roster = structuredClone(S.fileRoster); $("roster").close(); render(); });
    $("r-download").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(readRoster(), null, 2) + "\n"], { type: "application/json" });
      const a = el("a", { href: URL.createObjectURL(blob), download: "team.json" }); document.body.append(a); a.click(); a.remove();
    });
    window.addEventListener("hashchange", () => { readHash(); render(); });
  }

  load().then(() => {
    $("source-line").textContent = S.meta.source;
    $("built").textContent = "Data built " + S.meta.built + ".";
    wire(); render();
  }).catch((err) => {
    $("source-line").textContent = "Could not load the data files. If you opened index.html straight from your computer, serve the folder instead (see README).";
    console.error(err);
  });
})();
