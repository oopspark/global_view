const regions = {
  Asia: '아시아', Europe: '유럽', Africa: '아프리카',
  'North America': '북아메리카', 'South America': '남아메리카',
  Oceania: '오세아니아', Antarctica: '남극', 'Seven seas (open ocean)': '해외 영토',
};
const subregions = {
  'Central Europe': '중부 유럽', 'Southeast Europe': '동남유럽',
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
let library;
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
let locale = 'ko';
let dateFormat, numberFormat, languageNames, currencyNames;
let globeFailed = false;
const languageKeys = { KeyK: 'ko', KeyE: 'en', KeyC: 'zh' };
const languageButtons = document.querySelectorAll('[data-lang]');
const labels = document.querySelectorAll('[data-en]');
for (const label of labels) {
  label.dataset.ko = label.getAttribute('aria-label') ?? label.textContent;
}

function t(ko, en, zh) {
  return { ko, en, zh }[locale];
}

function countryName({ id, name, english }) {
  return t(name, english, chineseNames[id] || english);
}

function regionName(region) {
  if (!region) return noData();
  return t(regions[region] || subregions[region] || region, region, chineseRegions[region] || region);
}

function noData() {
  return t('자료 없음', 'No data', '暂无数据');
}

// Build ruby nodes from plain text so article titles never become HTML.
function renderText(element, text) {
  if (locale !== 'zh' || !/\p{Script=Han}/u.test(text)) {
    element.textContent = text;
    return;
  }
  const fragment = document.createDocumentFragment();
  let plain = '';
  for (const { origin, pinyin } of pinyinPro.pinyin(text, { type: 'all' })) {
    if (!pinyin || !/\p{Script=Han}/u.test(origin)) {
      plain += origin;
      continue;
    }
    if (plain) fragment.append(plain);
    plain = '';
    const ruby = document.createElement('ruby');
    const reading = document.createElement('rt');
    reading.setAttribute('aria-hidden', 'true');
    reading.textContent = pinyin;
    ruby.append(origin, reading);
    fragment.append(ruby);
  }
  if (plain) fragment.append(plain);
  element.replaceChildren(fragment);
}

function refreshOptions() {
  const collator = new Intl.Collator(locale);
  const names = countries.map(({ properties }) => [countryName(properties), properties.id]);
  names.sort(([a], [b]) => collator.compare(a, b));
  // Native select options only support plain text on most browsers.
  selector.replaceChildren(...names.map(([name, id]) => {
    const title = locale === 'zh' ? `${name} · ${pinyinPro.pinyin(name)}` : name;
    return new Option(title, id);
  }));
  if (selected) selector.value = selected.properties.id;
}

function updateStatus() {
  renderText(status, globeFailed
    ? t('지구본 데이터를 불러오지 못했습니다. 페이지를 새로고침해 주세요.', 'Could not load the globe. Refresh the page.', '无法加载地球仪，请刷新页面。')
    : t('지구본을 불러오는 중입니다.', 'Loading globe…', '正在加载地球仪…'));
}

function setLanguage(language) {
  locale = Object.values(languageKeys).includes(language) ? language : 'ko';
  document.documentElement.lang = t('ko', 'en', 'zh-Hans');
  document.title = t('글로벌뷰 | 세계 이슈 탐색', 'Global View | Explore world news', '全球视野 | 探索世界要闻');
  document.querySelector('meta[name="description"]').content = t(
    '지구본을 돌려 국가별 주요 이슈와 최신 뉴스를 탐색하세요.',
    'Rotate the globe to explore news and key issues by country.', '转动地球仪，探索各国要闻与最新报道。');
  for (const label of labels) {
    if (label.hasAttribute('aria-label')) label.setAttribute('aria-label', label.dataset[locale]);
    else renderText(label, label.dataset[locale]);
  }
  renderText(document.querySelector('#zh-label'), '中文');
  for (const button of languageButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.lang === locale));
  }
  dateFormat = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul',
  });
  numberFormat = new Intl.NumberFormat(locale);
  languageNames = new Intl.DisplayNames(locale, { type: 'language' });
  currencyNames = new Intl.DisplayNames(locale, { type: 'currency' });
  updateStatus();
  refreshOptions();
  if (selected) refreshProfile();
  else updateCountryReference();
}

function switchLanguage(language) {
  if (language === locale) return;
  setLanguage(language);
  try { localStorage.setItem('global-view-language', locale); } catch { /* Storage disabled */ }
}

