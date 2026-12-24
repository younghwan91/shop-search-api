# shop-search-api 가이드

[← README로 돌아가기](../README.md)

## 목차

- [개발과 실행](#개발과-실행)
- [엔드포인트](#엔드포인트)
- [여러 쇼핑몰 검색](#여러-쇼핑몰-검색)
- [새 상품 알림 (디스코드)](#새-상품-알림-디스코드)
- [브랜드 필터](#브랜드-필터)
- [업스트림 메모](#업스트림-메모)

## 개발과 실행

Node.js 22 이상이 필요하다.

```bash
npm install
npm run dev          # tsx watch, http://localhost:3000
npm run typecheck    # TypeScript 타입 검사
npm test             # Vitest 단위 테스트
npm run build && npm start
```

설정은 환경변수로 한다. 키와 기본값은 [`.env.example`](../.env.example)에 있으며, 서버(`npm run dev`·`npm start`)는 `.env`를 읽지 않으므로 환경변수로 넘기고 `npm run watch`는 `.env`를 읽는다. 비워 둔 값은 기본값을 쓰고, 잘못된 값이면 변수 이름을 알리고 시작하지 않는다.

- 오프라인 데모(`npm run demo`)는 키도 네트워크도 없이 합성 데이터(`demo/thirtymall.synthetic.json`)와 저장된 응답(`test/fixtures`)으로 서버를 띄운다. 실행 방법은 [README 빠른 시작](../README.md#빠른-시작) 참고.
- 디스코드 알림 정기 실행용 crontab 예시는 [`deploy/crontab.simnode`](../deploy/crontab.simnode)에 있다. `npm run build` 후 `node dist/watch.js`를 cron으로 실행한다.

## 엔드포인트

### `GET /search`

| 파라미터 | 기본값 | 설명 |
|---|---|---|
| `q` | (필수) | 검색어, 1~100자 |
| `sort` | `popular` | `popular`, `recommend`, `price_asc`, `price_desc`, `newest`, `sales`, `reviews` |
| `page` | `1` | 1~500 |
| `size` | `20` | 1~100 |
| `brand` | (없음) | `brands.json` 의 키. 지정하면 업스트림 전체(최대 1000건)를 받아 브랜드로 걸러낸 뒤 페이지를 나눈다. 응답에 `excludedCount` 포함 |

```json
{
  "query": "라면",
  "correctedQuery": null,
  "page": 1, "size": 20, "totalCount": 42, "pageCount": 3,
  "items": [{
    "id": 137507434,
    "name": "[곤약가] 바로먹는 발효곤약라면 350g",
    "brand": "...", "seller": "...",
    "price": 4800, "discountedPrice": 990, "discountRate": 79,
    "stock": 120, "soldOut": false,
    "expirationDate": "2026-12-01",
    "registeredAt": "2026-11-19 13:51:40", "saleStartAt": "2026-11-19 00:00:00",
    "rating": 4.5, "reviewCount": 24, "salesCount": 330, "likeCount": 90,
    "promotion": "개당 약 500원대", "labels": ["소비기한"], "delivery": "무료배송",
    "imageUrl": "https://thirtymall.cdn-nhncommerce.com/....webp",
    "url": "https://thirtymall.com/detail?id=137507434"
  }]
}
```

오류는 다음과 같다.

- 400 `invalid_request`: 잘못된 파라미터, `brands.json` 에 없는 `brand`
- 502 `upstream_error`: 업스트림이 오류나 알 수 없는 형식으로 응답
- 504 `upstream_error`: 업스트림 연결 실패, 시간 초과(10초)
- 429: IP당 요청 제한 초과. `/health` 를 뺀 모든 엔드포인트를 합쳐 센다

### `GET /keywords/popular`

떠리몰 인기 검색어 (`api.thirtymall.com/keyword/popular`).

### `GET /health`

`{"ok": true}` 를 돌려준다.

## 여러 쇼핑몰 검색

`GET /search` 에 `sources` 를 주면 고른 쇼핑몰을 함께 검색한다. `sources` 가 없으면 위의 떠리몰 응답 그대로다.

| 파라미터 | 기본값 | 설명 |
|---|---|---|
| `q` | (필수) | 검색어, 1~100자 |
| `sources` | (필수) | 쉼표로 구분. `thirtymall`, `musinsa`, `29cm`. 공백·중복은 정리하고, 모르는 값이 있으면 400 |
| `sort` | `relevance` | `relevance`, `price_asc`, `price_desc`, `newest`. 떠리몰 전용 값(`popular` 등)은 400 |
| `page` | `1` | 1~500 |
| `size` | `20` | 1~100 |
| `brand` | (없음) | `brands.json` 의 키. 소스마다 받은 페이지 안에서 거른다(전체 수집은 안 한다). `totalCount` 는 거르기 전 개수다. 떠리몰은 기존처럼 상품명만, 무신사·29CM 은 `[브랜드] 상품명` 으로 판정한다 |

사이트별로 결과가 따로 온다. 한 곳이 실패하거나 조건을 지원하지 않으면 그 항목만 `ok: false` 다.

```json
{
  "query": "폴로", "sort": "relevance", "page": 1, "size": 20,
  "results": [
    { "source": "musinsa", "ok": true, "totalCount": 23501, "items": [{
      "source": "musinsa", "id": "7634030",
      "name": "남성 리브 니트 울 블렌드 스카프", "brand": "폴로 랄프 로렌",
      "price": 149000, "discountedPrice": 149000, "discountRate": 0, "soldOut": false,
      "imageUrl": "https://image.msscdn.net/....jpg",
      "url": "https://www.musinsa.com/products/7634030"
    }] },
    { "source": "29cm", "ok": false, "error": "upstream_error", "message": "upstream 503: ..." }
  ]
}
```

`error` 는 `upstream_error`(사이트 오류·차단), `unsupported_sort`, `unsupported_page` 중 하나다.

### 사이트별 제약

| 소스 | 정렬 | 페이지 | 전체 개수 |
|---|---|---|---|
| `thirtymall` (떠리몰) | 4가지 모두 | 1~500 | 있음 |
| `musinsa` (무신사) | 4가지 모두 | **1페이지만**(최대 100개). 2페이지부터는 앞 응답의 서명 토큰이 필요하다 | 있음 |
| `29cm` (29CM) | **`relevance` 만**. 정렬 파라미터는 결과가 불규칙하다 | 1~500(사이트 자체 제한은 없음, `limit`·`offset`) | 없음(`null`) |

### `GET /sources`

검색할 수 있는 소스와 지원 정렬, 마지막 페이지(`maxPage`, 사이트 제한이 없으면 `null`이지만 `page` 는 500까지)를 돌려준다.

## 새 상품 알림 (디스코드)

`npm run watch` 를 한 번 실행할 때마다 검색 결과를 `data/seen.json` 과 비교해서 처음 보는 상품을 디스코드 웹훅으로 보낸다.
무엇을 볼지는 `.env` 의 `WATCH_QUERY`(검색어)와 `WATCH_BRAND`(선택, `brands.json` 의 키)로 정한다.

1. 디스코드 채널 설정 > 연동 > 웹후크 > 새 웹후크 > URL 복사
2. `.env` 에 `DISCORD_WEBHOOK_URL`, `WATCH_QUERY`, `WATCH_BRAND` 설정 (`.env.example` 참고). `WATCH_BRAND` 를 쓰려면 먼저 `brands.example.json` 을 `brands.json` 으로 복사해 채운다
3. `npm run build && npm run watch`

- 첫 실행은 현재 상품을 기준선으로 저장만 하고 알리지 않는다
- 웹훅은 새 상품이 처음 나올 때 비로소 호출한다. 첫 실행이 성공해도 웹훅이 동작한다는 뜻은 아니다
- 나중에 `WATCH_QUERY` 나 `WATCH_BRAND` 를 바꾸면 새로 범위에 든 기존 상품도 새 상품으로 알려진다. 원치 않으면 상태 파일을 지워 기준선을 다시 만든다
- 10개씩 묶어 보내고, 전송된 묶음까지만 본 것으로 저장한다. 중간에 실패하면 못 보낸 상품만 다음 실행에서 다시 보낸다
- 디스코드가 429(요청 과다)를 주면 알려준 시간만큼(한 번에 최대 60초) 기다렸다가 최대 3번 다시 보낸다
- 검색어 하나당 최신 1000개까지만 본다. 결과가 그보다 많은 검색어는 오래된 상품이 뒤늦게 범위에 들어와 새 상품으로 알려질 수 있으니 검색어를 좁힌다
- `npm run watch:dry` 는 디스코드 대신 콘솔에 출력한다
- `npm run watch:dry` 도 상태 파일을 저장한다. 운영 중인 `data/seen.json` 으로 돌리면 그 사이 새 상품이 "이미 본 것"이 되어 알림이 빠지므로, 시험할 때는 `WATCH_STATE_FILE` 로 복사본을 가리킨다
- 주기 실행은 cron 으로 건다. 로그를 쓸 `data/` 가 없으면 실행되지 않으므로 먼저 `mkdir -p data` 를 한다. 예: `30 12,18 * * 1-5 cd <레포 경로> && /usr/bin/node dist/watch.js >> data/watch.log 2>&1`
- 알림은 떠리몰만 지원한다

## 브랜드 필터

떠리몰은 상품명으로만 판별한다(무신사·29CM 은 `[브랜드] 상품명`). 떠리몰의 brandName은 비어있거나 엉뚱한 값이 들어있는 경우가 많다. 규칙은 레포에 두지 않고
`brands.json`(`BRANDS_FILE`, gitignore 됨)에서 읽는다. `brands.example.json` 을 `brands.json` 으로 복사해 채운다.

- 패턴은 대소문자를 구분하지 않는 정규식 문자열
- 판정 순서는 `reject` → `always` → `exclude` → `include`
- `always` 나 `include` 에 걸린 상품만 남는다. 어느 규칙에도 걸리지 않으면 제외된다
- `reject` 는 무조건 제외. 여성 전용·아동 전용처럼 브랜드와 무관하게 관심 없는 상품을 뺀다
- `always` 가 `exclude` 보다 우선이라, 이름이 겹치는 다른 브랜드를 빼는 규칙이 진짜 브랜드 상품을 덮지 않는다

## 업스트림 메모

- `GET https://shop-api.e-ncp.com/products/search`
  - 헤더: `clientId`(떠리몰 프론트에 들어있는 공개 키), `version: 1.0`, `platform: PC`
  - 쿼리: `filter.keywords`, `order.by`, `order.direction`, `pageNumber`, `pageSize`, `filter.totalReviewCount`
  - 잘못된 `order.by`는 400 (`NCPE0002`)
- 할인가 = `salePrice` − `immediateDiscountAmt` − `additionDiscountAmt`. 단위(`…UnitType`)가 `RATE`·`PERCENT` 면 금액이 아니라 비율(%)로 차례로 적용한다
- 이미지 URL은 `//`로 시작하는 프로토콜 상대 URL로 온다
- 상품 상세 페이지: `https://thirtymall.com/detail?id={productNo}`
- 무신사 `GET https://api.musinsa.com/api2/dp/v2/plp/goods`
  - 쿼리: `gf=A`, `keyword`, `sortCode`(`POPULAR`·`NEW`·`LOW_PRICE`·`HIGH_PRICE`), `page`, `size`, `caller=SEARCH`
  - v1 은 빈 목록을 준다. 2페이지 이상은 `nextPageUrl` 의 `hmacId` 없이 부르면 `meta.result: "FAIL"`(HTTP 200)
  - 할인가 `finalPrice`, 정가 `normalPrice`
- 29CM `GET https://search-api.29cm.co.kr/api/v4/products/search`
  - 쿼리: `keyword`, `limit`, `offset`. 기본 48개
  - 이미지는 `https://img.29cm.co.kr` + `imageUrl`, 상품 페이지 `https://product.29cm.co.kr/catalog/{itemNo}`
- 옥션·G마켓은 이 서버 접속을 403 으로 막고, KREAM 은 검색 결과가 화면 배치 데이터에 섞여 있어 붙이지 않았다(2026-11-24)
