// A graph of champion relationships. Data: data/relationships.json
// (who Riot lists as related), plus data/champion_lore.json for the side panel.

const REGION_COLORS = {
  Demacia: "#e8e1b0",
  Noxus: "#c0392b",
  Freljord: "#7fd1f0",
  Piltover: "#d4a017",
  Zaun: "#8bd33f",
  Ionia: "#f78fb3",
  Shurima: "#e08e45",
  Bilgewater: "#1fa3a3",
  "Shadow Isles": "#2f9e8f",
  Targon: "#9b7bff",
  Ixtal: "#2e8b57",
  "Bandle City": "#b8e986",
  "The Void (Icathia)": "#8e44ad",
  Wanderers: "#aaaaaa",
};

const svg = d3.select("#rel-svg");
const infoPanel = document.getElementById("rel-info");
const searchBox = document.getElementById("rel-search");
const legend = document.getElementById("rel-legend");

let nodes = [];
let links = [];
let lore = {};
let neighbors = {}; // id -> Set of ids
let hiddenRegions = new Set();
let selectedId = null;
let nodeSel, linkSel, hitSel, simulation, zoomLayer;

function norm(name) {
  return name.replace(/[\u2018\u2019]/g, "'");
}

function buildLegend() {
  const regions = [...new Set(nodes.map((n) => n.region))];
  regions.forEach((r) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "region-chip";
    chip.title = "Show or hide " + r;
    chip.innerHTML = '<i style="background:' + (REGION_COLORS[r] || "#888") + '"></i>';
    chip.append(r);
    chip.addEventListener("click", () => {
      if (hiddenRegions.has(r)) hiddenRegions.delete(r);
      else hiddenRegions.add(r);
      chip.classList.toggle("off", hiddenRegions.has(r));
      applyVisibility();
    });
    legend.append(chip);
  });
}

function isVisible(n) {
  return !hiddenRegions.has(n.region);
}

function applyVisibility() {
  nodeSel.style("display", (d) => (isVisible(d) ? null : "none"));
  const showLinkLine = (l) => (isVisible(l.source) && isVisible(l.target) ? null : "none");
  linkSel.style("display", showLinkLine);
  hitSel.style("display", showLinkLine);
  highlight();
}

// Dim everything except the selected champion and the champions linked to them.
function highlight() {
  const sel = selectedId;
  const near = sel ? neighbors[sel] : null;
  nodeSel
    .classed("selected", (d) => d.id === sel)
    .classed("dim", (d) => sel && d.id !== sel && !near.has(d.id))
    .classed("show-label", (d) => !sel || d.id === sel || near.has(d.id) ? !!sel : false);
  linkSel
    .classed("hot", (l) => sel && (l.source.id === sel || l.target.id === sel))
    .classed("dim", (l) => sel && l.source.id !== sel && l.target.id !== sel);
}

function select(id) {
  selectedId = id;
  highlight();
  renderInfo(id);
}

function renderInfo(id) {
  infoPanel.innerHTML = "";
  if (!id) {
    infoPanel.innerHTML = "<h2>Pick a champion</h2><p>Click a circle to see who they are linked to.</p>";
    return;
  }
  const node = nodes.find((n) => n.id === id);
  const h = document.createElement("h2");
  h.textContent = id;
  infoPanel.append(h);

  const l = lore[id];
  const sub = document.createElement("p");
  sub.className = "era-note";
  const dot = '<span class="dot" style="background:' + (REGION_COLORS[node.region] || "#888") + '"></span>';
  sub.innerHTML = dot;
  sub.append((l ? l.title + " - " : "") + node.region);
  infoPanel.append(sub);

  if (l && l.quote) {
    const q = document.createElement("blockquote");
    q.textContent = "\u201C" + l.quote + "\u201D";
    infoPanel.append(q);
  }
  if (l) {
    const p = document.createElement("p");
    p.textContent = l.short;
    infoPanel.append(p);
    const a = document.createElement("a");
    a.href = l.url;
    a.textContent = "Read the full biography";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    infoPanel.append(a);
  }

  const ids = [...neighbors[id]].sort();
  const head = document.createElement("h3");
  head.textContent = ids.length ? "Linked to " + ids.length + " champions" : "No links listed";
  infoPanel.append(head);
  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = "Click \u201CWhy?\u201D to see why two champions are linked. You can also click a line.";
  infoPanel.append(hint);
  const box = document.createElement("div");
  box.className = "neighbors";
  ids.forEach((n) => {
    const row = document.createElement("div");
    row.className = "neighbor-row";
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tag";
    b.textContent = n;
    b.addEventListener("click", () => {
      select(n);
      focusOn(n);
    });
    const why = document.createElement("button");
    why.type = "button";
    why.className = "why";
    why.textContent = "Why?";
    const reason = document.createElement("div");
    reason.className = "reason";
    reason.hidden = true;
    why.addEventListener("click", () => {
      if (reason.hidden && !reason.childElementCount) {
        reason.append(reasonList(linkBetween(id, n)));
      }
      reason.hidden = !reason.hidden;
    });
    const lk = linkBetween(id, n);
    if (lk && lk.relation && lk.relation.type) {
      const kind = document.createElement("span");
      kind.className = "rel-type";
      kind.textContent = lk.relation.type;
      row.append(b, kind, why, reason);
    } else {
      row.append(b, why, reason);
    }
    box.append(row);
  });
  infoPanel.append(box);
}

