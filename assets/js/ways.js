let waysRouteLayers, waysLocationLayers;
let waysRoutes = [];
let waysSegments = [];
let waysSelectedRouteIndex = -1;
let waysPickMode = null;
let waysRequestSequence = 0;

function initWaysMap() {
    waysMap = L.map('ways-map', { zoomControl: false }).setView([12.5657, 104.9910], 8);
    waysTileLayer = createMapTileLayer(waysMap);
    L.control.zoom({ position: 'topright' }).addTo(waysMap);
    waysRouteLayers = L.layerGroup().addTo(waysMap);
    waysLocationLayers = L.layerGroup().addTo(waysMap);
    waysMap.on('click', event => {
        if (!waysPickMode) return;
        const role = waysPickMode;
        const prefix = role === 'pickup' ? 'pickup' : 'dropoff';
        document.getElementById(`ways-${prefix}-lat`).value = event.latlng.lat.toFixed(6);
        document.getElementById(`ways-${prefix}-lng`).value = event.latlng.lng.toFixed(6);
        selectWaysPickMode(null);
        clearWaysResults();
        renderWaysLocations();
        document.getElementById('ways-status').textContent =
            `${role === 'pickup' ? 'Pickup' : 'Drop-off'} set to ${event.latlng.lat.toFixed(6)}, ${event.latlng.lng.toFixed(6)}.`;
    });

    ['pickup', 'dropoff'].forEach(role => {
        ['lat', 'lng'].forEach(axis => {
            document.getElementById(`ways-${role}-${axis}`).addEventListener('input', () => {
                clearWaysResults();
                renderWaysLocations();
                document.getElementById('ways-status').textContent = '';
            });
        });
    });
}

function selectWaysPickMode(mode) {
    waysPickMode = mode;
    ['pickup', 'dropoff'].forEach(role => {
        const button = document.getElementById(`ways-${role}-map-btn`);
        const active = mode === role;
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('border-cyan-400', active);
        button.classList.toggle('bg-cyan-700', active);
    });
    waysMap.getContainer().style.cursor = mode ? 'crosshair' : '';
    if (mode) {
        document.getElementById('ways-status').textContent =
            `Click the map to set the ${mode} location.`;
    }
}

function readWaysLocation(role) {
    const latitudeText = document.getElementById(`ways-${role}-lat`).value.trim();
    const longitudeText = document.getElementById(`ways-${role}-lng`).value.trim();
    const latitude = Number(latitudeText);
    const longitude = Number(longitudeText);
    if (!latitudeText || !longitudeText || !isValidCoordinate([longitude, latitude])) {
        throw new Error(`Enter valid ${role} latitude and longitude coordinates.`);
    }
    return { latitude, longitude };
}

function clearWaysResults() {
    waysRequestSequence++;
    waysRoutes = [];
    waysSegments = [];
    waysSelectedRouteIndex = -1;
    if (waysRouteLayers) waysRouteLayers.clearLayers();
    const routeCard = document.getElementById('ways-routes-card');
    if (routeCard) routeCard.classList.add('hidden');
    const routeOptions = document.getElementById('ways-route-options');
    if (routeOptions) routeOptions.replaceChildren();
    const results = document.getElementById('ways-results');
    if (results) results.innerHTML = '<p class="text-[10px] text-slate-500">Choose pickup and drop-off locations to generate route segments.</p>';
    const count = document.getElementById('ways-count');
    if (count) count.textContent = '0';
}

function renderWaysLocations() {
    if (!waysLocationLayers) return;
    waysLocationLayers.clearLayers();
    const bounds = [];
    [
        ['pickup', '#22c55e', 'Pickup'],
        ['dropoff', '#f43f5e', 'Drop-off']
    ].forEach(([role, color, label]) => {
        const latitude = Number(document.getElementById(`ways-${role}-lat`).value);
        const longitude = Number(document.getElementById(`ways-${role}-lng`).value);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
            !isValidCoordinate([longitude, latitude])) return;
        const marker = L.circleMarker([latitude, longitude], {
            radius: 8, color, weight: 3, fillColor: color, fillOpacity: 0.9
        }).bindPopup(`${label}<br>${latitude.toFixed(6)}, ${longitude.toFixed(6)}`);
        waysLocationLayers.addLayer(marker);
        bounds.push([latitude, longitude]);
    });
    if (bounds.length) waysMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
}

