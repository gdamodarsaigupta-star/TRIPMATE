/* =========================================================
   DAM TOUR 1.6
   India-focused tour & budget planner
   Nearby maps + Day-wise planner + Supabase trip history
========================================================= */

/* =========================================================
   API CONFIGURATION
========================================================= */

// Paste your Geoapify API key between the quotes.
const GEOAPIFY_API_KEY = "9b27725a26c642fb9693487e1b184b7c";

// Supabase Project URL and Publishable key.
const DAMTOUR_SUPABASE_URL = "https://uvadifidwasijjrgljpv.supabase.co";
const DAMTOUR_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pFinzW6alfE7hu0_T3q-jg_Jq3iGbcn";

/* =========================================================
   MAIN APP STATE
========================================================= */

const $ = id => document.getElementById(id);
const $safe = id => $(id);

let activeStep = 1;
let otherExpenses = 0;
let otherExpenseRows = [];
let currentSummary = null;

const geoState = {
  maps: {},
  markers: {},
  places: {
    stay: [],
    trip: [],
    general: [],
    arrival: []
  },
  selectedDayPlaces: {}
};

const categoryData = {
  "Temples": { terms: "famous temples" },
  "Parks": { terms: "public parks and gardens" },
  "Malls": { terms: "shopping malls" },
  "Historical Places": { terms: "famous historical places forts monuments" },
  "Nature & Waterfalls": { terms: "nature places waterfalls viewpoints" },
  "Beaches": { terms: "famous beaches" },
  "Amusement & Water Parks": { terms: "amusement parks water parks theme parks" }
};

/* =========================================================
   COMMON HELPERS
========================================================= */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function money(n) {
  return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
}

function mapsSearch(q) {
  return 'https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent(q);
}

function googleDirections(from, to) {
  return 'https://www.google.com/maps/dir/?api=1&origin=' +
    encodeURIComponent(from) +
    '&destination=' +
    encodeURIComponent(to);
}

function indiaSearchText(place, city = '') {
  let p = String(place || '').trim();
  let c = String(city || '').trim();
  let q = p;

  if (c && !q.toLowerCase().includes(c.toLowerCase())) {
    q = q ? q + ', ' + c : c;
  }

  if (!/\bindia\b/i.test(q)) {
    q = q ? q + ', India' : 'India';
  }

  return q;
}

function hasGeoKey() {
  return Boolean(
    GEOAPIFY_API_KEY &&
    GEOAPIFY_API_KEY.trim()
  );
}

function safeValue(id, fallback = '') {
  return $(id)?.value ?? fallback;
}

function safeText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function safeHidden(id, hidden) {
  const el = $(id);
  if (el) el.classList.toggle('hidden', !!hidden);
}

