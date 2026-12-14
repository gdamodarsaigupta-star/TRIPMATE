/* =========================================================
   DAM TOUR 1.6 + AI PLANNER + MANUAL PLANNER SYNC + SEO (PART 1)
========================================================= */

const GEOAPIFY_API_KEY = "9b27725a26c642fb9693487e1b184b7c";
const DAMTOUR_SUPABASE_URL = "https://uvadifidwasijjrgljpv.supabase.co";
const DAMTOUR_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pFinzW6alfE7hu0_T3q-jg_Jq3iGbcn";

const $ = id => document.getElementById(id);

let activeStep = 1;
let otherExpenses = 0;
let otherExpenseRows = [];
let currentSummary = null;
let estimatedDistanceKm = 0;
let lastResolvedRouteKey = '';

let lastAutoOutboundFare = null;
let lastAutoReturnFare = null;
let userEditedOutboundFare = false;
let userEditedReturnFare = false;

let aiPlanState = null;
let activeAIDay = 1;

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
  "Temples": { terms: "famous temples", slot: "Morning", cost: 100 },
  "Parks": { terms: "public parks and gardens", slot: "Evening", cost: 60 },
  "Malls": { terms: "shopping malls", slot: "Evening", cost: 500 },
  "Historical Places": { terms: "famous historical places forts monuments", slot: "Morning", cost: 150 },
  "Nature & Waterfalls": { terms: "nature places waterfalls viewpoints", slot: "Afternoon", cost: 200 },
  "Beaches": { terms: "famous beaches", slot: "Evening", cost: 50 },
  "Amusement & Water Parks": { terms: "amusement parks water parks theme parks", slot: "Afternoon", cost: 900 }
};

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

function resolveSmartStationOrStand(rawPlace, city = '') {
  const p = String(rawPlace || '').trim();
  const c = String(city || '').trim();
  const lowerP = p.toLowerCase();
  const lowerC = c.toLowerCase();

  if (/\b(bus\s*stand|bus\s*stop|bus\s*depot|rtc\s*stand|main\s*bus)\b/i.test(lowerP)) {
    if (lowerC.includes('vizag') || lowerC.includes('visakhapatnam')) {
      return 'Dwaraka Bus Station RTC Complex, Visakhapatnam, Andhra Pradesh, India';
    }
    if (lowerC.includes('hyderabad') || lowerC.includes('secunderabad')) {
      return 'Mahatma Gandhi Bus Station MGBS, Hyderabad, Telangana, India';
    }
    if (lowerC.includes('vijayawada')) {
      return 'PNBS Pandit Nehru Bus Station, Vijayawada, Andhra Pradesh, India';
    }
    if (lowerC.includes('chennai')) {
      return 'CMBT Koyambedu Bus Terminus, Chennai, Tamil Nadu, India';
    }
    if (lowerC.includes('bengaluru') || lowerC.includes('bangalore')) {
      return 'Kempegowda Bus Station Majestic, Bengaluru, Karnataka, India';
    }
    if (c) return `${c} main RTC bus stand bus station, India`;
  }

  if (/^(railway\s*station|train\s*station|main\s*station|junction)$/i.test(lowerP)) {
    if (lowerC.includes('hyderabad')) {
      return 'Secunderabad Junction Railway Station, Hyderabad, Telangana, India';
    }
    if (lowerC.includes('vizag') || lowerC.includes('visakhapatnam')) {
      return 'Visakhapatnam Junction Railway Station, Visakhapatnam, Andhra Pradesh, India';
    }
    if (lowerC.includes('vijayawada')) {
      return 'Vijayawada Junction Railway Station, Vijayawada, Andhra Pradesh, India';
    }
    if (lowerC.includes('chennai')) {
      return 'Puratchi Thalaivar Dr MGR Central Railway Station, Chennai, Tamil Nadu, India';
    }
    if (lowerC.includes('bengaluru') || lowerC.includes('bangalore')) {
      return 'KSR Bengaluru City Junction Railway Station, Bengaluru, Karnataka, India';
    }
    if (c) return `${c} main railway station junction, India`;
  }

  let q = p;
  if (c && !q.toLowerCase().includes(c.toLowerCase())) {
    q = q ? `${q}, ${c}` : c;
  }
  if (!/\bindia\b/i.test(q)) {
    q = q ? `${q}, India` : 'India';
  }
  return q;
}

function indiaSearchText(place, city = '') {
  return resolveSmartStationOrStand(place, city);
}

function hasGeoKey() {
  return Boolean(GEOAPIFY_API_KEY && GEOAPIFY_API_KEY.trim());
}

function safeValue(id, fallback = '') {
  return $(id)?.value ?? fallback;
}

function safeText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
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
   DYNAMIC SEO, PAGE STRUCTURE & URL ROUTER FOR GOOGLE BOTS
========================================================= */

const ROUTE_MAP = {
  home: 'homeScreen',
  trip: 'tripScreen',
  ai: 'tripScreen',
  explore: 'exploreScreen',
  history: 'historyScreen',
  saved: 'historyScreen',
  profile: 'profileScreen'
};

const SCREEN_TO_ROUTE = {
  homeScreen: 'home',
  tripScreen: 'trip',
  exploreScreen: 'explore',
  historyScreen: 'saved',
  profileScreen: 'profile'
};

function updateDynamicSEO(canonicalRoute, stepNum = null, skipPush = false) {
  const baseOrigin = 'https://www.damtour.online';
  const url = new URL(baseOrigin + '/');

  const fromVal = (safeValue('from') || safeValue('aiSource')).trim();
  const toVal = (safeValue('to') || safeValue('aiDestination')).trim();
  const daysVal = safeValue('days').trim();
  const startDateVal = safeValue('aiStartDate').trim();
  const exploreCityVal = safeValue('exploreCity').trim();

  let title = 'DAM Tour – Smart Tour & Budget Planner';
  let description = 'Plan day-by-day tours, compare travel modes, map nearby hotels and attractions, and estimate your full trip budget with DAM Tour.';
  let pageName = 'Home';

  if (canonicalRoute === 'trip') {
    pageName = 'Tour Planner';
    url.searchParams.set('page', 'trip');
    if (fromVal) url.searchParams.set('from', fromVal);
    if (toVal) url.searchParams.set('to', toVal);
    if (daysVal) url.searchParams.set('days', daysVal.replace(/\s+/g, '-').toLowerCase());
    if (startDateVal) url.searchParams.set('start', startDateVal);
    if (stepNum) url.searchParams.set('step', String(stepNum));

    if (fromVal && toVal) {
      title = `${fromVal} to ${toVal} ${daysVal || ''} Tour Plan, Hotels, Food & Budget | DAM Tour`.replace(/\s+/g, ' ').trim();
      description = `${fromVal} to ${toVal} ${daysVal || ''} itinerary, hotel & food costs, day-wise stops, and full budget estimate on DAM Tour.`.replace(/\s+/g, ' ').trim();
    } else if (toVal) {
      title = `${toVal} Tour Itinerary, Hotels, Food & Budget (${daysVal || 'Day-wise'}) | DAM Tour`;
      description = `Plan a ${daysVal || 'day-by-day'} trip to ${toVal}. View hotels, food estimates, tourist spots, and full budget on DAM Tour.`;
    } else {
      title = 'AI & Manual Tour Planner – Itinerary, Hotels & Budget | DAM Tour';
      description = 'Generate an AI tour plan with hotel, food, and stop details synced directly into Manual Planner with full budget tracking.';
    }
  } else if (canonicalRoute === 'explore') {
    pageName = 'Explore Places';
    url.searchParams.set('page', 'explore');
    if (exploreCityVal) {
      url.searchParams.set('city', exploreCityVal);
      title = `Places to Visit in ${exploreCityVal} – Temples, Beaches, Parks & Malls | DAM Tour`;
      description = `Discover top tourist attractions, temples, parks, beaches, and shopping places in ${exploreCityVal} and add them to your trip day.`;
    } else {
      title = 'Explore Tourist Places Across India | DAM Tour';
      description = 'Browse temples, parks, beaches, historical spots, and viewpoints for any city and add stops directly into your tour.';
    }
  } else if (canonicalRoute === 'saved') {
    pageName = 'Saved Trips';
    url.searchParams.set('page', 'saved');
    title = 'Saved Trips & Itineraries | DAM Tour';
    description = 'View, reopen, edit, or export your saved tour plans and travel budgets on DAM Tour.';
  } else if (canonicalRoute === 'profile') {
    pageName = 'Account & Profile';
    url.searchParams.set('page', 'profile');
    title = 'Account & Traveller Profile | DAM Tour';
    description = 'Manage your DAM Tour account, saved trips, and traveller display preferences.';
  }

  document.title = title;
  $('metaDescription')?.setAttribute('content', description);
  $('canonicalLink')?.setAttribute('href', url.toString());
  $('ogUrl')?.setAttribute('content', url.toString());
  $('ogTitle')?.setAttribute('content', title);
  $('ogDescription')?.setAttribute('content', description);

  const schemaEl = $('seoSchema');
  if (schemaEl) {
    try {
      const schemaObj = JSON.parse(schemaEl.textContent);
      schemaObj.name = title;
      schemaObj.url = url.toString();
      schemaObj.description = description;
      schemaObj.mainEntityOfPage = {
        "@type": "WebPage",
        "@id": url.toString(),
        "name": pageName
      };
      schemaEl.textContent = JSON.stringify(schemaObj, null, 2);
    } catch (e) {}
  }

  if (!skipPush) {
    const nextSearch = url.search || '/';
    if ((window.location.search || '/') !== nextSearch) {
      window.history.pushState({ route: canonicalRoute, step: stepNum }, title, nextSearch);
    }
  }
}

