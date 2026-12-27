/* Главная страница: карта + список маршрутов */
const CATEGORY_COLORS = {
  'Отличный':      '#2e7d32',
  'Благоприятный': '#43a047',
  'Умеренный':     '#ef6c00',
  'Сложный':       '#c62828'
};

const state = {
  routes: [],
  layers: new Map(),       // id -> { layer, marker, route }
  previews: new Map(),     // id -> svg-разметка мини-трека
  activeCategory: 'all',
  filters: {
    district: 'all',
    length: 'all',
    difficulty: 'all',
    surface: 'all',
    sort: 'default'
  },
  map: null
};

document.addEventListener('DOMContentLoaded', init);

async function init() {
  const hasLeaflet = typeof L !== 'undefined';
  if (hasLeaflet) {
    try {
      initMap();
    } catch (err) {
      console.error('Не удалось инициализировать карту:', err);
    }
  } else {
    console.warn('Leaflet не загружен — карта недоступна, список маршрутов продолжит работать');
    showWarning('Карта временно недоступна: не загрузилась библиотека Leaflet. Список маршрутов и фильтры работают.');
  }

  bindFilterEvents();
  try {
    await loadRoutes();
    populateDistrictFilter();
    renderCards();
    renderStats();
    renderWinterSection();
  } catch (err) {
    console.error(err);
    document.getElementById('error-banner').hidden = false;
  } finally {
    const loading = document.getElementById('map-loading');
    if (loading) loading.hidden = true;
  }
}

function showWarning(message) {
  const banner = document.getElementById('warning-banner');
  if (!banner) return;
  banner.textContent = message;
  banner.hidden = false;
}

function initMap() {
  state.map = L.map('map', {
    zoomControl: true,
    scrollWheelZoom: true
  }).setView([56.30, 43.95], 12);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(state.map);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function extractLineCoords(geo) {
  try {
    const feature = geo.features[0];
    if (feature.geometry.type === 'LineString') return feature.geometry.coordinates;
    if (feature.geometry.type === 'MultiLineString') return feature.geometry.coordinates[0] || [];
  } catch (err) {
    /* ignore */
  }
  return [];
}

function createTrackPreview(geo) {
  const coords = extractLineCoords(geo);
  if (coords.length < 2) return '';

  const W = 120;
  const H = 56;
  const pad = 6;
  const lons = coords.map(p => p[0]);
  const lats = coords.map(p => p[1]);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const dx = maxLon - minLon;
  const dy = maxLat - minLat;
  if (dx === 0 && dy === 0) return '';

  const scale = Math.min(
    dx > 0 ? (W - pad * 2) / dx : Infinity,
    dy > 0 ? (H - pad * 2) / dy : Infinity
  );
  const usedW = dx * scale;
  const usedH = dy * scale;
  const ox = (W - usedW) / 2;
  const oy = (H - usedH) / 2;

  const points = coords.map(([lon, lat]) => {
    const x = ox + (lon - minLon) * scale;
    const y = H - oy - (lat - minLat) * scale;
    return [x.toFixed(1), y.toFixed(1)];
  });

  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]} ${p[1]}`).join(' ');
  const start = points[0];
  const end = points[points.length - 1];

  return (
    `<svg viewBox="0 0 ${W} ${H}" role="presentation" focusable="false">` +
      `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" ` +
      `stroke-linecap="round" stroke-linejoin="round"/>` +
      `<circle cx="${start[0]}" cy="${start[1]}" r="2.4" fill="currentColor"/>` +
      `<circle cx="${end[0]}" cy="${end[1]}" r="2.4" fill="#fff" stroke="currentColor" stroke-width="1.6"/>` +
    `</svg>`
  );
}

function routePopupHtml(route) {
  return (
    `<strong>${escapeHtml(route.name)}</strong><br>` +
    `${escapeHtml(route.length_km)} км · ${escapeHtml(route.category)}<br>` +
    `<em>${escapeHtml(route.district)}</em><br>` +
    `<a class="popup-link" href="route.html?id=${encodeURIComponent(route.id)}">Открыть маршрут →</a>`
  );
}

