import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content;
const routeSaveToastKey = 'ultraPlannerRouteSaveToast';

let appToastTimeout = null;

function showAppToast(message, isError = false) {
    const toast = document.querySelector('[data-app-toast]');
    if (!toast) return;

    toast.textContent = message;
    toast.classList.toggle('is-error', isError);
    toast.hidden = false;
    window.clearTimeout(appToastTimeout);
    appToastTimeout = window.setTimeout(() => {
        toast.hidden = true;
    }, 5200);
}

document.addEventListener('DOMContentLoaded', () => {
    try {
        const savedMessage = sessionStorage.getItem(routeSaveToastKey);
        if (savedMessage) {
            sessionStorage.removeItem(routeSaveToastKey);
            showAppToast(savedMessage);
        }
    } catch {
        // Storage may be unavailable; the editor still saves and navigates normally.
    }

    initializeRouteEditor();
    initializeRouteViewer();
    initializeRouteList();
});

function normalizePoints(points = []) {
    return points
        .map((point) => ({
            latitude: Number(point.latitude),
            longitude: Number(point.longitude),
            elevation_meters: point.elevation_meters ?? null,
            distance_from_start_meters: point.distance_from_start_meters === null || point.distance_from_start_meters === undefined
                ? null
                : Number(point.distance_from_start_meters),
            track_segment_index: Number(point.track_segment_index ?? 0),
        }))
        .filter((point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude));
}

function buildPacingProfile(distanceMeters, targetPaceSecondsPerKm, variabilityPercent) {
    const rawSegments = [];
    let rawTotalSeconds = 0;

    for (let start = 0; start < distanceMeters; start += 1000) {
        const end = Math.min(distanceMeters, start + 1000);
        const midpointKm = ((start + end) / 2) / 1000;
        const wave = Math.sin((midpointKm / 4) * 2 * Math.PI);
        const factor = 1 + (variabilityPercent / 100) * wave;
        const rawDuration = (targetPaceSecondsPerKm * (end - start) / 1000) * factor;
        rawSegments.push({ start, end, rawDuration });
        rawTotalSeconds += rawDuration;
    }

    if (rawTotalSeconds <= 0) return [];

    const targetTotalSeconds = targetPaceSecondsPerKm * distanceMeters / 1000;
    const scale = targetTotalSeconds / rawTotalSeconds;
    let elapsedStart = 0;

    return rawSegments.map((segment) => {
        const duration = segment.rawDuration * scale;
        const result = { start: segment.start, end: segment.end, elapsedStart, duration };
        elapsedStart += duration;
        return result;
    });
}

function movingSecondsAtDistance(profile, distanceMeters) {
    if (profile.length === 0) return 0;
    let low = 0;
    let high = profile.length - 1;

    while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const segment = profile[middle];
        if (distanceMeters <= segment.end) {
            if (distanceMeters < segment.start) {
                high = middle - 1;
                continue;
            }
            const ratio = Math.max(0, Math.min(1, (distanceMeters - segment.start) / Math.max(1, segment.end - segment.start)));
            return Math.round(segment.elapsedStart + segment.duration * ratio);
        }
        low = middle + 1;
    }

    const last = profile[profile.length - 1];
    return Math.round(last.elapsedStart + last.duration);
}

function renderElevationChart(container, profile) {
    const points = profile
        .filter((point) => point.elevation_meters !== null && point.elevation_meters !== undefined
            && Number.isFinite(Number(point.distance_from_start_meters))
            && Number.isFinite(Number(point.elevation_meters)))
        .map((point) => ({
            distance: Number(point.distance_from_start_meters),
            elevation: Number(point.elevation_meters),
            track_segment_index: Number(point.track_segment_index ?? 0),
        }));

    const totalGainElement = container.closest('.elevation-panel')?.querySelector('[data-elevation-total-gain]');

    if (points.length < 2) {
        const placeholder = document.createElement('p');
        placeholder.textContent = 'Profil elevasi akan tampil setelah rute memiliki sedikitnya dua titik.';
        container.replaceChildren(placeholder);
        if (totalGainElement) totalGainElement.textContent = '—';
        return;
    }

    const namespace = 'http://www.w3.org/2000/svg';
    const make = (tag, attributes = {}) => {
        const element = document.createElementNS(namespace, tag);
        Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
        return element;
    };
    const width = 1000;
    const height = 280;
    const left = 64;
    const right = 20;
    const top = 20;
    const bottom = 42;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const totalDistance = Math.max(1, ...points.map((point) => point.distance));
    const minimum = Math.min(...points.map((point) => point.elevation));
    const maximum = Math.max(...points.map((point) => point.elevation));
    const rawStep = Math.max(1, (maximum - minimum) / 4);
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const normalizedStep = rawStep / magnitude;
    const step = (normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 5 ? 5 : 10) * magnitude;
    let minElevation = Math.floor(minimum / step) * step;
    let maxElevation = Math.ceil(maximum / step) * step;
    if (minElevation === maxElevation) {
        minElevation -= step;
        maxElevation += step;
    }
    const elevationRange = maxElevation - minElevation;
    const x = (distance) => left + (distance / totalDistance) * plotWidth;
    const y = (elevation) => top + ((maxElevation - elevation) / elevationRange) * plotHeight;
    const svg = make('svg', {
        viewBox: `0 0 ${width} ${height}`,
        class: 'elevation-svg',
        preserveAspectRatio: 'none',
        'aria-hidden': 'true',
    });

    for (let index = 0; index <= 4; index += 1) {
        const value = maxElevation - step * index;
        const lineY = y(value);
        const grid = make('line', { x1: left, x2: width - right, y1: lineY, y2: lineY, class: 'elevation-grid-line' });
        const label = make('text', { x: left - 9, y: lineY + 4, 'text-anchor': 'end', class: 'elevation-axis-label' });
        label.textContent = `${Math.round(value)} m`;
        svg.append(grid, label);
    }

    const mappedPoints = points.map((point) => ({ ...point, x: x(point.distance), y: y(point.elevation) }));
    let pathData = `M ${mappedPoints[0].x.toFixed(2)} ${mappedPoints[0].y.toFixed(2)}`;
    for (let index = 0; index < mappedPoints.length - 1; index += 1) {
        const current = mappedPoints[index];
        const next = mappedPoints[index + 1];
        if (current.track_segment_index !== next.track_segment_index) {
            pathData += ` M ${next.x.toFixed(2)} ${next.y.toFixed(2)}`;
            continue;
        }
        const previous = index > 0 && mappedPoints[index - 1].track_segment_index === current.track_segment_index
            ? mappedPoints[index - 1]
            : current;
        const following = index + 2 < mappedPoints.length
            && mappedPoints[index + 2].track_segment_index === next.track_segment_index
            ? mappedPoints[index + 2]
            : next;
        pathData += ` C ${(current.x + (next.x - previous.x) / 6).toFixed(2)} ${(current.y + (next.y - previous.y) / 6).toFixed(2)}, ${(next.x - (following.x - current.x) / 6).toFixed(2)} ${(next.y - (following.y - current.y) / 6).toFixed(2)}, ${next.x.toFixed(2)} ${next.y.toFixed(2)}`;
    }
    svg.append(make('path', { d: pathData, class: 'elevation-line' }));

    const crosshair = make('line', { x1: left, x2: left, y1: top, y2: top + plotHeight, class: 'elevation-crosshair', visibility: 'hidden' });
    const activePoint = make('circle', { cx: left, cy: top, r: 5, class: 'elevation-active-point', visibility: 'hidden' });
    svg.append(crosshair, activePoint);

    const distanceTickCount = 8;
    for (let index = 0; index <= distanceTickCount; index += 1) {
        const fraction = index / distanceTickCount;
        const distance = totalDistance * fraction;
        const label = make('text', {
            x: x(distance),
            y: height - 10,
            'text-anchor': index === 0 ? 'start' : index === distanceTickCount ? 'end' : 'middle',
            class: 'elevation-axis-label',
        });
        label.textContent = `${(distance / 1000).toFixed(1)} km`;
        svg.append(label);
    }

    const tooltip = document.createElement('div');
    tooltip.className = 'elevation-tooltip';
    tooltip.hidden = true;
    const tooltipDistance = document.createElement('strong');
    const tooltipElevation = document.createElement('span');
    tooltip.append(tooltipDistance, tooltipElevation);
    container.replaceChildren(svg, tooltip);

    let gainAnchor = points[0].elevation;
    let gainSegment = points[0].track_segment_index;
    let totalGain = 0;
    points.slice(1).forEach((point) => {
        if (point.track_segment_index !== gainSegment) {
            gainAnchor = point.elevation;
            gainSegment = point.track_segment_index;
            return;
        }
        const change = point.elevation - gainAnchor;
        if (change >= 3) {
            totalGain += change;
            gainAnchor = point.elevation;
        } else if (change <= -3) {
            gainAnchor = point.elevation;
        }
    });
    if (totalGainElement) totalGainElement.textContent = `${Math.round(totalGain).toLocaleString('id-ID')} m`;

    const showNearestPoint = (event) => {
        const bounds = svg.getBoundingClientRect();
        if (bounds.width === 0) return;

        const pointerX = left + Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) * plotWidth;
        let low = 0;
        let high = mappedPoints.length - 1;
        while (low < high) {
            const middle = Math.floor((low + high) / 2);
            if (mappedPoints[middle].x < pointerX) low = middle + 1;
            else high = middle;
        }
        const nearestIndex = low > 0
            && Math.abs(mappedPoints[low - 1].x - pointerX) < Math.abs(mappedPoints[low].x - pointerX)
            ? low - 1
            : low;
        const point = mappedPoints[nearestIndex];

        crosshair.setAttribute('x1', point.x);
        crosshair.setAttribute('x2', point.x);
        crosshair.setAttribute('visibility', 'visible');
        activePoint.setAttribute('cx', point.x);
        activePoint.setAttribute('cy', point.y);
        activePoint.setAttribute('visibility', 'visible');
        tooltipDistance.textContent = `Jarak: ${(point.distance / 1000).toFixed(2)} km`;
        tooltipElevation.textContent = `Elevasi: ${Math.round(point.elevation)} m`;
        tooltip.hidden = false;
        const tooltipLeft = ((point.x - left) / plotWidth) * bounds.width;
        tooltip.style.left = `${Math.max(72, Math.min(bounds.width - 72, tooltipLeft))}px`;
    };

    svg.addEventListener('pointermove', showNearestPoint);
    svg.addEventListener('pointerdown', showNearestPoint);
    svg.addEventListener('pointerleave', () => {
        crosshair.setAttribute('visibility', 'hidden');
        activePoint.setAttribute('visibility', 'hidden');
        tooltip.hidden = true;
    });
}

