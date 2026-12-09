/* DAM Tour 1.5 - India-focused nearby maps and day-wise planner */

/* =====================================================
   GEOAPIFY API KEY
   PASTE YOUR GEOAPIFY API KEY BETWEEN THESE QUOTES
===================================================== */

const GEOAPIFY_API_KEY = "9b27725a26c642fb9693487e1b184b7c";

/* =====================================================
   MAIN APP
===================================================== */

const $ = id => document.getElementById(id);
let activeStep=1, otherExpenses=0, otherExpenseRows=[], currentSummary=null;

const geoState={
  maps:{},
  markers:{},
  places:{stay:[],trip:[],general:[],arrival:[]},
  selectedDayPlaces:{}
};

const categoryData={
  "Temples":{terms:"famous temples"},
  "Parks":{terms:"public parks and gardens"},
  "Malls":{terms:"shopping malls"},
  "Historical Places":{terms:"famous historical places forts monuments"},
  "Nature & Waterfalls":{terms:"nature places waterfalls viewpoints"},
  "Beaches":{terms:"famous beaches"},
  "Amusement & Water Parks":{terms:"amusement parks water parks theme parks"}
};

const $safe=id=>$(id);

function esc(s){
  return String(s??'').replace(/[&<>"']/g,c=>({
    '&':'&amp;',
    '<':'&lt;',
    '>':'&gt;',
    '"':'&quot;',
    "'":'&#39;'
  }[c]));
}

function money(n){
  return '₹'+Math.round(Number(n)||0).toLocaleString('en-IN');
}

function mapsSearch(q){
  return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q);
}

function googleDirections(from,to){
  return 'https://www.google.com/maps/dir/?api=1&origin='+encodeURIComponent(from)+'&destination='+encodeURIComponent(to);
}

/* Add city and India context to place searches */
function indiaSearchText(place,city=''){
  let p=String(place||'').trim();
  let c=String(city||'').trim();
  let q=p;

  if(c && !q.toLowerCase().includes(c.toLowerCase())){
    q=q ? q+', '+c : c;
  }

  if(!/\bindia\b/i.test(q)){
    q=q ? q+', India' : 'India';
  }

  return q;
}

function hasGeoKey(){
  return Boolean(GEOAPIFY_API_KEY && GEOAPIFY_API_KEY.trim() &&
    GEOAPIFY_API_KEY !== "PASTE YOUR GEOAPIFY API KEY HERE");
}

function showScreen(id){
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
  $(id)?.classList.add('active');

  document.querySelectorAll('.tab').forEach(t=>
    t.classList.toggle('active',t.dataset.screen===id)
  );

  if(id==='tripScreen'){
    $('manualPlanner').classList.remove('hidden');
    nextStep(1);
  }

  window.scrollTo({top:0,behavior:'smooth'});

  if(id==='exploreScreen')renderExploreCategories();
  if(id==='profileScreen')loadProfile();
}

function startFromHome(){
  let v=$('homeDestination').value.trim();
  if(!v){
    alert('Please enter a destination.');
    return;
  }
  $('to').value=v;
  showScreen('tripScreen');
}

function chooseCity(c){
  $('homeDestination').value=c;
  $('to').value=c;
  showScreen('tripScreen');
}

function selectPlanner(which){
  $('manualPlanner').classList.remove('hidden');
  if(which==='manual')nextStep(1);
}

function backToModes(){
  showScreen('homeScreen');
}

function nextStep(n){
  if(n===2&&!$('to').value.trim()){
    alert('Please enter your destination.');
    nextStep(1);
    return;
  }

  if(n<1||n>5)return;

  activeStep=n;

  document.querySelectorAll('.step-panel').forEach(p=>
    p.classList.toggle('active',p.id==='step'+n)
  );

  document.querySelectorAll('.step').forEach((s,i)=>{
    s.classList.toggle('active',i===n-1);
    s.classList.toggle('done',i<n-1);
  });

  window.scrollTo({top:0,behavior:'smooth'});

  if(n===2){
    refreshOutboundLinks();
    updateReturnLinks();
    setTimeout(()=>resizeMap('arrival'),180);
  }

  if(n===3){
    $('hotelSearchLink').href=mapsSearch('hotels in '+$('to').value);
    setTimeout(()=>resizeMap('stay'),180);
  }

  if(n===4){
    renderDayExplore();
    setTimeout(()=>resizeMap('trip'),180);
  }
}

function peopleCount(){
  let v=$('people').value;
  return v.includes('6+')?6:(parseInt(v)||1);
}

/* =====================================================
   TRAVEL BOOKING LINKS
===================================================== */

function bookingLinks(from,to,mode){
  let route=encodeURIComponent(from+' to '+to);
  let q=encodeURIComponent(from+' to '+to);
  let a=[];

  if(mode==='Train'){
    a.push(
      ['IRCTC official booking','https://www.irctc.co.in/nget/train-search'],
      ['ConfirmTkt train search','https://www.confirmtkt.com/'],
      ['Search route trains','https://www.google.com/search?q='+q+' train booking']
    );
  }

  if(mode==='Bus'){
    a.push(
      ['APSRTC / RTC booking','https://www.apsrtconline.in/'],
      ['RedBus booking','https://www.redbus.in/'],
      ['AbhiBus booking','https://www.abhibus.com/']
    );
  }

  if(mode==='Flight'){
    a.push(
      ['Google Flights','https://www.google.com/travel/flights?q='+route],
      ['MakeMyTrip flights','https://www.makemytrip.com/flight/search?itinerary='+encodeURIComponent(from+'-'+to)+'&tripType=O&paxType=A-1&intl=false&cabinClass=E'],
      ['ixigo flights','https://www.ixigo.com/flights']
    );
  }

  if(mode==='Own vehicle'){
    a.push([
      'Google Maps route',
      'https://www.google.com/maps/dir/?api=1&origin='+encodeURIComponent(from)+'&destination='+encodeURIComponent(to)+'&travelmode=driving'
    ]);
  }

  return a.map((x,i)=>
    `<a ${i===0?'style="background:#176b50;color:white"':''} target="_blank" rel="noopener" href="${x[1]}">${x[0]} ↗</a>`
  ).join('');
}

function refreshOutboundLinks(){
  $('outboundLinks').innerHTML=bookingLinks(
    $('from').value.trim()||'starting city',
    $('to').value.trim(),
    $('mode').value
  );
}