async function findWaysRoutes() {
    let pickup, dropoff;
    try {
        pickup = readWaysLocation('pickup');
        dropoff = readWaysLocation('dropoff');
    } catch (error) {
        document.getElementById('ways-status').textContent = error.message;
        return;
    }
    if (pickup.latitude === dropoff.latitude && pickup.longitude === dropoff.longitude) {
        document.getElementById('ways-status').textContent = 'Pickup and drop-off must be different locations.';
        return;
    }

    const requestId = ++waysRequestSequence;
    waysRoutes = [];
    waysSegments = [];
    waysSelectedRouteIndex = -1;
    waysRouteLayers.clearLayers();
    renderWaysLocations();
    document.getElementById('ways-results').innerHTML = '<p class="text-[10px] text-slate-500">Waiting for route results…</p>';
    document.getElementById('ways-count').textContent = '0';
    document.getElementById('ways-routes-card').classList.add('hidden');
    document.getElementById('ways-status').textContent = 'Finding driving routes…';

    const coordinates = `${pickup.longitude},${pickup.latitude};${dropoff.longitude},${dropoff.latitude}`;
    const url = `https://router.project-osrm.org/route/v1/driving/${coordinates}?alternatives=true&overview=full&steps=false&geometries=geojson`;
    try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Routing service returned HTTP ${response.status}.`);
        const data = await response.json();
        if (requestId !== waysRequestSequence) return;
        if (data.code !== 'Ok' || !Array.isArray(data.routes) || !data.routes.length) {
            throw new Error(data.message || 'No driving route was found for those locations.');
        }
        waysRoutes = data.routes;
        document.getElementById('ways-routes-card').classList.remove('hidden');
        renderWaysRouteOptions();
        await selectWaysRoute(0);
    } catch (error) {
        if (requestId !== waysRequestSequence) return;
        document.getElementById('ways-status').textContent =
            `Could not find routes: ${error.message}`;
        document.getElementById('ways-results').innerHTML =
            '<p class="text-[10px] text-slate-500">No route segments available.</p>';
    }
}

function renderWaysRouteOptions() {
    const container = document.getElementById('ways-route-options');
    container.innerHTML = waysRoutes.map((route, index) => {
        const distance = (route.distance / 1000).toFixed(1);
        const duration = Math.max(1, Math.round(route.duration / 60));
        return `
            <button type="button" onclick="selectWaysRoute(${index})" id="ways-route-${index}"
                class="ways-route-option w-full text-left p-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:border-cyan-400 transition">
                <span class="block text-xs font-bold text-white">Route ${index + 1}</span>
                <span class="block text-[10px] text-slate-400">${distance} km · about ${duration} min</span>
            </button>`;
    }).join('');
}

function getWaysRouteChunks(coordinates, maxDistanceMeters = 100000) {
    const toRadians = degrees => degrees * Math.PI / 180;
    const distanceBetween = (first, second) => {
        const latitude1 = toRadians(first[1]);
        const latitude2 = toRadians(second[1]);
        const latitudeDelta = latitude2 - latitude1;
        const longitudeDelta = toRadians(second[0] - first[0]);
        const haversine = Math.sin(latitudeDelta / 2) ** 2 +
            Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(longitudeDelta / 2) ** 2;
        return 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
    };

    const chunks = [];
    let start = 0;
    let distance = 0;
    for (let index = 1; index < coordinates.length; index++) {
        distance += distanceBetween(coordinates[index - 1], coordinates[index]);
        if (distance >= maxDistanceMeters) {
            chunks.push(coordinates.slice(start, index + 1));
            start = index;
            distance = 0;
        }
    }
    if (start < coordinates.length - 1) chunks.push(coordinates.slice(start));
    return chunks;
}

function drawWaysRoutes(selectedIndex) {
    waysRouteLayers.clearLayers();
    waysRoutes.forEach((route, index) => {
        const coordinates = route.geometry && route.geometry.coordinates;
        if (!Array.isArray(coordinates) || coordinates.length < 2) return;
        const selected = index === selectedIndex;
        const line = L.polyline(coordinates.map(([longitude, latitude]) => [latitude, longitude]), {
            color: selected ? '#22d3ee' : '#94a3b8',
            opacity: selected ? 0.95 : 0.45,
            weight: selected ? 6 : 4
        }).on('click', () => selectWaysRoute(index));
        waysRouteLayers.addLayer(line);
    });
}

async function selectWaysRoute(index) {
    if (!Number.isInteger(index) || !waysRoutes[index]) return;
    const route = waysRoutes[index];
    const requestId = ++waysRequestSequence;
    waysSelectedRouteIndex = index;
    waysSegments = [];
    drawWaysRoutes(index);
    document.querySelectorAll('.ways-route-option').forEach((button, routeIndex) => {
        button.classList.toggle('border-cyan-400', routeIndex === index);
        button.classList.toggle('bg-slate-800', routeIndex === index);
    });
    const coordinates = route.geometry && route.geometry.coordinates;
    if (coordinates && coordinates.length) {
        waysMap.fitBounds(L.latLngBounds(coordinates.map(([longitude, latitude]) => [latitude, longitude])), {
            padding: [40, 40]
        });
    }
    document.getElementById('ways-results').innerHTML =
        '<p class="text-[10px] text-slate-500">Matching selected route to OSM way IDs…</p>';
    document.getElementById('ways-count').textContent = '…';
    document.getElementById('ways-status').textContent =
        `Route ${index + 1} selected. Retrieving its OSM way IDs…`;
    try {
        const coordinates = route.geometry && route.geometry.coordinates;
        if (!Array.isArray(coordinates) || coordinates.length < 2) {
            throw new Error('The selected route did not contain enough geometry to match.');
        }
        const chunks = getWaysRouteChunks(coordinates);
        for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
            const shape = chunks[chunkIndex].map(([longitude, latitude]) => ({
                lat: latitude,
                lon: longitude
            }));
            const response = await fetch('https://valhalla1.openstreetmap.de/trace_attributes', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    shape,
                    costing: 'auto',
                    shape_match: 'map_snap',
                    filters: {
                        action: 'include',
                        attributes: ['edge.way_id', 'edge.names', 'edge.road_class']
                    }
                })
            });
            let data;
            try {
                data = await response.json();
            } catch {
                throw new Error(`Valhalla returned an unreadable response (HTTP ${response.status}).`);
            }
            if (requestId !== waysRequestSequence) return;
            if (!response.ok) {
                throw new Error(data.error || data.message || `Valhalla returned HTTP ${response.status}.`);
            }
            if (!Array.isArray(data.edges) || !data.edges.length) {
                throw new Error('Valhalla did not return OSM way IDs for part of this route.');
            }
            appendWaysTraceEdges(waysSegments, data.edges);
        }
        if (requestId !== waysRequestSequence) return;
        renderWaysSegments();
        const unmatched = waysSegments.filter(segment => !segment.wayIds.length)
            .reduce((count, segment) => count + segment.edgeCount, 0);
        const matched = waysSegments.filter(segment => segment.wayIds.length).length;
        document.getElementById('ways-status').textContent = unmatched
            ? `Route ${index + 1}: found ${matched} OSM way segments; ${unmatched} road edges had no way ID.`
            : `Route ${index + 1}: generated ${matched} OSM way ID segments.`;
    } catch (error) {
        if (requestId !== waysRequestSequence) return;
        waysSegments = [];
        document.getElementById('ways-results').innerHTML =
            `<p class="text-[10px] text-rose-300">Could not load OSM way IDs: ${escapeHTML(error.message)}</p>`;
        document.getElementById('ways-count').textContent = '0';
        document.getElementById('ways-status').textContent =
            `Could not generate way IDs: ${error.message}`;
    }
}

function appendWaysTraceEdges(segments, edges) {
    edges.forEach(edge => {
        const wayId = Number.isSafeInteger(edge.way_id) && edge.way_id > 0
            ? edge.way_id
            : null;
        const names = Array.isArray(edge.names) ? edge.names : [];
        const previous = segments[segments.length - 1];
        if (wayId && previous && previous.wayId === wayId) {
            previous.edgeCount++;
            previous.names = [...new Set(previous.names.concat(names))];
            if (!previous.roadClass) previous.roadClass = edge.road_class || '';
            return;
        }
        segments.push({
            wayId,
            wayIds: wayId ? [wayId] : [],
            names: names.slice(),
            roadClass: edge.road_class || '',
            edgeCount: 1
        });
    });
}

function renderWaysSegments() {
    const container = document.getElementById('ways-results');
    document.getElementById('ways-count').textContent = String(waysSegments.length);
    if (!waysSegments.length) {
        container.innerHTML = '<p class="text-[10px] text-slate-500">No route segments were returned.</p>';
        return;
    }
    container.innerHTML = waysSegments.map((segment, index) => {
        const wayId = segment.wayIds.length
            ? `<a class="font-bold text-cyan-300 hover:underline" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/way/${segment.wayId}">w${segment.wayId}</a>`
            : '<span class="text-rose-300">OSM way ID unavailable</span>';
        const details = [segment.names.join(' / '), segment.roadClass]
            .filter(Boolean).map(escapeHTML).join(' · ');
        return `
            <div class="p-2 rounded-lg border border-slate-800 bg-slate-900/70">
                <div class="flex justify-between gap-2">
                    <span class="text-slate-300 font-semibold">Segment ${index + 1}</span>
                    <span class="text-[10px] text-slate-500">${segment.edgeCount} road edge${segment.edgeCount === 1 ? '' : 's'}</span>
                </div>
                <div class="mt-1 break-all">${wayId}</div>
                ${details ? `<div class="text-[10px] text-slate-400 mt-1">${details}</div>` : ''}
            </div>`;
    }).join('');
}