function navigateTo(route, stepNum = null, skipPush = false) {
  const cleanRoute = String(route || 'home').toLowerCase();
  const screenId = ROUTE_MAP[cleanRoute] || 'homeScreen';
  const canonicalRoute = SCREEN_TO_ROUTE[screenId] || 'home';

  showScreen(screenId, null, stepNum);
  updateDynamicSEO(canonicalRoute, canonicalRoute === 'trip' ? (stepNum || activeStep || 1) : null, skipPush);
}

function applyQueryParamsToInputs(params) {
  const page = (params.get('page') || '').toLowerCase();
  const from = params.get('from');
  const to = params.get('to');
  const days = params.get('days');
  const start = params.get('start');
  const pax = params.get('pax');
  const budget = params.get('budget');
  const cats = params.get('cats');
  const city = params.get('city');
  const stepParam = parseInt(params.get('step') || '', 10);

  if (from) {
    if ($('from')) $('from').value = from;
    if ($('aiSource')) $('aiSource').value = from;
  }
  if (to) {
    if ($('to')) $('to').value = to;
    if ($('aiDestination')) $('aiDestination').value = to;
    if ($('homeDestination')) $('homeDestination').value = to;
  }
  if (start && $('aiStartDate')) {
    $('aiStartDate').value = start;
  }
  if (pax && $('aiPax')) {
    $('aiPax').value = pax;
  }
  if (budget) {
    if ($('aiBudget')) $('aiBudget').value = budget;
    if ($('budget')) $('budget').value = budget;
  }
  if (days) {
    const normalizedDays = days.replace(/-/g, ' ').toLowerCase();
    if ($('days')) {
      const matchOpt = Array.from($('days').options).find(o => o.textContent.toLowerCase() === normalizedDays);
      if (matchOpt) $('days').value = matchOpt.value;
    }
    const numDays = parseInt(days, 10);
    if (numDays && $('aiDays')) {
      $('aiDays').value = String(Math.min(7, Math.max(1, numDays)));
    }
  }
  if (cats) {
    const chosen = cats.split(',').map(s => s.trim().toLowerCase()).slice(0, 5);
    document.querySelectorAll('#aiCategoryChips .ai-chip').forEach(chip => {
      const isMatch = chosen.includes((chip.dataset.cat || '').toLowerCase());
      chip.classList.toggle('active', isMatch);
    });
  }
  if (city && $('exploreCity')) {
    $('exploreCity').value = city;
  }

  let route = 'home';
  if (page && ROUTE_MAP[page]) {
    route = page;
  } else if (to || from) {
    route = 'trip';
  } else if (city) {
    route = 'explore';
  }

  const validStep = stepParam >= 1 && stepParam <= 5 ? stepParam : 1;
  showScreen(ROUTE_MAP[route] || 'homeScreen', null, route === 'trip' ? validStep : null);
  updateDynamicSEO(route, route === 'trip' ? validStep : null, true);

  if (route === 'trip' && to) {
    switchPlannerMode('ai');
    generateAITripPlan(true);
  }
  if (from && to) {
    autoCalculateRouteDistance();
  }
}

function handleRouteFromURL() {
  const params = new URLSearchParams(window.location.search);
  const hasQuery = Array.from(params.keys()).length > 0;

  if (hasQuery) {
    applyQueryParamsToInputs(params);
    return;
  }

  const rawHash = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!rawHash) {
    showScreen('homeScreen', null, null);
    updateDynamicSEO('home', null, true);
    return;
  }

  const [section, sub] = rawHash.split('/');
  const screenId = ROUTE_MAP[section] || 'homeScreen';
  const canonicalRoute = SCREEN_TO_ROUTE[screenId] || 'home';
  let stepNum = null;

  if (screenId === 'tripScreen' && sub && sub.startsWith('step-')) {
    const parsed = parseInt(sub.replace('step-', ''), 10);
    if (parsed >= 1 && parsed <= 5) stepNum = parsed;
  }

  showScreen(screenId, null, stepNum);
  updateDynamicSEO(canonicalRoute, canonicalRoute === 'trip' ? (stepNum || activeStep || 1) : null, true);
}

window.addEventListener('hashchange', handleRouteFromURL);
window.addEventListener('popstate', handleRouteFromURL);