function updateReturnLinks(){
  $('returnLinks').innerHTML=bookingLinks(
    $('to').value.trim(),
    $('from').value.trim()||'starting city',
    $('returnMode').value
  );
}

function showTransportOptions(){
  let mode=$('mode').value;
  let box=$('transportOptions');

  if(mode==='Any / suggest best'){
    box.classList.add('hidden');
    box.innerHTML='';
    refreshOutboundLinks();
    return;
  }

  box.classList.remove('hidden');

  let html=`<h4 style="margin:0 0 10px">${mode==='Train'?'🚆 Train booking options':mode==='Bus'?'🚌 Bus booking options':mode==='Flight'?'✈️ Flight booking options':'🚗 Road trip details'}</h4>`;

  if(mode==='Own vehicle'){
    html+=`
      <div class="grid">
        <div class="field">
          <label>ONE-WAY DISTANCE (KM)</label>
          <input id="distance" type="number" min="1" placeholder="Google Maps distance">
        </div>
        <div class="field">
          <label>FUEL TYPE</label>
          <select id="fuelType">
            <option>Petrol</option>
            <option>Diesel</option>
            <option>CNG</option>
            <option>Electric</option>
          </select>
        </div>
        <div class="field">
          <label>MILEAGE (KM / UNIT)</label>
          <input id="mileage" type="number" value="15" min="1">
        </div>
        <div class="field">
          <label>FUEL PRICE (₹ / UNIT)</label>
          <input id="fuelPrice" type="number" min="1" placeholder="Current price">
        </div>
        <div class="field full">
          <label>ROUND-TRIP TOLL (₹)</label>
          <input id="toll" type="number" min="0" value="0">
          <small class="amount-preview" id="roadPreview">Enter distance and fuel details.</small>
        </div>
      </div>`;
  }

  box.innerHTML=html;
  refreshOutboundLinks();
}

/* =====================================================
   ARRIVAL LOCATION SEARCH
   Manual input only — automatic suggestions removed
===================================================== */

async function searchArrival(kind='map'){
  let p=$('arrivalPoint').value.trim();
  let dest=$('to').value.trim();
  let status=$('arrivalMapStatus');

  if(!p){
    if(kind==='hotels'||kind==='restaurants'){
      p=dest;
      $('arrivalPoint').value=dest;
    }else{
      status.textContent='Type a station, terminal, airport or arrival location first.';
      return;
    }
  }

  if(kind==='route'){
    window.open(googleDirections(p+', '+dest,dest+', India'),'_blank','noopener');
    return;
  }

  if(kind==='map'){
    status.textContent='Finding your arrival location…';
    status.classList.remove('map-status-error');

    try{
      let loc=await geocode(indiaSearchText(p,dest));
      let center=[Number(loc.lat),Number(loc.lon)];

      let map=ensureMap('arrival','arrivalMap',center,15);

      if(!map)throw new Error('Map library did not load. Refresh and try again.');

      L.marker(center)
        .addTo(geoState.markers.arrival)
        .bindPopup('<b>'+esc(p)+'</b><br>'+esc(loc.formatted||loc.address||dest))
        .openPopup();

      map.setView(center,15);
      status.textContent='Selected arrival location shown on the map. Map tiles: OpenStreetMap.';
      setTimeout(()=>resizeMap('arrival'),100);

    }catch(e){
      status.textContent=e.message;
      status.classList.add('map-status-error');
    }

    return;
  }

  let category=kind==='hotels'?'accommodation.hotel':'catering.restaurant';

  status.textContent='Searching '+(kind==='hotels'?'hotels':'restaurants')+' near '+p+'…';
  status.classList.remove('map-status-error');

  try{
    let r=await searchPlacesAround(indiaSearchText(p,dest),category,20);

    geoState.places.arrival=r.places;

    ensureMap('arrival','arrivalMap',r.center,14);
    addMapMarkers('arrival',r.places);
    renderPlaceCards('arrivalResults',r.places,'arrival');

    status.textContent=`Found ${r.places.length} nearby results.`;

    setTimeout(()=>resizeMap('arrival'),100);

  }catch(e){
    status.textContent=e.message;
    status.classList.add('map-status-error');
  }
}

/* =====================================================
   EXPLORE CATEGORIES
===================================================== */

function isCoastal(c){
  return /goa|vizag|visakhapatnam|chennai|mumbai|puri|kovalam|kochi|kerala|mangaluru|mangalore|pondicherry|puducherry/i.test(c);
}

function hasAmusement(c){
  return /hyderabad|bengaluru|bangalore|kochi|chennai|goa|mumbai|pune|delhi|noida|mysuru|mysore/i.test(c);
}

function categoriesFor(c){
  let a=['Temples','Parks','Malls','Historical Places','Nature & Waterfalls'];
  if(isCoastal(c))a.push('Beaches');
  if(hasAmusement(c))a.push('Amusement & Water Parks');
  return a;
}

function renderExploreCategories(){
  let el=$('exploreCity');
  if(!el)return;

  let city=el.value.trim();

  $('exploreCategories').innerHTML=categoriesFor(city||'').map(c=>
    `<button class="category-btn" onclick="openExploreCategory('${c}')">${c}</button>`
  ).join('');
}

function openExploreCategory(cat){
  let city=$('exploreCity').value.trim();

  if(!city){
    alert('First enter a city, town or village name.');
    $('exploreCity').focus();
    return;
  }

  let lookup=
    cat==='Temples'?'religion':
    cat==='Parks'?'leisure.park':
    cat==='Malls'?'commercial.shopping_mall':
    cat==='Historical Places'?'tourism.sights':
    cat==='Nature & Waterfalls'?'natural':
    cat==='Beaches'?'beach':
    'entertainment';

  searchGeneralPlaces(city,lookup,cat);
}

/* =====================================================
   DAY-WISE PLANNER
===================================================== */

function renderDayExplore(){
  let days=parseInt($('days').value)||1;
  let city=$('to').value.trim();
  let out='';

  for(let d=1;d<=days;d++){
    out+=`
      <div class="card" style="box-shadow:none">
        <div class="day-heading">
          <h3>Day ${d} – ${esc(city)}</h3>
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
          <button onclick="addDayPlace(${d})">+ Add place</button>
        </div>
        <div id="day-list-${d}"></div>
      </div>`;
  }

  $('dayExplore').innerHTML=out;
  updateAmountPreviews();
  geoState.selectedDayPlaces={};
}

