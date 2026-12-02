# Files and settings

## accountant.json

```json
{
  "country": "KR",
  "browser": "eldo",
  "entities": [
    {"id": "studio", "name": "내 개인사업자 이름", "type": "개인일반", "fiscalYearEnd": 12, "cards": ["5678"], "accounts": ["1122"], "default": true,
      "profile": {"industryGroup": "다", "lastYearRevenue": 62000000, "books": "간편장부", "yellowUmbrella": false, "irpPension": false, "cardSales": true, "bizCardsRegistered": true, "startedOn": "2024-03-04", "region": "수도권", "youthFounder": true, "foreignRevenue": true, "intercompanyWith": "corp"}},
    {"id": "corp", "name": "내 법인 이름", "type": "법인", "fiscalYearEnd": 12, "cards": ["9012"], "accounts": ["3344"],
      "profile": {"singleShareholder": true, "directorSalary": 48000000, "yellowUmbrella": false, "rdLab": true, "businessVehicle": false, "foreignRevenue": true, "intercompanyWith": "studio"}}
  ],
  "dualEntity": {"enabled": true, "intercompanyBilling": true, "directorSalaryAnnual": 48000000, "singleShareholder": true, "sharedOffice": true},
  "foreignPlatforms": ["YouTube AdSense", "Stripe", "Polar"],
  "ownNames": ["대표 이름", "사업체 이름"],
  "matchDays": 3,
  "fx": {"USD": 1400},
  "rules": [{"account": "소모품비", "words": ["가게 이름"]}],
  "holidays": ["2027-02-08"],
  "sources": [
    {"kind": "card", "entity": "studio", "company": "KB국민카드", "last4": "5678", "hometax": true},
    {"kind": "bank", "entity": "studio", "company": "카카오뱅크", "last4": "1122"},
    {"kind": "pay", "entity": "studio", "company": "토스페이"},
    {"kind": "platform", "entity": "corp", "company": "Stripe"},
    {"kind": "photos", "entity": "studio", "company": "영수증·경조사 사진"}
  ]
}
```

- `country`: 2-letter code (`KR` default, or `US`, `JP`, `SG`, `OTHER`). Korean 홈택스 & 2026 Korean tax rules apply to KR entities; non-KR switches to global bookkeeping mode.
- `browser`: `eldo` (default/recommended), `auto`, `ego`, or `chrome`.
- `type`: 개인일반 (일반과세자), 개인간이 (간이과세자), 법인, 해외개인, 해외법인.
- `dualEntity`: settings for 1-person founders running both 개인사업자 and 법인 (`enabled`, `intercompanyBilling`, `directorSalaryAnnual`, `singleShareholder`, `sharedOffice`).
- `foreignPlatforms`: overseas revenue platforms (`YouTube AdSense`, `Stripe`, `Polar`, `Paddle`, `Lemon Squeezy`, `PayPal`, `App Store`, `Wise`).
- `about`: one line about the business, shown under its name on the page (optional).
- `sample`: true only for invented data; the page then says 가상 예시 데이터.
- `sincere`: true if the business is a 성실신고확인 대상 (the calendar moves 종합소득세 to 6/30 and 법인세 one month later).
- `cards`, `accounts`: the **last 4 digits** only. Longer numbers are refused.
- `ownNames`: bank transfers to or from these names are marked INTERNAL (not an expense).
- `fx`: only used when a card row has no foreign amount column; matches made with it are marked FX_ESTIMATE.
- `rules`: your own first guess at the account for a merchant word. Checked before the built-in list.
- `holidays`: lunar holidays and substitute holidays for the calendar (the kit knows only the fixed solar ones).
- `sources`: what you use, for the 자료 모으기 checklist (`gather`). `kind` card · bank · pay, `entity` (business id), `company`, `last4` (4 digits only), `hometax: true` for a card registered on 홈택스 as 사업용 카드. Cards and accounts listed under `entities` but not here still show up, without a company name.
- `profile` (optional, per business id): what `savings` needs to check programs against your numbers. `industryGroup` 가 · 나 · 다 (업종 구분, for 간편장부 / 성실신고 thresholds), `lastYearRevenue`, `books` 간편장부 · 복식부기, `yellowUmbrella` (노란우산공제 가입), `cardSales` (카드·현금영수증 매출이 있어요), `bizCardsRegistered`, `startedOn`, `region`, `youthFounder`. Leave a field `null` if you don't know: the program then says 정보가 더 필요해요.
- Which business a row belongs to: the `inbox/<id>/` folder it is in, else the card / account last 4 digits, else the entity with `"default": true`.

## Output (out/)