function markerIcon(index, total) {
    const kind = index === 0 ? 'start' : index === total - 1 ? 'finish' : 'control';
    const label = kind === 'start' ? 'S' : kind === 'finish' ? 'F' : String(index + 1);

    return L.divIcon({
        className: 'route-marker-shell',
        html: `<span class="route-marker route-marker-${kind}">${label}</span>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
    });
}

function createMap(element, config = {}) {
    const center = config.initialCenter ?? [-2.5, 118];
    const zoom = config.initialZoom ?? 5;
    const map = L.map(element, { scrollWheelZoom: true }).setView(center, zoom);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    return map;
}

function distanceBetween(pointA, pointB) {
    const earthRadiusMeters = 6_371_000;
    const radians = (degrees) => (degrees * Math.PI) / 180;
    const latitudeDelta = radians(pointB.latitude - pointA.latitude);
    const longitudeDelta = radians(pointB.longitude - pointA.longitude);
    const a = Math.sin(latitudeDelta / 2) ** 2
        + Math.cos(radians(pointA.latitude))
        * Math.cos(radians(pointB.latitude))
        * Math.sin(longitudeDelta / 2) ** 2;

    return 2 * earthRadiusMeters * Math.asin(Math.sqrt(Math.min(1, a)));
}

function distanceOf(points) {
    return points.slice(1).reduce((total, point, index) => total + distanceBetween(points[index], point), 0);
}

const waypointTypeLabels = {
    water_refill: 'Water station',
    checkpoint: 'Checkpoint',
    food_stop: 'Food station',
    turnaround: 'Turnaround',
    exit_point: 'Exit point',
    pickup_point: 'Pickup point',
    custom: 'Lainnya',
};

const editableWaypointTypes = {
    water_refill: 'Water station',
    checkpoint: 'Checkpoint',
    food_stop: 'Food station',
};

function splitTrackSegments(points) {
    const segments = [];

    points.forEach((point) => {
        const current = segments.at(-1);
        const previous = current?.at(-1);
        if (!current || previous.track_segment_index !== point.track_segment_index) segments.push([point]);
        else current.push(point);
    });

    return segments;
}

function deriveCheckpoints(points, intervalMeters = 5000) {
    if (points.length < 2) return [];

    let totalDistance = 0;
    let previous = null;
    const measured = points.map((point) => {
        if (previous && previous.track_segment_index === point.track_segment_index) {
            totalDistance += distanceBetween(previous, point);
        }
        const item = { ...point, measured_distance: totalDistance };
        previous = point;
        return item;
    });

    if (totalDistance <= 0) return [];

    const results = [];
    for (let distance = intervalMeters; distance < totalDistance; distance += intervalMeters) {
        let prior = null;
        let position = null;
        for (const point of measured) {
            if (prior
                && prior.track_segment_index === point.track_segment_index
                && distance >= prior.measured_distance
                && distance <= point.measured_distance
                && point.measured_distance > prior.measured_distance) {
                const fraction = (distance - prior.measured_distance)
                    / (point.measured_distance - prior.measured_distance);
                position = {
                    latitude: prior.latitude + (point.latitude - prior.latitude) * fraction,
                    longitude: prior.longitude + (point.longitude - prior.longitude) * fraction,
                };
                break;
            }
            prior = point;
        }
        if (position) results.push({ kind: 'checkpoint', distance_meters: Math.round(distance), ...position });
    }

    const finish = measured.at(-1);
    results.push({
        kind: 'finish',
        distance_meters: Math.round(totalDistance),
        latitude: finish.latitude,
        longitude: finish.longitude,
    });

    return results;
}

function checkpointIcon(checkpoint, index) {
    const label = checkpoint.kind === 'finish' ? 'F' : String(index + 1);
    const kind = checkpoint.kind === 'finish' ? 'finish' : 'checkpoint';

    return L.divIcon({
        className: 'route-marker-shell',
        html: `<span class="route-marker route-marker-${kind}">${label}</span>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
    });
}

function waypointIcon(type, sequence) {
    const codes = {
        water_refill: 'W',
        checkpoint: 'CP',
        food_stop: 'F',
        turnaround: 'T',
        exit_point: 'E',
        pickup_point: 'P',
        custom: 'C',
    };
    const code = codes[type] ?? codes.custom;

    return L.divIcon({
        className: 'route-marker-shell',
        html: `<span class="route-marker route-marker-waypoint route-marker-waypoint-${type}">${code}${sequence}</span>`,
        iconSize: [34, 30],
        iconAnchor: [17, 15],
    });
}

function formatRouteDistance(meters) {
    return `${(Number(meters || 0) / 1000).toFixed(1)} km`;
}

function distanceAlongTrackForPosition(points, position) {
    let distanceBeforeSegment = 0;
    let bestDistanceFromStart = null;
    let bestOffset = Number.POSITIVE_INFINITY;
    let previous = null;

    points.forEach((point) => {
        if (previous && previous.track_segment_index === point.track_segment_index) {
            const segmentLength = distanceBetween(previous, point);
            const latitudeScale = Math.cos(((previous.latitude + point.latitude + position.latitude) / 3) * Math.PI / 180);
            const startX = previous.longitude * latitudeScale;
            const startY = previous.latitude;
            const endX = point.longitude * latitudeScale;
            const endY = point.latitude;
            const targetX = position.longitude * latitudeScale;
            const targetY = position.latitude;
            const dx = endX - startX;
            const dy = endY - startY;
            const segmentSquared = dx * dx + dy * dy;
            const fraction = segmentSquared === 0
                ? 0
                : Math.max(0, Math.min(1, ((targetX - startX) * dx + (targetY - startY) * dy) / segmentSquared));
            const projected = {
                latitude: previous.latitude + (point.latitude - previous.latitude) * fraction,
                longitude: previous.longitude + (point.longitude - previous.longitude) * fraction,
            };
            const offset = distanceBetween(position, projected);

            if (offset < bestOffset) {
                bestOffset = offset;
                bestDistanceFromStart = distanceBeforeSegment + segmentLength * fraction;
            }

            distanceBeforeSegment += segmentLength;
        }
        previous = point;
    });

    return bestDistanceFromStart === null ? null : Math.round(bestDistanceFromStart);
}