function damtourFormatName(rawName) {
  return String(rawName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function damtourInitials(source) {
  const clean = String(source || '').trim();
  if (!clean) return 'DT';
  const base = clean.includes('@') ? clean.split('@')[0].replace(/[._-]+/g, ' ') : clean;
  const parts = base.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return base.slice(0, 2).toUpperCase();
}

function damtourSyncAvatar() {
  const savedName = safeValue('profileName').trim();
  const email = damtourSession?.user?.email || '';
  safeText('profileAvatar', damtourInitials(savedName || email || 'DT'));
}

/* =========================================================
   SCREEN NAVIGATION
========================================================= */

function showScreen(id, button) {
  document.querySelectorAll('.screen').forEach(s =>
    s.classList.remove('active')
  );

  $(id)?.classList.add('active');

  document.querySelectorAll('.tab').forEach(t =>
    t.classList.toggle('active', t.dataset.screen === id)
  );

  if (id === 'tripScreen') {
    $('manualPlanner')?.classList.remove('hidden');
    nextStep(1);
  }

  window.scrollTo({
    top: 0,
    behavior: 'smooth'
  });

  if (id === 'exploreScreen') {
    renderExploreCategories();
  }

  if (id === 'profileScreen') {
    loadProfile();
  }

  if (id === 'historyScreen' && damtourSession?.user) {
    damtourLoadHistory();
  }
}

function startFromHome() {
  let v = safeValue('homeDestination').trim();

  if (!v) {
    alert('Please enter a destination.');
    return;
  }

  $('to').value = v;
  showScreen('tripScreen');
}

function chooseCity(c) {
  if ($('homeDestination')) $('homeDestination').value = c;
  if ($('to')) $('to').value = c;

  showScreen('tripScreen');
}

function selectPlanner(which) {
  $('manualPlanner')?.classList.remove('hidden');

  if (which === 'manual') {
    nextStep(1);
  }
}

function backToModes() {
  showScreen('homeScreen');
}

/* =========================================================
   TOUR PLANNER STEPS
========================================================= */

function nextStep(n) {
  if (n === 2 && !safeValue('to').trim()) {
    alert('Please enter your destination.');
    nextStep(1);
    return;
  }

  if (n < 1 || n > 5) return;

  activeStep = n;

  document.querySelectorAll('.step-panel').forEach(p =>
    p.classList.toggle('active', p.id === 'step' + n)
  );

  document.querySelectorAll('.step').forEach((s, i) => {
    s.classList.toggle('active', i === n - 1);
    s.classList.toggle('done', i < n - 1);
  });

  window.scrollTo({
    top: 0,
    behavior: 'smooth'
  });

  if (n === 2) {
    refreshOutboundLinks();
    updateReturnLinks();
    setTimeout(() => resizeMap('arrival'), 180);
  }

  if (n === 3) {
    const link = $('hotelSearchLink');

    if (link) {
      link.href = mapsSearch('hotels in ' + safeValue('to'));
    }

    setTimeout(() => resizeMap('stay'), 180);
  }

  if (n === 4) {
    renderDayExplore();
    setTimeout(() => resizeMap('trip'), 180);
  }
}

function peopleCount() {
  let v = safeValue('people', '1');

  return v.includes('6+') ? 6 : (parseInt(v) || 1);
}

/* =========================================================
   TRAVEL BOOKING LINKS
========================================================= */

function bookingLinks(from, to, mode) {
  let route = encodeURIComponent(from + ' to ' + to);
  let q = encodeURIComponent(from + ' to ' + to);
  let a = [];

  if (mode === 'Train') {
    a.push(
      ['IRCTC official booking', 'https://www.irctc.co.in/nget/train-search'],
      ['ConfirmTkt train search', 'https://www.confirmtkt.com/'],
      ['Search route trains', 'https://www.google.com/search?q=' + q + ' train booking']
    );
  }

  if (mode === 'Bus') {
    a.push(
      ['APSRTC / RTC booking', 'https://www.apsrtconline.in/'],
      ['RedBus booking', 'https://www.redbus.in/'],
      ['AbhiBus booking', 'https://www.abhibus.com/']
    );
  }

  if (mode === 'Flight') {
    a.push(
      ['Google Flights', 'https://www.google.com/travel/flights?q=' + route],
      ['MakeMyTrip flights', 'https://www.makemytrip.com/flight/search?itinerary=' +
        encodeURIComponent(from + '-' + to) +
        '&tripType=O&paxType=A-1&intl=false&cabinClass=E'],
      ['ixigo flights', 'https://www.ixigo.com/flights']
    );
  }

  if (mode === 'Own vehicle') {
    a.push([
      'Google Maps route',
      'https://www.google.com/maps/dir/?api=1&origin=' +
      encodeURIComponent(from) +
      '&destination=' +
      encodeURIComponent(to) +
      '&travelmode=driving'
    ]);
  }

  return a.map((x, i) =>
    `<a ${i === 0 ? 'style="background:#1e3a34;color:#ffffff;padding:5px 10px;border-radius:6px"' : ''}
      target="_blank" rel="noopener" href="${esc(x[1])}">
      ${esc(x[0])} &#8599;
    </a>`
  ).join('');
}

function refreshOutboundLinks() {
  const el = $('outboundLinks');
  if (!el) return;

  el.innerHTML = bookingLinks(
    safeValue('from').trim() || 'starting city',
    safeValue('to').trim(),
    safeValue('mode')
  );
}

function updateReturnLinks() {
  const el = $('returnLinks');
  if (!el) return;

  el.innerHTML = bookingLinks(
    safeValue('to').trim(),
    safeValue('from').trim() || 'starting city',
    safeValue('returnMode')
  );
}

function showTransportOptions() {
  let mode = safeValue('mode');
  let box = $('transportOptions');

  if (!box) return;

  if (mode === 'Any / suggest best') {
    box.classList.add('hidden');
    box.innerHTML = '';
    refreshOutboundLinks();
    return;
  }

  box.classList.remove('hidden');

  let html = `<h4 style="margin:0 0 10px">
    ${mode === 'Train' ? 'Train booking options' :
      mode === 'Bus' ? 'Bus booking options' :
      mode === 'Flight' ? 'Flight booking options' :
      'Road trip details'}
  </h4>`;

  if (mode === 'Own vehicle') {
    html += `
      <div class="grid">
        <div class="field">
          <label for="distance">ONE-WAY DISTANCE (KM)</label>
          <input id="distance" type="number" min="1" placeholder="Google Maps distance">
        </div>
        <div class="field">
          <label for="fuelType">FUEL TYPE</label>
          <select id="fuelType">
            <option>Petrol</option>
            <option>Diesel</option>
            <option>CNG</option>
            <option>Electric</option>
          </select>
        </div>
        <div class="field">
          <label for="mileage">MILEAGE (KM / UNIT)</label>
          <input id="mileage" type="number" value="15" min="1">
        </div>
        <div class="field">
          <label for="fuelPrice">FUEL PRICE (₹ / UNIT)</label>
          <input id="fuelPrice" type="number" min="1" placeholder="Current price">
        </div>
        <div class="field full">
          <label for="toll">ROUND-TRIP TOLL (₹)</label>
          <input id="toll" type="number" min="0" value="0">
          <small class="amount-preview" id="roadPreview">
            Enter distance and fuel details.
          </small>
        </div>
      </div>`;
  }

  box.innerHTML = html;
  refreshOutboundLinks();
  updateAmountPreviews();
}

/* =========================================================
   ARRIVAL LOCATION SEARCH
========================================================= */

async function searchArrival(kind = 'map') {
  let p = safeValue('arrivalPoint').trim();
  let dest = safeValue('to').trim();
  let status = $('arrivalMapStatus');

  if (!status) return;

  if (!p) {
    if (kind === 'hotels' || kind === 'restaurants') {
      p = dest;
      if ($('arrivalPoint')) $('arrivalPoint').value = dest;
    } else {
      status.textContent = 'Type a station, terminal, airport or arrival location first.';
      return;
    }
  }

  if (kind === 'route') {
    window.open(
      googleDirections(p + ', ' + dest, dest + ', India'),
      '_blank',
      'noopener'
    );
    return;
  }

  if (kind === 'map') {
    status.textContent = 'Finding your arrival location…';
    status.classList.remove('map-status-error');

    try {
      let loc = await geocode(indiaSearchText(p, dest));
      let center = [Number(loc.lat), Number(loc.lon)];

      let map = ensureMap('arrival', 'arrivalMap', center, 15);

      if (!map) {
        throw new Error('Map library did not load. Refresh and try again.');
      }

      L.marker(center)
        .addTo(geoState.markers.arrival)
        .bindPopup('<b>' + esc(p) + '</b><br>' +
          esc(loc.formatted || loc.address || dest))
        .openPopup();

      map.setView(center, 15);

      status.textContent =
        'Selected arrival location shown on the map. Map tiles: OpenStreetMap.';

      setTimeout(() => resizeMap('arrival'), 100);

    } catch (e) {
      status.textContent = e.message;
      status.classList.add('map-status-error');
    }

    return;
  }

  let category = kind === 'hotels'
    ? 'accommodation.hotel'
    : 'catering.restaurant';

  status.textContent =
    'Searching ' + (kind === 'hotels' ? 'hotels' : 'restaurants') +
    ' near ' + p + '…';

  status.classList.remove('map-status-error');

  try {
    let r = await searchPlacesAround(
      indiaSearchText(p, dest),
      category,
      20
    );

    geoState.places.arrival = r.places;

    ensureMap('arrival', 'arrivalMap', r.center, 14);
    addMapMarkers('arrival', r.places);
    renderPlaceCards('arrivalResults', r.places, 'arrival');

    status.textContent = `Found ${r.places.length} nearby results.`;

    setTimeout(() => resizeMap('arrival'), 100);

  } catch (e) {
    status.textContent = e.message;
    status.classList.add('map-status-error');
  }
}

/* =========================================================
   EXPLORE CATEGORIES
========================================================= */

function isCoastal(c) {
  return /goa|vizag|visakhapatnam|chennai|mumbai|puri|kovalam|kochi|kerala|mangaluru|mangalore|pondicherry|puducherry/i.test(c);
}

function hasAmusement(c) {
  return /hyderabad|bengaluru|bangalore|kochi|chennai|goa|mumbai|pune|delhi|noida|mysuru|mysore/i.test(c);
}

function categoriesFor(c) {
  let a = [
    'Temples',
    'Parks',
    'Malls',
    'Historical Places',
    'Nature & Waterfalls'
  ];

  if (isCoastal(c)) a.push('Beaches');
  if (hasAmusement(c)) a.push('Amusement & Water Parks');

  return a;
}

function renderExploreCategories() {
  let el = $('exploreCity');
  let target = $('exploreCategories');
  if (!el || !target) return;

  let city = el.value.trim();
  const icons = {
    'Temples': '&#128725;',
    'Parks': '&#127795;',
    'Malls': '&#128717;',
    'Historical Places': '&#127963;',
    'Nature & Waterfalls': '&#127966;',
    'Beaches': '&#127958;',
    'Amusement & Water Parks': '&#127905;'
  };

  target.innerHTML = categoriesFor(city || '').map(c =>
    `<button type="button" class="explore-category-card" onclick="openExploreCategory('${esc(c)}',this)">
      <span class="explore-category-icon">${icons[c] || '&#128205;'}</span>
      <span class="explore-category-name">${esc(c)}</span>
      <span class="explore-category-arrow">&#8599;</span>
    </button>`
  ).join('');
}

function openExploreCategory(cat, button) {
  let city = safeValue('exploreCity').trim();

  if (!city) {
    alert('First enter a city, town or village name.');
    $('exploreCity')?.focus();
    return;
  }

  document.querySelectorAll('.explore-category-card').forEach(x => x.classList.remove('active'));
  if (button) button.classList.add('active');

  let lookup =
    cat === 'Temples' ? 'religion' :
    cat === 'Parks' ? 'leisure.park' :
    cat === 'Malls' ? 'commercial.shopping_mall' :
    cat === 'Historical Places' ? 'tourism.sights' :
    cat === 'Nature & Waterfalls' ? 'natural' :
    cat === 'Beaches' ? 'beach' :
    'entertainment';

  searchGeneralPlaces(city, lookup, cat);
}

/* =========================================================
   DAY-WISE PLANNER
========================================================= */

function renderDayExplore() {
  let days = parseInt(safeValue('days')) || 1;
  let city = safeValue('to').trim();
  let container = $('dayExplore');

  if (!container) return;

  if (
    container.dataset.renderedDays === String(days) &&
    $('day-list-1')
  ) {
    updateAmountPreviews();
    return;
  }

  let out = '';

  for (let d = 1; d <= days; d++) {
    out += `
      <div class="card" style="box-shadow:none;background:var(--surface-alt)">
        <div class="day-heading">
          <h3>Day ${d} &ndash; ${esc(city)}</h3>
          <span class="badge">Day ${d}</span>
        </div>
        <div class="place-form">
          <input id="place-${d}" placeholder="Or enter a place manually">
          <select id="time-${d}">
            <option>Morning</option>
            <option>Afternoon</option>
            <option>Evening</option>
            <option>Night</option>
          </select>
          <button type="button" onclick="addDayPlace(${d})">+ Add place</button>
        </div>
        <div id="day-list-${d}"></div>
      </div>`;
  }

  container.innerHTML = out;
  container.dataset.renderedDays = String(days);

  updateAmountPreviews();
  geoState.selectedDayPlaces = {};
}

function addDayPlace(day) {
  let name = safeValue('place-' + day).trim();
  let time = safeValue('time-' + day);
  let city = safeValue('to').trim();

  if (!name) {
    alert('Enter the place name you selected.');
    return;
  }

  let list = $('day-list-' + day);
  if (!list) return;

  if (Array.from(list.querySelectorAll('.saved-place')).some(
    x => x.dataset.name.toLowerCase() === name.toLowerCase()
  )) {
    alert('This place is already added to this day.');
    return;
  }

  appendSavedPlace(day, {
    name,
    lat: null,
    lon: null,
    formatted: city
  }, time);

  $('place-' + day).value = '';
}

function appendSavedPlace(day, place, time) {
  let list = $('day-list-' + day);
  if (!list) return;

  let name = String(place.name || '').trim();
  if (!name) return;

  let city = safeValue('to').trim();

  if (Array.from(list.querySelectorAll('.saved-place')).some(
    x => x.dataset.name.toLowerCase() === name.toLowerCase()
  )) return;

  let prev = list.querySelectorAll('.saved-place');
  let card = document.createElement('div');

  card.className = 'saved-place';
  card.dataset.name = name;
  card.dataset.time = time || 'Morning';
  card.dataset.lat = place.lat ?? '';
  card.dataset.lon = place.lon ?? '';

  card.innerHTML = `
    <strong>${esc(name)} &middot; ${esc(time || 'Morning')}</strong>
    <div class="place-links">
      <a target="_blank" rel="noopener"
        href="${mapsSearch(name + ' ' + city)}">
        Maps / Directions
      </a>
      <a href="#" onclick="showFoodNearPlace(this);return false">
        Food near this place
      </a>
      <a target="_blank" rel="noopener" href="https://www.swiggy.com/">
        Swiggy &#8599;
      </a>
      <a target="_blank" rel="noopener" href="https://www.zomato.com/">
        Zomato &#8599;
      </a>
      <button type="button" class="secondary" onclick="this.closest('.saved-place').remove();updateAmountPreviews()">
        Remove
      </button>
    </div>
    <div class="meal-panel">
      <b>Food amount per person (optional)</b>
      <div class="meal-grid">
        <div>
          <label>FOOD AMOUNT ₹</label>
          <input class="food-input" type="number" min="0"
            placeholder="Optional amount per person"
            oninput="updateAmountPreviews()">
          <small class="amount-preview food-preview">
            Per-person amount &times; travellers = total
          </small>
        </div>
      </div>
    </div>`;

  if (prev.length) {
    let previous = prev[prev.length - 1];
    let journey = document.createElement('div');

    journey.className = 'journey-panel';

    journey.innerHTML = `
      <b>Local travel: ${esc(previous.dataset.name)} &rarr; ${esc(name)}</b>
      <div class="journey-grid" style="margin-top:8px">
        <div>
          <label>TRANSPORT</label>
          <select class="local-mode" onchange="updateLocalTravelLinks(this)">
            <option>Google Directions</option>
            <option>Metro</option>
            <option>Local Bus</option>
            <option>Cab</option>
            <option>Walking</option>
          </select>
        </div>
        <div>
          <label>AMOUNT ₹ (OPTIONAL)</label>
          <input class="local-amount" type="number" min="0"
            placeholder="Cost for this journey"
            oninput="updateAmountPreviews()">
          <small class="amount-preview local-preview">
            Optional cost per journey.
          </small>
        </div>
        <div>
          <label>AMOUNT TYPE</label>
          <select class="local-type" onchange="updateAmountPreviews()">
            <option value="ride">Per journey / total</option>
            <option value="person">Per person</option>
          </select>
        </div>
      </div>
      <div class="place-links local-links">
        <a target="_blank" rel="noopener"
          href="${googleDirections(previous.dataset.name + ' ' + city, name + ' ' + city)}">
          Google Maps route preview
        </a>
      </div>
      <p class="hint local-hint">
        Check the route and provider fare before travelling.
        No booking is made by DAM Tour.
      </p>`;

    card.appendChild(journey);
  }

  list.appendChild(card);
  updateAmountPreviews();
}

function updateLocalTravelLinks(sel) {
  let panel = sel.closest('.journey-panel');
  if (!panel) return;

  let mode = sel.value;
  let links = panel.querySelector('.local-links');

  let pair = panel.querySelector('b').textContent
    .replace('Local travel: ', '')
    .split(' → ');

  let city = safeValue('to').trim();
  let a = pair[0] || '';
  let b = pair[1] || '';
  let html = '';

  if (mode === 'Google Directions') {
    html = `<a target="_blank" rel="noopener"
      href="${googleDirections(a + ' ' + city, b + ' ' + city)}">
      Google Maps route preview
    </a>`;
  } else if (mode === 'Metro') {
    html = `
      <a target="_blank" rel="noopener"
        href="${mapsSearch('metro route from ' + a + ' to ' + b + ' ' + city)}">
        Search metro route
      </a>
      <a target="_blank" rel="noopener"
        href="${mapsSearch(city + ' official metro website')}">
        Official metro information &#8599;
      </a>`;
  } else if (mode === 'Local Bus') {
    html = `
      <a target="_blank" rel="noopener"
        href="${mapsSearch('local bus route from ' + a + ' to ' + b + ' ' + city)}">
        Search bus route
      </a>
      <a target="_blank" rel="noopener"
        href="${mapsSearch(city + ' official city bus transport website')}">
        Official city bus information &#8599;
      </a>`;
  } else if (mode === 'Cab') {
    html = `
      <a target="_blank" rel="noopener" href="https://www.olacabs.com/">Ola &#8599;</a>
      <a target="_blank" rel="noopener" href="https://www.rapido.bike/">Rapido &#8599;</a>`;
  } else {
    html = `<a target="_blank" rel="noopener"
      href="${googleDirections(a + ' ' + city, b + ' ' + city)}">
      Walking directions
    </a>`;
  }

  links.innerHTML = html;
}

/* =========================================================
   EXPENSES AND COST CALCULATIONS
========================================================= */

function addExpense() {
  let name = safeValue('expense-name').trim();
  let amount = Number(safeValue('expense-amount'));
  let cat = safeValue('expense-category');

  if (!name || !Number.isFinite(amount) || amount <= 0) {
    alert('Enter an expense name and valid amount.');
    return;
  }

  otherExpenses += amount;
  otherExpenseRows.push({ name, amount, cat });

  let row = document.createElement('div');
  row.className = 'summary-row';
  row.innerHTML = `<span>${esc(cat)} &middot; ${esc(name)}</span><b>${money(amount)}</b>`;

  $('expense-list')?.appendChild(row);

  $('expense-name').value = '';
  $('expense-amount').value = '';

  updateAmountPreviews();
}

function calculateEstimate() {
  let people = peopleCount();
  let food = 0;
  let local = 0;

  document.querySelectorAll('.saved-place').forEach(c =>
    c.querySelectorAll('.food-input').forEach(i => {
      food += (Number(i.value) || 0) * people;
    })
  );

  document.querySelectorAll('.journey-panel').forEach(p => {
    let amount = Number(p.querySelector('.local-amount')?.value) || 0;
    let type = p.querySelector('.local-type')?.value;

    local += amount * (type === 'person' ? people : 1);
  });

  return { food, local };
}

function updateAmountPreviews() {
  let people = peopleCount();
  let fare = $('actualFare');
  let out = $('outboundPreview');

  if (fare && out) {
    let v = fare.value === '' ? null : Number(fare.value);

    out.textContent = v === null
      ? 'Enter fare to see total for all travellers.'
      : `${money(v)} + ₹50 buffer × ${people} travellers = ${money((v + 50) * people)} total`;
  }

  let rf = $('returnFare');
  let rp = $('returnPreview');

  if (rf && rp) {
    let n = safeValue('returnPeople') === 'same'
      ? people
      : Number(safeValue('returnPeople'));

    let v = rf.value === '' ? null : Number(rf.value);

    rp.textContent = v === null
      ? 'Enter fare to see return total.'
      : `${money(v)} + ₹50 buffer × ${n} travellers = ${money((v + 50) * n)} return total`;
  }

  let hotel = $('hotelAmount');
  let hp = $('hotelPreview');

  if (hotel && hp) {
    let v = Number(hotel.value) || 0;

    hp.textContent = v > 0
      ? `Full-stay hotel total: ${money(v)} (counted once).`
      : 'Hotel amount will be counted once as the full-stay total.';
  }

  let ep = $('expense-amount');
  let epr = $('expensePreview');

  if (ep && epr) {
    epr.textContent = ep.value !== ''
      ? `This expense adds ${money(Number(ep.value))} to the trip total.`
      : 'Enter amount to see the added cost.';
  }

  document.querySelectorAll('.saved-place').forEach(c =>
    c.querySelectorAll('.food-input').forEach(i => {
      let p = i.parentElement.querySelector('.food-preview');
      let v = Number(i.value) || 0;

      if (p) {
        p.textContent = v
          ? `${money(v)} per person × ${people} travellers = ${money(v * people)} total`
          : 'Per-person amount × travellers = total';
      }
    })
  );

  document.querySelectorAll('.journey-panel').forEach(p => {
    let i = p.querySelector('.local-amount');
    let t = p.querySelector('.local-type');
    let v = Number(i?.value) || 0;
    let pr = p.querySelector('.local-preview');

    if (pr) {
      pr.textContent = v
        ? (t?.value === 'person'
          ? `${money(v)} per person × ${people} = ${money(v * people)} total`
          : `Per journey / total: ${money(v)}`)
        : 'Optional cost per journey.';
    }
  });

  let distance = Number(safeValue('distance')) || 0;
  let mileage = Number(safeValue('mileage')) || 0;
  let fuelPrice = Number(safeValue('fuelPrice')) || 0;
  let toll = Number(safeValue('toll')) || 0;
  let roadPreview = $('roadPreview');

  if (roadPreview) {
    roadPreview.textContent = distance && mileage && fuelPrice
      ? `Estimated round-trip fuel + toll: ${money((distance * 2 / mileage) * fuelPrice + toll)}`
      : 'Enter distance and fuel details.';
  }

  calculateEstimate();
}

/* =========================================================
   FINAL TRIP SUMMARY
========================================================= */

function finishTrip() {
  let from = safeValue('from').trim() || 'Starting city not entered';
  let to = safeValue('to').trim();
  let people = peopleCount();

  if (!to) {
    alert('Please enter your destination.');
    nextStep(1);
    return;
  }

  let mode = safeValue('mode');
  let returnPeople = safeValue('returnPeople') === 'same'
    ? people
    : Number(safeValue('returnPeople'));

  let going = 0;
  let returnCost = 0;

  if (mode === 'Own vehicle') {
    let km = Number(safeValue('distance')) || 0;
    let mileage = Number(safeValue('mileage')) || 0;
    let price = Number(safeValue('fuelPrice')) || 0;
    let toll = Number(safeValue('toll')) || 0;

    if (km && mileage && price) {
      going = (km * 2 / mileage) * price + toll;
    }
  } else if (safeValue('actualFare') !== '') {
    going = (Number(safeValue('actualFare')) + 50) * people;
  }

  if (safeValue('returnFare') !== '') {
    returnCost = (Number(safeValue('returnFare')) + 50) * returnPeople;
  }

  let hotel = Number(safeValue('hotelAmount')) || 0;
  let extra = calculateEstimate();
  let total = going + returnCost + hotel +
    otherExpenses + extra.food + extra.local;

  let budget = Number(safeValue('budget')) || 0;

  currentSummary = {
    from,
    to,
    people,
    days: safeValue('days'),
    mode,
    going,
    returnCost,
    hotel,
    other: otherExpenses,
    food: extra.food,
    local: extra.local,
    total,
    budget
  };

  safeText('tripTitle', safeValue('days') + ' Trip to ' + to);
  safeText('tripSubtitle',
    'From ' + from + ' · ' + people +
    ' traveller(s) · Outbound: ' + mode
  );

  let rows = [
    ['Going travel', going],
    ['Return travel', returnCost],
    ['Hotel total', hotel],
    ['Food at selected places', extra.food],
    ['Place-to-place transport', extra.local],
    ['Other expenses', otherExpenses]
  ];

  let html = rows.map(r =>
    `<div class="summary-row"><span>${r[0]}</span><b>${money(r[1])}</b></div>`
  ).join('');

  html += `
    <div class="summary-row total">
      <span>Estimated total trip cost</span>
      <b>${money(total)}</b>
    </div>`;

  if (budget > 0) {
    html += `
      <div class="summary-row">
        <span>Budget</span><b>${money(budget)}</b>
      </div>
      <div class="summary-row">
        <span>Budget remaining</span>
        <b style="color:${budget - total < 0 ? '#b42318' : '#157347'}">
          ${money(budget - total)}
        </b>
      </div>`;
  } else {
    html += '<p class="hint">No total budget entered. Your estimated trip cost is shown above.</p>';
  }

  if ($('summaryRows')) $('summaryRows').innerHTML = html;

  nextStep(5);
}

function downloadTripPDF() {
  window.print();
}

/* =========================================================
   PROFILE
========================================================= */

function saveProfile() {
  let raw = safeValue('profileName').trim();

  if (!raw) {
    alert('Please enter your name.');
    return;
  }

  let name = damtourFormatName(raw);
  if ($('profileName')) $('profileName').value = name;

  try {
    localStorage.setItem('damtour_profile_name', name);
  } catch (e) {}

  safeText('profileGreeting', 'Hello, ' + name + '!');
  damtourSyncAvatar();
  alert('Name saved on this device.');
}

function loadProfile() {
  let n = '';

  try {
    n = damtourFormatName(
      localStorage.getItem('damtour_profile_name') ||
      localStorage.getItem('tripmate_profile_name') || ''
    );
  } catch (e) {}

  if ($('profileName')) $('profileName').value = n;

  safeText(
    'profileGreeting',
    n ? 'Hello, ' + n + '!' : 'Welcome to DAM Tour'
  );
  damtourSyncAvatar();
}

function editProfile() {
  $('profileName')?.focus();
}

/* =========================================================
   LEAFLET + GEOAPIFY
========================================================= */

async function geoRequest(url) {
  let r = await fetch(url);

  if (!r.ok) {
    if (r.status === 429) {
      throw new Error('Geoapify daily request limit reached. Please try again later.');
    }

    if (r.status === 401 || r.status === 403) {
      throw new Error('Geoapify rejected the API key. Check that your key is active and its website restrictions include this domain.');
    }

    throw new Error('Map search failed (HTTP ' + r.status + '). Please try again.');
  }

  return r.json();
}

async function geocode(text) {
  if (!hasGeoKey()) {
    throw new Error('Add your Geoapify API key at the top of script.js.');
  }

  let searchText = indiaSearchText(text);

  let u = 'https://api.geoapify.com/v1/geocode/search?text=' +
    encodeURIComponent(searchText) +
    '&format=json&limit=1&filter=countrycode:in&apiKey=' +
    encodeURIComponent(GEOAPIFY_API_KEY);

  let d = await geoRequest(u);

  if (!d.results?.length) {
    throw new Error('Could not find that location in India. Try a nearby landmark or city name.');
  }

  return d.results[0];
}

function ensureMap(key, id, center = [20.5937, 78.9629], zoom = 12) {
  if (!window.L) return null;

  if (!$(id)) return null;

  if (!geoState.maps[key]) {
    let map = L.map(id).setView(center, zoom);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    geoState.maps[key] = map;
    geoState.markers[key] = L.layerGroup().addTo(map);

  } else {
    geoState.maps[key].setView(center, zoom);
    geoState.markers[key].clearLayers();
  }

  return geoState.maps[key];
}

function resizeMap(key) {
  if (geoState.maps[key]) {
    geoState.maps[key].invalidateSize();
  }
}

function addMapMarkers(key, places) {
  let layer = geoState.markers[key];
  if (!layer) return;

  layer.clearLayers();

  places.forEach(p => {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return;

    L.marker([p.lat, p.lon])
      .addTo(layer)
      .bindPopup('<b>' + esc(p.name) + '</b><br>' +
        esc(p.address || 'Location'));
  });
}

function placeProps(p) {
  let x = p.properties || {};

  return {
    name: x.name || x.address_line1 || x.categories?.[0] || 'Unnamed place',
    lat: Number(x.lat),
    lon: Number(x.lon),
    address: x.formatted || x.address_line2 || '',
    city: x.city || x.district || '',
    state: x.state || '',
    country: x.country || '',
    categories: x.categories || [],
    website: x.website || '',
    place_id: x.place_id
  };
}

async function searchPlacesAround(query, categories, limit = 20, opts = {}) {
  if (!hasGeoKey()) {
    throw new Error('Add your Geoapify API key at the top of script.js.');
  }

  let loc = await geocode(indiaSearchText(query));
  let lat = Number(loc.lat);
  let lon = Number(loc.lon);
  let radius = opts.radius || 7000;

  let url =
    'https://api.geoapify.com/v2/places' +
    '?categories=' + encodeURIComponent(categories) +
    '&filter=circle:' + lon + ',' + lat + ',' + radius +
    '&bias=proximity:' + lon + ',' + lat +
    '&limit=' + Math.min(limit, 20) +
    '&apiKey=' + encodeURIComponent(GEOAPIFY_API_KEY);

  let data = await geoRequest(url);

  let places = (data.features || [])
    .map(placeProps)
    .filter(p =>
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lon)
    );

  return {
    center: [lat, lon],
    places,
    location: loc
  };
}

/* =========================================================
   PLACE RESULT CARDS
========================================================= */

function renderPlaceCards(targetId, places, kind) {
  let target = $(targetId);
  if (!target) return;

  if (!places.length) {
    target.innerHTML =
      '<p class="hint">No matching places were returned for this search. Try another area or category.</p>';
    return;
  }

  let visible = 4;

  target.dataset.visible = String(visible);
  target.dataset.kind = kind;

  target.innerHTML = places.slice(0, 20).map((p, i) =>
    `<article class="map-place ${i >= visible ? 'progressive-hidden hidden' : ''}">
      <strong>${i + 1}. ${esc(p.name)}</strong>
      <p>${esc(p.address || 'Address not available')}</p>
      <div class="place-links">
        <a target="_blank" rel="noopener"
          href="${mapsSearch(p.name + ' ' + (p.address || safeValue('to')))}">
          Open in Maps
        </a>
        ${p.website
          ? `<a target="_blank" rel="noopener" href="${esc(p.website)}">Website &#8599;</a>`
          : ''}
      </div>
      ${kind === 'trip' ? `
        <div class="day-choice">
          <label>ADD TO</label>
          <select class="choose-day">
            ${Array.from(
              { length: parseInt(safeValue('days')) || 1 },
              (_, d) => `<option value="${d + 1}">Day ${d + 1}</option>`
            ).join('')}
          </select>
          <button type="button" onclick="addGeoPlace(${i},this)">+ Add</button>
        </div>` : ''}
    </article>`
  ).join('') +
  (places.length > visible ? `
    <div class="show-more-wrap">
      <button type="button" class="show-more-btn"
        onclick="showMoreResults('${targetId}')">
        Show More (${places.length - visible} more)
      </button>
    </div>` : '');
}

function showMoreResults(targetId) {
  let target = $(targetId);
  if (!target) return;

  target.querySelectorAll('.progressive-hidden').forEach(el =>
    el.classList.remove('hidden')
  );

  let btn = target.querySelector('.show-more-wrap');
  if (btn) btn.remove();
}

/* =========================================================
   STAY SEARCH
========================================================= */

async function searchStayPlaces(category) {
  let area = safeValue('stayArea').trim() || safeValue('to').trim();
  let city = safeValue('to').trim();
  let status = $('stayMapStatus');

  if (!status) return;

  if (!area) {
    status.textContent = 'Enter a destination or landmark first.';
    return;
  }

  status.classList.remove('map-status-error');
  status.textContent = 'Searching nearby places…';

  try {
    let r = await searchPlacesAround(
      indiaSearchText(area, city),
      category,
      20
    );

    geoState.places.stay = r.places;

    ensureMap('stay', 'stayMap', r.center, 14);
    addMapMarkers('stay', r.places);
    renderPlaceCards('stayResults', r.places, 'stay');

    status.textContent =
      `Found ${r.places.length} nearby places. Map data: Geoapify; map tiles: OpenStreetMap.`;

    setTimeout(() => resizeMap('stay'), 100);

  } catch (e) {
    status.textContent = e.message;
    status.classList.add('map-status-error');
  }
}

/* =========================================================
   TRIP ATTRACTIONS
========================================================= */

async function searchTripAttractions(category) {
  let city = safeValue('to').trim();
  let status = $('tripExploreStatus');

  if (!status) return;

  if (!city) {
    status.textContent = 'Enter your destination in Tour basics first.';
    return;
  }

  category = category || safeValue('tripExploreCategory');

  status.classList.remove('map-status-error');
  status.textContent = 'Finding spots around ' + city + '…';

  try {
    let r = await searchPlacesAround(indiaSearchText(city), category, 20);

    geoState.places.trip = r.places;

    ensureMap('trip', 'tripExploreMap', r.center, 13);
    addMapMarkers('trip', r.places);
    renderPlaceCards('tripExploreResults', r.places, 'trip');

    status.textContent =
      `Found ${r.places.length} matching spots around ${city}. Choose a day on each result before adding it.`;

    setTimeout(() => resizeMap('trip'), 100);

  } catch (e) {
    status.textContent = e.message;
    status.classList.add('map-status-error');
  }
}

function addGeoPlace(index, button) {
  let p = geoState.places.trip[index];
  if (!p) return;

  let day = Number(
    button?.closest('.map-place')?.querySelector('.choose-day')?.value
  ) || 1;

  if (!$('day-list-' + day)) {
    delete $('dayExplore').dataset.renderedDays;
    renderDayExplore();
  }

  appendSavedPlace(day, p, 'Morning');

  if (button) {
    button.textContent = 'Added ✓';
    button.disabled = true;
    button.classList.add('secondary');
  }
}

/* =========================================================
   FOOD NEAR SELECTED PLACE
========================================================= */

function showFoodNearPlace(button) {
  let place = button.closest('.saved-place');
  if (!place) return;

  let name = place.dataset.name;
  let city = safeValue('to').trim();
  let old = place.querySelector('.food-near-panel');

  if (old) {
    old.remove();
    return;
  }

  let panel = document.createElement('div');
  panel.className = 'food-near-panel';

  panel.innerHTML =
    '<div class="hint">Searching restaurants near ' + esc(name) + '…</div>' +
    '<div class="food-near-map map-view"></div>' +
    '<div class="food-near-results map-results"></div>';

  place.appendChild(panel);

  searchFoodAtPlace(indiaSearchText(name, city), panel);
}

async function searchFoodAtPlace(query, panel) {
  try {
    let r = await searchPlacesAround(
      indiaSearchText(query),
      'catering.restaurant',
      20
    );

    let mapId = 'foodmap-' + Math.random().toString(36).slice(2);

    panel.querySelector('.food-near-map').id = mapId;

    let map = L.map(mapId).setView(r.center, 15);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    let group = L.layerGroup().addTo(map);

    r.places.forEach(p => {
      L.marker([p.lat, p.lon])
        .addTo(group)
        .bindPopup(esc(p.name));
    });

    let target = panel.querySelector('.food-near-results');
    target.id = 'foodresults-' + mapId;

    target.innerHTML = r.places.slice(0, 20).map((p, i) =>
      `<article class="map-place ${i >= 4 ? 'progressive-hidden hidden' : ''}">
        <strong>${i + 1}. ${esc(p.name)}</strong>
        <p>${esc(p.address)}</p>
        <a target="_blank" rel="noopener"
          href="${mapsSearch(p.name + ' ' + p.address)}">
          Open in Maps &#8599;
        </a>
      </article>`
    ).join('') || '<p class="hint">No nearby restaurants found.</p>';

    if (r.places.length > 4) {
      target.insertAdjacentHTML('beforeend',
        `<div class="show-more-wrap">
          <button type="button" class="show-more-btn"
            onclick="showMoreResults('${target.id}')">
            Show More (${r.places.length - 4} more)
          </button>
        </div>`
      );
    }

    setTimeout(() => map.invalidateSize(), 100);

  } catch (e) {
    let hint = panel.querySelector('.hint');
    if (hint) hint.textContent = e.message;
  }
}

/* =========================================================
   GENERAL EXPLORE SEARCH
========================================================= */

async function searchGeneralPlaces(city, category, label) {
  let status = $('exploreCategoryPanel');
  if (!status) return;

  status.innerHTML = `
    <div class="explore-results-heading">
      <div><span class="eyebrow">Now exploring</span><h3>${esc(label)}</h3>
      <p>Popular places around ${esc(city)}</p></div>
      <span class="explore-heading-icon">&#128205;</span>
    </div>
    <div class="explore-mini-highlights">
      <div class="explore-mini-card explore-mini-one"><img loading="lazy" src="https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=360&q=55" alt="City travel view"><span>DISCOVER</span><strong>Local favourites</strong></div>
      <div class="explore-mini-card explore-mini-two"><img loading="lazy" src="https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=360&q=55" alt="Nature travel view"><span>PLAN AHEAD</span><strong>Places worth a visit</strong></div>
    </div>
    <p class="hint explore-loading">Finding places around ${esc(city)}…</p>`;

  try {
    let r = await searchPlacesAround(indiaSearchText(city), category, 20);

    geoState.places.general = r.places;

    ensureMap('general', 'generalExploreMap', r.center, 13);
    addMapMarkers('general', r.places);

    let target = $('generalExploreResults');
    if (!target) return;

    target.innerHTML = r.places.slice(0, 20).map((p, i) =>
      `<article class="explore-place-card ${i >= 4 ? 'progressive-hidden hidden' : ''}">
        <div class="explore-place-topline"><span class="explore-place-number">${String(i + 1).padStart(2, '0')}</span><span class="explore-place-type">${esc(label)}</span></div>
        <h4>${esc(p.name)}</h4>
        <p class="explore-place-address">${esc(p.address || 'Address not available')}</p>
        <a class="explore-map-link" target="_blank" rel="noopener" href="${mapsSearch(p.name + ' ' + (p.address || city))}">Open in Maps</a>
        <div class="explore-add-row">
          <label for="explore-day-${i}">ADD TO</label>
          <select id="explore-day-${i}" aria-label="Choose trip day for ${esc(p.name)}">
            ${Array.from({ length: Math.max(1, Math.min(14, parseInt(safeValue('days')) || 3)) }, (_, d) => `<option value="${d + 1}">Day ${d + 1}</option>`).join('')}
          </select>
          <button type="button" class="explore-add-btn" onclick="addGeneralExplorePlace(${i},this)">+ Add</button>
        </div>
      </article>`
    ).join('') || '<div class="explore-empty-state"><span>&#128205;</span><strong>No matching places found</strong><p>Try another city or category.</p></div>';

    if (r.places.length > 4) {
      target.insertAdjacentHTML('beforeend',
        `<div class="show-more-wrap"><button type="button" class="show-more-btn" onclick="showMoreResults('generalExploreResults')">Show More (${r.places.length - 4} more)</button></div>`
      );
    }

    status.querySelector('.explore-loading')?.remove();
    status.insertAdjacentHTML('beforeend', `<p class="hint explore-found-note">Found ${r.places.length} ${esc(label)} places near ${esc(city)}.</p>`);
    setTimeout(() => resizeMap('general'), 100);

  } catch (e) {
    status.querySelector('.explore-loading')?.remove();
    status.insertAdjacentHTML('beforeend', '<p class="hint map-status-error">' + esc(e.message) + '</p>');
  }
}

function addGeneralExplorePlace(index, button) {
  const place = geoState.places.general[index];
  if (!place) return;

  const city = safeValue('exploreCity').trim();
  const destination = $('to');
  if (destination && !destination.value.trim()) destination.value = city;

  const daysField = $('days');
  const selectedDay = Number(button?.closest('.explore-place-card')?.querySelector('select')?.value) || 1;
  if (daysField && parseInt(daysField.value) < selectedDay) {
    const option = Array.from(daysField.options).find(o => parseInt(o.value) >= selectedDay || parseInt(o.textContent) >= selectedDay);
    if (option) daysField.value = option.value;
  }

  const dayCount = Math.max(selectedDay, parseInt(safeValue('days')) || 1);
  if (!$('day-list-' + selectedDay) || $('dayExplore')?.dataset.renderedDays !== String(dayCount)) {
    delete $('dayExplore').dataset.renderedDays;
    renderDayExplore();
  }

  const list = $('day-list-' + selectedDay);
  const alreadyAdded = list && Array.from(list.querySelectorAll('.saved-place')).some(x => x.dataset.name.toLowerCase() === String(place.name).toLowerCase());
  if (alreadyAdded) {
    if (button) { button.textContent = 'Added ✓'; button.disabled = true; }
    return;
  }

  appendSavedPlace(selectedDay, place, 'Morning');
  if (button) {
    button.textContent = 'Added ✓';
    button.disabled = true;
    button.classList.add('added');
  }
}

/* =========================================================
   EVENT LISTENERS
========================================================= */

function initializePlannerListeners() {
  [
    'actualFare',
    'returnFare',
    'returnPeople',
    'hotelAmount',
    'expense-amount',
    'people',
    'mode',
    'returnMode',
    'from',
    'to'
  ].forEach(id => {
    let el = $(id);
    if (!el) return;

    el.addEventListener('input', updateAmountPreviews);
    el.addEventListener('change', updateAmountPreviews);

    if (['from', 'to', 'mode'].includes(id)) {
      el.addEventListener('change', refreshOutboundLinks);
    }

    if (id === 'mode') {
      el.addEventListener('change', showTransportOptions);
    }

    if (['to', 'from', 'returnMode'].includes(id)) {
      el.addEventListener('change', updateReturnLinks);
    }
  });

  document.addEventListener('input', e => {
    if (['distance', 'mileage', 'fuelPrice', 'toll'].includes(e.target.id)) {
      updateAmountPreviews();
    }
  });

  $('exploreCity')?.addEventListener('input', renderExploreCategories);

  $('days')?.addEventListener('change', () => {
    if (activeStep >= 4) {
      delete $('dayExplore').dataset.renderedDays;
      renderDayExplore();
    }
  });
}

/* =========================================================
   SUPABASE AUTH + PRIVATE TRIP HISTORY
========================================================= */

let damtourSupabase = null;
let damtourSession = null;
let damtourHistory = [];
let damtourAuthReady = false;
let damtourEditingTripId = null;
let damtourRestoringTrip = false;

function damtourGetClient() {
  if (damtourSupabase) return damtourSupabase;

  if (!window.supabase || !window.supabase.createClient) {
    throw new Error(
      'Supabase library did not load. Check your internet connection and script order.'
    );
  }

  if (
    !DAMTOUR_SUPABASE_URL.trim() ||
    !DAMTOUR_SUPABASE_PUBLISHABLE_KEY.trim() ||
    DAMTOUR_SUPABASE_URL.includes('PASTE_') ||
    DAMTOUR_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_')
  ) {
    throw new Error(
      'Add your Supabase Project URL and Publishable key in script.js.'
    );
  }

  try {
    damtourSupabase = window.supabase.createClient(
      DAMTOUR_SUPABASE_URL,
      DAMTOUR_SUPABASE_PUBLISHABLE_KEY
    );
  } catch (e) {
    throw new Error(
      'Invalid Supabase configuration. Check your Project URL and Publishable key.'
    );
  }

  return damtourSupabase;
}

function damtourSetText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function damtourSetHidden(id, hidden) {
  const el = $(id);
  if (el) el.classList.toggle('hidden', !!hidden);
}

/* =========================================================
   COLLECT TRIP DATA
========================================================= */

function damtourCollectTrip() {
  const fields = {};

  document.querySelectorAll(
    '#tripScreen input[id], #tripScreen select[id], #tripScreen textarea[id]'
  ).forEach(el => {
    if (el.type === 'button' || el.type === 'submit') return;
    fields[el.id] = el.value;
  });

  const days = [];

  document.querySelectorAll('#dayExplore [id^="day-list-"]').forEach(list => {
    const day = Number(list.id.replace('day-list-', ''));

    const places = Array.from(
      list.querySelectorAll('.saved-place')
    ).map(card => {
      const food = card.querySelector('.food-input');
      const journey = card.querySelector('.journey-panel');

      return {
        name: card.dataset.name || '',
        time: card.dataset.time || 'Morning',
        lat: card.dataset.lat || '',
        lon: card.dataset.lon || '',
        foodAmount: food ? food.value : '',
        localMode: journey?.querySelector('.local-mode')?.value || '',
        localAmount: journey?.querySelector('.local-amount')?.value || '',
        localType: journey?.querySelector('.local-type')?.value || ''
      };
    });

    days.push({ day, places });
  });

  return {
    version: 1,
    fields,
    days,
    expenses: Array.isArray(otherExpenseRows) ? otherExpenseRows : [],
    summary: currentSummary || null,
    savedAt: new Date().toISOString()
  };
}

/* =========================================================
   RESTORE EXPENSES
========================================================= */

function damtourRenderExpenses(rows) {
  otherExpenses = 0;
  otherExpenseRows = [];

  const list = $('expense-list');
  if (list) list.innerHTML = '';

  (Array.isArray(rows) ? rows : []).forEach(item => {
    const amount = Number(item.amount) || 0;
    const name = String(item.name || 'Expense');
    const cat = String(item.cat || 'Other');

    otherExpenses += amount;
    otherExpenseRows.push({ name, amount, cat });

    if (list) {
      const row = document.createElement('div');
      row.className = 'summary-row';
      row.innerHTML =
        `<span>${esc(cat)} &middot; ${esc(name)}</span><b>${money(amount)}</b>`;
      list.appendChild(row);
    }
  });
}

/* =========================================================
   RESTORE SAVED TRIP
========================================================= */

function damtourRestoreTrip(data) {
  if (!data || typeof data !== 'object') {
    throw new Error('This saved trip has no readable trip data.');
  }

  const fields = data.fields || {};

  Object.entries(fields).forEach(([id, value]) => {
    const el = $(id);

    if (
      el &&
      el.matches('#tripScreen input, #tripScreen select, #tripScreen textarea')
    ) {
      el.value = value == null ? '' : String(value);
    }
  });

  if ($('dayExplore')) {
    delete $('dayExplore').dataset.renderedDays;
    renderDayExplore();
  }

  (Array.isArray(data.days) ? data.days : []).forEach(dayData => {
    const day = Number(dayData.day) || 1;
    if (!$('day-list-' + day)) return;

    (Array.isArray(dayData.places) ? dayData.places : []).forEach(saved => {
      appendSavedPlace(day, {
        name: String(saved.name || ''),
        lat: saved.lat === '' ? null : Number(saved.lat),
        lon: saved.lon === '' ? null : Number(saved.lon),
        formatted: safeValue('to')
      }, saved.time || 'Morning');

      const cards = Array.from(
        $('day-list-' + day).querySelectorAll('.saved-place')
      );

      const card = cards[cards.length - 1];
      if (!card) return;

      const strong = card.querySelector('strong');

      if (strong) {
        strong.textContent =
          String(saved.name || '') + ' · ' + (saved.time || 'Morning');
      }

      if (saved.foodAmount !== undefined && card.querySelector('.food-input')) {
        card.querySelector('.food-input').value = saved.foodAmount;
      }

      const mode = card.querySelector('.local-mode');
      const amount = card.querySelector('.local-amount');
      const type = card.querySelector('.local-type');

      if (mode && saved.localMode) {
        mode.value = saved.localMode;
        updateLocalTravelLinks(mode);
      }

      if (amount && saved.localAmount !== undefined) {
        amount.value = saved.localAmount;
      }

      if (type && saved.localType) {
        type.value = saved.localType;
      }
    });
  });

  damtourRenderExpenses(data.expenses || []);

  updateAmountPreviews();
  currentSummary = data.summary || null;

  damtourRestoringTrip = true;
  showScreen('tripScreen');
  damtourRestoringTrip = false;

  const saveButton = $('saveTripBtn');

  if (saveButton) {
    saveButton.textContent = 'Update Saved Trip';
  }

  nextStep(1);

  alert(
    'Saved trip loaded. Review it and continue editing, then choose View budget estimate to refresh the total.'
  );
}

/* =========================================================
   GOOGLE SIGN IN (SUPABASE OAUTH)
========================================================= */

async function signInWithGoogle() {
  const button = $('googleSignInBtn');
  if (button) { button.disabled = true; button.classList.add('is-loading'); }

  try {
    const sb = damtourGetClient();
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + window.location.pathname
      }
    });
    if (error) throw error;
  } catch (e) {
    alert(e.message || 'Google sign-in could not be started. Check Supabase Google provider settings.');
    if (button) { button.disabled = false; button.classList.remove('is-loading'); }
  }
}

/* =========================================================
   SIGN UP
========================================================= */

async function signUpUser() {
  const email = safeValue('authEmail').trim();
  const password = safeValue('authPassword');

  if (!email || password.length < 6) {
    alert(
      'Enter a valid email address and a password with at least 6 characters.'
    );
    return;
  }

  try {
    const sb = damtourGetClient();

    const { data, error } = await sb.auth.signUp({
      email,
      password
    });

    if (error) throw error;

    if (data.session) {
      alert('Account created and signed in successfully.');
    } else {
      alert(
        'Account created. Check your email for the confirmation link, then sign in.'
      );
    }

  } catch (e) {
    alert(e.message || 'Could not create your account.');
  }
}

/* =========================================================
   SIGN IN
========================================================= */

async function signInUser() {
  const email = safeValue('authEmail').trim();
  const password = safeValue('authPassword');

  if (!email || !password) {
    alert('Enter your email address and password.');
    return;
  }

  try {
    const sb = damtourGetClient();

    const { error } = await sb.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

  } catch (e) {
    alert(e.message || 'Sign in failed.');
  }
}

/* =========================================================
   SIGN OUT
========================================================= */

async function signOutUser() {
  try {
    const sb = damtourGetClient();

    const { error } = await sb.auth.signOut();

    if (error) throw error;

    damtourEditingTripId = null;

  } catch (e) {
    alert(e.message || 'Could not sign out.');
  }
}

/* =========================================================
   AUTH UI + MENU SYNC
========================================================= */

function damtourUpdateAuthUI() {
  const signedIn = !!damtourSession?.user;

  window.damtourSession = damtourSession;

  damtourSetHidden('authForms', signedIn);
  damtourSetHidden('signedInPanel', !signedIn);
  damtourSetHidden('historyGuestNotice', signedIn);
  damtourSetHidden('historyAccountNotice', !signedIn);

  damtourSetText(
    'authStatusText',
    signedIn
      ? 'Your account is active. Saved trips stay private to your account.'
      : 'Plan freely as a guest or sign in to save your tours.'
  );

  damtourSetText(
    'signedInEmail',
    damtourSession?.user?.email || ''
  );

  damtourSetText(
    'savedTripCount',
    `${damtourHistory.length} / 3`
  );

  damtourSetText(
    'saveTripHint',
    signedIn
      ? 'Your trip will be saved privately to your account. Maximum 3 saved trips.'
      : 'Sign in to save up to 3 trips to your account, or print/save as PDF anytime.'
  );

  damtourSyncAvatar();

  const saveBtn = $('saveTripBtn');

  if (saveBtn) {
    saveBtn.textContent = signedIn
      ? 'Save Trip'
      : 'Sign in to Save';
  }

  if (typeof window.updateMenuAuthState === 'function') {
    window.updateMenuAuthState();
  }
}

/* =========================================================
   LOAD PRIVATE TRIP HISTORY
========================================================= */

async function damtourLoadHistory() {
  if (!damtourSession?.user) {
    damtourHistory = [];
    damtourRenderHistory();
    damtourUpdateAuthUI();
    return;
  }

  try {
    const sb = damtourGetClient();

    const { data, error } = await sb
      .from('damtour_trips')
      .select('id,title,trip_data,created_at,updated_at')
      .order('updated_at', { ascending: false });

    if (error) throw error;

    damtourHistory = data || [];

    damtourRenderHistory();
    damtourUpdateAuthUI();

  } catch (e) {
    const target = $('tripHistoryList');

    if (target) {
      target.innerHTML =
        `<p class="hint map-status-error">${esc(e.message || 'Could not load Trip History.')}</p>`;
    }
  }
}

/* =========================================================
   RENDER TRIP HISTORY
========================================================= */

function damtourRenderHistory() {
  const target = $('tripHistoryList');
  if (!target) return;

  if (!damtourSession?.user) {
    target.innerHTML =
      '<p class="muted">Sign in to view your saved trips.</p>';
    return;
  }

  if (!damtourHistory.length) {
    target.innerHTML =
      '<p class="muted">No saved trips yet. Finish a plan and tap Save Trip.</p>';
    return;
  }

  target.innerHTML = damtourHistory.map(trip => {
    const title = esc(trip.title || 'My trip');
    const date = trip.updated_at
      ? new Date(trip.updated_at).toLocaleDateString()
      : '';

    return `
      <article class="summary-row" style="display:block;padding:14px 0">
        <strong>${title}</strong>
        <p class="muted">Last updated: ${esc(date)}</p>
        <div class="actions">
          <button type="button"
            onclick="loadSavedTrip('${esc(trip.id)}')">
            Open / Edit
          </button>
          <button type="button" class="secondary"
            onclick="deleteSavedTrip('${esc(trip.id)}')">
            Delete
          </button>
        </div>
      </article>`;
  }).join('');
}

/* =========================================================
   SAVE TRIP
========================================================= */

async function saveCurrentTrip() {
  if (!damtourSession?.user) {
    showScreen('profileScreen');

    alert(
      'Please sign in or create an account before saving a trip. You can still download the PDF as a guest.'
    );

    return;
  }

  try {
    const sb = damtourGetClient();
    const payload = damtourCollectTrip();

    const title =
      `${safeValue('days') || 'Trip'} to ${safeValue('to').trim() || 'My destination'}`;

    const { data, error } = await sb.rpc('save_trip_with_limit', {
      p_trip_id: damtourEditingTripId,
      p_title: title,
      p_trip_data: payload
    });

    if (error) throw error;

    const savedId = typeof data === 'string'
      ? data
      : data?.id;

    await damtourLoadHistory();

    damtourEditingTripId = savedId || damtourEditingTripId;

    alert(
      damtourEditingTripId
        ? 'Trip saved / updated in your Trip History.'
        : 'Trip saved to your Trip History.'
    );

    return savedId;

  } catch (e) {
    alert(
      e.message || 'Could not save trip. Check your connection and database setup.'
    );
  }
}

/* =========================================================
   OPEN SAVED TRIP
========================================================= */

async function loadSavedTrip(id) {
  try {
    const trip = damtourHistory.find(x => x.id === id);

    if (!trip) {
      throw new Error(
        'Saved trip not found. Refresh Trip History and try again.'
      );
    }

    damtourEditingTripId = trip.id;

    damtourRestoreTrip(trip.trip_data);

  } catch (e) {
    alert(e.message || 'Could not open this trip.');
  }
}

/* =========================================================
   UPDATE SAVED TRIP
========================================================= */

async function updateSavedTrip(id) {
  try {
    const sb = damtourGetClient();
    const payload = damtourCollectTrip();

    const title =
      `${safeValue('days') || 'Trip'} to ${safeValue('to').trim() || 'My destination'}`;

    const { error } = await sb.rpc('save_trip_with_limit', {
      p_trip_id: id,
      p_title: title,
      p_trip_data: payload
    });

    if (error) throw error;

    await damtourLoadHistory();

    alert('Trip changes updated.');

  } catch (e) {
    alert(e.message || 'Could not update trip.');
  }
}

/* =========================================================
   DELETE SAVED TRIP
========================================================= */

async function deleteSavedTrip(id) {
  if (!confirm('Delete this saved trip? This cannot be undone.')) {
    return;
  }

  try {
    const sb = damtourGetClient();

    const { error } = await sb
      .from('damtour_trips')
      .delete()
      .eq('id', id);

    if (error) throw error;

    await damtourLoadHistory();

  } catch (e) {
    alert(e.message || 'Could not delete trip.');
  }
}

/* =========================================================
   INITIALIZE SUPABASE AUTH
========================================================= */

async function damtourInitAuth() {
  try {
    const sb = damtourGetClient();

    const { data, error } = await sb.auth.getSession();

    if (error) throw error;

    damtourSession = data.session;
    damtourAuthReady = true;

    damtourUpdateAuthUI();

    await damtourLoadHistory();

    sb.auth.onAuthStateChange((_event, session) => {
      damtourSession = session;
      damtourAuthReady = true;

      damtourUpdateAuthUI();

      Promise.resolve().then(() => damtourLoadHistory());
    });

  } catch (e) {
    damtourAuthReady = true;

    damtourSession = null;
    window.damtourSession = null;

    damtourSetText(
      'authStatusText',
      e.message ||
      'Account sign-in is not configured yet. Guest trip planning and PDF download remain available.'
    );

    damtourSetHidden('authForms', false);
    damtourSetHidden('signedInPanel', true);

    damtourSetText(
      'tripHistoryList',
      'Sign in to view your saved trips.'
    );

    if (typeof window.updateMenuAuthState === 'function') {
      window.updateMenuAuthState();
    }
  }
}

/* =========================================================
   MENU NAVIGATION INTEGRATION
========================================================= */

const damtourOriginalShowScreen = showScreen;

showScreen = function(id, button) {
  if (id === 'tripScreen' && !damtourRestoringTrip) {
    damtourEditingTripId = null;

    const saveButton = $('saveTripBtn');

    if (saveButton) {
      saveButton.textContent = damtourSession?.user ? 'Save Trip' : 'Sign in to Save';
    }
  }

  damtourOriginalShowScreen(id, button);

  if (id === 'historyScreen' && damtourSession?.user) {
    damtourLoadHistory();
  }
};

/* =========================================================
   APP INITIALIZATION
========================================================= */

function damtourInitializeApp() {
  initializePlannerListeners();

  renderExploreCategories();
  showTransportOptions();
  updateAmountPreviews();
  loadProfile();

  window.damtourSession = damtourSession;

  damtourInitAuth();
}

if (document.readyState === 'loading') {
  document.addEventListener(
    'DOMContentLoaded',
    damtourInitializeApp,
    { once: true }
  );
} else {
  damtourInitializeApp();
}

/* =========================================================
   END OF DAM TOUR SCRIPT
========================================================= */