function showScreen(id, button, targetStep = null) {
  document.querySelectorAll('.screen').forEach(s =>
    s.classList.remove('active')
  );

  $(id)?.classList.add('active');

  document.querySelectorAll('.tab').forEach(t =>
    t.classList.toggle('active', t.dataset.screen === id)
  );

  if (id === 'tripScreen') {
    if (targetStep && targetStep >= 1 && targetStep <= 5) {
      nextStep(targetStep, true);
    } else if (!damtourRestoringTrip) {
      nextStep(activeStep || 1, true);
    }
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

function switchPlannerMode(mode) {
  const isAI = mode === 'ai';
  $('aiPlannerSection')?.classList.toggle('hidden', !isAI);
  $('manualPlanner')?.classList.toggle('hidden', isAI);
  $('modeAiBtn')?.classList.toggle('primary', isAI);
  $('modeAiBtn')?.classList.toggle('secondary', !isAI);
  $('modeManualBtn')?.classList.toggle('primary', !isAI);
  $('modeManualBtn')?.classList.toggle('secondary', isAI);
  if (isAI && aiPlanState) {
    setTimeout(() => renderAIRouteMap(activeAIDay), 150);
  }
  if (!isAI) {
    if (aiPlanState) {
      syncAIPlanToManualPlanner();
    }
    setTimeout(() => resizeMap('arrival'), 150);
  }
}

function openAIPlanner() {
  const dest = safeValue('to').trim() || safeValue('homeDestination').trim();
  const src = safeValue('from').trim();
  if (dest && $('aiDestination')) $('aiDestination').value = dest;
  if (src && $('aiSource')) $('aiSource').value = src;
  navigateTo('trip', 1);
  switchPlannerMode('ai');
}

function startFromHome() {
  let v = safeValue('homeDestination').trim();
  if (!v) {
    alert('Please enter a destination.');
    return;
  }
  $('to').value = v;
  if ($('aiDestination')) $('aiDestination').value = v;
  activeStep = 1;
  navigateTo('trip', 1);
  switchPlannerMode('manual');
  autoCalculateRouteDistance();
}

function startAIFromHome() {
  let v = safeValue('homeDestination').trim();
  if (v) {
    if ($('to')) $('to').value = v;
    if ($('aiDestination')) $('aiDestination').value = v;
  }
  navigateTo('trip', 1);
  switchPlannerMode('ai');
  if (v) generateAITripPlan();
}

function chooseCity(c) {
  if ($('homeDestination')) $('homeDestination').value = c;
  if ($('to')) $('to').value = c;
  if ($('aiDestination')) $('aiDestination').value = c;
  activeStep = 1;
  navigateTo('trip', 1);
  switchPlannerMode('ai');
  autoCalculateRouteDistance();
  generateAITripPlan();
}

/* =========================================================
   AI TRIP PLANNER + FULL SYNC TO MANUAL PLANNER
========================================================= */

function toggleAICategory(btn) {
  if (!btn) return;
  const activeChips = Array.from(document.querySelectorAll('#aiCategoryChips .ai-chip.active'));
  if (!btn.classList.contains('active') && activeChips.length >= 5) {
    alert('You can pick up to 5 categories at a time.');
    return;
  }
  btn.classList.toggle('active');
}

function getSelectedAICategories() {
  const chosen = Array.from(document.querySelectorAll('#aiCategoryChips .ai-chip.active'))
    .map(b => b.dataset.cat)
    .filter(Boolean);
  return chosen.length ? chosen.slice(0, 5) : ['Temples', 'Nature & Waterfalls', 'Historical Places'];
}

function formatDayDate(startDateStr, dayOffset) {
  if (!startDateStr) return '';
  const d = new Date(startDateStr + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + (dayOffset - 1));
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function buildSmartIndianItinerary(source, dest, days, pax, cats, startDateStr) {
  const baseCoords = lookupFallbackCoords(dest) || [17.3850, 78.4867];
  const slots = ['Morning', 'Afternoon', 'Evening'];
  const dayPlans = [];

  for (let d = 1; d <= days; d++) {
    const stops = [];
    for (let s = 0; s < 3; s++) {
      const cat = cats[(d + s - 1) % cats.length] || 'Historical Places';
      const meta = categoryData[cat] || { slot: slots[s], cost: 150 };
      const angle = ((d * 3 + s) * 0.75);
      const radiusDeg = 0.015 + (s * 0.008);
      const lat = Number((baseCoords[0] + Math.sin(angle) * radiusDeg).toFixed(5));
      const lon = Number((baseCoords[1] + Math.cos(angle) * radiusDeg).toFixed(5));

      const stopName =
        d === 1 && s === 0 ? `${dest} Arrival & Local Breakfast Walk` :
        cat === 'Temples' ? `Famous Temple in ${dest} (Stop ${d}.${s + 1})` :
        `${dest} ${cat} Highlight ${d}.${s + 1}`;

      stops.push({
        name: stopName,
        category: cat,
        time: slots[s] || meta.slot,
        lat,
        lon,
        entryPerPerson: meta.cost,
        foodPerPerson: s === 1 ? 180 : 120,
        localTravelTotal: s === 0 ? 0 : 120
      });
    }

    dayPlans.push({
      day: d,
      dateLabel: formatDayDate(startDateStr, d),
      stops
    });
  }

  return dayPlans;
}

function generateAITripPlan(silent = false) {
  const source = safeValue('aiSource').trim() || safeValue('from').trim() || 'Hyderabad';
  const dest = safeValue('aiDestination').trim() || safeValue('to').trim();
  const startDate = safeValue('aiStartDate').trim();
  const pax = Math.max(1, parseInt(safeValue('aiPax'), 10) || 2);
  const days = Math.max(1, parseInt(safeValue('aiDays'), 10) || 3);
  const cats = getSelectedAICategories();
  const userBudgetRaw = safeValue('aiBudget').trim();
  const userBudget = userBudgetRaw !== '' ? Number(userBudgetRaw) : null;

  if (!dest) {
    if (!silent) alert('Please enter a destination city.');
    return;
  }

  const dayPlans = buildSmartIndianItinerary(source, dest, days, pax, cats, startDate);
  const c1 = lookupFallbackCoords(source);
  const c2 = lookupFallbackCoords(dest);
  const distKm = (c1 && c2) ? Math.max(25, haversineKm(c1[0], c1[1], c2[0], c2[1])) : (estimatedDistanceKm || 220);
  estimatedDistanceKm = distKm;

  const outboundPerPerson = calculateSlabFarePerPerson('Train', distKm);
  const returnPerPerson = calculateSlabFarePerPerson('Train', distKm);
  const travelTotal = (outboundPerPerson + returnPerPerson) * pax;

  const nights = Math.max(1, days - 1);
  const rooms = Math.max(1, Math.ceil(pax / 2));
  const hotelName = `${dest} Comfort Stay (${nights} Night${nights > 1 ? 's' : ''})`;
  const stayTotal = 1600 * nights * rooms;

  let activitiesAndFoodTotal = 0;
  dayPlans.forEach(dp => {
    dp.stops.forEach(st => {
      activitiesAndFoodTotal += ((st.entryPerPerson + st.foodPerPerson) * pax) + st.localTravelTotal;
    });
  });

  const estimatedTotal = Math.round(travelTotal + stayTotal + activitiesAndFoodTotal);

  aiPlanState = {
    source,
    dest,
    startDate,
    pax,
    days,
    cats,
    distKm,
    outboundPerPerson,
    returnPerPerson,
    hotelName,
    stayTotal,
    estimatedTotal,
    userBudget,
    dayPlans
  };

  syncAIPlanToManualPlanner();
  activeAIDay = 1;
  renderAIPreview();
  updateDynamicSEO('trip', activeStep || 1, false);
}

function syncAIPlanToManualPlanner() {
  if (!aiPlanState) return;

  if ($('from')) $('from').value = aiPlanState.source;
  if ($('to')) $('to').value = aiPlanState.dest;
  if ($('routeDistance')) $('routeDistance').value = String(aiPlanState.distKm);

  const peopleSelect = $('people');
  if (peopleSelect) {
    const pOpt = Array.from(peopleSelect.options).find(o => o.textContent.startsWith(aiPlanState.pax + ' '));
    if (pOpt) peopleSelect.value = pOpt.value;
  }

  const daySelect = $('days');
  if (daySelect) {
    const dOpt = Array.from(daySelect.options).find(o => parseInt(o.value, 10) === aiPlanState.days || o.textContent.startsWith(aiPlanState.days + ' '));
    if (dOpt) daySelect.value = dOpt.value;
  }

  if ($('actualFare')) {
    $('actualFare').value = String(aiPlanState.outboundPerPerson);
    userEditedOutboundFare = false;
  }
  if ($('returnFare')) {
    $('returnFare').value = String(aiPlanState.returnPerPerson);
    userEditedReturnFare = false;
  }

  if ($('selectedHotelName')) $('selectedHotelName').value = aiPlanState.hotelName;
  if ($('hotelAmount')) $('hotelAmount').value = String(aiPlanState.stayTotal);
  if ($('stayArea') && !safeValue('stayArea').trim()) $('stayArea').value = aiPlanState.dest;

  if (aiPlanState.userBudget !== null && aiPlanState.userBudget >= 0 && $('budget')) {
    $('budget').value = String(aiPlanState.userBudget);
  }

  if ($('dayExplore')) {
    delete $('dayExplore').dataset.renderedDays;
    renderDayExplore();

    aiPlanState.dayPlans.forEach(dp => {
      const list = $('day-list-' + dp.day);
      if (!list) return;
      list.innerHTML = '';
      dp.stops.forEach((st, idx) => {
        appendSavedPlace(dp.day, {
          name: st.name,
          lat: st.lat,
          lon: st.lon,
          formatted: aiPlanState.dest
        }, st.time);

        const cards = list.querySelectorAll('.saved-place');
        const card = cards[cards.length - 1];
        if (card) {
          const foodInput = card.querySelector('.food-input');
          if (foodInput) foodInput.value = String(st.foodPerPerson || 0);

          const localAmt = card.querySelector('.local-amount');
          if (localAmt && idx > 0) localAmt.value = String(st.localTravelTotal || 0);
        }
      });
    });
  }

  updateAmountPreviews();
}

function renderAIPreview() {
  if (!aiPlanState) return;
  const panel = $('aiResultPanel');
  const banner = $('aiBudgetBanner');
  const tabsEl = $('aiDayTabs');
  if (!panel || !banner || !tabsEl) return;

  panel.classList.remove('hidden');

  const { estimatedTotal, userBudget, pax, days, dest, source, distKm, startDate, hotelName, stayTotal } = aiPlanState;

  if (userBudget !== null && userBudget > 0) {
    const diff = userBudget - estimatedTotal;
    if (diff >= 0) {
      banner.className = 'ai-budget-banner ai-budget-ok';
      banner.textContent = `Estimated Total: ${money(estimatedTotal)} (Stay: ${money(stayTotal)} · ${hotelName}) vs Budget ${money(userBudget)} · Remaining: ${money(diff)} (${pax} pax, ${days} days${startDate ? ', ' + startDate : ''})`;
    } else {
      banner.className = 'ai-budget-banner ai-budget-over';
      banner.textContent = `Estimated Total: ${money(estimatedTotal)} (Stay: ${money(stayTotal)}) vs Budget ${money(userBudget)} · Extra needed: ${money(Math.abs(diff))} (${source} → ${dest}, ~${distKm} km)`;
    }
  } else {
    banner.className = 'ai-budget-banner ai-budget-info';
    banner.textContent = `AI Estimated Total: ${money(estimatedTotal)} · Hotel: ${money(stayTotal)} (${hotelName}) for ${pax} traveller(s), ${days} day(s) (${source} → ${dest}, ~${distKm} km)`;
  }

  tabsEl.innerHTML = aiPlanState.dayPlans.map(dp =>
    `<button type="button" class="ai-day-tab ${dp.day === activeAIDay ? 'active' : ''}" onclick="selectAIDay(${dp.day})">
      Day ${dp.day}${dp.dateLabel ? ' · ' + esc(dp.dateLabel) : ''}
    </button>`
  ).join('');

  renderAIDayStops(activeAIDay);
  setTimeout(() => renderAIRouteMap(activeAIDay), 120);
}

function selectAIDay(dayNum) {
  activeAIDay = dayNum;
  document.querySelectorAll('#aiDayTabs .ai-day-tab').forEach(btn => {
    btn.classList.toggle('active', btn.textContent.trim().startsWith(`Day ${dayNum}`));
  });
  renderAIDayStops(dayNum);
  setTimeout(() => renderAIRouteMap(dayNum), 120);
}

function renderAIDayStops(dayNum) {
  const stopsEl = $('aiDayStops');
  if (!stopsEl || !aiPlanState) return;
  const dayPlan = aiPlanState.dayPlans.find(d => d.day === dayNum) || aiPlanState.dayPlans[0];
  if (!dayPlan) return;

  stopsEl.innerHTML = dayPlan.stops.map((st, idx) =>
    `<div class="ai-stop-row">
      <div>
        <strong>${idx + 1}. ${esc(st.name)}</strong>
        <div class="muted" style="font-size:12px">${esc(st.time)} &middot; ${esc(st.category)} &middot; Food ${money(st.foodPerPerson)}/pax &middot; Est. ${money((st.entryPerPerson + st.foodPerPerson) * aiPlanState.pax + st.localTravelTotal)}</div>
      </div>
      <span class="badge">${esc(st.time)}</span>
    </div>`
  ).join('');
}

function renderAIRouteMap(dayNum) {
  if (!aiPlanState || !window.L || !$('aiRouteMap')) return;
  const dayPlan = aiPlanState.dayPlans.find(d => d.day === dayNum) || aiPlanState.dayPlans[0];
  if (!dayPlan) return;

  const coords = dayPlan.stops
    .filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon))
    .map(s => [s.lat, s.lon]);

  const center = coords[0] || lookupFallbackCoords(aiPlanState.dest) || [17.3850, 78.4867];
  const map = ensureMap('aiRoute', 'aiRouteMap', center, 13);
  if (!map) return;

  coords.forEach((pt, idx) => {
    const stop = dayPlan.stops[idx];
    L.marker(pt)
      .addTo(geoState.markers.aiRoute)
      .bindPopup(`<b>${idx + 1}. ${esc(stop.name)}</b><br>${esc(stop.time)}`);
  });

  if (coords.length > 1) {
    L.polyline(coords, { color: '#1e3a34', weight: 4, dashArray: '6,6' }).addTo(geoState.markers.aiRoute);
    map.fitBounds(coords, { padding: [24, 24] });
  }
  setTimeout(() => resizeMap('aiRoute'), 100);
}

function pushAIToManualPlanner(targetStep = 4) {
  if (!aiPlanState) {
    generateAITripPlan();
    if (!aiPlanState) return;
  }
  syncAIPlanToManualPlanner();
  switchPlannerMode('manual');
  nextStep(targetStep);
}

const CITY_COORDS_FALLBACK = {
  'hyderabad': [17.3850, 78.4867],
  'chennai': [13.0827, 80.2707],
  'bengaluru': [12.9716, 77.5946],
  'bangalore': [12.9716, 77.5946],
  'mumbai': [19.0760, 72.8777],
  'vijayawada': [16.5062, 80.6480],
  'visakhapatnam': [17.6868, 83.2185],
  'vizag': [17.6868, 83.2185],
  'tirupati': [13.6288, 79.4192],
  'delhi': [28.6139, 77.2090],
  'pune': [18.5204, 73.8567],
  'goa': [15.2993, 74.1240],
  'kochi': [9.9312, 76.2673],
  'ooty': [11.4102, 76.6950],
  'mysuru': [12.2958, 76.6394],
  'mysore': [12.2958, 76.6394],
  'warangal': [17.9689, 79.5941],
  'guntur': [16.3067, 80.4365],
  'nellore': [14.4426, 79.9865],
  'kurnool': [15.8281, 78.0373],
  'rajahmundry': [17.0005, 81.8040],
  'kakinada': [16.9891, 82.2475]
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = deg => deg * Math.PI / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 1.22);
}