function initializeRouteEditor() {
    const editor = document.querySelector('[data-route-editor]');
    const config = window.routeEditorConfig;

    if (!editor || !config) return;

    const mapElement = document.getElementById('route-map');
    const nameInput = document.getElementById('route-name');
    const locateButton = editor.querySelector('[data-locate]');
    const undoButton = editor.querySelector('[data-undo]');
    const clearButton = editor.querySelector('[data-clear]');
    const saveButton = editor.querySelector('[data-save]');
    const saveExportButton = editor.querySelector('[data-save-export]');
    const message = editor.querySelector('[data-form-message]');
    const countElement = editor.querySelector('[data-point-count]');
    const distanceElement = editor.querySelector('[data-distance]');
    const distanceLabel = editor.querySelector('[data-distance-label]');
    const followRoadsToggle = editor.querySelector('[data-follow-roads]');
    const routingStatus = editor.querySelector('[data-routing-status]');
    const alternativesContainer = editor.querySelector('[data-route-alternatives]');
    const elevationGainElement = editor.querySelector('[data-elevation-gain]');
    const elevationLossElement = editor.querySelector('[data-elevation-loss]');
    const elevationStatus = editor.querySelector('[data-elevation-status]');
    const elevationChart = editor.querySelector('[data-elevation-chart]');
    const checkpointList = editor.querySelector('[data-checkpoint-list]');
    const checkpointCount = editor.querySelector('[data-checkpoint-count]');
    const waypointList = editor.querySelector('[data-waypoint-list]');
    const waypointName = editor.querySelector('[data-waypoint-name]');
    const waypointType = editor.querySelector('[data-waypoint-type]');
    const waypointNotes = editor.querySelector('[data-waypoint-notes]');
    const pickWaypointButton = editor.querySelector('[data-pick-waypoint]');
    const retryWaypointButton = editor.querySelector('[data-retry-waypoint]');
    const waypointSelection = editor.querySelector('[data-waypoint-selection]');
    const waypointHelp = editor.querySelector('[data-waypoint-help]');
    const raceDateInput = editor.querySelector('[data-editor-race-date]');
    const raceTimeInput = editor.querySelector('[data-editor-race-time]');
    const racePaceInput = editor.querySelector('[data-editor-race-pace]');
    const racePaceLabel = editor.querySelector('[data-editor-race-pace-label]');
    const raceVariabilityInput = editor.querySelector('[data-editor-race-variability]');
    const raceVariabilityLabel = editor.querySelector('[data-editor-race-variability-label]');
    const raceIntervalInput = editor.querySelector('[data-editor-race-interval]');
    const raceTimezoneInput = editor.querySelector('[data-editor-race-timezone]');
    const raceTotal = editor.querySelector('[data-editor-race-total]');
    const racePreview = editor.querySelector('[data-editor-race-preview]');
    const raceSummary = editor.querySelector('[data-editor-race-summary]');
    const raceTable = editor.querySelector('[data-editor-race-table]');
    const raceSchedule = editor.querySelector('[data-editor-race-schedule]');

    const map = createMap(mapElement, config);
    initializeLocationSearch(map, config);
    const markers = L.layerGroup().addTo(map);
    const waypointMarkers = L.layerGroup().addTo(map);
    let controlPoints = normalizePoints(config.controlPoints);
    let trackPoints = normalizePoints(config.routePoints);
    let waypoints = Array.isArray(config.waypoints) ? config.waypoints : [];
    let routingMode = config.routingMode === 'foot' ? 'foot' : 'direct';
    let routeIsCurrent = routingMode === 'direct' || trackPoints.length >= 2;
    let routedDistanceMeters = Number(config.distanceMeters) || null;
    let routeCandidates = [];
    let routeDebounceTimer = null;
    let routeRequestGeneration = 0;
    let roadRequestInFlight = false;
    let roadRequestPending = false;
    let paths = [];
    let selectingWaypoint = false;
    let selectedWaypointPosition = null;
    let waypointPreviewMarker = null;
    let waypointLocationPicker = null;
    let waypointSaveInProgress = false;
    let userLocationMarker = null;
    let userAccuracyCircle = null;
    let locationWatchActive = false;
    let locationWatchTimer = null;
    let bestLocationAccuracy = Number.POSITIVE_INFINITY;
    let centeredDuringLocationSearch = false;
    let elevationProfile = [];
    let elevationRequestGeneration = 0;
    let elevationDebounceTimer = null;
    let elevationCalculationPending = false;

    followRoadsToggle.checked = routingMode === 'foot';

    let routeId = config.routeId ?? (config.updateUrl ? config.updateUrl.split('/').pop() : null);
    if (pickWaypointButton) {
        pickWaypointButton.disabled = !routeId || !waypointName.value.trim();
    }
    if (!routeId && retryWaypointButton) {
        pickWaypointButton.disabled = true;
        retryWaypointButton.hidden = true;
    }

    function visibleTrack() {
        if (routingMode !== 'foot' || !routeIsCurrent || trackPoints.length === 0) return controlPoints;

        return trackPoints;
    }

    function updateRacePlanPreview() {
        if (!raceDateInput || !raceTimeInput || !raceTotal || !racePreview || !raceTable || !raceSchedule || !raceSummary) return;

        raceSchedule.replaceChildren();
        raceSummary.replaceChildren();
        racePreview.hidden = true;
        raceTable.hidden = true;
        const paceSeconds = Number(racePaceInput.value) || 0;
        const variabilityPercent = Number(raceVariabilityInput?.value) || 0;
        if (racePaceLabel) {
            racePaceLabel.value = `${Math.floor(paceSeconds / 60)}:${String(paceSeconds % 60).padStart(2, '0')} min/km`;
            racePaceLabel.textContent = racePaceLabel.value;
        }
        if (raceVariabilityLabel) raceVariabilityLabel.textContent = `${variabilityPercent}%`;
        const startValue = raceDateInput.value && raceTimeInput.value
            ? `${raceDateInput.value}T${raceTimeInput.value}`
            : '';
        const distanceMeters = routingMode === 'foot' && routeIsCurrent && routedDistanceMeters !== null
            ? routedDistanceMeters
            : distanceOf(visibleTrack());

        if (routingMode === 'foot' && (!routeIsCurrent || trackPoints.length < 2)) {
            raceTotal.textContent = 'Tunggu sampai hitung Ikuti jalan selesai.';
            return;
        }
        if (distanceMeters <= 0) {
            raceTotal.textContent = 'Gambar rute untuk menghitung estimasi.';
            return;
        }

        const intervalMeters = Math.round((Number(raceIntervalInput.value) || 0) * 1000);
        if (paceSeconds <= 0 || intervalMeters < 500) {
            raceTotal.textContent = 'Periksa pace dan interval checkpoint.';
            return;
        }

        const events = new Map();
        for (let distance = intervalMeters, checkpointIndex = 0; distance < distanceMeters && checkpointIndex < 500; distance += intervalMeters, checkpointIndex += 1) {
            events.set(distance, { distance, name: 'Checkpoint', stops: [] });
        }
        const finishDistance = Math.round(distanceMeters);
        events.set(finishDistance, { ...(events.get(finishDistance) ?? {}), distance: finishDistance, name: 'Finis', stops: [] });

        editor.querySelectorAll('[data-editor-race-stop]:checked').forEach((checkbox) => {
            const row = checkbox.closest('[data-editor-race-stop-row]');
            const waypoint = waypoints.find((item) => String(item.id) === checkbox.value);
            const stopDistance = Number(waypoint?.distance_meters);
            if (!waypoint || !Number.isFinite(stopDistance)) return;
            const distance = Math.max(0, Math.min(finishDistance, Math.round(stopDistance)));
            const event = events.get(distance) ?? { distance, name: waypoint.name, stops: [] };
            event.stops.push({
                name: waypoint.name,
                seconds: Math.max(0, Number(row?.querySelector('[data-editor-race-stop-minutes]')?.value) || 0) * 60,
            });
            events.set(distance, event);
        });

        const formatDuration = (seconds) => {
            const totalMinutes = Math.round(seconds / 60);
            const hours = Math.floor(totalMinutes / 60);
            const minutes = totalMinutes % 60;
            return hours ? `${hours} jam ${minutes} mnt` : `${minutes} mnt`;
        };

        const pacingProfile = buildPacingProfile(distanceMeters, paceSeconds, variabilityPercent);
        const movingSeconds = movingSecondsAtDistance(pacingProfile, distanceMeters);
        const totalStopSeconds = [...events.values()].reduce(
            (sum, event) => sum + (event.name === 'Finis' ? 0 : event.stops.reduce((stopSum, stop) => stopSum + stop.seconds, 0)),
            0,
        );
        const totalSeconds = movingSeconds + totalStopSeconds;

        if (!startValue) {
            raceTotal.textContent = `Estimasi durasi ${formatDuration(totalSeconds)}`;
            racePreview.hidden = false;
            const summary = document.createElement('p');
            summary.textContent = `${(distanceMeters / 1000).toFixed(1)} km · bergerak ${formatDuration(movingSeconds)} · berhenti ${formatDuration(totalStopSeconds)} · total ${formatDuration(totalSeconds)}. Isi tanggal dan jam untuk melihat ETA checkpoint.`;
            raceSummary.append(summary);
            return;
        }

        const timezone = raceTimezoneInput?.value || 'Asia/Jakarta';
        const [datePart, timePart] = startValue.split('T');
        const [year, month, day] = datePart.split('-').map(Number);
        const [hour, minute] = timePart.split(':').map(Number);
        const localAsUtc = Date.UTC(year, month - 1, day, hour, minute);
        const zonedParts = new Intl.DateTimeFormat('en-CA', {
            timeZone: timezone,
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(new Date(localAsUtc));
        const part = Object.fromEntries(zonedParts.map(({ type, value }) => [type, Number(value)]));
        const offset = Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) - localAsUtc;
        const startTimestamp = localAsUtc - offset;
        if (!Number.isFinite(startTimestamp)) {
            raceTotal.textContent = 'Waktu mulai tidak valid.';
            return;
        }
        const formatTime = (timestamp) => new Intl.DateTimeFormat('id-ID', {
            timeZone: timezone, hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short',
        }).format(new Date(timestamp));

        let previousStopSeconds = 0;
        [...events.values()].sort((a, b) => a.distance - b.distance).forEach((event) => {
            const movingSeconds = movingSecondsAtDistance(pacingProfile, event.distance);
            const arrival = startTimestamp + (movingSeconds + previousStopSeconds) * 1000;
            const stopSeconds = event.name === 'Finis' ? 0 : event.stops.reduce((sum, stop) => sum + stop.seconds, 0);
            const departure = arrival + stopSeconds * 1000;
            const row = document.createElement('tr');
            const cells = [
                event.stops.length ? `${event.name} · ${event.stops.map((stop) => stop.name).join(', ')}` : event.name,
                formatRouteDistance(event.distance),
                formatTime(arrival),
                formatTime(departure),
                formatDuration(stopSeconds),
            ];
            cells.forEach((value) => {
                const cell = document.createElement('td');
                cell.textContent = value;
                row.append(cell);
            });
            raceSchedule.append(row);
            previousStopSeconds += stopSeconds;
        });

        const finishTimestamp = startTimestamp + totalSeconds * 1000;
        raceTotal.textContent = `Estimasi finis ${formatTime(finishTimestamp)}`;
        racePreview.hidden = false;
        raceTable.hidden = false;
        const summary = document.createElement('p');
        summary.textContent = `${(distanceMeters / 1000).toFixed(1)} km · bergerak ${formatDuration(movingSeconds)} · berhenti ${formatDuration(totalStopSeconds)} · total ${formatDuration(totalSeconds)} · finis sekitar ${formatTime(finishTimestamp)}`;
        raceSummary.append(summary);
    }

    function updateSummary() {
        const previewPoints = visibleTrack();
        const distance = routingMode === 'foot' && routeIsCurrent && routedDistanceMeters !== null
            ? routedDistanceMeters
            : distanceOf(previewPoints);

        countElement.textContent = String(controlPoints.length);
        distanceElement.textContent = `${(distance / 1000).toFixed(1)} km`;
        distanceLabel.textContent = routingMode === 'foot' && routeIsCurrent
            ? 'jarak mengikuti jalan'
            : 'perkiraan jarak garis';
        undoButton.disabled = controlPoints.length === 0;
        clearButton.disabled = controlPoints.length === 0;
        updateRacePlanPreview();
    }

    function renderAlternatives() {
        alternativesContainer.replaceChildren();
        alternativesContainer.hidden = routeCandidates.length < 2;

        routeCandidates.forEach((candidate, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'route-alternative';
            button.classList.toggle('is-selected', index === selectedRouteCandidate);
            button.setAttribute('aria-pressed', String(index === selectedRouteCandidate));
            button.textContent = `Jalur ${index + 1} · ${(candidate.distance_meters / 1000).toFixed(1)} km`;
            button.addEventListener('click', () => selectRouteCandidate(index));
            alternativesContainer.append(button);
        });
    }

    function render() {
        markers.clearLayers();
        waypointMarkers.clearLayers();

        paths.forEach((path) => map.removeLayer(path));
        paths = [];

        const previewPoints = visibleTrack();

        splitTrackSegments(previewPoints).forEach((segment) => {
            if (segment.length < 2) return;
            paths.push(L.polyline(
                segment.map((point) => [point.latitude, point.longitude]),
                {
                    color: routingMode === 'foot' && routeIsCurrent ? '#3155e5' : '#3867ff',
                    weight: 5,
                    opacity: 0.95,
                    dashArray: routingMode === 'foot' && !routeIsCurrent ? '8 8' : null,
                    lineCap: 'round',
                    lineJoin: 'round',
                },
            ).addTo(map));
        });

        controlPoints.forEach((point, index) => {
            const marker = L.marker([point.latitude, point.longitude], {
                icon: markerIcon(index, controlPoints.length),
                draggable: true,
                autoPan: true,
            }).addTo(markers);

            marker.on('dragend', (event) => {
                const position = event.target.getLatLng();
                controlPoints[index] = {
                    ...controlPoints[index],
                    latitude: position.lat,
                    longitude: position.lng,
                };
                if (routingMode === 'foot') scheduleRoadRoute();
                else {
                    render();
                    scheduleElevationPreview(controlPoints);
                }
            });
        });

        const checkpoints = deriveCheckpoints(previewPoints);
        checkpointList.replaceChildren();
        checkpointCount.textContent = checkpoints.length > 0
            ? `${Math.max(0, checkpoints.length - 1)} checkpoint · finis`
            : '0 checkpoint';
        if (checkpoints.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'planning-empty';
            empty.textContent = 'Checkpoint akan muncul setelah rute memiliki jarak.';
            checkpointList.append(empty);
        } else {
            checkpoints.forEach((checkpoint, index) => {
                const item = document.createElement('span');
                item.className = 'checkpoint-chip';
                item.textContent = `${checkpoint.kind === 'finish' ? 'Finis' : `CP ${index + 1}`} · ${formatRouteDistance(checkpoint.distance_meters)}`;
                checkpointList.append(item);
                L.marker([checkpoint.latitude, checkpoint.longitude], {
                    icon: checkpointIcon(checkpoint, index),
                    interactive: false,
                    keyboard: false,
                }).addTo(markers);
            });
        }

        renderWaypoints();

        updateSummary();
        renderAlternatives();
    }

    function renderWaypoints() {
        if (!waypointList) return;
        waypointList.replaceChildren();
        if (waypoints.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'planning-empty';
            empty.textContent = 'Belum ada titik penting.';
            waypointList.append(empty);
            return;
        }

        waypoints.forEach((waypoint, waypointIndex) => {
            const card = document.createElement('article');
            card.className = 'waypoint-card';
            const details = document.createElement('div');
            details.className = 'waypoint-card-details';
            const title = document.createElement('strong');
            title.textContent = waypoint.name;
            const meta = document.createElement('span');
            meta.textContent = `${waypointTypeLabels[waypoint.waypoint_type] ?? 'Lainnya'}${waypoint.distance_meters !== null && waypoint.distance_meters !== undefined ? ` · ${formatRouteDistance(waypoint.distance_meters)}` : ''}`;
            details.append(title, meta);
            if (waypoint.notes) {
                const notes = document.createElement('p');
                notes.textContent = waypoint.notes;
                details.append(notes);
            }

            const actions = document.createElement('div');
            actions.className = 'waypoint-card-actions';
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'button button-secondary button-small';
            edit.textContent = 'Ubah';
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'button button-quiet button-small';
            remove.textContent = 'Hapus';
            actions.append(edit, remove);

            const editForm = document.createElement('form');
            editForm.className = 'waypoint-inline-form';
            editForm.hidden = true;
            const name = document.createElement('input');
            name.type = 'text';
            name.maxLength = 120;
            name.required = true;
            name.value = waypoint.name;
            name.setAttribute('aria-label', 'Nama titik');
            const type = document.createElement('select');
            type.setAttribute('aria-label', 'Jenis titik');
            Object.entries(editableWaypointTypes).forEach(([value, label]) => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = label;
                option.selected = value === waypoint.waypoint_type;
                type.append(option);
            });
            if (!Object.hasOwn(editableWaypointTypes, waypoint.waypoint_type)) {
                const existingType = document.createElement('option');
                existingType.value = waypoint.waypoint_type;
                existingType.textContent = waypointTypeLabels[waypoint.waypoint_type] ?? 'Jenis lama';
                existingType.selected = true;
                type.append(existingType);
            }
            const notes = document.createElement('input');
            notes.type = 'text';
            notes.maxLength = 5000;
            notes.value = waypoint.notes ?? '';
            notes.placeholder = 'Catatan opsional';
            notes.setAttribute('aria-label', 'Catatan');
            const locationControls = document.createElement('div');
            locationControls.className = 'waypoint-location-editor';
            const pickLocation = document.createElement('button');
            pickLocation.type = 'button';
            pickLocation.className = 'button button-secondary button-small';
            pickLocation.textContent = 'Pilih lokasi baru di peta';
            const locationStatus = document.createElement('span');
            locationStatus.textContent = 'Lokasi tersimpan';
            locationControls.append(pickLocation, locationStatus);
            const save = document.createElement('button');
            save.type = 'submit';
            save.className = 'button button-primary button-small';
            save.textContent = 'Simpan';
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'button button-secondary button-small';
            cancel.textContent = 'Batal';
            editForm.append(name, type, notes, locationControls, save, cancel);
            card.append(details, actions, editForm);
            let editedLocation = null;
            let locationPreviewMarker = null;

            edit.addEventListener('click', () => {
                details.hidden = true;
                actions.hidden = true;
                editForm.hidden = false;
                name.focus();
            });
            pickLocation.addEventListener('click', () => {
                waypointLocationPicker = (latlng) => {
                    editedLocation = { latitude: latlng.lat, longitude: latlng.lng };
                    locationStatus.textContent = `Lokasi baru dipilih · ${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`;
                    locationPreviewMarker?.remove();
                    const typeSequence = waypoints
                        .slice(0, waypointIndex + 1)
                        .filter((item) => item.waypoint_type === type.value)
                        .length;
                    locationPreviewMarker = L.marker([latlng.lat, latlng.lng], {
                        icon: waypointIcon(type.value, typeSequence),
                        title: `${name.value.trim() || waypoint.name} — lokasi baru`,
                        zIndexOffset: 1200,
                    }).addTo(waypointMarkers);
                    pickLocation.classList.remove('is-active');
                    map.getContainer().style.cursor = '';
                };
                pickLocation.classList.add('is-active');
                locationStatus.textContent = 'Klik posisi baru pada peta; tekan Simpan untuk menerapkan.';
                map.getContainer().style.cursor = 'crosshair';
            });
            cancel.addEventListener('click', () => {
                waypointLocationPicker = null;
                locationPreviewMarker?.remove();
                map.getContainer().style.cursor = '';
                renderWaypoints();
            });
            editForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                if (waypointLocationPicker) {
                    showMessage('Pilih lokasi baru di peta atau batalkan pemilihan sebelum menyimpan.', true);
                    return;
                }
                save.disabled = true;
                try {
                    const updates = { name: name.value.trim(), waypoint_type: type.value, notes: notes.value };
                    if (editedLocation) Object.assign(updates, editedLocation);
                    const response = await fetch(`${config.waypointsUrlTemplate.replace('__ROUTE_ID__', routeId)}/${waypoint.id}`, {
                        method: 'PATCH',
                        credentials: 'same-origin',
                        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrfToken },
                        body: JSON.stringify(updates),
                    });
                    const result = await response.json().catch(() => ({}));
                    if (!response.ok) {
                        const validationMessage = Object.values(result.errors ?? {}).flat()[0];
                        throw new Error(validationMessage ?? result.message ?? 'Titik gagal diperbarui.');
                    }
                    waypoints = waypoints.map((item) => item.id === waypoint.id ? result : item);
                    locationPreviewMarker?.remove();
                    map.getContainer().style.cursor = '';
                    render();
                    showMessage('Titik penting diperbarui.');
                } catch (error) {
                    showMessage(error.message || 'Titik gagal diperbarui.', true);
                    save.disabled = false;
                }
            });
            remove.addEventListener('click', async () => {
                if (!window.confirm(`Hapus titik “${waypoint.name}”?`)) return;
                remove.disabled = true;
                try {
                    const response = await fetch(`${config.waypointsUrlTemplate.replace('__ROUTE_ID__', routeId)}/${waypoint.id}`, {
                        method: 'DELETE', credentials: 'same-origin',
                        headers: { Accept: 'application/json', 'X-CSRF-TOKEN': csrfToken },
                    });
                    if (!response.ok) throw new Error('Titik gagal dihapus.');
                    waypoints = waypoints.filter((item) => item.id !== waypoint.id);
                    render();
                    showMessage('Titik penting dihapus.');
                } catch (error) {
                    showMessage(error.message || 'Titik gagal dihapus.', true);
                    remove.disabled = false;
                }
            });

            waypointList.append(card);
            const typeSequence = waypoints
                .slice(0, waypointIndex + 1)
                .filter((item) => item.waypoint_type === waypoint.waypoint_type)
                .length;
            L.marker([Number(waypoint.latitude), Number(waypoint.longitude)], {
                icon: waypointIcon(waypoint.waypoint_type, typeSequence),
                title: waypoint.name,
            }).addTo(waypointMarkers);
        });
    }

    function setRoutingStatus(text, isError = false) {
        routingStatus.textContent = text;
        routingStatus.classList.toggle('is-error', isError);
    }

    function setElevationMetrics(gain, loss) {
        elevationGainElement.textContent = gain !== null && gain !== undefined && Number.isFinite(Number(gain))
            ? `+${Math.round(Number(gain))} m`
            : '—';
        elevationLossElement.textContent = loss !== null && loss !== undefined && Number.isFinite(Number(loss))
            ? `−${Math.round(Number(loss))} m`
            : '—';
    }

    function clearElevation(messageText = 'Gambar rute untuk melihat perkiraan tanjakan dan turunan.') {
        elevationProfile = [];
        setElevationMetrics(null, null);
        elevationStatus.textContent = messageText;
        elevationStatus.classList.remove('is-error');
        renderElevationChart(elevationChart, elevationProfile);
    }

    function scheduleElevationPreview(points) {
        if (elevationDebounceTimer) window.clearTimeout(elevationDebounceTimer);
        const requestGeneration = ++elevationRequestGeneration;
        const routePoints = normalizePoints(points);

        if (routePoints.length < 2) {
            elevationCalculationPending = false;
            trackPoints = routePoints;
            clearElevation();
            return;
        }

        trackPoints = routePoints;
        elevationCalculationPending = true;
        elevationProfile = [];
        setElevationMetrics(null, null);
        elevationStatus.textContent = 'Mengambil estimasi elevasi SRTM 30 m…';
        elevationStatus.classList.remove('is-error');
        renderElevationChart(elevationChart, elevationProfile);
        elevationDebounceTimer = window.setTimeout(
            () => loadElevationPreview(routePoints, requestGeneration),
            1200,
        );
    }

    async function loadElevationPreview(routePoints, requestGeneration) {
        elevationDebounceTimer = null;

        try {
            const response = await fetch(config.elevationUrl, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                },
                body: JSON.stringify({
                    route_points: routePoints.map(({ latitude, longitude, track_segment_index }) => ({
                        latitude,
                        longitude,
                        track_segment_index,
                    })),
                }),
            });
            const payload = await response.json().catch(() => ({}));

            if (requestGeneration !== elevationRequestGeneration) return;
            if (!response.ok) {
                if (response.status === 429) {
                    throw new Error('Permintaan estimasi elevasi terlalu sering. Tunggu sebentar, lalu coba lagi. Rute tetap bisa disimpan.');
                }

                const validationMessage = Object.values(payload.errors ?? {}).flat()[0];
                throw new Error(validationMessage ?? payload.message ?? 'Profil elevasi gagal dihitung.');
            }

            trackPoints = normalizePoints(payload.route_points ?? []);
            elevationProfile = Array.isArray(payload.profile) ? payload.profile : [];
            setElevationMetrics(payload.elevation_gain_meters, payload.elevation_loss_meters);
            elevationStatus.textContent = `Estimasi ${payload.elevation_source ?? 'SRTM 30 m'} · ${elevationProfile.length.toLocaleString('id-ID')} sampel medan`;
            elevationStatus.classList.remove('is-error');
            renderElevationChart(elevationChart, elevationProfile);
            render();
        } catch (error) {
            if (requestGeneration !== elevationRequestGeneration) return;

            elevationProfile = [];
            setElevationMetrics(null, null);
            elevationStatus.textContent = `${error.message} Rute tetap bisa disimpan tanpa estimasi elevasi.`;
            elevationStatus.classList.add('is-error');
            renderElevationChart(elevationChart, elevationProfile);
        } finally {
            if (requestGeneration === elevationRequestGeneration) elevationCalculationPending = false;
        }
    }

    function showStoredElevation() {
        const storedProfile = trackPoints
            .filter((point) => point.elevation_meters !== null && point.elevation_meters !== undefined
                && Number.isFinite(Number(point.elevation_meters))
                && Number.isFinite(Number(point.distance_from_start_meters)))
            .map((point) => ({
                distance_from_start_meters: Number(point.distance_from_start_meters),
                elevation_meters: Number(point.elevation_meters),
                track_segment_index: Number(point.track_segment_index ?? 0),
            }));

        if (storedProfile.length < 2) return false;

        elevationProfile = storedProfile;
        setElevationMetrics(config.elevationGainMeters, config.elevationLossMeters);
        elevationStatus.textContent = `Estimasi ${config.elevationSource ?? 'SRTM 30 m'} · tersimpan bersama rute`;
        renderElevationChart(elevationChart, elevationProfile);

        return true;
    }

    function cancelElevationPreview() {
        elevationRequestGeneration += 1;
        if (elevationDebounceTimer) window.clearTimeout(elevationDebounceTimer);
        elevationDebounceTimer = null;
        elevationCalculationPending = false;
    }

    function selectRouteCandidate(index) {
        const candidate = routeCandidates[index];
        if (!candidate) return;

        selectedRouteCandidate = index;
        trackPoints = normalizePoints(candidate.route_points);
        routedDistanceMeters = Number(candidate.distance_meters) || null;
        routeIsCurrent = true;
        render();
        scheduleElevationPreview(trackPoints);
        const maxSnapDistance = Math.max(0, ...lastSnapDistances);
        const snapNotice = maxSnapDistance > 50
            ? `Jalur siap. Titik terjauh tersambung ke jalan sekitar ${Math.round(maxSnapDistance)} m dari lokasi klik.`
            : `Jalur pejalan kaki siap (${(routedDistanceMeters / 1000).toFixed(1)} km).`;
        const routeGuidance = routeCandidates.length === 1
            ? ' Layanan hanya memberi satu pilihan; tambahkan titik kontrol di jalan yang diinginkan untuk mengarahkan jalur.'
            : '';
        setRoutingStatus(`${snapNotice}${routeGuidance}`);
    }

    let selectedRouteCandidate = 0;
    let lastSnapDistances = [];

    async function calculateRoadRoute(requestGeneration) {
        if (requestGeneration !== routeRequestGeneration || routingMode !== 'foot') return;
        if (roadRequestInFlight) {
            roadRequestPending = true;
            return;
        }

        roadRequestInFlight = true;

        try {
            const response = await fetch(config.previewUrl, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                },
                body: JSON.stringify({
                    control_points: controlPoints.map(({ latitude, longitude }) => ({ latitude, longitude })),
                }),
            });
            const payload = await response.json().catch(() => ({}));

            if (requestGeneration !== routeRequestGeneration) return;
            if (!response.ok) {
                if (response.status === 429) {
                    throw new Error('Permintaan jalur terlalu sering. Tunggu sebentar, lalu coba lagi.');
                }

                const validationMessage = Object.values(payload.errors ?? {}).flat()[0];
                throw new Error(validationMessage ?? payload.message ?? 'Jalur pejalan kaki gagal dihitung.');
            }

            routeCandidates = (Array.isArray(payload.routes) ? payload.routes : []).filter((candidate) =>
                Array.isArray(candidate.route_points) && candidate.route_points.length >= 2,
            );
            lastSnapDistances = (Array.isArray(payload.snap_distances_meters) ? payload.snap_distances_meters : [])
                .map(Number)
                .filter(Number.isFinite);
            selectedRouteCandidate = 0;

            if (routeCandidates.length === 0) throw new Error('Layanan tidak mengembalikan geometri rute yang bisa ditampilkan.');

            selectRouteCandidate(0);
            if (routeCandidates.length > 1) {
                const maxSnapDistance = Math.max(0, ...lastSnapDistances);
                const snapNotice = maxSnapDistance > 50
                    ? ` Titik terjauh tersambung sekitar ${Math.round(maxSnapDistance)} m dari lokasi klik.`
                    : '';
                setRoutingStatus(`${routeCandidates.length} pilihan jalur tersedia. Pilih yang paling sesuai.${snapNotice}`);
            }
        } catch (error) {
            if (requestGeneration !== routeRequestGeneration) return;

            routeIsCurrent = false;
            routedDistanceMeters = null;
            routeCandidates = [];
            render();
            setRoutingStatus(`${error.message} Garis putus-putus hanya pratinjau langsung; rute belum siap disimpan.`, true);
        } finally {
            roadRequestInFlight = false;

            if (roadRequestPending) {
                roadRequestPending = false;

                if (routingMode === 'foot' && controlPoints.length >= 2) {
                    const latestRequestGeneration = routeRequestGeneration;
                    routeDebounceTimer = window.setTimeout(
                        () => calculateRoadRoute(latestRequestGeneration),
                        600,
                    );
                }
            }
        }
    }

    function scheduleRoadRoute() {
        cancelElevationPreview();
        clearElevation('Menunggu jalur selesai dihitung sebelum mengambil elevasi.');
        if (routeDebounceTimer) window.clearTimeout(routeDebounceTimer);
        const requestGeneration = ++routeRequestGeneration;
        routeIsCurrent = false;
        routedDistanceMeters = null;
        routeCandidates = [];
        alternativesContainer.hidden = true;
        render();

        if (controlPoints.length < 2) {
            roadRequestPending = false;
            setRoutingStatus('Tambahkan minimal dua titik kontrol untuk mengikuti jalan.');
            return;
        }

        setRoutingStatus('Menghitung jalur pejalan kaki…');
        routeDebounceTimer = window.setTimeout(() => calculateRoadRoute(requestGeneration), 600);
    }

    followRoadsToggle.addEventListener('change', () => {
        if (followRoadsToggle.checked && controlPoints.length > 40) {
            followRoadsToggle.checked = false;
            setRoutingStatus('Ikuti jalan dibatasi 40 titik kontrol per permintaan. Kurangi titik atau lanjutkan dengan garis langsung.', true);
            return;
        }

        routingMode = followRoadsToggle.checked ? 'foot' : 'direct';
        routeRequestGeneration += 1;
        if (routeDebounceTimer) window.clearTimeout(routeDebounceTimer);
        routeDebounceTimer = null;
        routeCandidates = [];
        alternativesContainer.hidden = true;

        if (routingMode === 'foot') {
            scheduleRoadRoute();
        } else {
            roadRequestPending = false;
            routeIsCurrent = true;
            trackPoints = controlPoints.map((point) => ({ ...point }));
            routedDistanceMeters = null;
            render();
            scheduleElevationPreview(trackPoints);
            setRoutingStatus('Garis lurus antar titik kontrol.');
        }
    });

    function stopLocationSearch(statusMessage, isError = false) {
        if (!locationWatchActive) return;

        locationWatchActive = false;
        if (locationWatchTimer) window.clearTimeout(locationWatchTimer);
        locationWatchTimer = null;
        map.stopLocate();
        locateButton.disabled = false;
        locateButton.textContent = '◎ Lokasi saya';
        showMessage(statusMessage, isError);
    }

    map.on('locationfound', (event) => {
        if (!locationWatchActive || !Number.isFinite(event.accuracy)) return;

        if (!centeredDuringLocationSearch) {
            map.setView(event.latlng, Math.max(map.getZoom(), 15), { animate: true });
            centeredDuringLocationSearch = true;
        }

        if (event.accuracy < bestLocationAccuracy) {
            bestLocationAccuracy = event.accuracy;

            if (userLocationMarker) map.removeLayer(userLocationMarker);
            if (userAccuracyCircle) map.removeLayer(userAccuracyCircle);

            userAccuracyCircle = L.circle(event.latlng, {
                radius: event.accuracy,
                color: '#3478d4',
                weight: 1,
                fillColor: '#3478d4',
                fillOpacity: 0.1,
                interactive: false,
            }).addTo(map);

            userLocationMarker = L.marker(event.latlng, {
                interactive: false,
                icon: L.divIcon({
                    className: 'user-location-marker-shell',
                    html: '<span class="user-location-marker"></span>',
                    iconSize: [22, 22],
                    iconAnchor: [11, 11],
                }),
            }).addTo(map);

            map.panTo(event.latlng, { animate: true });
        }

        if (bestLocationAccuracy <= 50) {
            stopLocationSearch(`Posisi ditemukan (akurasi sekitar ±${Math.round(bestLocationAccuracy)} m). Tidak disimpan sebagai titik rute.`);
        } else {
            showMessage(`Posisi terbaik sementara: akurasi sekitar ±${Math.round(bestLocationAccuracy)} m. Sedang mencari fix yang lebih baik…`);
        }
    });

    map.on('locationerror', (event) => {
        const errorMessages = {
            1: 'Izin lokasi ditolak. Izinkan akses lokasi di browser, lalu coba lagi.',
            2: 'Posisi belum tersedia. Pastikan layanan lokasi perangkat aktif.',
            3: 'Pencarian lokasi terlalu lama. Coba lagi.',
        };

        stopLocationSearch(errorMessages[event.code] ?? 'Lokasi tidak dapat ditemukan. Coba lagi.', true);
    });

    locateButton.addEventListener('click', () => {
        bestLocationAccuracy = Number.POSITIVE_INFINITY;
        centeredDuringLocationSearch = false;
        locationWatchActive = true;
        locateButton.disabled = true;
        locateButton.textContent = 'Mencari lokasi…';
        showMessage('Meminta posisi perangkat. Mencari hasil terbaik hingga 12 detik…');

        map.locate({
            setView: false,
            watch: true,
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0,
        });

        locationWatchTimer = window.setTimeout(() => {
            if (Number.isFinite(bestLocationAccuracy)) {
                const accuracy = Math.round(bestLocationAccuracy);
                const warning = accuracy > 250
                    ? ' Sumber lokasi perangkat masih cukup kasar; geser peta secara manual untuk mengoreksi.'
                    : '';
                stopLocationSearch(`Posisi terbaik ditemukan (akurasi sekitar ±${accuracy} m).${warning} Posisi ini tidak disimpan sebagai titik rute.`);
            } else {
                stopLocationSearch('Belum mendapat posisi dari perangkat. Coba lagi atau cek izin dan layanan lokasi.', true);
            }
        }, 12000);
    });

    async function saveSelectedWaypoint() {
        if (!routeId || !selectedWaypointPosition || !waypointName.value.trim() || waypointSaveInProgress) return;
        waypointSaveInProgress = true;
        retryWaypointButton.hidden = true;
        pickWaypointButton.disabled = true;
        waypointHelp.classList.remove('is-error');
        waypointHelp.textContent = 'Menyimpan titik penting…';

        const distanceFromStart = distanceAlongTrackForPosition(visibleTrack(), selectedWaypointPosition);

        try {
            const response = await fetch(config.waypointsUrlTemplate.replace('__ROUTE_ID__', routeId), {
                method: 'POST',
                credentials: 'same-origin',
                headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrfToken },
                body: JSON.stringify({
                    name: waypointName.value.trim(),
                    waypoint_type: waypointType.value,
                    notes: waypointNotes.value.trim() || null,
                    latitude: selectedWaypointPosition.latitude,
                    longitude: selectedWaypointPosition.longitude,
                    distance_meters: distanceFromStart,
                }),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) {
                const validationMessage = Object.values(result.errors ?? {}).flat()[0];
                throw new Error(validationMessage ?? result.message ?? 'Titik gagal disimpan.');
            }

            waypoints.push(result);
            waypointName.value = '';
            waypointNotes.value = '';
            waypointSelection.textContent = 'Isi nama untuk menambah titik lain';
            waypointHelp.textContent = 'Titik berhasil disimpan otomatis bersama rute.';
            selectedWaypointPosition = null;
            waypointPreviewMarker = null;
            render();
            showMessage('Titik penting tersimpan.');
        } catch (error) {
            waypointHelp.textContent = `${error.message || 'Titik gagal disimpan.'} Marker tetap ditampilkan; coba simpan lagi.`;
            waypointHelp.classList.add('is-error');
            retryWaypointButton.hidden = false;
        } finally {
            waypointSaveInProgress = false;
            pickWaypointButton.disabled = !routeId || !waypointName.value.trim();
        }
    }

    map.on('click', (event) => {
        if (waypointLocationPicker) {
            const applyLocation = waypointLocationPicker;
            waypointLocationPicker = null;
            applyLocation(event.latlng);
            return;
        }

        if (selectingWaypoint) {
            selectedWaypointPosition = {
                latitude: event.latlng.lat,
                longitude: event.latlng.lng,
            };
            selectingWaypoint = false;
            waypointPreviewMarker?.remove();
            waypointPreviewMarker = L.marker(
                [selectedWaypointPosition.latitude, selectedWaypointPosition.longitude],
                {
                    icon: waypointIcon(
                        waypointType.value,
                        waypoints.filter((waypoint) => waypoint.waypoint_type === waypointType.value).length + 1,
                    ),
                    title: 'Pratinjau titik penting — belum disimpan',
                    zIndexOffset: 1000,
                },
            ).addTo(waypointMarkers);
            pickWaypointButton.classList.remove('is-active');
            waypointSelection.textContent = `Lokasi dipilih · ${event.latlng.lat.toFixed(5)}, ${event.latlng.lng.toFixed(5)}`;
            waypointHelp.classList.remove('is-error');
            waypointHelp.textContent = 'Marker terlihat di peta. Titik sedang disimpan otomatis…';
            saveSelectedWaypoint();
            return;
        }

        if (routingMode === 'foot' && controlPoints.length >= 40) {
            setRoutingStatus('Ikuti jalan dibatasi 40 titik kontrol per permintaan. Matikan Ikuti jalan untuk menambah titik dengan garis langsung.', true);
            return;
        }

        controlPoints.push({
            latitude: event.latlng.lat,
            longitude: event.latlng.lng,
            elevation_meters: null,
            track_segment_index: 0,
        });
        if (controlPoints.length === 1) {
            map.setView(event.latlng, Math.max(map.getZoom(), 13));
        }

        if (routingMode === 'foot') scheduleRoadRoute();
        else {
            render();
            scheduleElevationPreview(controlPoints);
        }
    });

    if (pickWaypointButton && retryWaypointButton) {
        pickWaypointButton.addEventListener('click', () => {
            if (!routeId) return;
            if (!waypointName.value.trim()) {
                waypointHelp.textContent = 'Isi nama titik terlebih dahulu.';
                waypointHelp.classList.add('is-error');
                waypointName.focus();
                return;
            }
            if (visibleTrack().length < 2) {
                showMessage('Buat dan simpan lintasan terlebih dahulu sebelum menambahkan titik penting.', true);
                return;
            }
            waypointPreviewMarker?.remove();
            waypointPreviewMarker = null;
            selectingWaypoint = true;
            selectedWaypointPosition = null;
            pickWaypointButton.classList.add('is-active');
            waypointSelection.textContent = 'Klik lokasi titik penting pada peta.';
            waypointHelp.classList.remove('is-error');
            waypointHelp.textContent = 'Klik peta sekali; marker langsung ditambahkan dan disimpan.';
        });

        waypointName.addEventListener('input', () => {
            pickWaypointButton.disabled = !routeId || waypointSaveInProgress || !waypointName.value.trim();
        });

        retryWaypointButton.addEventListener('click', saveSelectedWaypoint);
    }

    undoButton.addEventListener('click', () => {
        controlPoints.pop();
        if (routingMode === 'foot') scheduleRoadRoute();
        else {
            render();
            scheduleElevationPreview(controlPoints);
        }
        message.textContent = 'Titik kontrol terakhir dihapus. Perubahan tersimpan setelah kamu menekan Simpan.';
        message.classList.remove('is-error');
    });

    clearButton.addEventListener('click', () => {
        controlPoints = [];
        trackPoints = [];
        if (routingMode === 'foot') scheduleRoadRoute();
        else {
            render();
            scheduleElevationPreview(controlPoints);
        }
        message.textContent = 'Semua titik kontrol dihapus dari rancangan ini.';
        message.classList.remove('is-error');
    });

    const saveRoute = async (exportAfterSave = false) => {
        message.textContent = '';
        message.classList.remove('is-error');

        if (!nameInput.value.trim()) {
            nameInput.focus();
            showMessage('Isi nama rute terlebih dahulu.', true);
            return;
        }

        if (controlPoints.length < 2) {
            showMessage('Tambahkan minimal dua titik kontrol pada peta.', true);
            return;
        }

        if (routingMode === 'foot' && (!routeIsCurrent || trackPoints.length < 2)) {
            showMessage('Tunggu sampai jalur mengikuti jalan selesai dihitung. Jika layanan belum tersedia, matikan opsi Ikuti jalan untuk menyimpan garis langsung.', true);
            return;
        }

        let savedWithoutElevation = false;
        if (elevationCalculationPending) {
            saveButton.disabled = true;
            saveExportButton.disabled = true;
            showMessage('Menunggu estimasi elevasi sebentar sebelum menyimpan…');
            const waitUntil = Date.now() + 12000;
            while (elevationCalculationPending && Date.now() < waitUntil) {
                await new Promise((resolve) => window.setTimeout(resolve, 100));
            }

            if (elevationCalculationPending) {
                cancelElevationPreview();
                savedWithoutElevation = true;
                elevationStatus.textContent = 'Estimasi elevasi belum tersedia. Rute tetap bisa disimpan tanpa data elevasi.';
                elevationStatus.classList.add('is-error');
                renderElevationChart(elevationChart, []);
                showMessage('Layanan elevasi lambat; rute tetap disimpan tanpa elevasi.');
            }
        }

        const submittedTrack = trackPoints.length >= 2 ? trackPoints : controlPoints;
        const payload = {
            name: nameInput.value.trim(),
            routing_mode: routingMode,
            control_points: controlPoints.map(({ latitude, longitude }) => ({ latitude, longitude })),
            route_points: submittedTrack.map(({ latitude, longitude, elevation_meters, track_segment_index }) => ({
                latitude,
                longitude,
                elevation_meters,
                track_segment_index,
            })),
        };

        if (raceDateInput?.value && raceTimeInput?.value) {
            const targetPace = Number(racePaceInput.value) || 0;
            const checkpointIntervalMeters = Math.round((Number(raceIntervalInput.value) || 0) * 1000);
            payload.race_plan = {
                start_at: `${raceDateInput.value}T${raceTimeInput.value}`,
                timezone: raceTimezoneInput?.value || 'Asia/Jakarta',
                target_pace_seconds_per_km: targetPace,
                pace_variability_percent: Number(raceVariabilityInput?.value) || 0,
                checkpoint_interval_meters: checkpointIntervalMeters,
                stops: [...editor.querySelectorAll('[data-editor-race-stop]:checked')].map((checkbox) => {
                    const row = checkbox.closest('[data-editor-race-stop-row]');
                    return {
                        waypoint_id: Number(checkbox.value),
                        stop_duration_seconds: Math.round((Number(row?.querySelector('[data-editor-race-stop-minutes]')?.value) || 0) * 60),
                    };
                }),
            };
        }

        saveButton.disabled = true;
        saveExportButton.disabled = true;
        saveButton.textContent = 'Menyimpan…';
        saveExportButton.textContent = exportAfterSave ? 'Menyimpan & menyiapkan…' : 'Simpan & unduh GPX Rute';

        try {
            const isEditing = config.mode === 'edit';
            const response = await fetch(isEditing ? config.updateUrl : config.storeUrl, {
                method: isEditing ? 'PATCH' : 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                },
                body: JSON.stringify(payload),
            });
            const result = await response.json().catch(() => ({}));

            if (!response.ok) {
                const validationMessage = Object.values(result.errors ?? {}).flat()[0];
                throw new Error(validationMessage ?? result.message ?? 'Rute gagal disimpan. Coba lagi.');
            }

            const savedRouteId = result.id ?? (config.updateUrl ? config.updateUrl.split('/').pop() : null);
            if (!savedRouteId) throw new Error('Rute tersimpan, tetapi ID rute tidak ditemukan.');

            if (!exportAfterSave) {
                const savedMessage = savedWithoutElevation
                    ? 'Rute berhasil disimpan. Estimasi elevasi belum tersedia.'
                    : 'Rute berhasil disimpan.';
                try {
                    sessionStorage.setItem(routeSaveToastKey, savedMessage);
                } catch {
                    // Continue with navigation if session storage is unavailable.
                }
                window.location.assign(config.showUrlTemplate.replace('__ROUTE_ID__', savedRouteId));
                return;
            }

            config.mode = 'edit';
            routeId = String(savedRouteId);
            config.updateUrl = config.updateUrlTemplate.replace('__ROUTE_ID__', routeId);
            if (pickWaypointButton && retryWaypointButton) {
                pickWaypointButton.disabled = !waypointName.value.trim();
                retryWaypointButton.hidden = true;
            }

            const exportUrl = config.gpxUrlTemplate.replace('__ROUTE_ID__', routeId);
            const exportResponse = await fetch(exportUrl, {
                headers: { Accept: 'application/gpx+xml' },
                credentials: 'same-origin',
            });

            if (!exportResponse.ok) {
                const exportError = await exportResponse.json().catch(() => ({}));
                throw new Error(exportError.message ?? 'Rute tersimpan, tetapi file GPX gagal diunduh. Coba lagi.');
            }

            const disposition = exportResponse.headers.get('Content-Disposition') ?? '';
            const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] ?? 'rute.gpx';
            const fileUrl = URL.createObjectURL(await exportResponse.blob());
            const downloadLink = document.createElement('a');
            downloadLink.href = fileUrl;
            downloadLink.download = filename;
            document.body.append(downloadLink);
            downloadLink.click();
            downloadLink.remove();
            window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);

            const successMessage = savedWithoutElevation
                ? 'Rute tersimpan dan GPX diunduh tanpa data elevasi karena layanan belum merespons.'
                : 'Rute tersimpan dan GPX Rute berhasil diunduh.';
            showMessage(successMessage);
            showAppToast(successMessage);
        } catch (error) {
            showMessage(error.message || 'Terjadi kendala saat menyimpan rute.', true);
            showAppToast(error.message || 'Rute gagal disimpan.', true);
        } finally {
            saveButton.disabled = false;
            saveExportButton.disabled = false;
            saveButton.textContent = config.mode === 'edit' ? 'Simpan perubahan' : 'Simpan rute';
            saveExportButton.textContent = 'Simpan & unduh GPX Rute';
        }
    };

    saveButton.addEventListener('click', () => saveRoute());
    saveExportButton.addEventListener('click', () => saveRoute(true));

    [raceDateInput, raceTimeInput, racePaceInput, raceVariabilityInput, raceIntervalInput].forEach((input) => {
        input?.addEventListener('input', updateRacePlanPreview);
        input?.addEventListener('change', updateRacePlanPreview);
    });
    editor.querySelectorAll('[data-editor-race-stop], [data-editor-race-stop-minutes]').forEach((input) => {
        input.addEventListener('input', updateRacePlanPreview);
        input.addEventListener('change', updateRacePlanPreview);
    });

    function showMessage(text, isError = false) {
        message.textContent = text;
        message.classList.toggle('is-error', isError);
    }

    const bounds = L.latLngBounds(
        [...trackPoints, ...controlPoints, ...waypoints].map((point) => [Number(point.latitude), Number(point.longitude)]),
    );
    if (bounds.isValid()) map.fitBounds(bounds.pad(0.18), { maxZoom: 15 });

    render();
    if (!showStoredElevation()) {
        const initialElevationPoints = trackPoints.length >= 2 ? trackPoints : controlPoints;
        if (initialElevationPoints.length >= 2) scheduleElevationPreview(initialElevationPoints);
    }
    window.setTimeout(() => map.invalidateSize(), 0);
}

