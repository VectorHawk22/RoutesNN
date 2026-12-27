/* Страница отдельного маршрута */
const CATEGORY_COLORS = {
  'Отличный':      '#2e7d32',
  'Благоприятный': '#43a047',
  'Умеренный':     '#ef6c00',
  'Сложный':       '#c62828'
};

document.addEventListener('DOMContentLoaded', init);

async function init() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id) {
    location.replace('index.html');
    return;
  }

  try {
    const routesRes = await fetch('data/routes.json');
    if (!routesRes.ok) throw new Error('routes.json');
    const data = await routesRes.json();
    const route = data.routes.find(r => r.id === id);
    if (!route) throw new Error('Маршрут не найден');

    document.title = `${route.name} — Маршруты Нижнего Новгорода`;

    const geoResponse = await fetch(route.geometry_file);
    if (!geoResponse.ok) throw new Error('geometry: ' + geoResponse.status);
    const geo = await geoResponse.json();

    document.getElementById('route-loading').hidden = true;
    document.getElementById('route-content').hidden = false;
    renderRoute(route, geo);
  } catch (err) {
    console.error(err);
    document.getElementById('route-loading').textContent =
      'Не удалось загрузить маршрут. Проверьте, что сайт открыт через локальный сервер.';
  }
}

function renderRoute(route, geo) {
  const color = CATEGORY_COLORS[route.category] || CATEGORY_COLORS['Благоприятный'];

  // Бейдж
  const badge = document.getElementById('route-badge');
  badge.textContent = route.category;
  badge.style.background = color;

  // Заголовок и основные данные
  document.getElementById('route-title').textContent = route.name;
  document.getElementById('route-district').textContent = route.district;
  document.getElementById('route-length').textContent = route.length_km;
  document.getElementById('route-total').textContent = route.total;

  // Оценки
  document.getElementById('route-scores').innerHTML = [
    scoreBar('Безопасность', route.safety),
    scoreBar('Рельеф', route.difficulty),
    scoreBar('Привлекательность', route.attractiveness),
    scoreBar('Покрытие', route.surface)
  ].join('');

  // Тексты
  document.getElementById('route-description').textContent = route.description;
  document.getElementById('route-pros').textContent = route.pros;
  document.getElementById('route-cons').textContent = route.cons;
  renderSights(route.sights);

  // Скачивание GPX
  setupGpx(route, geo);

  // Галерея: если фотографий нет, скрываем весь блок и растягиваем текст
  const photos = Array.isArray(route.photos) ? route.photos : [];
  const body = document.querySelector('.route-body');
  const gallerySection = document.querySelector('.route-gallery');
  if (body) body.classList.toggle('route-body--single', photos.length === 0);
  if (gallerySection) gallerySection.hidden = photos.length === 0;
  renderGallery(photos);

  // Карта
  const mapEl = document.getElementById('route-map');
  if (typeof L === 'undefined') {
    if (mapEl) {
      mapEl.innerHTML = '<div class="map-unavailable">Карта временно недоступна, но описание маршрута и GPX работают.</div>';
    }
    return;
  }

  const map = L.map('route-map', { zoomControl: true, scrollWheelZoom: true }).setView([56.30, 43.95], 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);

  const layer = L.geoJSON(geo, {
    style: {
      color,
      weight: 6,
      opacity: 0.9,
      lineCap: 'round',
      lineJoin: 'round'
    }
  }).addTo(map);

  // Точки старта и финиша
  const coords = extractFirstLineCoords(geo);
  if (coords.length) {
    const start = coords[0];
    const end = coords[coords.length - 1];
    L.circleMarker([start[1], start[0]], {
      radius: 7, color: '#fff', weight: 3, fillColor: '#2e7d32', fillOpacity: 1
    }).addTo(map)
      .bindPopup('Старт')
      .bindTooltip('Старт', {
        permanent: true, direction: 'top', offset: [0, -10], className: 'route-point-tooltip'
      });
    L.circleMarker([end[1], end[0]], {
      radius: 7, color: '#fff', weight: 3, fillColor: '#c62828', fillOpacity: 1
    }).addTo(map)
      .bindPopup('Финиш')
      .bindTooltip('Финиш', {
        permanent: true, direction: 'top', offset: [0, -10], className: 'route-point-tooltip'
      });
  }

  map.fitBounds(layer.getBounds().pad(0.1));

  // Небольшой «толчок» для Leaflet, если карта в скрытом контейнере
  setTimeout(() => map.invalidateSize(), 120);
}

function scoreBar(label, value) {
  const pct = Math.max(0, Math.min(3, value)) / 3 * 100;
  return `
    <div class="score">
      <div class="score__label">${label}<span>${value}/3</span></div>
      <div class="score__bar"><div style="width:${pct}%"></div></div>
    </div>
  `;
}

function renderSights(sights) {
  const el = document.getElementById('route-sights');
  if (!el) return;
  el.innerHTML = '';

  const items = String(sights || '')
    .split(/,\s*/)
    .map(item => item.trim().replace(/\.+$/, ''))
    .filter(Boolean);

  if (!items.length) {
    el.textContent = '—';
    return;
  }

  for (const item of items) {
    const chip = document.createElement('span');
    chip.className = 'sight-chip';
    chip.textContent = item;
    el.appendChild(chip);
  }
}

function renderGallery(photos) {
  const el = document.getElementById('route-gallery');
  if (!el) return;
  el.innerHTML = '';
  if (!photos.length) return;

  const fragment = document.createDocumentFragment();
  for (const src of photos) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = 'Фото маршрута';
    img.loading = 'lazy';
    fragment.appendChild(img);
  }
  el.appendChild(fragment);
}

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function extractLines(geo) {
  const lines = [];
  try {
    for (const feature of geo.features || []) {
      const geometry = feature.geometry || {};
      if (geometry.type === 'LineString' && geometry.coordinates?.length) {
        lines.push(geometry.coordinates);
      } else if (geometry.type === 'MultiLineString' && geometry.coordinates?.length) {
        for (const line of geometry.coordinates) {
          if (line.length) lines.push(line);
        }
      }
    }
  } catch (err) {
    /* ignore */
  }
  return lines;
}

function setupGpx(route, geo) {
  const link = document.getElementById('route-gpx');
  if (!link) return;

  const lines = extractLines(geo);
  if (!lines.length) {
    link.hidden = true;
    return;
  }

  const segments = lines.map(line => {
    const points = line.map(([lon, lat]) =>
      `      <trkpt lat="${lat}" lon="${lon}"></trkpt>`
    ).join('\n');
    return `    <trkseg>\n${points}\n    </trkseg>`;
  }).join('\n');

  const gpx = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Маршруты Нижнего Новгорода" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(route.name)}</name>`,
    '  </metadata>',
    '  <trk>',
    `    <name>${escapeXml(route.name)}</name>`,
    segments,
    '  </trk>',
    '</gpx>',
    ''
  ].join('\n');

  const blob = new Blob([gpx], { type: 'application/gpx+xml;charset=utf-8' });
  link.href = URL.createObjectURL(blob);
  link.download = `${route.id}.gpx`;
}

function extractFirstLineCoords(geo) {
  try {
    const feature = geo.features[0];
    if (feature.geometry.type === 'LineString') return feature.geometry.coordinates;
    if (feature.geometry.type === 'MultiLineString') return feature.geometry.coordinates[0];
  } catch (e) { /* ignore */ }
  return [];
}