for (const button of languageButtons) {
  button.addEventListener('click', () => switchLanguage(button.dataset.lang));
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing ||
      event.target.closest?.('input, textarea, [contenteditable]')) return;
  const code = event.code || 'Key' + event.key.toUpperCase();
  if (!Object.hasOwn(languageKeys, code)) return;
  event.preventDefault();
  switchLanguage(languageKeys[code]);
});
let width;
let height;
let drag;

let mode = 'politics';
try {
  if (localStorage.getItem('global-view-mode') === 'economy') mode = 'economy';
} catch { /* Storage disabled */ }

const topics = {
  elections: ['선거·정당', 'Elections & parties', '选举与政党'],
  diplomacy: ['외교·국제관계', 'Diplomacy', '外交与国际关系'],
  security: ['안보·분쟁', 'Security & conflicts', '安全与冲突'],
  government: ['국정·사회', 'Government & society', '政府与社会'],
  prices: ['물가·금리·환율', 'Prices, rates & currencies', '物价、利率与汇率'],
  trade: ['무역·통상', 'Trade', '国际贸易'],
  growth: ['성장·고용·재정', 'Growth, jobs & public finances', '增长、就业与财政'],
  markets: ['시장·기업', 'Markets & business', '市场与企业'],
};

function modeName() {
  return mode === 'politics' ? t('정치', 'Politics', '政治') : t('경제', 'Economy', '经济');
}

const modeButtons = document.querySelectorAll('[data-mode-button]');
function applyTheme() {
  document.documentElement.dataset.mode = mode;
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.modeButton === mode));
  }
  render();
}

function switchMode(next) {
  mode = next;
  applyTheme();
  showIssueTab('articles');
  issuesContent.scrollTop = 0;
  updateBriefing();
  updateWeekly();
  updateLibrary();
  updateCountryReference();
  try { localStorage.setItem('global-view-mode', mode); } catch { /* Storage disabled */ }
}

for (const button of modeButtons) {
  button.addEventListener('click', () => switchMode(button.dataset.modeButton));
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing ||
      event.target.closest?.('input, textarea, [contenteditable]')) return;
  if (!['<', '>', ',', '.'].includes(event.key)) return;
  event.preventDefault();
  if (!event.repeat) switchMode(['<', ','].includes(event.key) ? 'politics' : 'economy');
});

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
  context.lineWidth = 1;
  const light = mode === 'economy';
  paint(sphere, light ? '#c2c2c2' : '#171717', light ? '#555' : '#b0b0b0');
  context.lineWidth = .65;
  for (const country of countries) paint(country, light ? '#929292' : '#363636', light ? '#484848' : '#858585');
  paint(grid, null, light ? '#33333330' : '#adadad52');
  if (!selected) return;
  paint(selected, light ? '#191919' : '#ededed', light ? '#000' : '#fff');
  const center = selected.properties.center;
  const facing = projection.invert(projection.translate());
  if (d3.geoDistance(facing, center) < Math.PI / 2) {
    const [x, y] = projection(center);
    context.beginPath();
    context.arc(x, y, 5, 0, Math.PI * 2);
    context.fillStyle = light ? '#101010' : '#fff';
    context.fill();
    context.strokeStyle = light ? '#fff' : '#101010';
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
  url.search = new URLSearchParams({ q: query, hl: t('ko', 'en', 'zh-CN'), gl: t('KR', 'US', 'CN'), ceid: t('KR:ko', 'US:en', 'CN:zh-Hans') });
  return url.href;
}

function selectCountry(country) {
  selected = country;
  const { id, center: [lon, lat] } = country.properties;
  selector.value = id;
  for (const flag of document.querySelectorAll(".country-flag")) {
    flag.src = `./assets/flags/${id}.svg`;
  }
  projection.rotate([-lon, -lat, 0]);
  refreshProfile();
  issuesContent.scrollTop = 0;
  render();
}

function refreshProfile() {
  const name = countryName(selected.properties);
  const { english, region } = selected.properties;
  renderText(document.querySelector('#region'), regionName(region));
  renderText(document.querySelector('#country-name'), name);
  renderText(document.querySelector('#english-name'), locale === 'en' ? '' : english);
  updateBriefing();
  updateWeekly();
  updateLibrary();
  updateCountryReference();
}

