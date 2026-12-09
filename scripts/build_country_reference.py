"""Build the country reference snapshot from Factbook, OECD and World Bank data.

Pass an extracted factbook.json directory, the Natural Earth GeoJSON, and the
layout-preserving text of the OECD prevailing country-risk PDF.
"""
import argparse
import concurrent.futures
from datetime import datetime
import json
from pathlib import Path
import re

from collect import ROOT, download

FACTBOOK_REVISION = '144d6977b2b01ac1cbd220de754c0a005616760b'
WORLD_BANK_INDICATORS = {
    'inflation': 'FP.CPI.TOTL.ZG',
    'reserves': 'FI.RES.TOTL.MO',
    'externalDebt': 'DT.DOD.DECT.GN.ZS',
}
KOREAN_PROFILES = {
    'KOR': (
        '1910년부터 1945년까지 일본의 식민 지배를 받았습니다. 해방 뒤 한반도가 분단됐고 1948년 대한민국 정부가 수립됐습니다. 1950년 발발한 한국전쟁은 1953년 정전협정으로 전투가 중단됐습니다. 1987년 민주화 이후 대통령 직선제가 정착했습니다.',
        '대통령제 공화국입니다. 국민이 대통령을 직접 선출하며 임기는 5년 단임입니다. 단원제 국회가 입법을 맡고, 대법원과 헌법재판소가 사법·헌법 심판 기능을 담당합니다.',
        '민간 기업을 중심으로 하는 시장경제입니다. 수출과 제조업의 비중이 크고, 반도체·자동차·조선이 주요 산업입니다. 한국은행이 통화정책을 운영합니다.',
    ),
    'USA': (
        '1776년 13개 식민지가 독립을 선언했습니다. 1787년 제정된 헌법을 바탕으로 연방 정부가 수립됐으며, 1861~1865년 남북전쟁 이후 노예제가 폐지됐습니다. 제2차 세계대전 이후 국제 경제·안보 질서에서 큰 역할을 맡았습니다.',
        '대통령제 연방공화국입니다. 대통령이 행정부를 이끌고, 상원·하원으로 구성된 의회가 입법을 담당합니다. 대법원을 정점으로 하는 연방 사법부와 각 주의 정부가 권한을 나눕니다.',
        '민간 기업 중심의 시장경제입니다. 서비스업 비중이 크며 금융·기술과 함께 첨단 제조업도 발달해 있습니다. 연방준비제도가 통화정책을 운영하고 달러는 주요 국제 준비통화입니다.',
    ),
    'JPN': (
        '도쿠가와 막부 시대를 거쳐 1868년 메이지 유신으로 근대 국가 체제를 구축했습니다. 제2차 세계대전 패전 뒤 1947년 새 헌법이 시행됐고, 이후 제조업을 기반으로 빠르게 성장했습니다.',
        '의원내각제를 채택한 입헌군주국입니다. 천황은 국가의 상징이며 국정은 총리와 내각이 담당합니다. 국회는 중의원과 참의원으로 구성됩니다.',
        '민간 기업 중심의 시장경제입니다. 자동차·기계·전자 등 제조업과 서비스업이 발달했고, 일본은행이 통화정책을 운영합니다.',
    ),
    'CHN': (
        '1911년 신해혁명 이후 청 왕조가 무너졌고, 1949년 중화인민공화국이 수립됐습니다. 1978년 이후 개혁·개방을 추진했으며 2001년 세계무역기구에 가입했습니다.',
        '중국공산당이 국가 운영을 주도합니다. 전국인민대표대회는 헌법상 최고 국가권력기관이고, 국무원이 중앙 행정을 담당합니다.',
        '사회주의 시장경제를 표방합니다. 민간 기업이 활동하는 가운데 국유 기업과 국가 산업정책이 주요 부문에서 큰 역할을 합니다. 제조업과 상품 수출이 경제의 주요 기반입니다.',
    ),
    'GBR': (
        '1707년 잉글랜드와 스코틀랜드가 그레이트브리튼 왕국을 이뤘습니다. 산업혁명과 제국의 팽창을 거쳤으며, 2020년 유럽연합에서 탈퇴했습니다.',
        '의원내각제를 채택한 입헌군주국입니다. 총리와 내각이 국정을 운영하며 의회는 하원과 상원으로 구성됩니다. 스코틀랜드·웨일스·북아일랜드에는 위임된 자치 권한이 있습니다.',
        '민간 기업 중심의 시장경제입니다. 금융·전문 서비스 비중이 크고, 의약품과 항공우주 등 제조업도 발달했습니다. 영란은행이 통화정책을 운영합니다.',
    ),
    'DEU': (
        '1871년 독일제국이 성립했습니다. 제2차 세계대전 이후 동독과 서독으로 분단됐다가 1990년 통일됐습니다. 유럽 통합과 유로화 도입에 참여했습니다.',
        '의원내각제를 채택한 연방공화국입니다. 연방총리가 행정부를 이끌며, 연방의회와 각 주 정부를 대표하는 연방참사원이 입법에 참여합니다.',
        '시장 경쟁과 사회보장을 결합한 사회적 시장경제를 지향합니다. 자동차·기계·화학 등 수출 제조업이 발달했고, 유로화 통화정책은 유럽중앙은행 체계를 따릅니다.',
    ),
    'FRA': (
        '1789년 프랑스혁명 이후 공화정과 제정이 교차했습니다. 1958년 제5공화국 헌법이 시행됐고, 프랑스는 유럽 통합의 초기부터 참여했습니다.',
        '대통령과 총리가 행정부 권한을 나누는 준대통령제 공화국입니다. 의회는 국민의회와 상원으로 구성되며, 정부는 국민의회에 정치적 책임을 집니다.',
        '민간 부문과 공공 부문이 함께 큰 역할을 하는 시장경제입니다. 서비스업 비중이 높으며 항공우주·농식품·관광 등이 주요 산업입니다. 유로화를 사용합니다.',
    ),
    'IND': (
        '1947년 영국으로부터 독립하는 과정에서 인도와 파키스탄이 분리됐습니다. 1950년 헌법을 시행해 공화국이 됐고, 1991년부터 경제 자유화 개혁을 추진했습니다.',
        '의원내각제를 채택한 연방공화국입니다. 대통령은 국가원수이며 총리와 내각이 정부를 이끕니다. 연방 의회는 하원과 상원으로 구성됩니다.',
        '민간 기업과 공기업이 함께 활동하는 혼합경제입니다. 정보기술 서비스와 제조업이 발달했고, 농업도 고용에서 중요한 역할을 합니다.',
    ),
    'CAN': (
        '1867년 연방을 결성했습니다. 1931년 웨스트민스터 헌장을 통해 입법 자율성이 확대됐고, 1982년 자국에서 헌법을 개정할 수 있는 체제를 확립했습니다.',
        '의원내각제를 채택한 연방 입헌군주국입니다. 총리와 내각이 연방정부를 이끌며, 각 주도 교육 등 여러 분야에서 자체 권한을 행사합니다.',
        '민간 기업 중심의 시장경제입니다. 서비스업 비중이 높으며 에너지·광물·농산물과 제조업도 중요합니다. 미국과의 교역 비중이 큽니다.',
    ),
    'AUS': (
        '호주에는 영국 식민화 이전부터 원주민 사회가 존재했습니다. 1901년 6개 식민지가 연방을 결성했으며, 1986년 호주법으로 영국 의회가 호주에 입법할 수 있는 권한이 종료됐습니다.',
        '의원내각제를 채택한 연방 입헌군주국입니다. 총리와 내각이 연방정부를 이끌며, 의회는 하원과 상원으로 구성됩니다.',
        '민간 기업 중심의 시장경제입니다. 서비스업 비중이 높으며 광업과 농업은 주요 수출 부문입니다. 철광석 등 자원 수출은 아시아 시장과 깊게 연결돼 있습니다.',
    ),
    'BRA': (
        '1822년 포르투갈에서 독립해 제국을 세웠으며, 1889년 공화국으로 전환했습니다. 1964~1985년 군정 이후 민정으로 복귀했고 1988년 새 헌법을 채택했습니다.',
        '대통령제 연방공화국입니다. 대통령이 행정부를 이끌고, 연방 의회는 하원과 상원으로 구성됩니다. 주와 지방정부가 자체 권한을 가집니다.',
        '민간 기업과 공기업이 함께 활동하는 혼합경제입니다. 서비스업과 제조업 기반이 있으며 대두·철광석·원유 등은 주요 수출품입니다.',
    ),
    'MEX': (
        '1821년 스페인에서 독립했습니다. 1910년에 시작된 멕시코 혁명 과정에서 1917년 헌법이 제정됐습니다. 1994년 북미자유무역협정에 참여했고, 2020년 미국·멕시코·캐나다 협정이 이를 대체했습니다.',
        '대통령제 연방공화국입니다. 대통령은 6년 단임이며, 연방 의회는 하원과 상원으로 구성됩니다. 각 주에는 별도의 정부가 있습니다.',
        '민간 제조업과 공기업이 함께 활동하는 시장경제입니다. 자동차·전자 등 제조업의 북미 공급망 연계가 크며, 미국이 주요 수출 시장입니다.',
    ),
}


