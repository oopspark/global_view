"""Collect country profiles and recent news into SQLite and export a static snapshot."""
import argparse
import concurrent.futures
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import json
from pathlib import Path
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
        key = ' '.join(title.casefold().split())
        article = (title, source, url, published.isoformat())
        if key not in articles or article[-1] > articles[key][-1]:
            articles[key] = article
    return sorted(articles.values(), key=lambda article: article[-1], reverse=True)[:8]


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
        countries[code]['articles'].append(dict(title=title, source=source, url=url,
                                                publishedAt=published))
    pending = destination.with_suffix('.tmp')
    pending.write_text(json.dumps({'countries': countries}, ensure_ascii=False, separators=(',', ':')),
                       encoding='utf-8')
    pending.replace(destination)


if __name__ == '__main__':
    main()
