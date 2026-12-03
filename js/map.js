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
const slider = document.getElementById("slider");
const playBtn = document.getElementById("play");
const eraLabel = document.getElementById("era");
const eventTitle = document.getElementById("event-title");
const eventText = document.getElementById("event-text");
const eventStories = document.getElementById("event-stories");
const eventMoves = document.getElementById("event-moves");

let places = [];
let events = [];
let currentIndex = 0; // current slider position
let currentStates = {}; // place name -> { state, note }
let markers = [];
let arrowLayer = L.layerGroup().addTo(map);
let moveLayer = L.layerGroup().addTo(map);
let championStories = {}; // champion name -> [{ title, url }]
let selectedName = null;

function toLatLng(x, y) {
  // Leaflet uses [y, x]. Flip y so 0 is the top of the image.
  return [MAP_HEIGHT - y, x];
}

// Riot uses a curly apostrophe in some names. Compare with a plain one.
function norm(name) {
  return name.replace(/[\u2018\u2019]/g, "'");
}

// Champions of a place who took part in the current event.
// An event's "champions" is a list of names, or "*" for everyone.
function visibleChampions(place) {
  const taking = events[currentIndex].champions;
  if (taking === "*") return place.champions;
  const names = new Set(taking.map(norm));
  return place.champions.filter((c) => names.has(norm(c)));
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
    tag.className = "tag";
    tag.textContent = c;
    tag.title = "Show this champion's short stories";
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
  const q = search.value.toLowerCase();
  markers = [];
  places.forEach((place) => {
    const here = visibleChampions(place);
    // A place not founded yet still shows if one of its champions is in this event.
    const status =
      currentStates[place.name] ||
      (here.length ? { state: "normal", note: "Not founded yet, but its champions are here." } : null);
    if (!status) return;
    const match =
      place.name.toLowerCase().includes(q) ||
      here.some((c) => c.toLowerCase().includes(q));
    if (!match) return;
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
  if (!moves.length) return;
  const label = document.createElement("strong");
  label.textContent = "Champions on the move:";
  eventMoves.append(label);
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

// Apply every event from the start up to the slider position.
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
  drawArrows(event);
  drawMoves(event);
  drawMarkers();

  if (event.focus) {
    map.panTo(toLatLng(event.focus[0], event.focus[1]));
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
  if (Number(slider.value) >= events.length - 1) {
    slider.value = 0;
    showEvent(0);
  }
  playBtn.textContent = "Pause";
  timer = setInterval(() => {
    const next = Number(slider.value) + 1;
    if (next >= events.length) {
      stopPlaying();
      return;
    }
    slider.value = next;
    showEvent(next);
  }, 3500);
});
slider.addEventListener("input", () => {
  stopPlaying();
  showEvent(Number(slider.value));
});
search.addEventListener("input", drawMarkers);

Promise.all([
  fetch("data/places.json").then((res) => res.json()),
  fetch("data/events.json").then((res) => res.json()),
  fetch("data/champion_stories.json").then((res) => res.json()),
])
  .then(([placeData, eventData, storyData]) => {
    places = placeData;
    events = eventData;
    championStories = storyData;
    // Places with "spots" jump to a random spot on every page load.
    places.forEach((p) => {
      if (p.spots) {
        const [x, y] = p.spots[Math.floor(Math.random() * p.spots.length)];
        p.x = x;
        p.y = y;
      }
    });
    slider.max = events.length - 1;
    slider.value = events.length - 1; // start on "today"
    showEvent(events.length - 1);
  })
  .catch(() => {
    info.textContent = "Could not load data. Run a local server (see README).";
  });