function addDayPlace(day){
  let name=$('place-'+day).value.trim();
  let time=$('time-'+day).value;
  let city=$('to').value.trim();

  if(!name){
    alert('Enter the place name you selected.');
    return;
  }

  let list=$('day-list-'+day);

  if(Array.from(list.querySelectorAll('.saved-place')).some(
    x=>x.dataset.name.toLowerCase()===name.toLowerCase()
  )){
    alert('This place is already added to this day.');
    return;
  }

  appendSavedPlace(day,{name,lat:null,lon:null,formatted:city},time);
  $('place-'+day).value='';
}

function appendSavedPlace(day,place,time){
  let list=$('day-list-'+day);
  if(!list)return;

  let name=place.name;
  let city=$('to').value.trim();

  if(Array.from(list.querySelectorAll('.saved-place')).some(
    x=>x.dataset.name.toLowerCase()===name.toLowerCase()
  ))return;

  let prev=list.querySelectorAll('.saved-place');
  let card=document.createElement('div');

  card.className='saved-place';
  card.dataset.name=name;
  card.dataset.time=time||'Morning';
  card.dataset.lat=place.lat??'';
  card.dataset.lon=place.lon??'';

  card.innerHTML=`
    <strong>${esc(name)} · ${esc(time)}</strong>
    <div class="place-links">
      <a target="_blank" rel="noopener" href="${mapsSearch(name+' '+city)}">📍 Maps / Directions</a>
      <a href="#" onclick="showFoodNearPlace(this);return false">🍽 Food near this place (map)</a>
      <a target="_blank" rel="noopener" href="https://www.swiggy.com/">Swiggy ↗</a>
      <a target="_blank" rel="noopener" href="https://www.zomato.com/">Zomato ↗</a>
      <button class="secondary" onclick="this.closest('.saved-place').remove();updateAmountPreviews()">Remove</button>
    </div>
    <div class="meal-panel">
      <b>Food amount per person (optional)</b>
      <div class="meal-grid">
        <div>
          <label>FOOD AMOUNT ₹</label>
          <input class="food-input" type="number" min="0" placeholder="Optional amount per person" oninput="updateAmountPreviews()">
          <small class="amount-preview food-preview">Per-person amount × travellers = total</small>
        </div>
      </div>
    </div>`;

  if(prev.length){
    let previous=prev[prev.length-1];
    let journey=document.createElement('div');

    journey.className='journey-panel';

    journey.innerHTML=`
      <b>Local travel: ${esc(previous.dataset.name)} → ${esc(name)}</b>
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
          <input class="local-amount" type="number" min="0" placeholder="Cost for this journey" oninput="updateAmountPreviews()">
          <small class="amount-preview local-preview">Optional cost per journey.</small>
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
        <a target="_blank" rel="noopener" href="${googleDirections(previous.dataset.name+' '+city,name+' '+city)}">🗺️ Google Maps route preview</a>
      </div>
      <p class="hint local-hint">Check the route and provider fare before travelling. No booking is made by DAM Tour.</p>`;

    card.appendChild(journey);
  }

  list.appendChild(card);
  updateAmountPreviews();
}

function updateLocalTravelLinks(sel){
  let panel=sel.closest('.journey-panel');
  let mode=sel.value;
  let links=panel.querySelector('.local-links');
  let pair=panel.querySelector('b').textContent.replace('Local travel: ','').split(' → ');
  let city=$('to').value.trim();
  let a=pair[0]||'';
  let b=pair[1]||'';
  let html='';

  if(mode==='Google Directions'){
    html=`<a target="_blank" rel="noopener" href="${googleDirections(a+' '+city,b+' '+city)}">🗺️ Google Maps route preview</a>`;
  }else if(mode==='Metro'){
    html=`<a target="_blank" rel="noopener" href="${mapsSearch('metro route from '+a+' to '+b+' '+city)}">🚇 Search metro route</a><a target="_blank" rel="noopener" href="${mapsSearch(city+' official metro website')}">Official metro information ↗</a>`;
  }else if(mode==='Local Bus'){
    html=`<a target="_blank" rel="noopener" href="${mapsSearch('local bus route from '+a+' to '+b+' '+city)}">🚌 Search bus route</a><a target="_blank" rel="noopener" href="${mapsSearch(city+' official city bus transport website')}">Official city bus information ↗</a>`;
  }else if(mode==='Cab'){
    html=`<a target="_blank" rel="noopener" href="https://www.olacabs.com/">Ola ↗</a><a target="_blank" rel="noopener" href="https://www.rapido.bike/">Rapido ↗</a>`;
  }else{
    html=`<a target="_blank" rel="noopener" href="${googleDirections(a+' '+city,b+' '+city)}">🚶 Walking directions</a>`;
  }

  links.innerHTML=html;
}

/* =====================================================
   EXPENSES AND COST CALCULATIONS
===================================================== */

function addExpense(){
  let name=$('expense-name').value.trim();
  let amount=Number($('expense-amount').value);
  let cat=$('expense-category').value;

  if(!name||!Number.isFinite(amount)||amount<=0){
    alert('Enter an expense name and valid amount.');
    return;
  }

  otherExpenses+=amount;
  otherExpenseRows.push({name,amount,cat});

  let row=document.createElement('div');
  row.className='summary-row';
  row.innerHTML=`<span>${esc(cat)} · ${esc(name)}</span><b>${money(amount)}</b>`;

  $('expense-list').appendChild(row);
  $('expense-name').value='';
  $('expense-amount').value='';
  updateAmountPreviews();
}