function lookupFallbackCoords(cityName) {
  const key = String(cityName || '').trim().toLowerCase();
  if (!key) return null;
  if (CITY_COORDS_FALLBACK[key]) return CITY_COORDS_FALLBACK[key];
  const match = Object.keys(CITY_COORDS_FALLBACK).find(k => key.includes(k));
  return match ? CITY_COORDS_FALLBACK[match] : null;
}

async function autoCalculateRouteDistance() {
  const from = safeValue('from').trim();
  const to = safeValue('to').trim();
  const statusEl = $('distanceStatus');
  const distInput = $('routeDistance');

  if (!from || !to) {
    if (statusEl) {
      statusEl.textContent = 'Enter starting city and destination to estimate route distance.';
    }
    return;
  }

  const routeKey = `${from.toLowerCase()}->${to.toLowerCase()}`;
  if (routeKey === lastResolvedRouteKey && estimatedDistanceKm > 0) {
    updateAmountPreviews();
    return;
  }

  if (statusEl) statusEl.textContent = `Calculating distance between ${from} and ${to}…`;

  try {
    let c1 = lookupFallbackCoords(from);
    let c2 = lookupFallbackCoords(to);

    if ((!c1 || !c2) && hasGeoKey()) {
      if (!c1) {
        const g1 = await geocode(indiaSearchText(from));
        c1 = [Number(g1.lat), Number(g1.lon)];
      }
      if (!c2) {
        const g2 = await geocode(indiaSearchText(to));
        c2 = [Number(g2.lat), Number(g2.lon)];
      }
    }

    if (c1 && c2) {
      const km = Math.max(20, haversineKm(c1[0], c1[1], c2[0], c2[1]));
      estimatedDistanceKm = km;
      lastResolvedRouteKey = routeKey;

      if (distInput) distInput.value = km;
      if ($('distance') && !$('distance').value) {
        $('distance').value = km;
      }

      if (statusEl) {
        statusEl.textContent = `Estimated route distance: ~${km} km (${from} to ${to}).`;
      }
      updateAmountPreviews();
    } else if (statusEl) {
      statusEl.textContent = 'Enter distance in km manually or add Geoapify API key for auto-distance.';
    }
  } catch (e) {
    if (statusEl) {
      statusEl.textContent = 'Enter distance in km manually to calculate distance-based fares.';
    }
  }
}

