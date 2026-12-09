const regions = {
  Asia: '아시아', Europe: '유럽', Africa: '아프리카',
  'North America': '북아메리카', 'South America': '남아메리카',
  Oceania: '오세아니아', Antarctica: '남극', 'Seven seas (open ocean)': '해외 영토',
};
const subregions = {
  'Central Asia': '중앙아시아', 'Eastern Asia': '동아시아',
  'South-Eastern Asia': '동남아시아', 'Southern Asia': '남아시아', 'Western Asia': '서아시아',
  'Eastern Europe': '동유럽', 'Northern Europe': '북유럽',
  'Southern Europe': '남유럽', 'Western Europe': '서유럽',
  'Eastern Africa': '동아프리카', 'Middle Africa': '중앙아프리카',
  'Northern Africa': '북아프리카', 'Southern Africa': '남아프리카', 'Western Africa': '서아프리카',
  'North America': '북아메리카', 'Central America': '중앙아메리카',
  Caribbean: '카리브해', 'South America': '남아메리카',
  'Australia and New Zealand': '호주 및 뉴질랜드',
  Melanesia: '멜라네시아', Micronesia: '미크로네시아', Polynesia: '폴리네시아',
};
const directions = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

const canvas = document.querySelector('#globe');
const context = canvas.getContext('2d');
const selector = document.querySelector('#country');
const status = document.querySelector('#status');
const directionsButtons = document.querySelectorAll('[data-direction]');
const projection = d3.geoOrthographic().precision(.35);
const path = d3.geoPath(projection, context);
const sphere = { type: 'Sphere' };
const grid = d3.geoGraticule10();
let countries = [];
let selected;
let briefings;
let weekly;
let countryReference;
let activeIssueTab = 'articles';
const issueTabs = document.querySelector('#issue-tabs');
const issuesContent = document.querySelector('.issues-content');
const issueViews = {
  description: [document.querySelector('#description-tab'), document.querySelector('#description')],
  risk: [document.querySelector('#risk-tab'), document.querySelector('#risk')],
  articles: [document.querySelector('#articles-tab'), document.querySelector('#articles')],
};
const issueKeys = { '1': 'description', '2': 'risk', '3': 'articles' };
let briefingError = false;
const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul',
});
const numberFormat = new Intl.NumberFormat('ko-KR');
const languageNames = new Intl.DisplayNames('ko-KR', { type: 'language' });
const currencyNames = new Intl.DisplayNames('ko-KR', { type: 'currency' });
let width;
let height;
let drag;

function paint(shape, fill, stroke) {
  context.beginPath();
  path(shape);
  if (fill) {
    context.fillStyle = fill;
    context.fill();
  }
  if (stroke) {
    context.strokeStyle = stroke;
    context.stroke();
  }
}

function render() {
  if (!width || !height) return;
  context.clearRect(0, 0, width, height);
  const radius = projection.scale();
  const ocean = context.createRadialGradient(
    width / 2 - radius * .32, height / 2 - radius * .35, 0,
    width / 2, height / 2, radius,
  );
  ocean.addColorStop(0, '#1e455d');
  ocean.addColorStop(1, '#10263a');
  context.lineWidth = 1;
  paint(sphere, ocean, '#4d879c');
  context.lineWidth = .65;
  paint(grid, null, '#5793aa4d');
  for (const country of countries) paint(country, '#294b57', '#6c929b');
  if (!selected) return;
  paint(selected, '#70e2c4', '#b6ffec');
  const center = selected.properties.center;
  const facing = projection.invert(projection.translate());
  if (d3.geoDistance(facing, center) < Math.PI / 2) {
    const [x, y] = projection(center);
    context.beginPath();
    context.arc(x, y, 5, 0, Math.PI * 2);
    context.fillStyle = '#c5fff0';
    context.fill();
    context.strokeStyle = '#194a4a';
    context.stroke();
  }
}

