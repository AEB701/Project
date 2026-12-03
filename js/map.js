// Map image size in pixels. Change these if you swap in a different image.
const MAP_WIDTH = 1511;
const MAP_HEIGHT = 901;
const MAP_IMAGE = "images/runeterra.png";

// Pin colour for each state a place can be in.
const STATE_COLORS = {
  normal: "#c8aa6e",
  thriving: "#4fc36b",
  new: "#4fb3ff",
  war: "#e0463c",
  ruined: "#8a8f99",
};

const bounds = [[0, 0], [MAP_HEIGHT, MAP_WIDTH]];

const map = L.map("map", {
  crs: L.CRS.Simple,
  minZoom: -1,
  maxZoom: 2,
  maxBounds: bounds,
});
L.imageOverlay(MAP_IMAGE, bounds).addTo(map);
map.fitBounds(bounds);

const info = document.getElementById("info");
const search = document.getElementById("search");
const prevBtn = document.getElementById("prev");
const nextBtn = document.getElementById("next");
const counter = document.getElementById("counter");
const eraBar = document.getElementById("era-bar");
const eventList = document.getElementById("event-list");
const eventPeople = document.getElementById("event-people");
const playBtn = document.getElementById("play");
const eraLabel = document.getElementById("era");
const eventTitle = document.getElementById("event-title");
const eventText = document.getElementById("event-text");
const eventStories = document.getElementById("event-stories");
const eventMoves = document.getElementById("event-moves");

let places = [];
let events = [];
let currentIndex = 0; // current event
let currentStates = {}; // place name -> { state, note }
let markers = [];
let arrowLayer = L.layerGroup().addTo(map);
let moveLayer = L.layerGroup().addTo(map);
let championStories = {}; // champion name -> [{ title, url }]
let championLore = {}; // champion name -> { title, quote, short, url }
let selectedName = null;

function toLatLng(x, y) {
  // Leaflet uses [y, x]. Flip y so 0 is the top of the image.
  return [MAP_HEIGHT - y, x];
}

// Riot uses a curly apostrophe in some names. Compare with a plain one.
function norm(name) {
  return name.replace(/[\u2018\u2019]/g, "'");
}

let championHome = {}; // champion name -> home place name
let currentLocs = { byPlace: {}, inferred: {} };

// Work out where each champion in an event is shown.
// - "champions" is a list of names, or "*" for everyone (shown at home).
// - A champion in a listed "moves" entry is shown at its destination.
// - Otherwise, if the event has a "where" place, champions are shown there
//   (so a Noxian who fights in Ionia is shown in Ionia).
// - Anyone shown away from home gets an "inferred" move line.
function locationsFor(event) {
  const byPlace = {};
  const inferred = {};
  const everyone = event.champions === "*";
  const taking = everyone ? null : new Set(event.champions.map(norm));
  const explicit = {};
  (event.moves || []).forEach((m) => {
    explicit[norm(m.champion)] = m.to;
  });
  places.forEach((p) => {
    p.champions.forEach((c) => {
      const n = norm(c);
      if (!everyone && !taking.has(n)) return;
      let loc = p.name;
      if (!everyone) {
        if (explicit[n]) loc = explicit[n];
        else if (event.where) loc = event.where;
      }
      (byPlace[loc] = byPlace[loc] || []).push(c);
      if (loc !== p.name && !explicit[n]) {
        const key = p.name + ">" + loc;
        (inferred[key] = inferred[key] || []).push(c);
      }
    });
  });
  return { byPlace, inferred };
}

// Champions shown at a place for the current event.
function visibleChampions(place) {
  return currentLocs.byPlace[place.name] || [];
}