function getActiveDistanceKm() {
  const manualRouteKm = Number(safeValue('routeDistance')) || 0;
  const ownVehicleKm = Number(safeValue('distance')) || 0;
  return manualRouteKm || ownVehicleKm || estimatedDistanceKm || 0;
}

function calculateSlabFarePerPerson(mode, distanceKm) {
  const km = Number(distanceKm) || 0;
  if (km <= 0) return 0;

  const normalizedMode = String(mode || '').toLowerCase();

  if (normalizedMode.includes('train')) {
    if (km <= 150) return 120;
    if (km <= 250) return 180;
    const hundredBlock = Math.floor(km / 100) * 100;
    return Math.max(200, hundredBlock - 100);
  }

  if (normalizedMode.includes('bus')) {
    if (km <= 100) return 150;
    const rawBus = km * 1.25;
    return Math.max(200, Math.round(rawBus / 50) * 50);
  }

  if (normalizedMode.includes('flight')) {
    if (km <= 400) return 2600;
    const rawFlight = 2200 + (km * 2.6);
    return Math.round(rawFlight / 100) * 100;
  }

  if (normalizedMode.includes('any')) {
    const hundredBlock = Math.floor(km / 100) * 100;
    return km <= 200 ? 150 : Math.max(200, hundredBlock - 100);
  }

  return 0;
}