function updateAmountPreviews(){
  let people=peopleCount();
  let fare=$('actualFare');
  let out=$('outboundPreview');

  if(fare&&out){
    let v=fare.value===''?null:Number(fare.value);
    out.textContent=v===null
      ?'Enter fare to see total for all travellers.'
      :`${money(v)} + ₹50 buffer × ${people} travellers = ${money((v+50)*people)} total`;
  }

  let rf=$('returnFare');
  let rp=$('returnPreview');

  if(rf&&rp){
    let n=$('returnPeople').value==='same'?people:Number($('returnPeople').value);
    let v=rf.value===''?null:Number(rf.value);

    rp.textContent=v===null
      ?'Enter fare to see return total.'
      :`${money(v)} + ₹50 buffer × ${n} travellers = ${money((v+50)*n)} return total`;
  }

  let hotel=$('hotelAmount');
  let hp=$('hotelPreview');

  if(hotel&&hp){
    let v=Number(hotel.value)||0;
    hp.textContent=v>0
      ?`Full-stay hotel total: ${money(v)} (counted once).`
      :'Hotel amount will be counted once as the full-stay total.';
  }

  let ep=$('expense-amount');
  let epr=$('expensePreview');

  if(ep&&epr){
    epr.textContent=ep.value!==''
      ?`This expense adds ${money(Number(ep.value))} to the trip total.`
      :'Enter amount to see the added cost.';
  }

  document.querySelectorAll('.saved-place').forEach(c=>
    c.querySelectorAll('.food-input').forEach(i=>{
      let p=i.parentElement.querySelector('.food-preview');
      let v=Number(i.value)||0;

      if(p)p.textContent=v
        ?`${money(v)} per person × ${people} travellers = ${money(v*people)} total`
        :'Per-person amount × travellers = total';
    })
  );

  document.querySelectorAll('.journey-panel').forEach(p=>{
    let i=p.querySelector('.local-amount');
    let t=p.querySelector('.local-type');
    let v=Number(i.value)||0;
    let pr=p.querySelector('.local-preview');

    if(pr)pr.textContent=v
      ?(t.value==='person'
        ?`${money(v)} per person × ${people} = ${money(v*people)} total`
        :`Per journey / total: ${money(v)}`)
      :'Optional cost per journey.';
  });

  calculateEstimate();
}

function calculateEstimate(){
  let people=peopleCount();
  let food=0;
  let local=0;

  document.querySelectorAll('.saved-place').forEach(c=>
    c.querySelectorAll('.food-input').forEach(i=>
      food+=(Number(i.value)||0)*people
    )
  );

  document.querySelectorAll('.journey-panel').forEach(p=>
    local+=(Number(p.querySelector('.local-amount').value)||0)*
      (p.querySelector('.local-type').value==='person'?people:1)
  );

  return{food,local};
}

function finishTrip(){
  let from=$('from').value.trim()||'Starting city not entered';
  let to=$('to').value.trim();
  let people=peopleCount();

  if(!to){
    alert('Please enter your destination.');
    nextStep(1);
    return;
  }

  let mode=$('mode').value;
  let returnPeople=$('returnPeople').value==='same'?people:Number($('returnPeople').value);
  let going=0;
  let returnCost=0;

  if(mode==='Own vehicle'){
    let km=Number($('distance')?.value)||0;
    let mileage=Number($('mileage')?.value)||0;
    let price=Number($('fuelPrice')?.value)||0;
    let toll=Number($('toll')?.value)||0;

    if(km&&mileage&&price)going=(km*2/mileage)*price+toll;
  }else if($('actualFare').value!==''){
    going=(Number($('actualFare').value)+50)*people;
  }

  if($('returnFare').value!==''){
    returnCost=(Number($('returnFare').value)+50)*returnPeople;
  }

  let hotel=Number($('hotelAmount').value)||0;
  let extra=calculateEstimate();
  let total=going+returnCost+hotel+otherExpenses+extra.food+extra.local;
  let budget=Number($('budget').value)||0;

  currentSummary={
    from,to,people,days:$('days').value,mode,
    going,returnCost,hotel,other:otherExpenses,
    food:extra.food,local:extra.local,total,budget
  };

  $('tripTitle').textContent=$('days').value+' Trip to '+to;
  $('tripSubtitle').textContent='From '+from+' · '+people+' traveller(s) · Outbound: '+mode;

  let rows=[
    ['Going travel',going],
    ['Return travel',returnCost],
    ['Hotel total',hotel],
    ['Food at selected places',extra.food],
    ['Place-to-place transport',extra.local],
    ['Other expenses',otherExpenses]
  ];

  $('summaryRows').innerHTML=rows.map(r=>
    `<div class="summary-row"><span>${r[0]}</span><b>${money(r[1])}</b></div>`
  ).join('')+
  `<div class="summary-row total"><span>Estimated total trip cost</span><b>${money(total)}</b></div>`+
  (budget>0
    ?`<div class="summary-row"><span>Budget</span><b>${money(budget)}</b></div>
      <div class="summary-row"><span>Budget remaining</span><b style="color:${budget-total<0?'#b42318':'#176b50'}">${money(budget-total)}</b></div>`
    :'<p class="hint">No total budget entered. Your estimated trip cost is shown above.</p>');

  nextStep(5);
}

function downloadTripPDF(){
  window.print();
}

/* =====================================================
   PROFILE
===================================================== */

function saveProfile(){
  let name=$('profileName').value.trim();

  if(!name){
    alert('Please enter your name.');
    return;
  }

  try{
    localStorage.setItem('damtour_profile_name',name);
  }catch(e){}

  $('profileGreeting').textContent='Hello, '+name+'!';
  alert('Name saved on this device.');
}

function loadProfile(){
  let n='';

  try{
    n=localStorage.getItem('damtour_profile_name')||
      localStorage.getItem('tripmate_profile_name')||'';
  }catch(e){}

  $('profileName').value=n;
  $('profileGreeting').textContent=n?'Hello, '+n+'!':'Welcome to DAM Tour';
}

function editProfile(){
  $('profileName').focus();
}

/* =====================================================
   LEAFLET + GEOAPIFY
===================================================== */

async function geoRequest(url){
  let r=await fetch(url);

  if(!r.ok){
    if(r.status===429)
      throw new Error('Geoapify daily request limit reached. Please try again later.');

    if(r.status===401||r.status===403)
      throw new Error('Geoapify rejected the API key. Check that your key is active and its website restrictions include this domain.');

    throw new Error('Map search failed (HTTP '+r.status+'). Please try again.');
  }

  return r.json();
}

async function geocode(text){
  if(!hasGeoKey())
    throw new Error('Add your Geoapify API key at the top of script.js.');

  let searchText=indiaSearchText(text);

  let u='https://api.geoapify.com/v1/geocode/search?text='+
    encodeURIComponent(searchText)+
    '&format=json&limit=1&filter=countrycode:in&apiKey='+
    encodeURIComponent(GEOAPIFY_API_KEY);

  let d=await geoRequest(u);

  if(!d.results?.length)
    throw new Error('Could not find that location in India. Try a nearby landmark or city name.');

  return d.results[0];
}