async function copyWaysIds() {
    const ids = waysSegments.flatMap(segment => segment.wayIds.map(id => `w${id}`));
    if (!ids.length) {
        document.getElementById('ways-status').textContent = 'There are no OSM way IDs to copy.';
        return;
    }
    try {
        await navigator.clipboard.writeText(ids.join('\n'));
        document.getElementById('ways-status').textContent = `${ids.length} OSM way IDs copied.`;
    } catch (error) {
        document.getElementById('ways-status').textContent =
            `Could not copy way IDs: ${error.message}`;
    }
}

function exportWaysText() {
    const ids = waysSegments.flatMap(segment => segment.wayIds.map(id => `w${id}`));
    if (!ids.length) {
        document.getElementById('ways-status').textContent = 'There are no OSM way IDs to export.';
        return;
    }
    downloadFile(ids.join('\n'), 'route_ways_id.txt', 'text/plain');
    document.getElementById('ways-status').textContent = 'OSM way IDs exported in route order as TXT.';
}

function exportWaysCSV() {
    if (!waysSegments.length) {
        document.getElementById('ways-status').textContent = 'There are no route segments to export.';
        return;
    }
    const csvCell = value => `"${String(value).replace(/"/g, '""')}"`;
    const rows = [['segment', 'way_id', 'road_name', 'road_class', 'edge_count']];
    waysSegments.forEach((segment, index) => {
        rows.push([
            index + 1,
            segment.wayIds.map(id => `w${id}`).join('|'),
            segment.names.join('|'),
            segment.roadClass,
            segment.edgeCount
        ]);
    });
    downloadFile(rows.map(row => row.map(csvCell).join(',')).join('\n'), 'osm_route_way_ids.csv', 'text/csv');
    document.getElementById('ways-status').textContent = 'OSM route way IDs exported as CSV.';
}