def factbook(path, geography):
    records = {p.stem: p for p in path.glob('*/*.json')}
    profiles = {}
    for item in geography['features']:
        props = item['properties']
        code = props['ADM0_A3']
        if code not in KOREAN_PROFILES:
            continue
        fips = (props.get('FIPS_10') or '').lower()
        if fips not in records:
            continue
        record = records[fips]
        fields = ('history', 'politics', 'economy')
        profiles[code] = dict(zip(fields, KOREAN_PROFILES[code]), language='ko',
                              source=f'https://github.com/factbook/factbook.json/blob/{FACTBOOK_REVISION}/{record.relative_to(path).as_posix()}')
    return profiles


def oecd(path):
    content = path.read_text(encoding='utf-8')
    match = re.search(r'Valid as of:\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})', content)
    if not match:
        raise ValueError('OECD classification date missing')
    date = datetime.strptime(match[1], '%d %B %Y').date().isoformat()
    entries = {}
    for match in re.finditer(
        r'^\s*\d+\s+([A-Z]{3})\s+.+?\s{2,}([0-7-])\s{2,}([0-7-])(?:\s{2,}((?:\(\d+\)\s*)+))?\s*$',
        content, re.MULTILINE,
    ):
        code, _, current, notes = match.groups()
        is_market = bool(re.search(r'\([67]\)', notes or ''))
        entries[code] = {'grade': int(current) if current != '-' else None,
                         'status': 'classified' if current != '-' else 'market' if is_market else 'unclassified'}
    if len(entries) < 190 or entries.get('KOR', {}).get('status') != 'market' or entries.get('USA', {}).get('status') != 'market':
        raise ValueError('OECD export appears incomplete')
    return date, entries