function ensureMap(key,id,center=[20.5937,78.9629],zoom=12){
  if(!window.L)return null;

  if(!geoState.maps[key]){
    let map=L.map(id).setView(center,zoom);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,
      attribution:'&copy; OpenStreetMap contributors'
    }).addTo(map);

    geoState.maps[key]=map;
    geoState.markers[key]=L.layerGroup().addTo(map);

  }else{
    geoState.maps[key].setView(center,zoom);
    geoState.markers[key].clearLayers();
  }

  return geoState.maps[key];
}

function resizeMap(key){
  if(geoState.maps[key])geoState.maps[key].invalidateSize();
}

function addMapMarkers(key,places){
  let layer=geoState.markers[key];
  if(!layer)return;

  layer.clearLayers();

  places.forEach(p=>{
    if(!Number.isFinite(p.lat)||!Number.isFinite(p.lon))return;

    L.marker([p.lat,p.lon])
      .addTo(layer)
      .bindPopup('<b>'+esc(p.name)+'</b><br>'+esc(p.address||'Location'));
  });
}

function placeProps(p){
  let x=p.properties||{};

  return{
    name:x.name||x.address_line1||x.categories?.[0]||'Unnamed place',
    lat:Number(x.lat),
    lon:Number(x.lon),
    address:x.formatted||x.address_line2||'',
    city:x.city||x.district||'',
    state:x.state||'',
    country:x.country||'',
    categories:x.categories||[],
    website:x.website||'',
    place_id:x.place_id
  };
}

/* =====================================================
   NORMAL NEARBY PLACE SEARCH
   Searches are geocoded within India
===================================================== */

async function searchPlacesAround(query,categories,limit=20,opts={}){
  if(!hasGeoKey())
    throw new Error('Add your Geoapify API key at the top of script.js.');

  let loc=await geocode(indiaSearchText(query));
  let lat=Number(loc.lat);
  let lon=Number(loc.lon);
  let radius=opts.radius||7000;

  let url=
    'https://api.geoapify.com/v2/places'+
    '?categories='+encodeURIComponent(categories)+
    '&filter=circle:'+lon+','+lat+','+radius+
    '&bias=proximity:'+lon+','+lat+
    '&limit='+Math.min(limit,20)+
    '&apiKey='+encodeURIComponent(GEOAPIFY_API_KEY);

  let data=await geoRequest(url);

  let places=(data.features||[])
    .map(placeProps)
    .filter(p=>
      Number.isFinite(p.lat)&&
      Number.isFinite(p.lon)
    );

  return{
    center:[lat,lon],
    places,
    location:loc
  };
}

/* =====================================================
   PLACE RESULT CARDS
===================================================== */

function renderPlaceCards(targetId,places,kind){
  let target=$(targetId);
  if(!target)return;

  if(!places.length){
    target.innerHTML='<p class="hint">No matching places were returned for this search. Try another area or category.</p>';
    return;
  }

  let max=20;
  let visible=4;

  target.dataset.visible=String(visible);
  target.dataset.kind=kind;

  target.innerHTML=places.slice(0,max).map((p,i)=>
    `<article class="map-place ${i>=visible?'progressive-hidden hidden':''}">
      <strong>${i+1}. ${esc(p.name)}</strong>
      <p>${esc(p.address||'Address not available')}</p>
      <div class="place-links">
        <a target="_blank" rel="noopener" href="${mapsSearch(p.name+' '+(p.address||$('to').value))}">📍 Open in Maps</a>
        ${p.website?`<a target="_blank" rel="noopener" href="${esc(p.website)}">Website ↗</a>`:''}
      </div>
      ${kind==='trip'?`
        <div class="day-choice">
          <label>ADD TO</label>
          <select class="choose-day">
            ${Array.from({length:parseInt($('days').value)||1},(_,d)=>
              `<option value="${d+1}">Day ${d+1}</option>`
            ).join('')}
          </select>
          <button type="button" onclick="addGeoPlace(${i},this)">+ Add</button>
        </div>`:''}
    </article>`
  ).join('')+
  (places.length>visible?
    `<div class="show-more-wrap">
      <button class="show-more-btn" onclick="showMoreResults('${targetId}')">Show More (${places.length-visible} more)</button>
    </div>`:'');
}

function showMoreResults(targetId){
  let target=$(targetId);

  target.querySelectorAll('.progressive-hidden').forEach(el=>
    el.classList.remove('hidden')
  );

  let btn=target.querySelector('.show-more-wrap');
  if(btn)btn.remove();
}

/* =====================================================
   STAY SEARCH
===================================================== */

async function searchStayPlaces(category){
  let area=$('stayArea').value.trim()||$('to').value.trim();
  let city=$('to').value.trim();
  let status=$('stayMapStatus');

  if(!area){
    status.textContent='Enter a destination or landmark first.';
    return;
  }

  status.classList.remove('map-status-error');
  status.textContent='Searching nearby places…';

  try{
    let r=await searchPlacesAround(
      indiaSearchText(area,city),
      category,
      20
    );

    geoState.places.stay=r.places;

    ensureMap('stay','stayMap',r.center,14);
    addMapMarkers('stay',r.places);
    renderPlaceCards('stayResults',r.places,'stay');

    status.textContent=`Found ${r.places.length} nearby places. Map data: Geoapify; map tiles: OpenStreetMap.`;

    setTimeout(()=>resizeMap('stay'),100);

  }catch(e){
    status.textContent=e.message;
    status.classList.add('map-status-error');
  }
}

/* =====================================================
   TRIP ATTRACTIONS
===================================================== */

async function searchTripAttractions(category){
  let city=$('to').value.trim();
  let status=$('tripExploreStatus');

  if(!city){
    status.textContent='Enter your destination in Basic trip details first.';
    return;
  }

  category=category||$('tripExploreCategory').value;

  status.classList.remove('map-status-error');
  status.textContent='Finding attractions around '+city+'…';

  try{
    let r=await searchPlacesAround(indiaSearchText(city),category,20);

    geoState.places.trip=r.places;

    ensureMap('trip','tripExploreMap',r.center,13);
    addMapMarkers('trip',r.places);
    renderPlaceCards('tripExploreResults',r.places,'trip');

    status.textContent=`Found ${r.places.length} matching places around ${city}. Choose a day on each result before adding it.`;

    setTimeout(()=>resizeMap('trip'),100);

  }catch(e){
    status.textContent=e.message;
    status.classList.add('map-status-error');
  }
}