function showPlace(place) {
  selectedName = place.name;
  info.innerHTML = "";
  const title = document.createElement("h2");
  title.textContent = place.name;
  info.append(title);

  const status = currentStates[place.name];
  if (status && status.note) {
    const note = document.createElement("p");
    note.className = "era-note";
    note.textContent = "At this time: " + status.note;
    info.append(note);
  }

  const story = document.createElement("p");
  story.textContent = place.story;
  info.append(story);

  const here = visibleChampions(place);
  const count = document.createElement("p");
  count.className = "era-note";
  count.textContent = here.length
    ? here.length + " champion(s) from here took part in this event:"
    : "No champion from here took part in this event.";
  info.append(count);
  const storyBox = document.createElement("div");
  storyBox.className = "champ-stories";
  here.forEach((c) => {
    const tag = document.createElement("button");
    tag.type = "button";
    const homeName = championHome[norm(c)];
    const visitor = homeName && homeName !== place.name && events[currentIndex].champions !== "*";
    tag.className = "tag" + (visitor ? " visitor" : "");
    tag.textContent = c;
    tag.title = visitor
      ? "From " + homeName + ". Click to show their lore and short stories"
      : "Show this champion's lore and short stories";
    tag.addEventListener("click", () => showChampionStories(c, storyBox));
    info.append(tag);
  });
  info.append(storyBox);
}

// List every short story we found for one champion.
function showChampionStories(name, box) {
  box.innerHTML = "";
  const head = document.createElement("h3");
  head.textContent = name;
  box.append(head);

  // The champion's lore: title, quote, a short biography and a link to the full one.
  const lore = championLore[norm(name)];
  if (lore) {
    const sub = document.createElement("p");
    sub.className = "era-note";
    sub.textContent = lore.title;
    box.append(sub);
    if (lore.quote) {
      const quote = document.createElement("blockquote");
      quote.textContent = "\u201C" + lore.quote + "\u201D";
      box.append(quote);
    }
    const bio = document.createElement("p");
    bio.textContent = lore.short;
    box.append(bio);
    const full = document.createElement("a");
    full.href = lore.url;
    full.textContent = "Read the full biography";
    full.target = "_blank";
    full.rel = "noopener noreferrer";
    box.append(full);
  }

  const list = championStories[norm(name)] || [];
  if (!list.length) {
    const none = document.createElement("p");
    none.textContent = "No short stories found for this champion.";
    box.append(none);
    return;
  }
  const ul = document.createElement("ul");
  list.forEach((s) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = s.url;
    a.textContent = s.title;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    li.append(a);
    ul.append(li);
  });
  box.append(ul);
}

