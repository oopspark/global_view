"""Collect country profiles and recent news into SQLite and export a static snapshot."""
import argparse
import concurrent.futures
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import json
from pathlib import Path
import re
import sqlite3
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
COUNTRIES_URL = 'https://raw.githubusercontent.com/mledoze/countries/master/countries.json'
POPULATION_URL = (
    'https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL'
    '?format=json&mrnev=1&per_page=400'
)
NOW = datetime.now(timezone.utc)
CUTOFF = NOW - timedelta(days=7)
PROFILE_FIELDS = ('subregion', 'area', 'languages', 'callingCodes')


# Rank specific economic signals ahead of mentions of officials in the same title.
TOPICS = {
    'prices': r'inflation|deflation|consumer prices?|cost of living|cpi|interest rates?|rate (?:hikes?|cuts?|decision)|central banks?|monetary|fed(?:eral reserve)?|ecb|boj|yields?|currenc\w+|exchange rates?|forex|dollar|yen|yuan|won falls|won rises',
    'trade': r'trade|tariffs?|exports?|imports?|supply chains?|commerce|customs duties|free trade|trade deals?',
    'growth': r'econom\w+|gdp|recession|growth forecasts?|jobless\w*|unemployment|labor market|labour market|payrolls?|wages?|fiscal|debt|tax(?:es|ation)?|deficit|retail sales|pmi|imf|world bank',
    'markets': r'stocks?|stockholders?|bonds?|equities|invest\w+|banking|(?<!west )banks?|shares|ipo|finance|financial|merger\w*|acquisition\w*|earnings|revenues?|profits?|business\w*|manufactur(?:ing|ers?)|share consolidation|dividends?|oil prices?|gas prices?|crude|semiconductors?|chipmakers?|kospi|nasdaq|nikkei|ftse|wall street|markets',
    'elections': r'elect(?:ed|ion\w*|oral|orate|s)?|ballots?|vot(?:e|es|ed|ing|ers?)|polls?|referendum|opposition|ruling party|coalition|democrats?|republicans?|campaign trail',
    'diplomacy': r'diploma\w*|summit\w*|envoys?|ambassadors?|embass\w+|foreign (?:policy|affairs|minister)|bilateral|apec|state visits?|foreign aid|meets? (?:the )?(?:\w+ )?pm|treat(?:y|ies)|sanctions?|relations|alliance|negotiations?|peace talks|united nations|nato|geopolit\w*|g20|g7',
    'security': r'denuclearization|nuclear threat|submarines?|ceasefire|conflict|invasion|military|defen[cs]e|war|troops?|army|missiles?|airstrikes?|border dispute|security council|armed forces|coup|peacekeeping',
    'government': r'politic\w*|president\w*|ministers?|govt|government\w*|parliament\w*|congress\w*|senat\w*|lawmakers?|legislat\w*|cabinet|supreme court|constitution\w*|impeach\w*|democracy|protests?|human rights|corruption|prosecutors?|resignation|chancellor|white house|national assembly|budget|shutdown|martial law|dictator\w*|prime minister',
}
ECONOMY = {'prices', 'trade', 'growth', 'markets'}
RULES = {topic: re.compile(rf'\b(?:{pattern})\b', re.I) for topic, pattern in TOPICS.items()}


def classify(title):
    if re.search(r'\b(?:world cup|football|soccer|cricket|olympics|nba|fifa|premier league|tennis|baseball|transfer market)\b', title, re.I):
        return None
    for topic, rule in RULES.items():
        if rule.search(title):
            return ('economy' if topic in ECONOMY else 'politics', topic)
    return None


def select_articles(articles):
    counts = {'politics': 0, 'economy': 0}
    for article in sorted(articles, key=lambda row: row[-1], reverse=True):
        classification = classify(article[0])
        if classification and counts[classification[0]] < 8:
            counts[classification[0]] += 1
            yield article


def download(url):
    with urlopen(Request(url, headers={'User-Agent': 'GlobalView/1.0'}), timeout=12) as response:
        return response.read()


def collect_articles(country):
    name = {'USA': 'United States', 'GBR': 'United Kingdom', 'CZE': 'Czechia',
            'SWZ': 'Eswatini', 'TUR': 'Turkey'}.get(country['id'], country['english'])
    query = urlencode({'q': f'"{name}" when:7d', 'hl': 'en-US', 'gl': 'US', 'ceid': 'US:en'})
    entries = ET.fromstring(download(f'https://news.google.com/rss/search?{query}'))
    articles = {}
    for item in entries.findall('./channel/item'):
        title = item.findtext('title', '').strip()
        source = item.findtext('source', '').strip()
        url = item.findtext('link', '').strip()
        try:
            published = parsedate_to_datetime(item.findtext('pubDate', '')).astimezone(timezone.utc)
        except (ValueError, TypeError):
            continue
        if not title or not CUTOFF <= published <= NOW or urlsplit(url).hostname != 'news.google.com':
            continue
        if source and title.endswith(f' - {source}'):
            title = title[:-(len(source) + 3)]
        key = ' '.join(re.sub(r'\s*\[image \d+ of \d+\]$', '', title.casefold()).split())
        article = (title, source, url, published.isoformat())
        if key not in articles or article[-1] > articles[key][-1]:
            articles[key] = article
    return list(select_articles(articles.values()))