function addGeoPlace(index,button){
  let p=geoState.places.trip[index];
  if(!p)return;

  let day=Number(button?.closest('.map-place')?.querySelector('.choose-day')?.value)||1;

  if(!$('day-list-'+day))renderDayExplore();

  appendSavedPlace(day,p,'Morning');

  if(button){
    button.textContent='Added ✓';
    button.disabled=true;
    button.classList.add('secondary');
  }
}

/* =====================================================
   FOOD NEAR SELECTED PLACE
===================================================== */

function showFoodNearPlace(button){
  let place=button.closest('.saved-place');
  let name=place.dataset.name;
  let city=$('to').value.trim();
  let old=place.querySelector('.food-near-panel');

  if(old){
    old.remove();
    return;
  }

  let panel=document.createElement('div');
  panel.className='food-near-panel';

  panel.innerHTML=
    '<div class="hint">Searching restaurants near '+esc(name)+'…</div>'+
    '<div class="food-near-map map-view"></div>'+
    '<div class="food-near-results map-results"></div>';

  place.appendChild(panel);

  searchFoodAtPlace(indiaSearchText(name,city),panel);
}

async function searchFoodAtPlace(query,panel){
  try{
    let r=await searchPlacesAround(indiaSearchText(query),'catering.restaurant',20);

    let mapId='foodmap-'+Math.random().toString(36).slice(2);

    panel.querySelector('.food-near-map').id=mapId;

    let map=L.map(mapId).setView(r.center,15);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,
      attribution:'&copy; OpenStreetMap contributors'
    }).addTo(map);

    let group=L.layerGroup().addTo(map);

    r.places.forEach(p=>
      L.marker([p.lat,p.lon]).addTo(group).bindPopup(esc(p.name))
    );

    let target=panel.querySelector('.food-near-results');

    target.id='foodresults-'+mapId;

    target.innerHTML=r.places.slice(0,20).map((p,i)=>
      `<article class="map-place ${i>=4?'progressive-hidden hidden':''}">
        <strong>${i+1}. ${esc(p.name)}</strong>
        <p>${esc(p.address)}</p>
        <a target="_blank" rel="noopener" href="${mapsSearch(p.name+' '+p.address)}">Open in Maps ↗</a>
      </article>`
    ).join('')||'<p class="hint">No nearby restaurants found.</p>';

    if(r.places.length>4){
      target.insertAdjacentHTML('beforeend',
        `<div class="show-more-wrap">
          <button class="show-more-btn" onclick="showMoreResults('${target.id}')">Show More (${r.places.length-4} more)</button>
        </div>`
      );
    }

    setTimeout(()=>map.invalidateSize(),100);

  }catch(e){
    panel.querySelector('.hint').textContent=e.message;
  }
}

/* =====================================================
   GENERAL EXPLORE SEARCH
===================================================== */

async function searchGeneralPlaces(city,category,label){
  let status=$('exploreCategoryPanel');

  status.innerHTML='<p class="hint">Searching '+esc(label)+' around '+esc(city)+'…</p>';

  try{
    let r=await searchPlacesAround(indiaSearchText(city),category,20);

    geoState.places.general=r.places;

    ensureMap('general','generalExploreMap',r.center,13);
    addMapMarkers('general',r.places);

    let target=$('generalExploreResults');

    target.innerHTML=r.places.slice(0,20).map((p,i)=>
      `<article class="map-place ${i>=4?'progressive-hidden hidden':''}">
        <strong>${i+1}. ${esc(p.name)}</strong>
        <p>${esc(p.address)}</p>
        <a target="_blank" rel="noopener" href="${mapsSearch(p.name+' '+p.address)}">Open in Maps ↗</a>
      </article>`
    ).join('')||'<p class="hint">No matching places found.</p>';

    if(r.places.length>4){
      target.insertAdjacentHTML('beforeend',
        `<div class="show-more-wrap">
          <button class="show-more-btn" onclick="showMoreResults('generalExploreResults')">Show More (${r.places.length-4} more)</button>
        </div>`
      );
    }

    status.innerHTML=`<p class="hint">Found ${r.places.length} ${esc(label)} results near ${esc(city)}.</p>`;

    setTimeout(()=>resizeMap('general'),100);

  }catch(e){
    status.innerHTML='<p class="hint map-status-error">'+esc(e.message)+'</p>';
  }
}

/* =====================================================
   EVENT LISTENERS
===================================================== */

[
  'actualFare',
  'returnFare',
  'returnPeople',
  'hotelAmount',
  'expense-amount',
  'people',
  'mode',
  'from',
  'to'
].forEach(id=>{
  let el=$(id);

  if(el){
    el.addEventListener('input',updateAmountPreviews);
    el.addEventListener('change',updateAmountPreviews);

    if(['from','to','mode'].includes(id))
      el.addEventListener('change',refreshOutboundLinks);

    if(['to','from','returnMode'].includes(id))
      el.addEventListener('change',updateReturnLinks);
  }
});

document.addEventListener('input',e=>{
  if(['distance','mileage','fuelPrice','toll'].includes(e.target.id))
    updateAmountPreviews();
});

if($('exploreCity'))
  $('exploreCity').addEventListener('input',renderExploreCategories);

if($('days')){
  $('days').addEventListener('change',()=>{
    if(activeStep>=4)renderDayExplore();
  });
}

/* =====================================================
   INITIALIZE
===================================================== */

renderExploreCategories();
showTransportOptions();
updateAmountPreviews();

/* =====================================================
   SUPABASE AUTH + PRIVATE TRIP HISTORY
   Paste your Supabase Project URL and Publishable key below.
   Never put a service_role / secret key in browser code.
===================================================== */

const DAMTOUR_SUPABASE_URL = "https://uvadifidwasijjrgljpv.supabase.co";
const DAMTOUR_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_pFinzW6alfE7hu0_T3q-jg_Jq3iGbcn";

