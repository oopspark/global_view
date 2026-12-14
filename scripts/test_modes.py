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