def collect_profiles(countries):
    metadata = {country['cca3']: country for country in json.loads(download(COUNTRIES_URL))}
    _, records = json.loads(download(POPULATION_URL))
    population = {row['countryiso3code']: (row['value'], row['date'])
                  for row in records if row['value'] is not None}
    profiles = {}
    for country in countries:
        country_id = country['id']
        details = metadata.get(country_id, {})
        people, year = population.get(country_id, (None, None))
        dialing = details.get('idd', {})
        root = dialing.get('root')
        suffixes = dialing.get('suffixes', [])
        if root == '+1' and len(suffixes) > 1:
            calling_codes = [root]
        else:
            calling_codes = [root + suffix for suffix in (suffixes or [''])] if root else []
        profiles[country_id] = dict(
            subregion=details.get('subregion'), area=details.get('area'),
            languages=list(details.get('languages', {})), callingCodes=calling_codes,
            capital=', '.join(details.get('capital', [])), population=people,
            populationYear=year, currencies=', '.join(details.get('currencies', [])),
        )
    return profiles


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--refresh-profiles', action='store_true',
                        help='also fetch fresh country profiles')
    options = parser.parse_args()
    countries = [item['properties'] for item in
                 json.loads((ROOT / 'assets/countries.json').read_text())['features']
                 if item['properties']['id'] != 'ATA']
    snapshot = ROOT / 'assets/briefings.json'
    baseline = json.loads(snapshot.read_text())['countries'] if snapshot.exists() else {}
    profiles_complete = all(
        all(field in baseline.get(country['id'], {}) for field in PROFILE_FIELDS)
        for country in countries
    )
    if options.refresh_profiles or not profiles_complete:
        profiles = collect_profiles(countries)
    else:
        profiles = baseline

    data_dir = ROOT / 'data'
    data_dir.mkdir(exist_ok=True)
    with sqlite3.connect(data_dir / 'global-view.sqlite3') as db:
        db.executescript('''
            CREATE TABLE IF NOT EXISTS countries (
                id TEXT PRIMARY KEY, capital TEXT, population INTEGER,
                population_year TEXT, currencies TEXT
            );
            CREATE TABLE IF NOT EXISTS profile_details (
                country_id TEXT PRIMARY KEY, details TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS articles (
                country_id TEXT, title TEXT, source TEXT, url TEXT, published_at TEXT,
                PRIMARY KEY (country_id, url)
            );
            CREATE TABLE IF NOT EXISTS feeds (country_id TEXT PRIMARY KEY, checked_at TEXT);
        ''')
        previous = {row[0] for row in db.execute('SELECT country_id FROM feeds')}
        if baseline and not previous:
            # Seed scheduled runs from the last published snapshot when available.
            for country_id, briefing in baseline.items():
                if briefing['checkedAt']:
                    save_articles(db, country_id, briefing['checkedAt'], [
                        (item['title'], item['source'], item['url'], item['publishedAt'])
                        for item in briefing['articles']
                    ])
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
            requests = {pool.submit(collect_articles, country): country for country in countries}
            successful = 0
            for future in concurrent.futures.as_completed(requests):
                country_id = requests[future]['id']
                profile = profiles[country_id]
                db.execute('INSERT OR REPLACE INTO countries VALUES (?, ?, ?, ?, ?)', (
                    country_id, profile['capital'], profile['population'],
                    profile['populationYear'], profile['currencies'],
                ))
                db.execute('INSERT OR REPLACE INTO profile_details VALUES (?, ?)', (
                    country_id, json.dumps({field: profile[field] for field in PROFILE_FIELDS}),
                ))
                try:
                    articles = future.result()
                except (OSError, ValueError, ET.ParseError) as error:
                    print(f'{country_id}: {error}')
                    continue
                save_articles(db, country_id, NOW.isoformat(), articles)
                successful += 1
        if successful == 0:
            raise RuntimeError('No news feed could be refreshed.')
        db.execute('DELETE FROM articles WHERE published_at < ?', (CUTOFF.isoformat(),))
        db.commit()
        export(db, snapshot)
        print(f'Refreshed {successful}/{len(countries)} feeds.')


def save_articles(db, country_id, checked_at, articles):
    db.execute('DELETE FROM articles WHERE country_id = ?', (country_id,))
    db.executemany('INSERT OR IGNORE INTO articles VALUES (?, ?, ?, ?, ?)',
                   ((country_id, *item) for item in articles))
    db.execute('INSERT OR REPLACE INTO feeds VALUES (?, ?)', (country_id, checked_at))


def export(db, destination):
    countries = {
        code: dict(capital=capital, population=people, populationYear=year,
                   currencies=currencies, checkedAt=checked, articles=[], **json.loads(details))
        for code, capital, people, year, currencies, checked, details in db.execute('''
            SELECT id, capital, population, population_year, currencies, checked_at, details
            FROM countries
            JOIN profile_details ON id = profile_details.country_id
            LEFT JOIN feeds ON id = feeds.country_id
            ORDER BY id
        ''')
    }
    for code, title, source, url, published in db.execute('''
        SELECT country_id, title, source, url, published_at FROM articles
        ORDER BY published_at DESC, title
    '''):
        classification = classify(title)
        if classification:
            mode, topic = classification
            countries[code]['articles'].append(dict(
                title=title, source=source, url=url, publishedAt=published, mode=mode, topic=topic,
            ))
    pending = destination.with_suffix('.tmp')
    pending.write_text(json.dumps({'countries': countries}, ensure_ascii=False, separators=(',', ':')),
                       encoding='utf-8')
    pending.replace(destination)


if __name__ == '__main__':
    main()
