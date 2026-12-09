const topics = {
  KOR: ['저출생과 고령화', '반도체 공급망', '수도권 주거비'],
  JPN: ['고령화와 인력 부족', '물가와 임금', '에너지 안보'],
  CHN: ['부동산 시장과 내수', '첨단기술 무역', '재생에너지 산업'],
  USA: ['물가와 주거비', '이민 정책', 'AI와 반도체 투자'],
  CAN: ['주택 공급과 임대료', '대미 무역', '산불과 기후 적응'],
  MEX: ['북미 공급망', '이주와 국경 정책', '물 부족'],
  BRA: ['아마존 산림 보전', '농산물 수출', '도시 불평등'],
  ARG: ['물가와 환율', '재정 개혁', '에너지 수출'],
  GBR: ['주거비와 임대시장', '공공의료', '청정에너지 전환'],
  FRA: ['연금과 공공재정', '원자력과 에너지 전환', '주택 공급'],
  DEU: ['제조업 경쟁력', '에너지 전환', '인력 부족'],
  UKR: ['전쟁과 민간인 보호', '전력 인프라 복구', '재건과 국제 지원'],
  RUS: ['우크라이나 전쟁', '제재와 무역', '에너지 수출'],
  IND: ['청년 고용', '대기오염', '디지털 공공 인프라'],
  IDN: ['니켈 공급망', '산림 보전', '석탄 의존과 에너지 전환'],
  VNM: ['제조업과 공급망', '메콩델타 기후 적응', '전력 수요'],
  AUS: ['주거비와 주택 공급', '재생에너지 전환', '산불과 홍수'],
  NZL: ['주택 구매력', '농업 배출', '기후 적응'],
  ZAF: ['실업과 청년 고용', '전력 공급과 에너지 전환', '물 인프라'],
  EGY: ['물가와 외환', '나일강 수자원', '수에즈 운하와 무역'],
  NGA: ['물가와 생활비', '석유 산업과 재정', '전력 접근성'],
  KEN: ['공공부채와 재정', '가뭄과 식량 안보', '청년 고용'],
};

const regions = {
  Asia: '아시아', Europe: '유럽', Africa: '아프리카',
  'North America': '북아메리카', 'South America': '남아메리카',
  Oceania: '오세아니아', Antarctica: '남극', 'Seven seas (open ocean)': '해외 영토',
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
  document.querySelector('#news').href = newsUrl(name);
  const list = document.querySelector('#issues');
  list.replaceChildren();
  const countryTopics = topics[id];
  if (!countryTopics) {
    const message = document.createElement('p');
    message.textContent = '정리된 이슈는 준비 중입니다. 분야별 최신 기사를 찾아볼 수 있습니다.';
    list.append(message);
  }
  for (const topic of countryTopics || ['정치', '경제', '사회', '환경']) {
    const row = document.createElement('div');
    row.className = 'issue';
    const link = document.createElement('a');
    link.textContent = countryTopics ? topic : `${topic} 뉴스`;
    link.href = newsUrl(`"${name}" ${topic}`);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    row.append(link);
    list.append(row);
  }
  render();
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