function nextStep(n, skipHash = false) {
  if (n >= 2 && !safeValue('to').trim()) {
    alert('Please enter your destination.');
    if (activeStep !== 1) nextStep(1, skipHash);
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

  if (!skipHash) {
    updateDynamicSEO('trip', n, false);
  }

  window.scrollTo({
    top: 0,
    behavior: 'smooth'
  });

  if (n === 2) {
    autoCalculateRouteDistance();
    updateAmountPreviews();
    setTimeout(() => resizeMap('arrival'), 180);
  }

  if (n === 3) {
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

function tripDaysCount() {
  return Math.max(1, parseInt(safeValue('days')) || 1);
}

function showTransportOptions() {
  let mode = safeValue('mode');
  let box = $('transportOptions');

  if (!box) return;

  if (mode !== 'Own vehicle') {
    box.classList.add('hidden');
    box.innerHTML = '';
    updateAmountPreviews();
    return;
  }

  box.classList.remove('hidden');
  const currentKm = getActiveDistanceKm();

  box.innerHTML = `
    <h4 style="margin:0 0 10px">Road trip details</h4>
    <div class="grid">
      <div class="field">
        <label for="distance">ONE-WAY DISTANCE (KM)</label>
        <input id="distance" type="number" min="1" value="${currentKm || ''}" placeholder="Distance in km">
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
        <input id="fuelPrice" type="number" min="1" value="105" placeholder="Current price">
      </div>
      <div class="field full">
        <label for="toll">ROUND-TRIP TOLL (₹)</label>
        <input id="toll" type="number" min="0" value="0">
        <small class="amount-preview" id="roadPreview">
          Enter distance and fuel details.
        </small>
      </div>
    </div>`;

  updateAmountPreviews();
}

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

  let resolvedQuery = indiaSearchText(p, dest);

  if (kind === 'map') {
    status.textContent = 'Finding your arrival location…';
    status.classList.remove('map-status-error');

    try {
      let loc = await geocode(resolvedQuery);
      let center = [Number(loc.lat), Number(loc.lon)];

      let map = ensureMap('arrival', 'arrivalMap', center, 15);
      if (!map) throw new Error('Map library did not load. Refresh and try again.');

      L.marker(center)
        .addTo(geoState.markers.arrival)
        .bindPopup('<b>' + esc(loc.name || p) + '</b><br>' + esc(loc.formatted || loc.address || dest))
        .openPopup();

      map.setView(center, 15);
      status.textContent = `Showing ${loc.name || p} on the map. Map tiles: OpenStreetMap.`;
      setTimeout(() => resizeMap('arrival'), 100);
    } catch (e) {
      status.textContent = e.message;
      status.classList.add('map-status-error');
    }
    return;
  }

  let category = kind === 'hotels' ? 'accommodation.hotel' : 'catering.restaurant';
  status.textContent = 'Searching ' + (kind === 'hotels' ? 'hotels' : 'restaurants') + ' near ' + p + '…';
  status.classList.remove('map-status-error');

  try {
    let r = await searchPlacesAround(resolvedQuery, category, 20);
    geoState.places.arrival = r.places;

    ensureMap('arrival', 'arrivalMap', r.center, 14);
    addMapMarkers('arrival', r.places);
    renderPlaceCards('arrivalResults', r.places, kind === 'hotels' ? 'stay' : 'arrival');

    status.textContent = `Found ${r.places.length} nearby results around ${r.location?.name || p}.`;
    setTimeout(() => resizeMap('arrival'), 100);
  } catch (e) {
    status.textContent = e.message;
    status.classList.add('map-status-error');
  }
}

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

  updateDynamicSEO('explore', null, false);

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
   DAY-WISE PLANNER, BUDGET, MAPS & SUPABASE (PART 2)
========================================================= */

function renderDayExplore() {
  let days = tripDaysCount();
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
      <button type="button" class="secondary" onclick="showFoodNearPlace(this)">
        Food near this place
      </button>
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
          <select class="local-mode" onchange="applyLocalModeEstimate(this)">
            <option value="Auto / Cab">Auto / Cab</option>
            <option value="Metro">Metro</option>
            <option value="Local Bus">Local Bus</option>
            <option value="Walking">Walking</option>
          </select>
        </div>
        <div>
          <label>AMOUNT ₹ (OPTIONAL)</label>
          <input class="local-amount" type="number" min="0" value="80"
            placeholder="Cost for this journey"
            oninput="updateAmountPreviews()">
          <small class="amount-preview local-preview">
            Per journey / total: ₹80
          </small>
        </div>
        <div>
          <label>AMOUNT TYPE</label>
          <select class="local-type" onchange="updateAmountPreviews()">
            <option value="ride">Per journey / total</option>
            <option value="person">Per person</option>
          </select>
        </div>
      </div>`;

    card.appendChild(journey);
  }

  list.appendChild(card);
  updateAmountPreviews();
}

function applyLocalModeEstimate(sel) {
  let panel = sel.closest('.journey-panel');
  if (!panel) return;

  let mode = sel.value;
  let amountInput = panel.querySelector('.local-amount');
  let typeSelect = panel.querySelector('.local-type');

  if (!amountInput || !typeSelect) return;

  if (mode === 'Walking') {
    amountInput.value = 0;
    typeSelect.value = 'ride';
  } else if (mode === 'Local Bus') {
    amountInput.value = 25;
    typeSelect.value = 'person';
  } else if (mode === 'Metro') {
    amountInput.value = 40;
    typeSelect.value = 'person';
  } else {
    amountInput.value = 80;
    typeSelect.value = 'ride';
  }

  updateAmountPreviews();
}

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

function syncAutoFareInput(inputId, autoValue, flagName) {
  const inputEl = $(inputId);
  if (!inputEl) return;

  const isUserEdited = flagName === 'out' ? userEditedOutboundFare : userEditedReturnFare;
  const prevAuto = flagName === 'out' ? lastAutoOutboundFare : lastAutoReturnFare;

  if (autoValue > 0) {
    if (!isUserEdited || inputEl.value === '' || Number(inputEl.value) === prevAuto) {
      inputEl.value = String(autoValue);
      if (flagName === 'out') userEditedOutboundFare = false;
      else userEditedReturnFare = false;
    }
  } else if (!isUserEdited && inputEl.value !== '' && Number(inputEl.value) === prevAuto) {
    inputEl.value = '';
  }

  if (flagName === 'out') lastAutoOutboundFare = autoValue > 0 ? autoValue : null;
  else lastAutoReturnFare = autoValue > 0 ? autoValue : null;
}

function getEffectiveOutboundCost() {
  let people = peopleCount();
  let mode = safeValue('mode');
  let km = getActiveDistanceKm();

  if (mode === 'Own vehicle') {
    let dist = Number(safeValue('distance')) || km;
    let mileage = Number(safeValue('mileage')) || 15;
    let price = Number(safeValue('fuelPrice')) || 105;
    let toll = Number(safeValue('toll')) || 0;
    if (dist && mileage && price) {
      return {
        perPerson: 0,
        total: (dist * 2 / mileage) * price + toll,
        isAuto: true,
        isRoad: true
      };
    }
    return { perPerson: 0, total: 0, isAuto: true, isRoad: true };
  }

  let autoPerPerson = calculateSlabFarePerPerson(mode, km);
  syncAutoFareInput('actualFare', autoPerPerson, 'out');

  let perPerson = Number(safeValue('actualFare')) || 0;
  return {
    perPerson,
    total: perPerson * people,
    isAuto: !userEditedOutboundFare && perPerson === autoPerPerson,
    isRoad: false
  };
}

function getEffectiveReturnCost() {
  let people = peopleCount();
  let n = safeValue('returnPeople') === 'same'
    ? people
    : Number(safeValue('returnPeople'));

  let returnMode = safeValue('returnMode');
  let km = getActiveDistanceKm();

  if (returnMode === 'Own vehicle' && safeValue('mode') === 'Own vehicle') {
    return { perPerson: 0, total: 0, isAuto: true, includedInRoad: true };
  }

  let autoPerPerson = calculateSlabFarePerPerson(returnMode, km);
  syncAutoFareInput('returnFare', autoPerPerson, 'ret');

  let perPerson = Number(safeValue('returnFare')) || 0;
  return {
    perPerson,
    total: perPerson * n,
    isAuto: !userEditedReturnFare && perPerson === autoPerPerson,
    includedInRoad: false
  };
}

function updateAmountPreviews() {
  let people = peopleCount();
  let km = getActiveDistanceKm();
  let out = $('outboundPreview');
  let outCalc = getEffectiveOutboundCost();

  if (out) {
    if (outCalc.isRoad) {
      out.textContent = outCalc.total > 0
        ? `Round-trip road fuel + toll estimate: ${money(outCalc.total)}`
        : 'Enter route distance to estimate fuel cost.';
    } else if (outCalc.total > 0) {
      out.textContent = `${money(outCalc.perPerson)}/person × ${people} = ${money(outCalc.total)}${outCalc.isAuto && km ? ` (Auto slab for ~${km} km — edit above if needed)` : ' (Editable per-person fare)'}`;
    } else {
      out.textContent = 'Enter cities or distance to see fare preview.';
    }
  }

  let rp = $('returnPreview');
  let retCalc = getEffectiveReturnCost();
  let n = safeValue('returnPeople') === 'same'
    ? people
    : Number(safeValue('returnPeople'));

  if (rp) {
    if (retCalc.includedInRoad) {
      rp.textContent = 'Return fuel is already included in your round-trip road calculation.';
    } else if (retCalc.total > 0) {
      rp.textContent = `${money(retCalc.perPerson)}/person × ${n} = ${money(retCalc.total)}${retCalc.isAuto && km ? ` (Auto return slab for ~${km} km — edit above if needed)` : ' (Editable return fare)'}`;
    } else {
      rp.textContent = 'Enter cities or distance to see return fare preview.';
    }
  }

  let hotel = $('hotelAmount');
  let hp = $('hotelPreview');

  if (hotel && hp) {
    let v = Number(hotel.value) || 0;
    let nights = Math.max(1, tripDaysCount() - 1);
    let stayName = safeValue('selectedHotelName').trim();

    hp.textContent = v > 0
      ? `Full-stay hotel total: ${money(v)} (${nights} night(s)${stayName ? ' · ' + stayName : ''}).`
      : 'Select a hotel above or enter full-stay bill.';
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

  let distance = Number(safeValue('distance')) || km;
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
  let outCalc = getEffectiveOutboundCost();
  let retCalc = getEffectiveReturnCost();

  let going = outCalc.total;
  let returnCost = retCalc.total;

  let hotel = Number(safeValue('hotelAmount')) || 0;
  let extra = calculateEstimate();
  let total = going + returnCost + hotel +
    otherExpenses + extra.food + extra.local;

  let budget = Number(safeValue('budget')) || 0;
  let km = getActiveDistanceKm();

  currentSummary = {
    from,
    to,
    people,
    days: safeValue('days'),
    mode,
    distanceKm: km,
    going,
    returnCost,
    hotel,
    selectedHotel: safeValue('selectedHotelName').trim(),
    other: otherExpenses,
    food: extra.food,
    local: extra.local,
    total,
    budget
  };

  safeText('tripTitle', safeValue('days') + ' Trip to ' + to);
  safeText('tripSubtitle',
    'From ' + from + (km ? ` (~${km} km)` : '') + ' · ' + people +
    ' traveller(s) · Outbound: ' + mode
  );

  let hotelLabel = currentSummary.selectedHotel
    ? `Hotel (${currentSummary.selectedHotel})`
    : 'Hotel total';

  let rows = [
    ['Going travel', going],
    ['Return travel', returnCost],
    [hotelLabel, hotel],
    ['Food at selected places', extra.food],
    ['Place-to-place transport', extra.local],
    ['Other expenses', otherExpenses]
  ];

  let html = rows.map(r =>
    `<div class="summary-row"><span>${esc(r[0])}</span><b>${money(r[1])}</b></div>`
  ).join('');

  html += `
    <div class="summary-row total">
      <span>Estimated total trip cost</span>
      <b>${money(total)}</b>
    </div>`;

  if (budget > 0) {
    const diff = budget - total;
    html += `
      <div class="summary-row">
        <span>Budget</span><b>${money(budget)}</b>
      </div>
      <div class="summary-row">
        <span>${diff >= 0 ? 'Budget remaining' : 'Extra budget needed'}</span>
        <b style="color:${diff < 0 ? '#b42318' : '#157347'}">
          ${money(Math.abs(diff))}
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
      localStorage.getItem('damtour_profile_name') || ''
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

function estimateHotelNightlyRate(place, index = 0) {
  const name = String(place.name || '').toLowerCase();
  const cats = (place.categories || []).join(' ').toLowerCase();

  if (/resort|palace|taj|marriott|hyatt|radisson|novotel|itc|oberoi|leela|westin/.test(name)) {
    return 4500;
  }
  if (/suites|boutique|grand|royal|plaza|club|inn|regency|orchid/.test(name)) {
    return 2400;
  }
  if (/hostel|dorm|zostel|lodge|guest|pg|home\s?stay/.test(name) || cats.includes('hostel')) {
    return 950;
  }
  const tiers = [1400, 1650, 1900, 1250];
  return tiers[index % tiers.length];
}

function placeProps(p, idx = 0) {
  let x = p.properties || {};
  let base = {
    name: x.name || x.address_line1 || x.categories?.[0] || 'Unnamed place',
    lat: Number(x.lat),
    lon: Number(x.lon),
    address: x.formatted || x.address_line2 || '',
    city: x.city || x.district || '',
    state: x.state || '',
    country: x.country || '',
    categories: x.categories || [],
    place_id: x.place_id
  };
  base.nightlyEstimate = estimateHotelNightlyRate(base, idx);
  return base;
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
    .map((feat, i) => placeProps(feat, i))
    .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));

  return {
    center: [lat, lon],
    places,
    location: loc
  };
}

function selectStayHotel(hotelName, nightlyRate, button) {
  const nights = Math.max(1, tripDaysCount() - 1);
  const rooms = Math.max(1, Math.ceil(peopleCount() / 2));
  const totalStay = nightlyRate * nights * rooms;

  if ($('selectedHotelName')) $('selectedHotelName').value = hotelName;
  if ($('hotelAmount')) $('hotelAmount').value = totalStay;

  updateAmountPreviews();

  document.querySelectorAll('.select-hotel-btn').forEach(btn => {
    btn.textContent = 'Select Stay';
    btn.classList.remove('secondary');
  });

  if (button) {
    button.textContent = 'Selected ✓';
    button.classList.add('secondary');
  }
}

function renderPlaceCards(targetId, places, kind) {
  let target = $(targetId);
  if (!target) return;

  if (!places.length) {
    target.innerHTML =
      '<p class="hint">No matching places were returned for this search. Try another area or category.</p>';
    return;
  }

  let visible = 4;
  let nights = Math.max(1, tripDaysCount() - 1);

  target.dataset.visible = String(visible);
  target.dataset.kind = kind;

  target.innerHTML = places.slice(0, 20).map((p, i) => {
    const isHotelCard = (kind === 'stay' && (p.categories || []).some(c => c.includes('accommodation')));
    const nightly = p.nightlyEstimate || 1500;

    return `<article class="map-place ${i >= visible ? 'progressive-hidden hidden' : ''}">
      <strong>${i + 1}. ${esc(p.name)}</strong>
      <p>${esc(p.address || 'Address not available')}</p>
      ${isHotelCard ? `
        <p style="margin-top:6px;color:var(--brand);font-weight:650">
          Est. ${money(nightly)} / night &middot; ~${money(nightly * nights)} for ${nights} night(s)
        </p>
        <div class="actions" style="margin-top:8px">
          <button type="button" class="select-hotel-btn"
            onclick="selectStayHotel('${esc(p.name)}', ${nightly}, this)">
            Select Stay
          </button>
        </div>` : ''}
      ${kind === 'trip' ? `
        <div class="day-choice">
          <label>ADD TO</label>
          <select class="choose-day">
            ${Array.from(
              { length: tripDaysCount() },
              (_, d) => `<option value="${d + 1}">Day ${d + 1}</option>`
            ).join('')}
          </select>
          <button type="button" onclick="addGeoPlace(${i},this)">+ Add</button>
        </div>` : ''}
    </article>`;
  }).join('') +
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
    let resolvedQuery = indiaSearchText(area, city);
    let r = await searchPlacesAround(resolvedQuery, category, 20);

    geoState.places.stay = r.places;

    ensureMap('stay', 'stayMap', r.center, 14);
    addMapMarkers('stay', r.places);
    renderPlaceCards('stayResults', r.places, 'stay');

    let anchorLabel = r.location?.name || area;
    status.textContent =
      `Found ${r.places.length} nearby places around ${anchorLabel}. Select a hotel below to auto-fill stay cost.`;

    setTimeout(() => resizeMap('stay'), 100);
  } catch (e) {
    status.textContent = e.message;
    status.classList.add('map-status-error');
  }
}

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
    let r = await searchPlacesAround(indiaSearchText(query), 'catering.restaurant', 20);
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
        <div class="explore-add-row">
          <label for="explore-day-${i}">ADD TO</label>
          <select id="explore-day-${i}" aria-label="Choose trip day for ${esc(p.name)}">
            ${Array.from({ length: Math.max(1, Math.min(14, tripDaysCount())) }, (_, d) => `<option value="${d + 1}">Day ${d + 1}</option>`).join('')}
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

  const dayCount = Math.max(selectedDay, tripDaysCount());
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