def world_bank(indicator):
    url = f'https://api.worldbank.org/v2/country/all/indicator/{indicator}?format=json&mrnev=1&per_page=400'
    _, records = json.loads(download(url))
    return {r['countryiso3code']: [round(r['value'], 2), int(r['date'])]
            for r in records if r['value'] is not None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('factbook_directory', type=Path)
    parser.add_argument('natural_earth_geojson', type=Path)
    parser.add_argument('oecd_text', type=Path)
    args = parser.parse_args()
    geography = json.loads(args.natural_earth_geojson.read_text(encoding='utf-8'))
    profiles = factbook(args.factbook_directory, geography)
    if profiles.keys() != KOREAN_PROFILES.keys():
        raise ValueError(f'Missing Factbook sources: {KOREAN_PROFILES.keys() - profiles.keys()}')
    classification_date, grades = oecd(args.oecd_text)
    with concurrent.futures.ThreadPoolExecutor() as pool:
        indicators = dict(zip(WORLD_BANK_INDICATORS, pool.map(world_bank, WORLD_BANK_INDICATORS.values())))
    countries = {}
    for item in geography['features']:
        code = item['properties']['ADM0_A3']
        if code not in KOREAN_PROFILES:
            continue
        countries[code] = {
            'description': profiles.get(code),
            'oecd': grades.get(code),
            'indicators': {key: values.get(code)
                           for key, values in indicators.items()},
        }
    (ROOT / 'assets/country-reference.json').write_text(
        json.dumps({'oecdDate': classification_date, 'countries': countries},
                   ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{sum(bool(row["description"]) for row in countries.values())} profiles; '
          f'{sum(bool(row["oecd"]) for row in countries.values())} OECD entries')


if __name__ == '__main__':
    main()