function updateBriefing() {
  if (!selected) return;
  const { id } = selected.properties;
  const name = countryName(selected.properties);
  const info = briefings?.[id];
  renderText(document.querySelector('#subregion'), regionName(info?.subregion));
  renderText(document.querySelector('#capital'), capitalNames[info?.capital]?.[locale] || info?.capital || noData());
  renderText(document.querySelector('#population'), info?.population != null
    ? `${numberFormat.format(info.population)}${t('명', '', '人')} (${info.populationYear}${t('년', '', '年')})` : noData());
  renderText(document.querySelector('#area'), info?.area != null
    ? `${numberFormat.format(info.area)} km²` : noData());
  renderText(document.querySelector('#languages'), info?.languages
    ?.map((code) => languageNames.of(code)).join(', ') || noData());
  renderText(document.querySelector('#calling-codes'), info?.callingCodes?.join(', ') || noData());
  renderText(document.querySelector('#currencies'), info?.currencies
    ?.split(', ').filter(Boolean).map((code) => `${currencyNames.of(code)} (${code})`).join(', ') || noData());
  document.querySelector('#news').href = newsUrl(`${name} ${modeName()}`);

  const summary = document.querySelector('#news-summary');
  const list = document.querySelector('#issues');
  list.replaceChildren();
  if (!info?.checkedAt) {
    renderText(summary, briefingError ? t('기사 데이터를 불러오지 못했습니다.', 'Could not load news.', '无法加载新闻。')
      : briefings ? t(`${name}의 기사 수집 결과가 없습니다.`,
      `No news collected for ${name}.`,
      `尚未收集到有关${name}的报道。`) : t('기사를 불러오는 중입니다.', 'Loading news…', '正在加载新闻…'));
    return;
  }
  const articles = info.articles.filter(({ publishedAt, mode: category }) => category === mode &&
    Date.parse(publishedAt) >= Date.now() - 7 * 86400000);
  const stamp = dateFormat.format(new Date(info.checkedAt));
  renderText(summary, articles.length
    ? t(`${name} ${modeName()} · 영문 기사 ${articles.length}건 · 수집 ${stamp} (한국시간)`,
      `${name} · ${modeName()} · ${articles.length} articles in English · Updated ${stamp} KST`,
      `${name}${modeName()} · ${articles.length}篇英文报道 · 采集于韩国时间 ${stamp}`)
    : t(`최근 7일간 수집된 ${name} ${modeName()} 기사가 없습니다. 마지막 확인 ${stamp} (한국시간)`,
      `No articles collected for ${name} · ${modeName()} in the past 7 days. Last checked ${stamp} KST`,
      `过去7天未收集到${name}${modeName()}报道。最后检查时间为韩国时间 ${stamp}`));

  const groups = new Map();
  for (const article of articles) {
    if (!groups.has(article.topic)) {
      const section = document.createElement('li');
      const heading = document.createElement('h3');
      renderText(heading, t(...topics[article.topic]));
      const stories = document.createElement('ul');
      section.append(heading, stories);
      list.append(section);
      groups.set(article.topic, stories);
    }
    const row = document.createElement('li');
    row.className = 'issue';
    const link = document.createElement('a');
    renderText(link, article.title);
    link.href = article.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.lang = 'en';
    const meta = document.createElement('p');
    const time = document.createElement('time');
    time.dateTime = article.publishedAt;
    renderText(time, dateFormat.format(new Date(article.publishedAt)));
    if (article.source) meta.append(`${article.source} · `);
    meta.append(time);
    row.append(link, meta);
    groups.get(article.topic).append(row);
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
  refreshOptions();
  selector.disabled = false;
  selectCountry(countries.find(({ properties }) => properties.id === 'KOR'));
  status.hidden = true;
}

let savedLanguage;
try { savedLanguage = localStorage.getItem('global-view-language'); } catch { /* Storage disabled */ }
applyTheme();
setLanguage(savedLanguage);
load().catch(() => {
  globeFailed = true;
  updateStatus();
});

fetch('./assets/briefings.json?v=modes')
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
  if (target.closest?.('button') && !issueTabs.contains(target) && !target.closest('.toolbar')) return;

  event.preventDefault();
  const name = issueKeys[event.key];
  showIssueTab(name);
  if (issueTabs.contains(target) || target.closest?.('[role="tabpanel"][hidden]')) {
    issueViews[name][0].focus();
  }
});