function linkBetween(a, b) {
  return links.find(
    (l) => (l.source.id === a && l.target.id === b) || (l.source.id === b && l.target.id === a)
  );
}

// The reasons behind one link, built from the data we have:
// shared short stories, shared timeline events, and a shared home region.
function reasonList(l) {
  const ul = document.createElement("ul");
  const add = (html) => {
    const li = document.createElement("li");
    li.innerHTML = html;
    ul.append(li);
  };
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  // The kind of relationship and a short explanation, from The Rune's page of
  // relationships (which summarises Riot's biographies), when it has one.
  if (l.relation && l.relation.type) {
    const text = l.relation.text ? " " + esc(l.relation.text) : "";
    add(
      "<strong>" + esc(l.relation.type) + ".</strong>" + text +
        ' <span class="src">(<a href="' + l.relation.url + '" target="_blank" rel="noopener noreferrer">The Rune</a>, from Riot biographies)</span>'
    );
  }
  // A sentence from Riot's lore that names the other champion, when we found one.
  if (l.lore && l.lore.text) {
    const src = l.lore.url
      ? '<a href="' + l.lore.url + '" target="_blank" rel="noopener noreferrer">' + esc(l.lore.title) + "</a>"
      : esc(l.lore.title);
    add("From the lore (" + src + "): <em>\u201C" + esc(l.lore.text) + "\u201D</em>");
  }
  add("Riot's Universe site lists them as related champions.");
  (l.stories || []).forEach((s) =>
    add('Both appear in the short story <a href="' + s.url + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + "</a>.")
  );
  (l.events || []).forEach((e) => add("Both took part in the event <em>" + esc(e.title) + "</em> (" + esc(e.label) + ")."));
  if (l.sameRegion) add("Both are from " + esc(l.sameRegion) + ".");
  if (!(l.stories || []).length && !(l.events || []).length && !(l.lore && l.lore.text)) {
    add("I found no shared short story or event for them, so the exact reason is not in my data.");
  }
  return ul;
}

// Clicking a line shows why its two champions are linked.
function showLink(l) {
  selectedId = null;
  const a = l.source.id;
  const b = l.target.id;
  nodeSel
    .classed("selected", false)
    .classed("dim", (d) => d.id !== a && d.id !== b)
    .classed("show-label", (d) => d.id === a || d.id === b);
  linkSel.classed("hot", (x) => x === l).classed("dim", (x) => x !== l);
  infoPanel.innerHTML = "";
  const h = document.createElement("h2");
  h.textContent = a + " and " + b;
  infoPanel.append(h);
  const sub = document.createElement("h3");
  sub.textContent = "Why are they linked?";
  infoPanel.append(sub);
  infoPanel.append(reasonList(l));
  const row = document.createElement("div");
  row.className = "neighbors";
  [a, b].forEach((n) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tag";
    btn.textContent = "Open " + n;
    btn.addEventListener("click", () => {
      select(n);
      focusOn(n);
    });
    row.append(btn);
  });
  infoPanel.append(row);
}

// Move the view so one champion is in the middle.
function focusOn(id) {
  const n = nodes.find((x) => x.id === id);
  if (!n || n.x == null) return;
  const el = document.getElementById("rel-svg");
  const w = el.clientWidth;
  const h = el.clientHeight;
  const k = 1.6;
  svg
    .transition()
    .duration(600)
    .call(zoomBehavior.transform, d3.zoomIdentity.translate(w / 2 - n.x * k, h / 2 - n.y * k).scale(k));
}

let zoomBehavior;

