# 글로벌뷰 국가별 자료실

`catalog.sqlite3`가 기준 목록이다. `catalog.csv`는 엑셀에서 국가명(name)과 분야(mode)로 필터링할 수 있는 목록이다. path는 이 폴더 기준 상대 경로다.

- `files/ab/ab…64자리.pdf`처럼 원본 바이트의 SHA-256 앞 두 자리로 하위 폴더를 정한다. 필요한 폴더만 만든다.
- documents에는 고유 파일, assignments에는 국가와 파일의 연결, countries에는 프로젝트 국가 코드를 기록한다. 같은 보고서가 여러 국가와 연결되면 CSV에는 여러 행이 생긴다.
- KIEP 세계경제 포커스와 KOTRA 진출전략은 한국어 원문이다. published는 기관 게시일이다. 원문은 발행기관별 이용 조건을 따른다. 공개 Git에는 PDF를 제외하고 웹에서는 기관으로 연결한다.
- World Bank 자료는 세계개발지표(WDI) API에서 국가별로 추출한 JSON이다. 인구, 명목 GDP, 성장률, 물가상승률, 무역 비중 가운데 값이 있는 항목만 수록했다. published는 API 갱신일이며 관측 연도는 각 항목의 date다. 출처와 요청 URL은 파일 안에 있다. https://datacatalog.worldbank.org/public-licenses
- World Factbook은 https://github.com/factbook/factbook.json/tree/144d6977b2b01ac1cbd220de754c0a005616760b 의 공개 아카이브다. 현재 통계와 구분해 사용한다. 북키프로스와 소말릴란드는 해당 지역을 다룬 키프로스와 소말리아 자료를 연결했다. 팔레스타인은 서안과 가자 자료를 연결했다. 싱가포르는 지도 데이터에 없어 DB에서만 조회된다.

## 관리

저장소 루트에서 Python 3으로 실행한다. restore는 누락된 원문만 다시 받고 기존 해시와 일치해야 저장한다. 기관이 파일을 바꾸거나 링크를 폐지하면 오류가 나므로 원본 ZIP을 보관한다.

```sh
python3 scripts/library.py restore
python3 scripts/library.py verify
python3 scripts/library.py export
```

자료를 추가할 때는 실제 파일 경로, 기관, 발행일과 원문 주소를 입력한다. mode는 politics, economy, both 중 하나다. add는 CSV와 홈페이지용 assets/library.json도 갱신한다. 같은 파일을 다시 추가하면 기존 서지정보를 유지하고 국가 연결만 추가한다.

```sh
python3 scripts/library.py add report.pdf --countries KOR JPN --publisher KIEP --title '보고서 제목' --published 2026-01-01 --url 'https://example.org/report.pdf' --mode economy
```

```sql
SELECT name, publisher, title, published, path, sha256, source_url
FROM country_documents WHERE code = 'KOR' ORDER BY published DESC;
```