function updateCountryReference() {
  const id = selected?.properties.id;
  const name = selected && countryName(selected.properties);
  const data = countryReference?.countries[id];
  issueTabs.hidden = !data;
  const articles = issueViews.articles[1];
  renderText(document.querySelector('#issues-title'), name ? `${name} · ${modeName()}` : modeName());
  if (data) {
    articles.setAttribute('role', 'tabpanel');
    articles.setAttribute('aria-labelledby', 'articles-tab');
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
  const description = data.description;
  const translated = profiles[id]?.[locale];
  const missing = countryReference === undefined ? t('자료를 불러오는 중입니다.', 'Loading data…', '正在加载数据…') : noData();
  for (const [field, target] of [['history', '#country-history'], ['politics', '#country-politics'], ['economy', '#country-economy']]) {
    const node = document.querySelector(target);
    renderText(node, translated?.[field] || description?.[field] || missing);
    node.lang = translated || !description?.[field] ? locale : description.language;
  }
  const source = document.querySelector('#description-source');
  source.hidden = !description;
  if (description) source.href = description.source;

  const rating = document.querySelector('#country-rating');
  const note = document.querySelector('#risk-note');
  const grade = data?.oecd;
  if (grade?.status === 'classified') {
    renderText(rating, `${grade.grade} / 7`);
    renderText(note, t('OECD 협약상 수출신용 국가위험 등급입니다. 숫자가 클수록 국가위험이 높습니다.', 'Under the OECD export credit arrangement, higher numbers indicate greater country risk.', '根据经合组织出口信用安排，数字越大表示国家风险越高。'));
  } else if (grade?.status === 'market') {
    renderText(rating, t('시장 벤치마크 국가', 'Market benchmark country', '市场基准国家'));
    renderText(note, t('OECD 숫자 등급 분류 대상에서 제외되며, 시장 신용등급을 참조하는 별도 최저보험료 규칙이 적용됩니다.', 'No numerical OECD grade applies. Separate minimum premium rules use market credit ratings.', '不适用经合组织数字评级，最低保费另按参考市场信用评级的规则确定。'));
  } else {
    renderText(rating, grade ? t('미분류', 'Unclassified', '未分类') : missing);
    renderText(note, grade ? t('OECD 표에 숫자 등급이 없습니다.', 'The OECD table lists no numerical grade.', '经合组织表中没有数字评级。') : t('이 국가·지역에 표시할 OECD 등급이 없습니다.', 'No OECD rating available for this country or territory.', '该国家或地区暂无经合组织评级。'));
  }
  if (countryReference?.oecdDate) {
    const date = document.createElement('span');
    renderText(date, t(` 기준일 ${countryReference.oecdDate}.`,
      ` As of ${countryReference.oecdDate}.`,
      ` 截至${countryReference.oecdDate}。`));
    note.append(date);
  }

  for (const [field, target, unit] of [
    ['reserves', '#risk-reserves', t('개월', ' months', '个月')], ['externalDebt', '#risk-external-debt', '%'],
    ['inflation', '#risk-inflation', '%'],
  ]) {
    const entry = data?.indicators[field];
    renderText(document.querySelector(target), entry
      ? `${numberFormat.format(entry[0])}${unit} (${entry[1]}${t('년', '', '年')})` : missing);
  }
}

function updateWeekly() {
  const item = weekly?.countries[`${selected?.properties.id}:${mode}`];
  document.querySelector('#weekly').hidden = !item ||
    Date.parse(weekly.generatedAt) < Date.now() - 7 * 86400000;
  if (document.querySelector('#weekly').hidden) return;

  renderText(document.querySelector('#weekly-summary'), item[locale] || item.summary);
  const stamp = dateFormat.format(new Date(weekly.generatedAt));
  renderText(document.querySelector('#weekly-date'), t(`요약 업데이트 · ${stamp} (한국시간)`,
      `Updated ${stamp} KST`,
      `更新于韩国时间 ${stamp}`));
  const list = document.querySelector('#weekly-sources');
  list.replaceChildren();
  for (const article of item.articles) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.href = article.url;
    renderText(link, article.source ? `${article.source} · ${article.title}` : article.title);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    row.append(link);
    list.append(row);
  }
}

fetch('./assets/weekly.json?v=modes')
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


function updateLibrary() {
  const panel = document.querySelector('#library');
  const list = document.querySelector('#library-items');
  const items = library?.[selected?.properties.id] || [];
  const matching = items.filter(item => item.mode === mode || item.mode === 'both');
  panel.hidden = !matching.length;
  document.querySelector('#library-count').textContent = `(${matching.length})`;
  list.replaceChildren();
  for (const item of matching) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.href = item.source_url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.lang = item.language;
    link.textContent = item.title;
    const meta = document.createElement('small');
    const label = item.publisher === 'World Factbook'
      ? t('아카이브', 'Archive', '档案') : item.publisher;
    const pages = item.pages ? t(`${item.pages}쪽`, `${item.pages} pp.`, `${item.pages}页`) : '';
    renderText(meta, [label, item.published, pages].filter(Boolean).join(' · '));
    row.append(meta, link);
    list.append(row);
  }
}

fetch('./assets/library.json')
  .then(response => response.ok ? response.json() : null)
  .then(data => {
    library = data;
    updateLibrary();
  })
  .catch(error => console.warn('Research catalog unavailable', error));