async function loadRoutes() {
  const res = await fetch('data/routes.json');
  if (!res.ok) throw new Error('routes.json: ' + res.status);
  const data = await res.json();
  state.routes = data.routes;

  // Загружаем геометрии параллельно, но ошибка одного файла не ломает остальные
  const results = await Promise.allSettled(
    state.routes.map(async route => {
      const response = await fetch(route.geometry_file);
      if (!response.ok) throw new Error(route.geometry_file + ': ' + response.status);
      return await response.json();
    })
  );

  const failedRoutes = [];

  results.forEach((result, index) => {
    const route = state.routes[index];
    if (result.status !== 'fulfilled') {
      console.warn('Не удалось загрузить геометрию маршрута', route.id, result.reason);
      failedRoutes.push(route.name || route.id);
      return;
    }

    const geo = result.value;
    const preview = createTrackPreview(geo);
    if (preview) state.previews.set(route.id, preview);

    if (typeof L === 'undefined' || !state.map) return;

    const color = CATEGORY_COLORS[route.category] || CATEGORY_COLORS['Благоприятный'];
    const popup = routePopupHtml(route);

    const layer = L.geoJSON(geo, {
      style: {
        color,
        weight: 5,
        opacity: 0.85,
        lineCap: 'round',
        lineJoin: 'round'
      },
      onEachFeature: (feature, lyr) => {
        lyr.bindPopup(popup);
        lyr.on('mouseover', () => lyr.setStyle({ weight: 8 }));
        lyr.on('mouseout', () => lyr.setStyle({ weight: 5 }));
      }
    });

    const coords = extractLineCoords(geo);
    let marker = null;
    if (coords.length) {
      const mid = coords[Math.floor(coords.length / 2)];
      const routeNumber = (route.id.match(/\d+/) || [index + 1])[0];
      const icon = L.divIcon({
        className: 'map-marker-wrap',
        html: `<div class="map-marker" style="--marker-color:${color}">${escapeHtml(routeNumber)}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
        popupAnchor: [0, -14]
      });
      marker = L.marker([mid[1], mid[0]], {
        icon,
        keyboard: true,
        title: route.name,
        riseOnHover: true
      });
      marker.bindPopup(popup);
      marker.bindTooltip(route.name, { direction: 'top', offset: [0, -14] });
      marker.on('mouseover', () => setLayerWeight(route.id, 8));
      marker.on('mouseout', () => setLayerWeight(route.id, 5));
    }

    state.layers.set(route.id, { layer, marker, route });
  });

  if (failedRoutes.length) {
    showWarning(
      `Не удалось загрузить геометрию для ${failedRoutes.length} маршрут(ов): ` +
      failedRoutes.join(', ') + '. Остальные маршруты доступны на карте и в списке.'
    );
  }

  updateMapVisibility(true);
}

function populateDistrictFilter() {
  const select = document.getElementById('filter-district');
  const districts = [...new Set(state.routes.map(r => r.district).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ru'));

  for (const district of districts) {
    const option = document.createElement('option');
    option.value = district;
    option.textContent = district;
    select.appendChild(option);
  }
}

function matchesLength(lengthKm, filter) {
  if (filter === 'all') return true;
  if (filter === 'short') return lengthKm < 3;
  if (filter === 'medium') return lengthKm >= 3 && lengthKm < 5;
  if (filter === 'long') return lengthKm >= 5 && lengthKm <= 8;
  if (filter === 'verylong') return lengthKm > 8;
  return true;
}

function routeMatchesFilters(route) {
  if (state.activeCategory !== 'all' && route.category !== state.activeCategory) return false;
  if (state.filters.district !== 'all' && route.district !== state.filters.district) return false;
  if (!matchesLength(Number(route.length_km), state.filters.length)) return false;
  if (state.filters.difficulty !== 'all' && String(route.difficulty) !== state.filters.difficulty) return false;
  if (state.filters.surface !== 'all' && String(route.surface) !== state.filters.surface) return false;
  return true;
}

function getFilteredRoutes() {
  const list = state.routes.filter(routeMatchesFilters);

  switch (state.filters.sort) {
    case 'length-asc':
      list.sort((a, b) => a.length_km - b.length_km);
      break;
    case 'length-desc':
      list.sort((a, b) => b.length_km - a.length_km);
      break;
    case 'total-desc':
      list.sort((a, b) => b.total - a.total);
      break;
    case 'name-asc':
      list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
      break;
    default:
      break;
  }

  return list;
}

function updateMapVisibility(fitBounds = false) {
  if (!state.map || typeof L === 'undefined') return;
  const visibleLayers = [];

  state.layers.forEach(({ layer, marker, route }) => {
    const visible = routeMatchesFilters(route);

    if (visible) {
      if (!state.map.hasLayer(layer)) layer.addTo(state.map);
      if (marker && !state.map.hasLayer(marker)) marker.addTo(state.map);
      visibleLayers.push(layer);
    } else {
      if (state.map.hasLayer(layer)) state.map.removeLayer(layer);
      if (marker && state.map.hasLayer(marker)) state.map.removeLayer(marker);
    }
  });

  if (fitBounds && visibleLayers.length) {
    const group = L.featureGroup(visibleLayers);
    state.map.fitBounds(group.getBounds().pad(0.08));
  }
}

function renderCards() {
  const grid = document.getElementById('routes-grid');
  const countEl = document.getElementById('routes-count');
  const list = getFilteredRoutes();

  grid.setAttribute('aria-busy', 'false');
  countEl.textContent = `Показано: ${list.length} из ${state.routes.length}`;

  if (!list.length) {
    grid.innerHTML = '<p class="routes-empty">Маршрутов с такими параметрами нет. Попробуйте изменить фильтры.</p>';
    return;
  }

  grid.innerHTML = list.map(r => {
    const color = CATEGORY_COLORS[r.category] || CATEGORY_COLORS['Благоприятный'];
    const preview = state.previews.get(r.id) || '';
    return `
      <article class="route-card" data-id="${escapeHtml(r.id)}" style="--accent-route:${color}">
        <div class="route-card__head">
          <span class="badge" style="background:${color}">${escapeHtml(r.category)}</span>
          <span class="route-card__length">${escapeHtml(r.length_km)} км</span>
        </div>
        <h3>${escapeHtml(r.name)}</h3>
        <p class="route-card__district">${escapeHtml(r.district)}</p>
        <div class="route-card__thumb" aria-hidden="true">${preview}</div>
        <div class="route-card__stats">
          <span>Безопасность: ${escapeHtml(r.safety)}/3</span>
          <span>Рельеф: ${escapeHtml(r.difficulty)}/3</span>
          <span>Привлекательность: ${escapeHtml(r.attractiveness)}/3</span>
          <span>Покрытие: ${escapeHtml(r.surface)}/3</span>
        </div>
        <div class="route-card__score">Оценка: ${escapeHtml(r.total)}/12</div>
        <a class="btn" href="route.html?id=${encodeURIComponent(r.id)}">Подробнее</a>
      </article>
    `;
  }).join('');

  // Подсветка маршрута на карте при наведении и фокусе на карточку
  grid.querySelectorAll('.route-card').forEach(card => {
    card.addEventListener('mouseenter', () => setLayerWeight(card.dataset.id, 8));
    card.addEventListener('mouseleave', () => setLayerWeight(card.dataset.id, 5));
    card.addEventListener('focusin', () => setLayerWeight(card.dataset.id, 8));
    card.addEventListener('focusout', () => setLayerWeight(card.dataset.id, 5));
  });
}

function setLayerWeight(id, weight) {
  const item = state.layers.get(id);
  if (item) item.layer.setStyle({ weight });
}

function renderStats() {
  const count = state.routes.length;
  const totalLength = state.routes.reduce((sum, r) => sum + (r.length_km || 0), 0);
  const best = state.routes.reduce((max, r) => Math.max(max, r.total || 0), 0);

  document.getElementById('stat-count').textContent = count;
  document.getElementById('stat-length').textContent = totalLength.toFixed(1);
  document.getElementById('stat-best').textContent = best + '/12';
}

function renderWinterSection() {
  const container = document.getElementById('winter-list');
  if (!container) return;

  let list = [...state.routes]
    .filter(r => Number(r.length_km) <= 5.5)
    .sort((a, b) => (b.attractiveness - a.attractiveness) || (a.length_km - b.length_km))
    .slice(0, 4);

  if (!list.length) {
    list = [...state.routes].sort((a, b) => a.length_km - b.length_km).slice(0, 4);
  }

  container.innerHTML = list.map(r => {
    const color = CATEGORY_COLORS[r.category] || CATEGORY_COLORS['Благоприятный'];
    return `
      <a class="winter-route" href="route.html?id=${encodeURIComponent(r.id)}">
        <span class="winter-route__badge" style="background:${color}">${escapeHtml(r.category)}</span>
        <strong>${escapeHtml(r.name)}</strong>
        <span>${escapeHtml(r.length_km)} км · ${escapeHtml(r.district)}</span>
      </a>
    `;
  }).join('');
}

function refreshView() {
  renderCards();
  updateMapVisibility(true);
}

/* Фильтры и сортировка */
function bindFilterEvents() {
  document.querySelectorAll('.filter').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter').forEach(b => {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
      state.activeCategory = btn.dataset.category;
      refreshView();
    });
  });

  for (const name of ['district', 'length', 'difficulty', 'surface', 'sort']) {
    const el = document.getElementById(`filter-${name}`);
    if (!el) continue;
    el.addEventListener('change', () => {
      state.filters[name] = el.value;
      refreshView();
    });
  }
}