function initializeLocationSearch(map, config) {
    const form = document.querySelector('[data-location-search]');
    if (!form) return;

    const input = form.querySelector('#location-query');
    const searchButton = form.querySelector('[data-location-search-button]');
    const resultsContainer = form.querySelector('[data-location-search-results]');
    const status = form.querySelector('[data-location-search-status]');
    input.addEventListener('input', () => {
        resultsContainer.hidden = true;
        resultsContainer.replaceChildren();
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        const query = input.value.trim();
        if (query.length < 2) {
            status.textContent = 'Ketik minimal dua karakter untuk mencari.';
            status.classList.add('is-error');
            input.focus();
            return;
        }

        const url = new URL(config.searchUrl, window.location.origin);
        url.searchParams.set('q', query);
        searchButton.disabled = true;
        searchButton.textContent = 'Mencari…';
        status.textContent = 'Sedang mencari lokasi…';
        status.classList.remove('is-error');
        resultsContainer.hidden = true;
        resultsContainer.replaceChildren();

        try {
            const response = await fetch(url, {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            });
            const payload = await response.json().catch(() => ({}));

            if (!response.ok) {
                const validationMessage = Object.values(payload.errors ?? {}).flat()[0];
                throw new Error(validationMessage ?? payload.message ?? 'Pencarian gagal. Coba lagi.');
            }

            const results = payload.results ?? [];
            if (results.length === 0) {
                status.textContent = 'Lokasi tidak ditemukan. Coba nama daerah yang lebih spesifik.';
                return;
            }

            results.forEach((result) => {
                const option = document.createElement('button');
                option.type = 'button';
                option.className = 'location-result';
                option.setAttribute('role', 'option');

                const title = document.createElement('strong');
                title.textContent = result.label.split(',')[0];

                const detail = document.createElement('small');
                detail.textContent = result.label;

                option.append(title, detail);
                option.addEventListener('click', () => {
                    selectSearchResult(map, result);
                    input.value = result.label.split(',')[0];
                    resultsContainer.hidden = true;
                    status.textContent = `Peta dipindahkan ke ${result.label}. Lokasi ini tidak disimpan sebagai titik rute.`;
                    status.classList.remove('is-error');
                });

                resultsContainer.append(option);
            });

            resultsContainer.hidden = false;
            status.textContent = `${results.length} hasil ditemukan. Pilih salah satu untuk memindahkan peta.`;
        } catch (error) {
            status.textContent = error.message || 'Layanan pencarian lokasi sedang tidak tersedia.';
            status.classList.add('is-error');
        } finally {
            searchButton.disabled = false;
            searchButton.textContent = 'Cari';
        }
    });
}