function resize() {
  const bounds = canvas.getBoundingClientRect();
  width = bounds.width;
  height = bounds.height;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  projection.translate([width / 2, height / 2]).scale(Math.max(1, Math.min(width, height) * .455));
  render();
}

function newsUrl(query) {
  const url = new URL('https://news.google.com/search');
  url.search = new URLSearchParams({ q: query, hl: 'ko', gl: 'KR', ceid: 'KR:ko' });
  return url.href;
}

function selectCountry(country) {
  selected = country;
  const { id, center: [lon, lat], name, english, region } = country.properties;
  selector.value = id;
  projection.rotate([-lon, -lat, 0]);
  document.querySelector('#region').textContent = regions[region] || region;
  document.querySelector('#country-name').textContent = name;
  document.querySelector('#english-name').textContent = english;
  updateBriefing();
  updateWeekly();
  updateCountryReference();
  issuesContent.scrollTop = 0;
  render();
}

function updateBriefing() {
  if (!selected) return;
  const { id, name } = selected.properties;
  const info = briefings?.[id];
  document.querySelector('#subregion').textContent = subregions[info?.subregion] || info?.subregion || '자료 없음';
  document.querySelector('#capital').textContent = info?.capital || '자료 없음';
  document.querySelector('#population').textContent = info?.population != null
    ? `${numberFormat.format(info.population)}명 (${info.populationYear}년)` : '자료 없음';
  document.querySelector('#area').textContent = info?.area != null
    ? `${numberFormat.format(info.area)} km²` : '자료 없음';
  document.querySelector('#languages').textContent = info?.languages
    ?.map((code) => languageNames.of(code)).join(', ') || '자료 없음';
  document.querySelector('#calling-codes').textContent = info?.callingCodes?.join(', ') || '자료 없음';
  document.querySelector('#currencies').textContent = info?.currencies
    ?.split(', ').filter(Boolean).map((code) => `${currencyNames.of(code)} (${code})`).join(', ') || '자료 없음';
  document.querySelector('#news').href = newsUrl(name);

  const summary = document.querySelector('#news-summary');
  const list = document.querySelector('#issues');
  list.replaceChildren();
  if (!info?.checkedAt) {
    summary.textContent = briefingError ? '기사 데이터를 불러오지 못했습니다.'
      : briefings ? `${name}의 기사 수집 결과가 없습니다.` : '기사를 불러오는 중입니다.';
    return;
  }
  const articles = info.articles.filter(({ publishedAt }) =>
    Date.parse(publishedAt) >= Date.now() - 7 * 86400000);
  const stamp = dateFormat.format(new Date(info.checkedAt));
  summary.textContent = articles.length
    ? `${name} 관련 영문 기사 · 수집 ${stamp} (한국시간)`
    : `${name}의 최근 7일 기사가 없습니다. 마지막 확인 ${stamp} (한국시간)`;

  for (const article of articles) {
    const row = document.createElement('li');
    row.className = 'issue';
    const link = document.createElement('a');
    link.textContent = article.title;
    link.href = article.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.lang = 'en';
    const meta = document.createElement('p');
    const time = document.createElement('time');
    time.dateTime = article.publishedAt;
    time.textContent = dateFormat.format(new Date(article.publishedAt));
    if (article.source) meta.append(`${article.source} · `);
    meta.append(time);
    row.append(link, meta);
    list.append(row);
  }
}

