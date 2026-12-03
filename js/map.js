// Map image size in pixels. Change these if you swap in a different image.
const MAP_WIDTH = 1511;
const MAP_HEIGHT = 901;
const MAP_IMAGE = "images/runeterra.png";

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
let markers = [];

function showPlace(place) {
  info.innerHTML = "";
  const title = document.createElement("h2");
  title.textContent = place.name;
  const story = document.createElement("p");
  story.textContent = place.story;
  info.append(title, story);
  place.champions.forEach((c) => {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = c;
    info.append(tag);
  });
}

function drawMarkers(places) {
  markers.forEach((m) => m.remove());
  markers = places.map((place) => {
    // Leaflet uses [y, x]. Flip y so 0 is the top of the image.
    const marker = L.marker([MAP_HEIGHT - place.y, place.x]).addTo(map);
    marker.bindTooltip(place.name);
    marker.on("click", () => showPlace(place));
    return marker;
  });
}

fetch("data/places.json")
  .then((res) => res.json())
  .then((places) => {
    // Places with "spots" jump to a random spot on every page load.
    places.forEach((p) => {
      if (p.spots) {
        const [x, y] = p.spots[Math.floor(Math.random() * p.spots.length)];
        p.x = x;
        p.y = y;
      }
    });
    drawMarkers(places);
    search.addEventListener("input", () => {
      const q = search.value.toLowerCase();
      drawMarkers(
        places.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.champions.some((c) => c.toLowerCase().includes(q))
        )
      );
    });
  })
  .catch(() => {
    info.textContent = "Could not load data. Run a local server (see README).";
  });
