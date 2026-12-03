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

let places = [];
let events = [];
let eras = { default: 6, overrides: {} }; // from data/champion_eras.json
let placeFirst = {}; // place name -> first event index where it exists
let currentIndex = 0; // current slider position
let currentStates = {}; // place name -> { state, note }
let markers = [];
let arrowLayer = L.layerGroup().addTo(map);
let selectedName = null;

function toLatLng(x, y) {
  // Leaflet uses [y, x]. Flip y so 0 is the top of the image.
  return [MAP_HEIGHT - y, x];
}

// Riot uses a curly apostrophe in some names. Compare with a plain one.
function norm(name) {
  return name.replace(/[\u2018\u2019]/g, "'");
}

// Champions of a place who exist at the current slider position.
function visibleChampions(place) {
  const first = placeFirst[place.name] ?? 0;
  return place.champions.filter((c) => {
    const when = eras.overrides[norm(c)] ?? eras.default;
    return currentIndex >= Math.max(when, first);
  });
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
  count.textContent =
    here.length + " of " + place.champions.length + " champions are here at this time.";
  info.append(count);
  here.forEach((c) => {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = c;
    info.append(tag);
  });
}

function drawMarkers() {
  markers.forEach((m) => m.remove());
  const q = search.value.toLowerCase();
  markers = [];
  places.forEach((place) => {
    const status = currentStates[place.name];
    if (!status) return; // not on the map yet in this era
    const here = visibleChampions(place);
    const match =
      place.name.toLowerCase().includes(q) ||
      here.some((c) => c.toLowerCase().includes(q));
    if (!match) return;
    const color = STATE_COLORS[status.state] || STATE_COLORS.normal;
    const marker = L.circleMarker(toLatLng(place.x, place.y), {
      radius: 11,
      color: "#000",
      weight: 2,
      fillColor: color,
      fillOpacity: 0.9,
    }).addTo(map);
    marker.bindTooltip(
      place.name + " (" + here.length + " champions)" + (status.note ? ": " + status.note : "")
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
  drawArrows(event);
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
  fetch("data/champion_eras.json").then((res) => res.json()),
])
  .then(([placeData, eventData, eraData]) => {
    places = placeData;
    events = eventData;
    eras = eraData;
    // Find the first event where each place exists.
    events.forEach((ev, i) => {
      Object.keys(ev.changes || {}).forEach((name) => {
        if (!(name in placeFirst)) placeFirst[name] = i;
      });
    });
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