function move(direction) {
  if (!selected) return;
  const [dx, dy] = directions[direction];
  const [lon, lat] = selected.properties.center;
  const local = d3.geoOrthographic().rotate([-lon, -lat, 0]).translate([0, 0]).scale(1);
  let best;
  let bestScore = Infinity;
  for (const candidate of countries) {
    if (candidate === selected) continue;
    const center = candidate.properties.center;
    const distance = d3.geoDistance(selected.properties.center, center);
    if (distance === 0 || distance >= Math.PI / 2) continue;
    const [x, y] = local(center);
    const forward = x * dx + y * dy;
    const sideways = Math.abs(x * dy - y * dx);
    if (forward <= 0 || sideways > forward * 1.5) continue;
    const score = distance * (1 + sideways / forward);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  if (best) selectCountry(best);
}

document.addEventListener('keydown', (event) => {
  if (!selected || !Object.hasOwn(directions, event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target.closest?.('input, select, textarea, [contenteditable]')) return;
  event.preventDefault();
  move(event.key);
});

for (const button of directionsButtons) {
  button.addEventListener('click', () => move(button.dataset.direction));
}

selector.addEventListener('change', () => {
  selectCountry(countries.find(({ properties }) => properties.id === selector.value));
});

canvas.addEventListener('pointerdown', (event) => {
  if (!selected || event.button !== 0 || drag) return;
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, rotation: projection.rotate(), moved: false };
});

canvas.addEventListener('pointermove', (event) => {
  if (!drag || drag.id !== event.pointerId) return;
  const x = event.clientX - drag.x;
  const y = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(x, y) < 5) return;
  drag.moved = true;
  const [lon, lat] = drag.rotation;
  const sensitivity = 60 / projection.scale();
  projection.rotate([lon + x * sensitivity, Math.max(-89, Math.min(89, lat - y * sensitivity)), 0]);
  render();
});

canvas.addEventListener('pointerup', (event) => {
  if (!drag || drag.id !== event.pointerId) return;
  const { moved } = drag;
  drag = undefined;
  if (moved) return;
  const { left, top } = canvas.getBoundingClientRect();
  const x = event.clientX - left;
  const y = event.clientY - top;
  if (Math.hypot(x - width / 2, y - height / 2) > projection.scale()) return;
  const point = projection.invert([x, y]);
  const country = countries.find((candidate) => d3.geoContains(candidate, point));
  if (country) selectCountry(country);
});
canvas.addEventListener('lostpointercapture', (event) => {
  if (drag?.id === event.pointerId) drag = undefined;
});

new ResizeObserver(resize).observe(canvas);

async function load() {
  const response = await fetch('./assets/countries.json');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  countries = data.features.filter(({ properties }) => properties.id !== 'ATA');
  countries.sort((a, b) => a.properties.name.localeCompare(b.properties.name, 'ko'));
  for (const { properties } of countries) selector.add(new Option(properties.name, properties.id));
  selector.disabled = false;
  selectCountry(countries.find(({ properties }) => properties.id === 'KOR'));
  status.hidden = true;
}

load().catch(() => {
  status.textContent = '지구본 데이터를 불러오지 못했습니다. 페이지를 새로고침해 주세요.';
});

fetch('./assets/briefings.json')
  .then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then((data) => {
    briefings = data.countries;
    updateBriefing();
  })
  .catch(() => {
    briefingError = true;
    updateBriefing();
  });

function showIssueTab(name) {
  if (activeIssueTab === name) return;
  activeIssueTab = name;
  for (const [view, [button, panel]] of Object.entries(issueViews)) {
    const active = view === name;
    button.setAttribute('aria-selected', String(active));
    panel.hidden = !active;
  }
  issuesContent.scrollTop = 0;
}

for (const [name, [button]] of Object.entries(issueViews)) {
  button.addEventListener('click', () => showIssueTab(name));
}