function selectSearchResult(map, result) {
    const latitude = Number(result.latitude);
    const longitude = Number(result.longitude);
    const box = Array.isArray(result.bounding_box) ? result.bounding_box.map(Number) : [];
    const broadPlaceTypes = new Set(['country', 'state', 'province', 'region', 'continent']);

    if (box.length === 4 && box.every(Number.isFinite)) {
        const [south, north, west, east] = box;
        const bounds = L.latLngBounds([south, west], [north, east]);

        if (bounds.isValid()) {
            if (!broadPlaceTypes.has(result.place_type)) {
                map.setView([latitude, longitude], 10, { animate: true });
            } else {
                map.fitBounds(bounds.pad(0.08), { maxZoom: 15, animate: true });
            }

            return;
        }
    }

    map.setView([latitude, longitude], 14, { animate: true });
}

function formatRaceDuration(seconds) {
    const totalSeconds = Math.max(0, Math.round(Number(seconds) || 0));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);

    if (hours > 0) return `${hours} jam ${minutes} menit`;
    if (minutes > 0) return `${minutes} menit`;
    return `${totalSeconds} detik`;
}

function formatRaceTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';

    return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(date);
}

function initializeRacePlan(config) {
    const form = document.querySelector('[data-race-plan-form]');
    if (!form || !config.racePlanUrl) return;

    const message = form.querySelector('[data-race-plan-message]');
    const saveButton = form.querySelector('[data-race-plan-save]');
    const deleteButton = form.querySelector('[data-race-plan-delete]');
    const paceInput = form.elements.target_pace_seconds_per_km;
    const paceLabel = form.querySelector('[data-race-pace-label]');
    const variabilityInput = form.elements.pace_variability_percent;
    const variabilityLabel = form.querySelector('[data-race-variability-label]');
    const simulationDownload = document.querySelector('[data-race-plan-simulation-download]');
    const estimatePanel = document.querySelector('[data-race-plan-estimate]');
    const summary = document.querySelector('[data-race-plan-summary]');
    const totalLabel = document.querySelector('[data-race-plan-total]');
    const scheduleBody = document.querySelector('[data-race-plan-schedule]');

    const setMessage = (text, isError = false) => {
        message.textContent = text;
        message.classList.toggle('is-error', isError);
    };

    const updatePaceLabel = () => {
        const paceSeconds = Number(paceInput.value) || 0;
        paceLabel.value = `${Math.floor(paceSeconds / 60)}:${String(paceSeconds % 60).padStart(2, '0')} min/km`;
        paceLabel.textContent = paceLabel.value;
    };

    const updateVariabilityLabel = () => {
        if (variabilityLabel) variabilityLabel.textContent = `${Number(variabilityInput.value) || 0}%`;
    };

    paceInput.addEventListener('input', updatePaceLabel);
    variabilityInput?.addEventListener('input', updateVariabilityLabel);
    updatePaceLabel();
    updateVariabilityLabel();

    const renderEstimate = (payload) => {
        const estimate = payload?.estimate;
        if (!estimate || !Array.isArray(estimate.schedule)) return;

        estimatePanel.hidden = false;
        summary.replaceChildren();
        [
            ['Waktu bergerak', formatRaceDuration(estimate.estimated_moving_time_seconds)],
            ['Waktu berhenti', formatRaceDuration(estimate.estimated_stop_time_seconds)],
            ['Total estimasi', formatRaceDuration(estimate.estimated_total_time_seconds)],
        ].forEach(([label, value]) => {
            const item = document.createElement('article');
            const title = document.createElement('span');
            title.textContent = label;
            const strong = document.createElement('strong');
            strong.textContent = value;
            item.append(title, strong);
            summary.append(item);
        });

        const finish = estimate.schedule.find((item) => item.kind === 'finish');
        totalLabel.hidden = !finish;
        totalLabel.textContent = finish ? `Estimasi finis ${formatRaceTime(finish.arrival_at)}` : '';
        scheduleBody.replaceChildren();
        let checkpointIndex = 0;

        estimate.schedule.forEach((item) => {
            const row = document.createElement('tr');
            const point = document.createElement('td');
            if (item.kind === 'finish') {
                point.textContent = 'Finis';
            } else if (item.kind === 'checkpoint') {
                checkpointIndex += 1;
                point.textContent = `CP ${checkpointIndex}`;
            } else {
                point.textContent = item.name || 'Titik berhenti';
            }

            const distance = document.createElement('td');
            distance.textContent = formatRouteDistance(item.distance_meters);
            const arrival = document.createElement('td');
            arrival.textContent = formatRaceTime(item.arrival_at);
            const departure = document.createElement('td');
            departure.textContent = formatRaceTime(item.departure_at);
            const stop = document.createElement('td');
            const stopNames = (item.stops ?? []).map((plannedStop) =>
                `${plannedStop.name}: ${formatRaceDuration(plannedStop.duration_seconds)}`
            );
            stop.textContent = stopNames.length > 0 ? stopNames.join(', ') : '—';
            row.append(point, distance, arrival, departure, stop);
            scheduleBody.append(row);
        });
    };

    const loadEstimate = async () => {
        const response = await fetch(config.racePlanUrl, {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
        });
        if (response.status === 404) return;
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message ?? 'Race plan gagal dimuat.');
        renderEstimate(payload);
    };

    if (form.dataset.racePlanExists === 'true') {
        loadEstimate().catch((error) => setMessage(error.message, true));
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        saveButton.disabled = true;
        setMessage('Menyimpan race plan dan menghitung estimasi…');

        const intervalKm = Number(form.elements.checkpoint_interval_km.value);
        const stops = [...form.querySelectorAll('[data-race-stop-waypoint]:checked')].map((checkbox) => {
            const row = checkbox.closest('.race-plan-stop-row');
            const durationMinutes = Number(row.querySelector('[data-race-stop-minutes]').value);
            return {
                waypoint_id: Number(checkbox.value),
                stop_duration_seconds: Math.round(durationMinutes * 60),
            };
        });
        const payload = {
            start_at: `${form.elements.start_date.value}T${form.elements.start_time.value}`,
            timezone: form.elements.timezone.value,
            target_pace_seconds_per_km: Number(paceInput.value),
            pace_variability_percent: Number(variabilityInput.value) || 0,
            checkpoint_interval_meters: Math.round(intervalKm * 1000),
            stops,
        };

        try {
            const exists = form.dataset.racePlanExists === 'true';
            const response = await fetch(config.racePlanUrl, {
                method: exists ? 'PUT' : 'POST',
                credentials: 'same-origin',
                headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrfToken },
                body: JSON.stringify(payload),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) {
                const validationMessage = Object.values(result.errors ?? {}).flat()[0];
                throw new Error(validationMessage ?? result.message ?? 'Race plan gagal disimpan.');
            }

            form.dataset.racePlanExists = 'true';
            if (simulationDownload) simulationDownload.hidden = false;
            saveButton.textContent = 'Perbarui race plan';
            deleteButton.hidden = false;
            deleteButton.disabled = false;
            renderEstimate(result);
            setMessage('Race plan tersimpan. Variasi pace disimulasikan; estimasi belum menyesuaikan medan.');
        } catch (error) {
            setMessage(error.message || 'Race plan gagal disimpan.', true);
        } finally {
            saveButton.disabled = false;
        }
    });

    deleteButton.addEventListener('click', async () => {
        if (!window.confirm('Hapus race plan untuk rute ini?')) return;
        deleteButton.disabled = true;
        setMessage('Menghapus race plan…');

        try {
            const response = await fetch(config.racePlanUrl, {
                method: 'DELETE',
                credentials: 'same-origin',
                headers: { Accept: 'application/json', 'X-CSRF-TOKEN': csrfToken },
            });
            if (!response.ok) {
                const result = await response.json().catch(() => ({}));
                throw new Error(result.message ?? 'Race plan gagal dihapus.');
            }

            form.dataset.racePlanExists = 'false';
            form.reset();
            form.elements.start_date.value = '';
            form.elements.start_time.value = '';
            form.elements.timezone.value = 'Asia/Jakarta';
            paceInput.value = '360';
            updatePaceLabel();
            if (variabilityInput) variabilityInput.value = '0';
            updateVariabilityLabel();
            form.elements.checkpoint_interval_km.value = '5';
            form.querySelectorAll('[data-race-stop-waypoint]').forEach((checkbox) => {
                checkbox.checked = false;
            });
            deleteButton.hidden = true;
            saveButton.textContent = 'Simpan race plan';
            if (simulationDownload) simulationDownload.hidden = true;
            estimatePanel.hidden = true;
            totalLabel.hidden = true;
            setMessage('Race plan dihapus.');
        } catch (error) {
            setMessage(error.message || 'Race plan gagal dihapus.', true);
            deleteButton.disabled = false;
        }
    });
}

