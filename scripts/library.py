"""Maintain the country research catalog and its content-addressed files."""
import argparse
import csv
from datetime import date, datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'library'
INDEX = ROOT / 'assets/library.json'


def connect():
    BASE.mkdir(exist_ok=True)
    db = sqlite3.connect(BASE / 'catalog.sqlite3')
    db.row_factory = sqlite3.Row
    db.executescript("""
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS countries(code TEXT PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS documents(
            sha256 TEXT PRIMARY KEY CHECK(length(sha256)=64),
            path TEXT UNIQUE NOT NULL, bytes INTEGER NOT NULL,
            publisher TEXT NOT NULL, title TEXT NOT NULL,
            published TEXT, collected TEXT NOT NULL, url TEXT NOT NULL,
            source_url TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('politics','economy','both')),
            pages INTEGER, language TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS assignments(
            country TEXT REFERENCES countries(code), sha256 TEXT REFERENCES documents(sha256),
            PRIMARY KEY(country,sha256)
        );
        CREATE VIEW IF NOT EXISTS country_documents AS
            SELECT c.code,c.name,d.* FROM assignments a JOIN countries c ON c.code=a.country
            JOIN documents d ON d.sha256=a.sha256;
    """)
    features = json.loads((ROOT / 'assets/countries.json').read_text())['features']
    with db:
        db.executemany('INSERT OR IGNORE INTO countries VALUES (:id,:name)',
                       [f['properties'] for f in features if f['properties']['id'] != 'ATA'])
    return db


def store(path, data):
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError(f'Existing file differs: {path}')
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    Path(tmp.name).replace(path)


def add(db, data, codes, publisher, title, url, mode, published=None,
        source_url=None, pages=None, language='ko'):
    codes = set(codes)
    known = {r[0] for r in db.execute('SELECT code FROM countries')}
    if not codes or codes - known:
        raise ValueError(f'Invalid country list: {codes}')
    if any(urlsplit(link).scheme != 'https' or not urlsplit(link).hostname
           for link in (url, source_url or url)):
        raise ValueError('Source links must use HTTPS')
    if published:
        date.fromisoformat(published)
    if data.startswith(b'%PDF-') and b'%%EOF' in data[-4096:]:
        ext = 'pdf'
    else:
        json.loads(data)
        ext = 'json'
    digest = sha256(data).hexdigest()
    path = Path('files') / digest[:2] / f'{digest}.{ext}'
    with db:
        db.execute('''INSERT INTO documents VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                      ON CONFLICT(sha256) DO NOTHING''',
                   (digest, str(path), len(data), publisher, title, published,
                    datetime.now(timezone.utc).isoformat(timespec='seconds'), url,
                    source_url or url, mode, pages, language))
        db.executemany('INSERT OR IGNORE INTO assignments VALUES (?,?)',
                       [(code, digest) for code in sorted(codes)])
        store(BASE / path, data)
    return digest


def export(db):
    with (BASE / 'catalog.csv').open('w', encoding='utf-8-sig', newline='') as output:
        rows = db.execute('SELECT * FROM country_documents ORDER BY name,published DESC,title')
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow([field[0] for field in rows.description])
        writer.writerows(rows)
    result = {}
    for row in db.execute('''SELECT code,publisher,title,published,source_url,mode,pages,language,path
                             FROM country_documents ORDER BY pages IS NULL,published DESC,title'''):
        item = dict(row)
        path = item.pop('path')
        if item['publisher'] == 'World Bank':
            item['source_url'] = 'https://github.com/oopspark/global_view/blob/main/library/' + path
        result.setdefault(item.pop('code'), []).append(item)
    INDEX.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')


def verify(db, restore=False):
    if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or db.execute('PRAGMA foreign_key_check').fetchall():
        raise ValueError('Catalog integrity error')
    errors = []
    for row in db.execute('SELECT * FROM documents'):
        digest = row['sha256']
        path = BASE / row['path']
        if path.parent != BASE / 'files' / digest[:2] or path.stem != digest:
            raise ValueError(path)
        try:
            if restore and not path.exists():
                with urlopen(row['url'], timeout=90) as response:
                    data = response.read(row['bytes'] + 1)
                if sha256(data).hexdigest() != digest:
                    raise ValueError('Source changed')
                store(path, data)
            if path.stat().st_size != row['bytes'] or sha256(path.read_bytes()).hexdigest() != digest:
                raise ValueError('Hash or size mismatch')
        except (OSError, ValueError) as error:
            errors.append(f'{row["title"]}: {error}')
    if errors:
        raise ValueError('\n'.join(errors))
    print('Verified documents, countries, assignments:', *db.execute(
        'SELECT count(DISTINCT sha256),count(DISTINCT country),count(*) FROM assignments').fetchone())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    for command in ('verify', 'restore', 'export'):
        commands.add_parser(command)
    register = commands.add_parser('add')
    register.add_argument('file', type=Path)
    register.add_argument('--countries', nargs='+', required=True)
    for name in ('publisher', 'title', 'url'):
        register.add_argument('--' + name, required=True)
    register.add_argument('--mode', choices=['politics', 'economy', 'both'], required=True)
    register.add_argument('--published')
    args = parser.parse_args()
    db = connect()
    if args.command == 'add':
        print(add(db, args.file.read_bytes(), args.countries, args.publisher, args.title,
                  args.url, args.mode, args.published))
    if args.command in ('add', 'export'):
        export(db)
    else:
        verify(db, args.command == 'restore')