let damtourSupabase = null;
let damtourSession = null;
let damtourHistory = [];
let damtourAuthReady = false;
let damtourEditingTripId = null;
let damtourRestoringTrip = false;

function damtourSetText(id, value){
  const el = $(id);
  if(el) el.textContent = value;
}

function damtourSetHidden(id, hidden){
  const el = $(id);
  if(el) el.classList.toggle('hidden', !!hidden);
}

function damtourGetClient(){
  if(damtourSupabase) return damtourSupabase;
  if(!window.supabase || !window.supabase.createClient){
    throw new Error('Supabase library did not load. Check your internet connection and script order.');
  }
  if(DAMTOUR_SUPABASE_URL.includes('PASTE_') ||
     DAMTOUR_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_')){
    throw new Error('Add your Supabase Project URL and Publishable key at the top of the Supabase section in script.js.');
  }
  damtourSupabase = window.supabase.createClient(
    DAMTOUR_SUPABASE_URL,
    DAMTOUR_SUPABASE_PUBLISHABLE_KEY
  );
  return damtourSupabase;
}

function damtourCollectTrip(){
  // Collect all static planner controls by ID, preserving selected values.
  const fields = {};
  document.querySelectorAll('#tripScreen input[id], #tripScreen select[id], #tripScreen textarea[id]')
    .forEach(el => {
      if(el.type === 'button' || el.type === 'submit') return;
      fields[el.id] = el.value;
    });

  // Day-wise place details include the dynamically generated food and local travel fields.
  const days = [];
  document.querySelectorAll('#dayExplore [id^="day-list-"]').forEach(list => {
    const day = Number(list.id.replace('day-list-',''));
    const places = Array.from(list.querySelectorAll('.saved-place')).map(card => {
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
    days.push({day, places});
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

function damtourRenderExpenses(rows){
  otherExpenses = 0;
  otherExpenseRows = [];
  const list = $('expense-list');
  if(list) list.innerHTML = '';
  (Array.isArray(rows) ? rows : []).forEach(item => {
    const amount = Number(item.amount) || 0;
    const name = String(item.name || 'Expense');
    const cat = String(item.cat || 'Other');
    otherExpenses += amount;
    otherExpenseRows.push({name, amount, cat});
    if(list){
      const row = document.createElement('div');
      row.className = 'summary-row';
      row.innerHTML = `<span>${esc(cat)} · ${esc(name)}</span><b>${money(amount)}</b>`;
      list.appendChild(row);
    }
  });
}

function damtourRestoreTrip(data){
  if(!data || typeof data !== 'object') throw new Error('This saved trip has no readable trip data.');
  const fields = data.fields || {};

  Object.entries(fields).forEach(([id,value]) => {
    const el = $(id);
    if(el && (el.matches('#tripScreen input, #tripScreen select, #tripScreen textarea'))){
      el.value = value == null ? '' : String(value);
    }
  });

  // Rebuild day containers, then restore every selected place and its optional costs.
  if($('dayExplore')) renderDayExplore();
  (Array.isArray(data.days) ? data.days : []).forEach(dayData => {
    const day = Number(dayData.day) || 1;
    if(!$('day-list-'+day)) return;
    (Array.isArray(dayData.places) ? dayData.places : []).forEach(saved => {
      appendSavedPlace(day, {
        name: String(saved.name || ''),
        lat: saved.lat === '' ? null : Number(saved.lat),
        lon: saved.lon === '' ? null : Number(saved.lon),
        formatted: $('to')?.value || ''
      }, saved.time || 'Morning');
      const cards = Array.from($('day-list-'+day).querySelectorAll('.saved-place'));
      const card = cards[cards.length-1];
      if(!card) return;
      const strong = card.querySelector('strong');
      if(strong) strong.textContent = String(saved.name || '') + ' · ' + (saved.time || 'Morning');
      if(saved.foodAmount !== undefined && card.querySelector('.food-input'))
        card.querySelector('.food-input').value = saved.foodAmount;
      const mode = card.querySelector('.local-mode');
      const amount = card.querySelector('.local-amount');
      const type = card.querySelector('.local-type');
      if(mode && saved.localMode) {
        mode.value = saved.localMode;
        updateLocalTravelLinks(mode);
      }
      if(amount && saved.localAmount !== undefined) amount.value = saved.localAmount;
      if(type && saved.localType) type.value = saved.localType;
    });
  });

  damtourRenderExpenses(data.expenses || []);
  updateAmountPreviews();
  currentSummary = data.summary || null;
  damtourRestoringTrip = true;
  showScreen('tripScreen');
  damtourRestoringTrip = false;
  const saveButton = $('saveTripBtn');
  if(saveButton) saveButton.textContent = '↻ Update Saved Trip';
  nextStep(1);
  alert('Saved trip loaded. Review it and continue editing, then choose View trip estimate to refresh the total.');
}

async function signUpUser(){
  const email = $('authEmail')?.value.trim();
  const password = $('authPassword')?.value || '';
  if(!email || password.length < 6){
    alert('Enter a valid email address and a password with at least 6 characters.');
    return;
  }
  try{
    const sb = damtourGetClient();
    const {data,error} = await sb.auth.signUp({email,password});
    if(error) throw error;
    if(data.session){
      alert('Account created and signed in successfully.');
    }else{
      alert('Account created. Check your email for the confirmation link, then sign in.');
    }
  }catch(e){ alert(e.message || 'Could not create your account.'); }
}

async function signInUser(){
  const email = $('authEmail')?.value.trim();
  const password = $('authPassword')?.value || '';
  if(!email || !password){
    alert('Enter your email address and password.');
    return;
  }
  try{
    const sb = damtourGetClient();
    const {error} = await sb.auth.signInWithPassword({email,password});
    if(error) throw error;
  }catch(e){ alert(e.message || 'Sign in failed.'); }
}

async function signOutUser(){
  try{
    const sb = damtourGetClient();
    const {error} = await sb.auth.signOut();
    if(error) throw error;
  }catch(e){ alert(e.message || 'Could not sign out.'); }
}

function damtourUpdateAuthUI(){
  const signedIn = !!damtourSession?.user;
  damtourSetHidden('authForms', signedIn);
  damtourSetHidden('signedInPanel', !signedIn);
  damtourSetHidden('historyGuestNotice', signedIn);
  damtourSetHidden('historyAccountNotice', !signedIn);
  damtourSetText('authStatusText', signedIn
    ? 'Your account is active. Your saved trips are private to your account.'
    : 'You can use DAM Tour without signing in. Sign in when you want to save trips.');
  damtourSetText('signedInEmail', damtourSession?.user?.email || '');
  damtourSetText('savedTripCount', `${damtourHistory.length} / 3`);
  damtourSetText('saveTripHint', signedIn
    ? 'Your trip will be saved privately to your account. Maximum 3 saved trips.'
    : 'Sign in to save this trip to your Trip History. You can still download your PDF without an account.');
  const saveBtn = $('saveTripBtn');
  if(saveBtn) saveBtn.textContent = signedIn ? '☁️ Save Trip' : '🔐 Sign in to Save';
}

async function damtourLoadHistory(){
  if(!damtourSession?.user){
    damtourHistory = [];
    damtourRenderHistory();
    damtourUpdateAuthUI();
    return;
  }
  try{
    const sb = damtourGetClient();
    const {data,error} = await sb.from('damtour_trips')
      .select('id,title,trip_data,created_at,updated_at')
      .order('updated_at',{ascending:false});
    if(error) throw error;
    damtourHistory = data || [];
    damtourRenderHistory();
    damtourUpdateAuthUI();
  }catch(e){
    const target = $('tripHistoryList');
    if(target) target.innerHTML = `<p class="hint map-status-error">${esc(e.message || 'Could not load Trip History.')}</p>`;
  }
}

function damtourRenderHistory(){
  const target = $('tripHistoryList');
  if(!target) return;
  if(!damtourSession?.user){
    target.innerHTML = '<p class="muted">Sign in to view your saved trips.</p>';
    return;
  }
  if(!damtourHistory.length){
    target.innerHTML = '<p class="muted">No saved trips yet. Finish a plan and tap Save Trip.</p>';
    return;
  }
  target.innerHTML = damtourHistory.map((trip,index) => {
    const title = esc(trip.title || 'My trip');
    const date = trip.updated_at ? new Date(trip.updated_at).toLocaleDateString() : '';
    return `<article class="summary-row" style="display:block;padding:14px 0">
      <strong>${title}</strong>
      <p class="muted">Last updated: ${esc(date)}</p>
      <div class="actions">
        <button type="button" onclick="loadSavedTrip('${trip.id}')">Open / Edit</button>
        <button type="button" class="secondary" onclick="deleteSavedTrip('${trip.id}')">Delete</button>
      </div>
    </article>`;
  }).join('');
}

async function saveCurrentTrip(){
  if(!damtourSession?.user){
    showScreen('profileScreen');
    alert('Please sign in or create an account before saving a trip. You can still download the PDF as a guest.');
    return;
  }
  try{
    const sb = damtourGetClient();
    const payload = damtourCollectTrip();
    const title = `${$('days')?.value || 'Trip'} to ${$('to')?.value.trim() || 'My destination'}`;
    const {data,error} = await sb.rpc('save_trip_with_limit',{
      p_trip_id: damtourEditingTripId,
      p_title: title,
      p_trip_data: payload
    });
    if(error) throw error;
    const savedId = typeof data === 'string' ? data : data?.id;
    await damtourLoadHistory();
    damtourEditingTripId = savedId || damtourEditingTripId;
    alert(damtourEditingTripId ? 'Trip saved / updated in your Trip History.' : 'Trip saved to your Trip History.');
    return savedId;
  }catch(e){
    alert(e.message || 'Could not save trip. Check your connection and database setup.');
  }
}

async function loadSavedTrip(id){
  try{
    const trip = damtourHistory.find(x=>x.id===id);
    if(!trip) throw new Error('Saved trip not found. Refresh Trip History and try again.');
    damtourEditingTripId = trip.id;
    damtourRestoreTrip(trip.trip_data);
  }catch(e){ alert(e.message || 'Could not open this trip.'); }
}

async function updateSavedTrip(id){
  try{
    const sb = damtourGetClient();
    const payload = damtourCollectTrip();
    const title = `${$('days')?.value || 'Trip'} to ${$('to')?.value.trim() || 'My destination'}`;
    const {error} = await sb.rpc('save_trip_with_limit',{
      p_trip_id: id,
      p_title: title,
      p_trip_data: payload
    });
    if(error) throw error;
    await damtourLoadHistory();
    alert('Trip changes updated.');
  }catch(e){ alert(e.message || 'Could not update trip.'); }
}

async function deleteSavedTrip(id){
  if(!confirm('Delete this saved trip? This cannot be undone.')) return;
  try{
    const sb = damtourGetClient();
    const {error} = await sb.from('damtour_trips').delete().eq('id',id);
    if(error) throw error;
    await damtourLoadHistory();
  }catch(e){ alert(e.message || 'Could not delete trip.'); }
}

async function damtourInitAuth(){
  try{
    const sb = damtourGetClient();
    const {data,error} = await sb.auth.getSession();
    if(error) throw error;
    damtourSession = data.session;
    damtourAuthReady = true;
    damtourUpdateAuthUI();
    await damtourLoadHistory();
    sb.auth.onAuthStateChange((_event,session)=>{
      damtourSession = session;
      damtourUpdateAuthUI();
      // Defer Supabase calls until after the auth callback completes.
      Promise.resolve().then(()=>damtourLoadHistory());
    });
  }catch(e){
    damtourSetText('authStatusText', e.message || 'Account sign-in is not configured yet. Guest trip planning and PDF download remain available.');
    damtourSetHidden('authForms', false);
    damtourSetHidden('signedInPanel', true);
    damtourSetText('tripHistoryList','Sign in to view your saved trips.');
  }
}

// Hook the existing trip screen navigation without replacing the original app logic.
const damtourOriginalShowScreen = showScreen;
showScreen = function(id, button){
  if(id === 'tripScreen' && !damtourRestoringTrip){
    damtourEditingTripId = null;
    const saveButton = $('saveTripBtn');
    if(saveButton) saveButton.textContent = '☁️ Save Trip';
  }
  damtourOriginalShowScreen(id, button);
  if(id === 'historyScreen' && damtourSession?.user) damtourLoadHistory();
};

// Initialize after the original planner's existing initialization.
damtourInitAuth();