function initializeRouteViewer() {
    const mapElement = document.getElementById('route-viewer-map');
    const config = window.routeViewerConfig;

    if (!mapElement || !config) return;

    const map = createMap(mapElement, config);
    const checkpointMarkers = L.layerGroup().addTo(map);
    const controlPoints = normalizePoints(config.controlPoints);
    const trackPoints = normalizePoints(config.routePoints);
    const visiblePoints = trackPoints.length > 0 ? trackPoints : controlPoints;
    const elevationChart = document.querySelector('[data-elevation-chart]');
    const elevationStatus = document.querySelector('[data-elevation-status]');
    const profile = trackPoints
        .filter((point) => point.elevation_meters !== null && point.elevation_meters !== undefined
            && Number.isFinite(Number(point.elevation_meters))
            && Number.isFinite(Number(point.distance_from_start_meters)))
        .map((point) => ({
            distance_from_start_meters: Number(point.distance_from_start_meters),
            elevation_meters: Number(point.elevation_meters),
            track_segment_index: Number(point.track_segment_index ?? 0),
        }));

    if (elevationChart) renderElevationChart(elevationChart, profile);
    if (elevationStatus && profile.length >= 2) {
        elevationStatus.textContent = `Estimasi ${config.elevationSource ?? 'SRTM 30 m'} · tersimpan bersama rute`;
    }

    splitTrackSegments(visiblePoints).forEach((segment) => {
        if (segment.length < 2) return;
        L.polyline(
            segment.map((point) => [point.latitude, point.longitude]),
            { color: '#3867ff', weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' },
        ).addTo(map);
    });

    controlPoints.forEach((point, index) => {
        L.marker([point.latitude, point.longitude], {
            icon: markerIcon(index, controlPoints.length),
            interactive: false,
        }).addTo(map);
    });

    const checkpointList = document.querySelector('[data-checkpoint-list]');
    const checkpointCount = document.querySelector('[data-checkpoint-count]');
    const showCheckpoints = (checkpoints) => {
        if (!checkpointList || !checkpointCount) return;
        checkpointMarkers.clearLayers();
        checkpointCount.textContent = checkpoints.length > 0
            ? `${Math.max(0, checkpoints.length - 1)} checkpoint · finis`
            : '0 checkpoint';
        checkpointList.replaceChildren();
        if (checkpoints.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'planning-empty';
            empty.textContent = 'Belum ada checkpoint karena lintasan belum memiliki jarak.';
            checkpointList.append(empty);
            return;
        }
        checkpoints.forEach((checkpoint, index) => {
            const item = document.createElement('span');
            item.className = 'checkpoint-chip';
            item.textContent = `${checkpoint.kind === 'finish' ? 'Finis' : `CP ${index + 1}`} · ${formatRouteDistance(checkpoint.distance_meters)}`;
            checkpointList.append(item);
            L.marker([Number(checkpoint.latitude), Number(checkpoint.longitude)], {
                icon: checkpointIcon(checkpoint, index),
                interactive: false,
                keyboard: false,
            }).addTo(checkpointMarkers);
        });
    };

    const showWaypoints = (items) => {
        const list = document.querySelector('[data-waypoint-list]');
        if (!list) return;
        list.replaceChildren();
        if (items.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'planning-empty';
            empty.textContent = 'Belum ada titik penting pada rute ini.';
            list.append(empty);
            return;
        }
        items.forEach((waypoint, waypointIndex) => {
            const card = document.createElement('article');
            card.className = 'waypoint-card';
            const details = document.createElement('div');
            details.className = 'waypoint-card-details';
            const title = document.createElement('strong');
            title.textContent = waypoint.name;
            const meta = document.createElement('span');
            meta.textContent = `${waypointTypeLabels[waypoint.waypoint_type] ?? 'Lainnya'}${waypoint.distance_meters !== null && waypoint.distance_meters !== undefined ? ` · ${formatRouteDistance(waypoint.distance_meters)}` : ''}`;
            details.append(title, meta);
            if (waypoint.notes) {
                const notes = document.createElement('p');
                notes.textContent = waypoint.notes;
                details.append(notes);
            }
            card.append(details);
            list.append(card);
            const typeSequence = items
                .slice(0, waypointIndex + 1)
                .filter((item) => item.waypoint_type === waypoint.waypoint_type)
                .length;
            L.marker([Number(waypoint.latitude), Number(waypoint.longitude)], {
                icon: waypointIcon(waypoint.waypoint_type, typeSequence),
                title: waypoint.name,
            }).addTo(map);
        });
    };

    showWaypoints(Array.isArray(config.waypoints) ? config.waypoints : []);
    const localCheckpoints = deriveCheckpoints(visiblePoints);
    showCheckpoints(localCheckpoints);
    if (config.checkpointsUrl) {
        fetch(config.checkpointsUrl, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
            .then((response) => response.ok ? response.json() : null)
            .then((payload) => {
                if (Array.isArray(payload?.checkpoints)) showCheckpoints(payload.checkpoints);
            })
            .catch(() => {});
    }

    initializeRacePlan(config);

    const mapPoints = [
        ...visiblePoints,
        ...(Array.isArray(config.waypoints) ? config.waypoints : []),
    ];
    const bounds = L.latLngBounds(mapPoints.map((point) => [Number(point.latitude), Number(point.longitude)]));
    if (bounds.isValid()) map.fitBounds(bounds.pad(0.18), { maxZoom: 15 });

    window.setTimeout(() => map.invalidateSize(), 0);
}

function initializeRouteList() {
    document.querySelectorAll('[data-delete-url]').forEach((button) => {
        button.addEventListener('click', async () => {
            if (!window.confirm('Hapus rute ini? Titik-titik yang terkait juga akan dihapus.')) return;

            button.disabled = true;

            try {
                const response = await fetch(button.dataset.deleteUrl, {
                    method: 'DELETE',
                    credentials: 'same-origin',
                    headers: {
                        Accept: 'application/json',
                        'X-CSRF-TOKEN': csrfToken,
                    },
                });

                if (!response.ok) throw new Error('Rute gagal dihapus. Coba lagi.');

                const card = button.closest('[data-route-card]');
                card?.remove();

                if (document.querySelectorAll('[data-route-card]').length === 0) {
                    window.location.reload();
                }
            } catch (error) {
                button.disabled = false;
                showToast(error.message || 'Terjadi kendala saat menghapus rute.');
            }
        });
    });
}

function showToast(message) {
    const toast = document.querySelector('[data-toast]');
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add('is-visible');
    window.setTimeout(() => toast.classList.remove('is-visible'), 4000);
}