document.addEventListener('keydown', (event) => {
  if (!Object.hasOwn(issueKeys, event.key) || issueTabs.hidden || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const target = event.target;
  if (target.closest?.('input, select, textarea, [contenteditable]')) return;
  if (target.closest?.('button') && !issueTabs.contains(target)) return;

  event.preventDefault();
  const name = issueKeys[event.key];
  showIssueTab(name);
  if (issueTabs.contains(target) || target.closest?.('[role="tabpanel"][hidden]')) {
    issueViews[name][0].focus();
  }
});

function updateCountryReference() {
  const {id, name} = selected?.properties || {};
  const data = countryReference?.countries[id];
  const hadTabs = !issueTabs.hidden;
  issueTabs.hidden = !data;
  const articles = issueViews.articles[1];
  document.querySelector('#issues-title').textContent = data ? `${name} 국가 분석` : '최근 기사';
  if (data) {
    articles.setAttribute('role', 'tabpanel');
    articles.setAttribute('aria-labelledby', 'articles-tab');
    if (!hadTabs) showIssueTab('description');
  } else {
    const focused = document.activeElement;
    const losesFocus = issueTabs.contains(focused) ||
      issueViews.description[1].contains(focused) || issueViews.risk[1].contains(focused);
    showIssueTab('articles');
    articles.removeAttribute('role');
    articles.removeAttribute('aria-labelledby');
    if (losesFocus) issuesContent.focus();
    return;
  }
  const description = data?.description;
  const missing = countryReference === undefined ? '자료를 불러오는 중입니다.' : '자료 없음';
  for (const [field, target] of [['history', '#country-history'], ['politics', '#country-politics'], ['economy', '#country-economy']]) {
    const node = document.querySelector(target);
    node.textContent = description?.[field] || missing;
    node.lang = description?.[field] ? description.language : 'ko';
  }
  const source = document.querySelector('#description-source');
  source.hidden = !description;
  if (description) source.href = description.source;

  const rating = document.querySelector('#country-rating');
  const note = document.querySelector('#risk-note');
  const grade = data?.oecd;
  if (grade?.status === 'classified') {
    rating.textContent = `${grade.grade} / 7`;
    note.textContent = 'OECD 협약상 수출신용 국가위험 등급입니다. 숫자가 클수록 국가위험이 높습니다.';
  } else if (grade?.status === 'market') {
    rating.textContent = '시장 벤치마크 국가';
    note.textContent = 'OECD 숫자 등급 분류 대상에서 제외되며, 시장 신용등급을 참조하는 별도 최저보험료 규칙이 적용됩니다.';
  } else {
    rating.textContent = grade ? '미분류' : missing;
    note.textContent = grade ? 'OECD 표에 숫자 등급이 없습니다.' : '이 국가·지역에 표시할 OECD 등급이 없습니다.';
  }
  if (countryReference?.oecdDate) note.textContent += ` 기준일 ${countryReference.oecdDate}.`;

  for (const [field, target, unit] of [
    ['reserves', '#risk-reserves', '개월'], ['externalDebt', '#risk-external-debt', '%'],
    ['inflation', '#risk-inflation', '%'],
  ]) {
    const entry = data?.indicators[field];
    document.querySelector(target).textContent = entry
      ? `${numberFormat.format(entry[0])}${unit} (${entry[1]}년)` : missing;
  }
}

function updateWeekly() {
  const item = weekly?.countries[selected?.properties.id];
  document.querySelector('#weekly').hidden = !item;
  if (!item) return;

  document.querySelector('#weekly-summary').textContent = item.summary;
  document.querySelector('#weekly-date').textContent =
    `요약 업데이트 · ${dateFormat.format(new Date(weekly.generatedAt))} (한국시간)`;
  const list = document.querySelector('#weekly-sources');
  list.replaceChildren();
  for (const article of item.articles) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.href = article.url;
    link.textContent = article.source ? `${article.source} · ${article.title}` : article.title;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    row.append(link);
    list.append(row);
  }
}

fetch('./assets/weekly.json')
  .then((response) => response.ok ? response.json() : null)
  .then((data) => {
    weekly = data;
    updateWeekly();
  })
  .catch(() => {});

fetch('./assets/country-reference.json')
  .then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then((data) => {
    countryReference = data;
    updateCountryReference();
  })
  .catch(() => {
    countryReference = null;
    updateCountryReference();
  });