function initializePlannerListeners() {
  [
    'routeDistance',
    'actualFare',
    'returnFare',
    'returnPeople',
    'hotelAmount',
    'selectedHotelName',
    'expense-amount',
    'people',
    'mode',
    'returnMode',
    'from',
    'to'
  ].forEach(id => {
    let el = $(id);
    if (!el) return;

    el.addEventListener('input', e => {
      if (e.target.id === 'actualFare') userEditedOutboundFare = true;
      if (e.target.id === 'returnFare') userEditedReturnFare = true;
      updateAmountPreviews();
      if (e.target.id === 'from' || e.target.id === 'to') {
        updateDynamicSEO('trip', activeStep || 1, true);
      }
    });

    el.addEventListener('change', e => {
      if (e.target.id === 'mode' || e.target.id === 'routeDistance') {
        userEditedOutboundFare = false;
      }
      if (e.target.id === 'returnMode' || e.target.id === 'routeDistance') {
        userEditedReturnFare = false;
      }
      updateAmountPreviews();
      if (e.target.id === 'from' || e.target.id === 'to' || e.target.id === 'days') {
        updateDynamicSEO('trip', activeStep || 1, false);
      }
    });

    if (id === 'mode') {
      el.addEventListener('change', showTransportOptions);
    }

    if (id === 'from' || id === 'to') {
      el.addEventListener('change', () => {
        userEditedOutboundFare = false;
        userEditedReturnFare = false;
        autoCalculateRouteDistance();
      });
    }
  });

  document.addEventListener('input', e => {
    if (['distance', 'mileage', 'fuelPrice', 'toll'].includes(e.target.id)) {
      updateAmountPreviews();
    }
  });

  $('exploreCity')?.addEventListener('input', () => {
    renderExploreCategories();
    updateDynamicSEO('explore', null, true);
  });

  $('exploreCity')?.addEventListener('change', () => {
    updateDynamicSEO('explore', null, false);
  });

  $('days')?.addEventListener('change', () => {
    updateAmountPreviews();
    if (activeStep >= 4) {
      delete $('dayExplore').dataset.renderedDays;
      renderDayExplore();
    }
  });
}

let damtourSupabase = null;
let damtourSession = null;
let damtourHistory = [];
let damtourAuthReady = false;
let damtourEditingTripId = null;
let damtourRestoringTrip = false;