| File | What |
|---|---|
| `out/<period>/비용표_<period>.xlsx` | 요약 · 지출 · 수입 · 증빙 · 확인필요 · 파일 sheets, black × gold for the screen |
| `out/<period>/비용표_<period>_인쇄용.xlsx` | the same sheets on white, landscape, header row repeated: for printing and for the 세무사 |
| `out/<period>/증빙없는돈_세무사질문_<period>.md` | 증빙 없는 돈 (no proof yet), programs checked on your numbers as questions, 세법 소식, all with sources |
| `out/<period>/절세전략_세무사질문_<period>.md` | 1인 기업 · 개인+법인 동시 대표 전략 (세율 비교, 급여·사업소득·배당 3대 채널, 건보료 2,000만원 기준, 개인↔법인 세금계산서 5대 서류, 가지급금 점검, 해외 영세율, R&D·IRP·노란우산·감면 질문서) |
| `out/<period>/자료체크_<period>.md` | the 자료 모으기 checklist: per business, 홈택스 / 카드사 / 은행(카카오뱅크·토스뱅크·케이뱅크) / 간편결제 / 해외매출 / 사진증빙 / 메일, where each comes from, how to get it, 받음 or 아직 |
| `out/<period>/대시보드_<period>.html` | the dashboard: 12 months of charts (category, trend, per business, card / bank / 현금영수증, fixed vs variable, top merchants, monthly payments, VAT picture, D-day calendar, proof coverage, 증빙 없는 돈). Tabs per business, a white print version, works offline (Apache ECharts inline). Written by `month` and `dashboard` |
| `out/<period>/경영리포트_<period>.html` | AI CFO Executive Report: readiness score, 4 offline ECharts, AI anomaly/spike detector, recurring SaaS/AI burn table, live interactive 2026 tax-bracket & NHIS 20M simulator, dual-entity 5-doc audit board, 1-click question copy & A4 PDF print. Written by `month` and `cfo` |
| `out/<period>/구글시트용_<period>.xlsx` | 8-tab Google Sheets executive workbook with live formulas (`=SUM`, `=AVERAGE`, `=IFERROR`, net cashflow), privacy-scanned PASS. Written by `month` and `sheets` |
| `out/<period>/구글시트_자동차트_<period>.gs` | Companion Google Apps Script that builds `00_대시보드` + 4 live native Google Sheets charts and obsidian×gold styling. Written by `month` and `sheets` |
| `out/<period>/stage.html` | 10 full-screen scenes of the month (keys 0–9, A, F) |
| `out/<period>/지출_<period>.csv` | the 지출 sheet as CSV |
| `out/<period>/빠진자료_<period>.md` | missing files, why, where to get them, where to put them |
| `out/<period>/절세점검_<period>.md` | the checklist with sources |
| `out/<period>/index.html` | the one-page report: per business totals, 확인할 것, 빠진 자료, 세무사님께 보낼 것, questions, dates. Every count is the number of rows it shows |
| `out/세무사_전달_<name>_<period>/` + `.zip` | 00_읽어주세요.md, 01_비용표.xlsx (black, screen), 01_비용표_<period>_인쇄용.xlsx (white, print), 02_증빙/ (renamed date_seller_amount), 03_원본자료/, 03_확인필요.csv, 04_빠진자료.md |
| `ledger/records.json` | every imported row (masked card / account numbers) |

## Kinds of rows

card (카드사 내역) · bank (계좌) · tax-invoice (전자세금계산서) · cash-receipt (현금영수증) · biz-card (홈택스 사업용카드 자료) · receipt (mail, PDF, photo).
Card and bank rows are the payments. Receipts, 세금계산서 and 현금영수증 are evidence and get matched to them (same amount, within `matchDays` days; 세금계산서 within 45 days; foreign receipts by the card's foreign amount).

## Card and bank files (import)

The kit reads the bytes, not the file name: a real Excel 97 `.xls`, an `.xlsx` named `.xls`, an HTML table saved as `.xls` or `.html` (mail statements), Excel 2003 XML, CSV / TSV (UTF-8 or EUC-KR).
Named layouts it recognizes from the header row (the `import` output says which one, and where the column names came from): 홈택스 전자(세금)계산서 목록, 홈택스 사업용 신용카드, KB국민카드 명세서, 현대카드 메일 명세서, 롯데카드, 하나카드, IBK 법인카드, 토스뱅크, IBK기업은행, 우리은행 방식 (찾으신금액 / 맡기신금액), 뱅크샐러드 내보내기. Anything else is matched by column names (이용일자, 가맹점명, 이용금액, 출금액 ...).
Details it handles: the year from a title like "2026년 01월 명세서" for dates printed as "12.30" (a December line on a January statement is last year), discount lines under a purchase (no date, negative amount), 취소여부 Y, a foreign amount on the merchant name ("SHOP,USD:28.00"), the buyer name on 매출 세금계산서, and no counterparty account number from bank files.

## Tax rules (rules/)

`rules/<year>.json` ships with the kit: each rule has `sources` (law.go.kr, nts.go.kr, mofe.go.kr only), `quote`, `verified`, and the file has `checked`, `deadlines` (국세청 세무일정), `changes` and `unverified`. `law apply --ok` writes your updates into `<workspace>/rules/<year>.json`, which wins rule by rule.
