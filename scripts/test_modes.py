import unittest
from collections import Counter

from scripts.collect import classify, select_articles


class ModeTests(unittest.TestCase):
    def test_topics(self):
        for title, mode in [
            ('Parliament votes in election', 'politics'),
            ('Leaders sign bilateral treaty', 'politics'),
            ('President announces new tariffs', 'economy'),
            ('Central bank cuts interest rates', 'economy'),
        ]:
            self.assertEqual(classify(title)[0], mode)
        for title in ['Electric vehicle guide', 'Stockholm treatment center', 'World Cup campaign']:
            self.assertIsNone(classify(title))

    def test_each_mode_has_its_own_limit(self):
        rows = [(f'{title} {i}', i) for i in range(10) for title in ('Elections', 'Exports')]
        selected = list(select_articles(rows))
        self.assertEqual(Counter(classify(title)[0] for title, _ in selected),
                         {'politics': 8, 'economy': 8})
        self.assertEqual(min(date for _, date in selected), 2)

    def test_export_includes_classification(self):
        import json
        from pathlib import Path
        import sqlite3
        import tempfile
        from scripts.collect import export

        with tempfile.TemporaryDirectory() as directory, sqlite3.connect(':memory:') as db:
            db.executescript("""
                CREATE TABLE countries AS SELECT 'KOR' id, '' capital, 1 population,
                    '2025' population_year, '' currencies;
                CREATE TABLE profile_details AS SELECT 'KOR' country_id, '{}' details;
                CREATE TABLE feeds AS SELECT 'KOR' country_id, '2026-12-14' checked_at;
                CREATE TABLE articles AS SELECT 'KOR' country_id, 'Exports rise' title,
                    'News' source, '' url, '2026-12-13' published_at;
            """)
            snapshot = Path(directory) / 'briefings.json'
            export(db, snapshot)
            article = json.loads(snapshot.read_text())['countries']['KOR']['articles'][0]
            self.assertEqual((article['mode'], article['topic']), ('economy', 'trade'))