function drawMarkers() {
  markers.forEach((m) => m.remove());
  const q = search.value.trim().toLowerCase();
  markers = [];
  // The one search box also finds events. Only filter the pins when the
  // text matches a place or a champion here, so an event search keeps every pin.
  const pinHit = (p) =>
    p.name.toLowerCase().includes(q) ||
    visibleChampions(p).some((c) => c.toLowerCase().includes(q));
  const filterPins = q !== "" && places.some(pinHit);
  places.forEach((place) => {
    const here = visibleChampions(place);
    // A place not founded yet still shows if one of its champions is in this event.
    const status =
      currentStates[place.name] ||
      (here.length ? { state: "normal", note: "Not founded yet, but its champions are here." } : null);
    if (!status) return;
    if (filterPins && !pinHit(place)) return;
    const color = STATE_COLORS[status.state] || STATE_COLORS.normal;
    // Each place shows its own symbol. The ring colour shows its state.
    // Places with nobody in this event are smaller and dimmed.
    const size = here.length ? 44 : 32;
    const icon = L.divIcon({
      className: "place-icon" + (here.length ? "" : " dim"),
      html:
        '<div class="ring" style="border-color:' + color + '">' +
        '<img src="' + (place.icon || "") + '" alt="' + place.name + '"></div>',
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
    const marker = L.marker(toLatLng(place.x, place.y), { icon }).addTo(map);
    marker.bindTooltip(
      place.name +
        " (" + here.length + " in this event)" +
        (status.note ? ": " + status.note : "")
    );
    marker.on("click", () => showPlace(place));
    markers.push(marker);
  });
}

function findPlace(name) {
  return places.find((p) => p.name === name);
}

function drawArrows(event) {
  arrowLayer.clearLayers();
  (event.arrows || []).forEach(([from, to]) => {
    const a = findPlace(from);
    const b = findPlace(to);
    if (!a || !b) return;
    L.polyline([toLatLng(a.x, a.y), toLatLng(b.x, b.y)], {
      color: "#e0463c",
      weight: 4,
      dashArray: "10 8",
    }).addTo(arrowLayer);
  });
}

// Show champions who travel in this event: a labelled blue line, plus a text list.
function drawMoves(event) {
  moveLayer.clearLayers();
  eventMoves.innerHTML = "";
  const moves = event.moves || [];
  const guesses = Object.entries(currentLocs.inferred);
  if (!moves.length && !guesses.length) return;
  const label = document.createElement("strong");
  label.textContent = "Champions on the move:";
  eventMoves.append(label);

  // Champions who probably travel to where the event happened (dashed line).
  guesses.forEach(([key, names]) => {
    const [from, to] = key.split(">");
    const a = findPlace(from);
    const b = findPlace(to);
    if (!a || !b) return;
    const line = L.polyline([toLatLng(a.x, a.y), toLatLng(b.x, b.y)], {
      color: "#38d6ff",
      weight: 2,
      opacity: 0.8,
      dashArray: "4 8",
    }).addTo(moveLayer);
    const text = names.length <= 3 ? names.join(", ") : names.length + " champions";
    line.bindTooltip(text, { permanent: true, direction: "center", className: "move-label guess" });
    const item = document.createElement("span");
    item.className = "move guess";
    item.textContent = names.join(", ") + ": " + from + " \u2192 " + to + " (likely)";
    eventMoves.append(item);
  });

  // Moves the lore states (solid line).
  moves.forEach((m) => {
    const a = findPlace(m.from);
    const b = findPlace(m.to);
    if (!a || !b) return;
    const line = L.polyline([toLatLng(a.x, a.y), toLatLng(b.x, b.y)], {
      color: "#38d6ff",
      weight: 4,
      opacity: 0.95,
    }).addTo(moveLayer);
    line.bindTooltip(m.champion, { permanent: true, direction: "center", className: "move-label" });
    L.circleMarker(toLatLng(b.x, b.y), {
      radius: 7,
      color: "#000",
      weight: 1,
      fillColor: "#38d6ff",
      fillOpacity: 1,
    }).addTo(moveLayer);
    const item = document.createElement("span");
    item.className = "move";
    item.textContent = m.champion + ": " + m.from + " \u2192 " + m.to;
    eventMoves.append(item);
  });
}

// Open a champion's lore and short stories in the side panel.
function openChampion(name) {
  info.innerHTML = "";
  selectedName = null;
  const box = document.createElement("div");
  box.className = "champ-stories";
  info.append(box);
  showChampionStories(name, box);
}

// The bottom summary: who took part in this event, grouped by where they are shown.
function renderPeople(event) {
  eventPeople.innerHTML = "";
  const label = document.createElement("strong");
  label.textContent = "Who took part:";
  eventPeople.append(label);

  if (event.champions === "*") {
    const all = document.createElement("span");
    all.textContent = " Everyone. This is the present day, so every champion is on the map.";
    eventPeople.append(all);
    return;
  }
  const groups = Object.entries(currentLocs.byPlace);
  if (!groups.length) {
    const none = document.createElement("span");
    none.textContent = " No champion is known to have taken part.";
    eventPeople.append(none);
    return;
  }
  groups.forEach(([placeName, names]) => {
    const row = document.createElement("div");
    row.className = "people-row";
    const where = document.createElement("span");
    where.className = "people-where";
    where.textContent = placeName + ":";
    row.append(where);
    names.forEach((n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tag";
      b.textContent = n;
      b.title = "Show lore and short stories";
      b.addEventListener("click", () => openChampion(n));
      row.append(b);
    });
    eventPeople.append(row);
  });
}

// Apply every event from the start up to this one.
function showEvent(index) {
  currentIndex = index;
  currentStates = {};
  for (let i = 0; i <= index; i++) {
    Object.entries(events[i].changes || {}).forEach(([name, change]) => {
      currentStates[name] = change;
    });
  }
  const event = events[index];
  eraLabel.textContent = event.label;
  eventTitle.textContent = event.title;
  eventText.textContent = event.text;

  // Links to the short stories for this event (they open on Riot's Universe site).
  eventStories.innerHTML = "";
  if (event.stories && event.stories.length) {
    const label = document.createElement("strong");
    label.textContent = "Short stories:";
    eventStories.append(label);
    event.stories.forEach((s) => {
      const a = document.createElement("a");
      a.href = s.url;
      a.textContent = s.title;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      eventStories.append(a);
    });
  }
  currentLocs = locationsFor(event);
  renderPeople(event);
  drawArrows(event);
  drawMoves(event);
  drawMarkers();

  // Centre on the event's own focus, else on the place where it happened.
  const wherePlace = event.where && findPlace(event.where);
  if (event.focus) {
    map.panTo(toLatLng(event.focus[0], event.focus[1]));
  } else if (wherePlace) {
    map.panTo(toLatLng(wherePlace.x, wherePlace.y));
  } else {
    map.fitBounds(bounds);
  }

  const selected = selectedName && findPlace(selectedName);
  if (selected && currentStates[selectedName]) {
    showPlace(selected);
  } else {
    selectedName = null;
    info.innerHTML = "<h2>Pick a place</h2><p>Click a pin to read its story.</p>";
  }
}

// ---------------------------------------------------------------
// Navigation: previous/next, era buttons, a searchable event list,
// keyboard arrows and play. (This replaces the old slider.)
// ---------------------------------------------------------------

// The era name is the part of the label before " . " or " - ".
function eraOf(event) {
  return event.label.split(/\s+[^\w\s]\s+/)[0].trim();
}

// Groups of eras used for the big buttons and the list sections.
const AGES = [
  {
    name: "Ancient",
    keys: ["Primordial Age", "Titan War", "War of the Three Sisters", "Westward Migration",
      "Golden Age of Shurima", "Rebellion of Icathia", "Fall of Shurima"],
  },
  { name: "Darkin and Revenant", keys: ["Great Darkin War", "Reign of the Iron Revenant"] },
  { name: "Ruination and Rune Wars", keys: ["Ruination of Helia", "Rune Wars"] },
  { name: "Rise of nations", keys: ["Resurgence of Civilizations", "First Demacian-Noxian War"] },
  {
    name: "Recent history",
    keys: ["Recent History", "Era of Hextech", "Noxian Invasion of Ionia", "Return of the Ruined King",
      "Great Mage Rebellion", "Fall of the Reaver King", "Rescue of the Demacian Prince"],
  },
  { name: "Short stories", keys: ["Short story"] },
  { name: "Champion lore", keys: ["Champion lore"] },
  { name: "Today", keys: ["Now"] },
];

let eventAge = []; // event index -> index in AGES
let itemButtons = []; // event index -> list button
let ageButtons = []; // age index -> era button
let ageSections = []; // age index -> <details>

function buildNav() {
  let last = 0;
  eventAge = events.map((e) => {
    const key = eraOf(e);
    const a = AGES.findIndex((age) => age.keys.includes(key));
    if (a >= 0) last = a;
    return last;
  });

  eraBar.innerHTML = "";
  eventList.innerHTML = "";
  itemButtons = [];
  ageButtons = [];
  ageSections = [];

  AGES.forEach((age, a) => {
    const first = eventAge.indexOf(a);
    if (first < 0) return;

    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "era-chip";
    chip.textContent = age.name;
    chip.addEventListener("click", () => goTo(first, true));
    eraBar.append(chip);
    ageButtons[a] = chip;

    const section = document.createElement("details");
    section.className = "age";
    const summary = document.createElement("summary");
    const count = eventAge.filter((x) => x === a).length;
    summary.textContent = age.name + " (" + count + ")";
    section.append(summary);
    ageSections[a] = section;
    eventList.append(section);
  });

  events.forEach((e, i) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "event-item";
    const title = document.createElement("span");
    title.className = "event-item-title";
    title.textContent = e.title;
    const era = document.createElement("span");
    era.className = "event-item-era";
    era.textContent = e.label;
    item.append(title, era);
    item.addEventListener("click", () => goTo(i, true));
    ageSections[eventAge[i]].append(item);
    itemButtons[i] = item;
  });
}

// Show an event and update every navigation control.
function goTo(index, stop) {
  if (stop) stopPlaying();
  index = Math.max(0, Math.min(events.length - 1, index));
  showEvent(index);

  counter.textContent = "Event " + (index + 1) + " of " + events.length;
  prevBtn.disabled = index === 0;
  nextBtn.disabled = index === events.length - 1;

  itemButtons.forEach((b, i) => b.classList.toggle("active", i === index));
  ageButtons.forEach((b, a) => b && b.classList.toggle("active", a === eventAge[index]));
  const section = ageSections[eventAge[index]];
  if (section && !search.value) section.open = true;
  itemButtons[index].scrollIntoView({ block: "nearest" });
}

// Filter the list by event title, era or champion name.
function filterList() {
  const q = search.value.trim().toLowerCase();
  events.forEach((e, i) => {
    const names = e.champions === "*" ? "" : e.champions.join(" ");
    const hay = (e.title + " " + e.label + " " + names).toLowerCase();
    itemButtons[i].hidden = q !== "" && !hay.includes(q);
  });
  ageSections.forEach((section, a) => {
    if (!section) return;
    const anyShown = itemButtons.some((b, i) => eventAge[i] === a && !b.hidden);
    section.hidden = !anyShown;
    if (q) section.open = anyShown;
  });
  if (!q) {
    ageSections.forEach((s, a) => s && (s.open = a === eventAge[currentIndex]));
  }
}

let timer = null;
function stopPlaying() {
  clearInterval(timer);
  timer = null;
  playBtn.textContent = "Play";
}
playBtn.addEventListener("click", () => {
  if (timer) {
    stopPlaying();
    return;
  }
  if (currentIndex >= events.length - 1) goTo(0, true);
  playBtn.textContent = "Pause";
  timer = setInterval(() => {
    if (currentIndex >= events.length - 1) {
      stopPlaying();
      return;
    }
    goTo(currentIndex + 1, false);
  }, 3500);
});
prevBtn.addEventListener("click", () => goTo(currentIndex - 1, true));
nextBtn.addEventListener("click", () => goTo(currentIndex + 1, true));
// One search box: it filters the event list and the pins on the map.
search.addEventListener("input", () => {
  filterList();
  drawMarkers();
});

// Keyboard: left/right = previous/next, page up/down = 10 events, home/end = first/last.
document.addEventListener("keydown", (ev) => {
  const tag = ev.target && ev.target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  const keys = {
    ArrowLeft: -1,
    ArrowRight: 1,
    PageUp: -10,
    PageDown: 10,
  };
  if (ev.key in keys) {
    ev.preventDefault();
    goTo(currentIndex + keys[ev.key], true);
  } else if (ev.key === "Home") {
    ev.preventDefault();
    goTo(0, true);
  } else if (ev.key === "End") {
    ev.preventDefault();
    goTo(events.length - 1, true);
  }
});

Promise.all([
  fetch("data/places.json").then((res) => res.json()),
  fetch("data/events.json").then((res) => res.json()),
  fetch("data/champion_stories.json").then((res) => res.json()),
  fetch("data/champion_lore.json").then((res) => res.json()),
])
  .then(([placeData, eventData, storyData, loreData]) => {
    places = placeData;
    events = eventData;
    championStories = storyData;
    championLore = loreData;
    // Places with "spots" jump to a random spot on every page load.
    places.forEach((p) => {
      if (p.spots) {
        const [x, y] = p.spots[Math.floor(Math.random() * p.spots.length)];
        p.x = x;
        p.y = y;
      }
    });
    places.forEach((p) => p.champions.forEach((c) => (championHome[norm(c)] = p.name)));
    buildNav();
    goTo(events.length - 1, true); // start on "today"
  })
  .catch((err) => {
    console.error(err);
    info.textContent = "Could not load data. Run a local server (see README).";
  });