function draw() {
  const el = document.getElementById("rel-svg");
  const w = el.clientWidth;
  const h = el.clientHeight;

  zoomLayer = svg.append("g");
  zoomBehavior = d3
    .zoom()
    .scaleExtent([0.2, 6])
    .on("zoom", (ev) => zoomLayer.attr("transform", ev.transform));
  svg.call(zoomBehavior).on("dblclick.zoom", null);
  svg.on("click", (ev) => {
    if (ev.target === el) select(null);
  });

  linkSel = zoomLayer
    .append("g")
    .selectAll("line")
    .data(links)
    .join("line")
    .attr("class", "link");

  // Wider invisible lines, so a thin line is easy to click.
  hitSel = zoomLayer
    .append("g")
    .selectAll("line")
    .data(links)
    .join("line")
    .attr("class", "link-hit")
    .on("click", (ev, l) => {
      ev.stopPropagation();
      showLink(l);
    });
  hitSel.append("title").text((l) => l.source.id + " and " + l.target.id + ": click to see why");

  nodeSel = zoomLayer
    .append("g")
    .selectAll("g")
    .data(nodes)
    .join("g")
    .attr("class", "node")
    .on("click", (ev, d) => {
      ev.stopPropagation();
      select(d.id);
    })
    .call(
      d3
        .drag()
        .on("start", (ev, d) => {
          if (!ev.active) simulation.alphaTarget(0.3).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on("drag", (ev, d) => {
          d.fx = ev.x;
          d.fy = ev.y;
        })
        .on("end", (ev, d) => {
          if (!ev.active) simulation.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        })
    );

  // Each champion is their icon in a circle. The ring colour is their home region.
  const radius = (d) => 11 + Math.sqrt(neighbors[d.id].size) * 2;
  nodes.forEach((d, i) => (d.clipId = "clip-" + i));
  nodeSel
    .append("clipPath")
    .attr("id", (d) => d.clipId)
    .append("circle")
    .attr("r", radius);
  nodeSel
    .append("image")
    .attr("href", (d) => d.icon)
    .attr("x", (d) => -radius(d))
    .attr("y", (d) => -radius(d))
    .attr("width", (d) => radius(d) * 2)
    .attr("height", (d) => radius(d) * 2)
    .attr("clip-path", (d) => "url(#" + d.clipId + ")");
  nodeSel
    .append("circle")
    .attr("class", "ring")
    .attr("r", radius)
    .attr("fill", "none")
    .attr("stroke", (d) => REGION_COLORS[d.region] || "#888");
  nodeSel.append("title").text((d) => d.id + " (" + d.region + ")");
  nodeSel
    .append("text")
    .attr("dx", (d) => radius(d) + 3)
    .attr("dy", 3)
    .text((d) => d.id);

  simulation = d3
    .forceSimulation(nodes)
    .force("link", d3.forceLink(links).id((d) => d.id).distance(55).strength(0.5))
    .force("charge", d3.forceManyBody().strength(-140))
    .force("center", d3.forceCenter(w / 2, h / 2))
    .force("collide", d3.forceCollide((d) => radius(d) + 3))
    .on("tick", () => {
      [linkSel, hitSel].forEach((sel) =>
        sel
          .attr("x1", (l) => l.source.x)
          .attr("y1", (l) => l.source.y)
          .attr("x2", (l) => l.target.x)
          .attr("y2", (l) => l.target.y)
      );
      nodeSel.attr("transform", (d) => "translate(" + d.x + "," + d.y + ")");
    });
}

// Typing a name selects the first champion who matches.
searchBox.addEventListener("input", () => {
  const q = searchBox.value.trim().toLowerCase();
  if (!q) {
    select(null);
    return;
  }
  const hit =
    nodes.find((n) => n.id.toLowerCase() === q) ||
    nodes.find((n) => n.id.toLowerCase().startsWith(q)) ||
    nodes.find((n) => n.id.toLowerCase().includes(q));
  if (hit) {
    select(hit.id);
    focusOn(hit.id);
  }
});

Promise.all([
  fetch("data/relationships.json").then((r) => r.json()),
  fetch("data/champion_lore.json").then((r) => r.json()),
])
  .then(([graph, loreData]) => {
    nodes = graph.nodes.map((n) => ({ ...n }));
    links = graph.links.map((l) => ({ ...l }));
    lore = loreData;
    nodes.forEach((n) => (neighbors[n.id] = new Set()));
    links.forEach((l) => {
      neighbors[l.source].add(l.target);
      neighbors[l.target].add(l.source);
    });
    buildLegend();
    draw();
  })
  .catch((err) => {
    console.error(err);
    infoPanel.textContent = "Could not load data. Run a local server (see README).";
  });