function damtourGetClient() {
  if (damtourSupabase) return damtourSupabase;

  if (!window.supabase || !window.supabase.createClient) {
    throw new Error('Supabase library did not load. Check your internet connection and script order.');
  }

  if (
    !DAMTOUR_SUPABASE_URL.trim() ||
    !DAMTOUR_SUPABASE_PUBLISHABLE_KEY.trim() ||
    DAMTOUR_SUPABASE_URL.includes('PASTE_') ||
    DAMTOUR_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_')
  ) {
    throw new Error('Add your Supabase Project URL and Publishable key in script.js.');
  }

  try {
    damtourSupabase = window.supabase.createClient(
      DAMTOUR_SUPABASE_URL,
      DAMTOUR_SUPABASE_PUBLISHABLE_KEY
    );
  } catch (e) {
    throw new Error('Invalid Supabase configuration. Check your Project URL and Publishable key.');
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

function damtourRestoreTrip(data) {
  if (!data || typeof data !== 'object') {
    throw new Error('This saved trip has no readable trip data.');
  }

  const fields = data.fields || {};

  Object.entries(fields).forEach(([id, value]) => {
    const el = $(id);
    if (el && el.matches('#tripScreen input, #tripScreen select, #tripScreen textarea')) {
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

      const cards = Array.from($('day-list-' + day).querySelectorAll('.saved-place'));
      const card = cards[cards.length - 1];
      if (!card) return;

      const strong = card.querySelector('strong');
      if (strong) {
        strong.textContent = String(saved.name || '') + ' · ' + (saved.time || 'Morning');
      }

      if (saved.foodAmount !== undefined && card.querySelector('.food-input')) {
        card.querySelector('.food-input').value = saved.foodAmount;
      }

      const mode = card.querySelector('.local-mode');
      const amount = card.querySelector('.local-amount');
      const type = card.querySelector('.local-type');

      if (mode && saved.localMode) mode.value = saved.localMode;
      if (amount && saved.localAmount !== undefined) amount.value = saved.localAmount;
      if (type && saved.localType) type.value = saved.localType;
    });
  });

  damtourRenderExpenses(data.expenses || []);
  updateAmountPreviews();
  currentSummary = data.summary || null;

  damtourRestoringTrip = true;
  navigateTo('trip', 1);
  damtourRestoringTrip = false;

  const saveButton = $('saveTripBtn');
  if (saveButton) saveButton.textContent = 'Update Saved Trip';

  alert('Saved trip loaded. Review it and continue editing, then choose View budget estimate to refresh the total.');
}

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

async function signUpUser() {
  const email = safeValue('authEmail').trim();
  const password = safeValue('authPassword');

  if (!email || password.length < 6) {
    alert('Enter a valid email address and a password with at least 6 characters.');
    return;
  }

  try {
    const sb = damtourGetClient();
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) throw error;

    if (data.session) {
      alert('Account created and signed in successfully.');
    } else {
      alert('Account created. Check your email for the confirmation link, then sign in.');
    }
  } catch (e) {
    alert(e.message || 'Could not create your account.');
  }
}

async function signInUser() {
  const email = safeValue('authEmail').trim();
  const password = safeValue('authPassword');

  if (!email || !password) {
    alert('Enter your email address and password.');
    return;
  }

  try {
    const sb = damtourGetClient();
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  } catch (e) {
    alert(e.message || 'Sign in failed.');
  }
}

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

  damtourSetText('signedInEmail', damtourSession?.user?.email || '');
  damtourSetText('savedTripCount', `${damtourHistory.length} / 3`);

  damtourSetText(
    'saveTripHint',
    signedIn
      ? 'Your trip will be saved privately to your account. Maximum 3 saved trips.'
      : 'Sign in to save up to 3 trips to your account, or print/save as PDF anytime.'
  );

  damtourSyncAvatar();

  const saveBtn = $('saveTripBtn');
  if (saveBtn) {
    saveBtn.textContent = signedIn ? 'Save Trip' : 'Sign in to Save';
  }

  if (typeof window.updateMenuAuthState === 'function') {
    window.updateMenuAuthState();
  }
}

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
      target.innerHTML = `<p class="hint map-status-error">${esc(e.message || 'Could not load Trip History.')}</p>`;
    }
  }
}

function damtourRenderHistory() {
  const target = $('tripHistoryList');
  if (!target) return;

  if (!damtourSession?.user) {
    target.innerHTML = '<p class="muted">Sign in to view your saved trips.</p>';
    return;
  }

  if (!damtourHistory.length) {
    target.innerHTML = '<p class="muted">No saved trips yet. Finish a plan and tap Save Trip.</p>';
    return;
  }

  target.innerHTML = damtourHistory.map(trip => {
    const title = esc(trip.title || 'My trip');
    const date = trip.updated_at ? new Date(trip.updated_at).toLocaleDateString() : '';

    return `
      <article class="summary-row" style="display:block;padding:14px 0">
        <strong>${title}</strong>
        <p class="muted">Last updated: ${esc(date)}</p>
        <div class="actions">
          <button type="button" onclick="loadSavedTrip('${esc(trip.id)}')">Open / Edit</button>
          <button type="button" class="secondary" onclick="deleteSavedTrip('${esc(trip.id)}')">Delete</button>
        </div>
      </article>`;
  }).join('');
}

async function saveCurrentTrip() {
  if (!damtourSession?.user) {
    navigateTo('profile');
    alert('Please sign in or create an account before saving a trip. You can still download the PDF as a guest.');
    return;
  }

  try {
    const sb = damtourGetClient();
    const payload = damtourCollectTrip();
    const title = `${safeValue('days') || 'Trip'} to ${safeValue('to').trim() || 'My destination'}`;

    const { data, error } = await sb.rpc('save_trip_with_limit', {
      p_trip_id: damtourEditingTripId,
      p_title: title,
      p_trip_data: payload
    });

    if (error) throw error;

    const savedId = typeof data === 'string' ? data : data?.id;
    await damtourLoadHistory();
    damtourEditingTripId = savedId || damtourEditingTripId;

    alert(damtourEditingTripId ? 'Trip saved / updated in your Trip History.' : 'Trip saved to your Trip History.');
    return savedId;
  } catch (e) {
    alert(e.message || 'Could not save trip. Check your connection and database setup.');
  }
}

async function loadSavedTrip(id) {
  try {
    const trip = damtourHistory.find(x => x.id === id);
    if (!trip) throw new Error('Saved trip not found. Refresh Trip History and try again.');

    damtourEditingTripId = trip.id;
    damtourRestoreTrip(trip.trip_data);
  } catch (e) {
    alert(e.message || 'Could not open this trip.');
  }
}

async function deleteSavedTrip(id) {
  if (!confirm('Delete this saved trip? This cannot be undone.')) return;

  try {
    const sb = damtourGetClient();
    const { error } = await sb.from('damtour_trips').delete().eq('id', id);
    if (error) throw error;
    await damtourLoadHistory();
  } catch (e) {
    alert(e.message || 'Could not delete trip.');
  }
}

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
      e.message || 'Account sign-in is not configured yet. Guest trip planning and PDF download remain available.'
    );

    damtourSetHidden('authForms', false);
    damtourSetHidden('signedInPanel', true);
    damtourSetText('tripHistoryList', 'Sign in to view your saved trips.');

    if (typeof window.updateMenuAuthState === 'function') {
      window.updateMenuAuthState();
    }
  }
}

const damtourOriginalShowScreen = showScreen;

showScreen = function(id, button, targetStep = null) {
  if (id === 'tripScreen' && !damtourRestoringTrip) {
    damtourEditingTripId = null;
    const saveButton = $('saveTripBtn');
    if (saveButton) {
      saveButton.textContent = damtourSession?.user ? 'Save Trip' : 'Sign in to Save';
    }
  }

  damtourOriginalShowScreen(id, button, targetStep);

  if (id === 'historyScreen' && damtourSession?.user) {
    damtourLoadHistory();
  }
};

function damtourInitializeApp() {
  initializePlannerListeners();
  renderExploreCategories();
  showTransportOptions();
  updateAmountPreviews();
  loadProfile();

  window.damtourSession = damtourSession;

  handleRouteFromURL();
  damtourInitAuth();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', damtourInitializeApp, { once: true });
} else {
  damtourInitializeApp();
}
