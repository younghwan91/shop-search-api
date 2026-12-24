<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/wordmark-dark.svg">
  <img alt="shop-search-api" src="docs/images/brand/wordmark-light.svg" width="275" height="52">
</picture>

# shop-search-api

**캐싱·요청 제한·브랜드 필터를 갖춘 떠리몰·무신사·29CM 통합 검색 Fastify API**

사이트마다 다른 검색 응답을 같은 JSON 형식으로 맞춰 한 번에 검색하고, 떠리몰 새 상품은 디스코드로 알려 줍니다.

![Node.js >=22](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[가이드](docs/guide.md) · [엔드포인트](docs/guide.md#엔드포인트) · [여러 쇼핑몰 검색](docs/guide.md#여러-쇼핑몰-검색) · [디스코드 알림](docs/guide.md#새-상품-알림-디스코드) · [브랜드 필터](docs/guide.md#브랜드-필터)

</div>

## 빠른 시작

Node.js 22 이상이 있으면 키나 네트워크 연결 없이 오프라인 데모 서버를 바로 띄울 수 있습니다.

```bash
git clone https://github.com/younghwan91/shop-search-api && cd shop-search-api
npm install && npm run demo      # http://127.0.0.1:3000
# 다른 터미널에서 검색
curl 'http://127.0.0.1:3000/search?q=%EB%9D%BC%EB%A9%B4&sources=thirtymall,musinsa,29cm'
# 한글 검색어를 그대로 쓰려면 curl이 인코딩하게 합니다
curl -G 'http://127.0.0.1:3000/search' --data-urlencode 'q=라면'
```

`http://127.0.0.1:3000`에서 서버가 뜨고 세 쇼핑몰 검색 결과가 하나의 JSON 응답으로 돌아옵니다(떠리몰은 `demo/thirtymall.synthetic.json`의 합성 상품, 무신사·29CM은 `test/fixtures`에 저장된 응답이라 검색어와 상관없이 같은 상품). 실제 쇼핑몰 연동, 개발 서버(`npm run dev`), 빌드(`npm run build && npm start`), 테스트(`npm test`), 환경변수 설정은 [가이드의 개발과 실행](docs/guide.md#개발과-실행)을 참고하세요.

## 핵심 기능

- **여러 쇼핑몰 검색**: `GET /search?sources=thirtymall,musinsa,29cm` 한 번으로 세 곳을 검색하고, 사이트별 결과를 같은 상품 형식으로 돌려줍니다. 한 곳이 실패해도 나머지 결과는 그대로 옵니다.
- **정규화된 떠리몰 검색**: 할인가 계산, 소비기한, 프로모션 라벨, 재고 상태를 일관된 JSON 스키마로 정리합니다(`GET /search`, `GET /keywords/popular`).
- **캐시와 요청 제한**: `CACHE_TTL_SECONDS` 기반 응답 캐싱과 IP당 요청 제한으로 업스트림 부하를 줄입니다.
- **4단계 브랜드 필터**: `brands.json`의 `reject` → `always` → `exclude` → `include` 정규식 규칙으로 상품명을 걸러 냅니다.
- **디스코드 새 상품 알림**: `npm run watch`가 `data/seen.json`과 비교해 처음 보는 상품만 웹훅으로 전송합니다(전송 실패 시 다음 실행에서 재전송).

## 엔드포인트

| 메서드·경로 | 설명 | 상세 |
|---|---|---|
| `GET /search` | 떠리몰 검색어·정렬·페이지·브랜드 필터 기반 상품 검색 | [파라미터·응답 예시](docs/guide.md#get-search) |
| `GET /search?sources=…` | 떠리몰·무신사·29CM 중 고른 곳을 함께 검색 | [상세](docs/guide.md#여러-쇼핑몰-검색) |
| `GET /sources` | 검색할 수 있는 쇼핑몰과 지원 정렬 | [상세](docs/guide.md#get-sources) |
| `GET /keywords/popular` | 떠리몰 인기 검색어 조회 | [상세](docs/guide.md#get-keywordspopular) |
| `GET /health` | 헬스 체크(`{"ok": true}` 반환) | [상세](docs/guide.md#get-health) |

## 주의

- 모두 비공식 연동입니다. 사이트가 API를 바꾸거나 막으면 그 사이트만 동작하지 않습니다(떠리몰 `clientId`는 `SHOPBY_CLIENT_ID`로 교체 가능).
- 원본 서버 부담을 줄이기 위해 응답을 `CACHE_TTL_SECONDS` 동안 캐시하고 IP당 요청 수를 제한합니다. 운영 환경에 쓰기 전에 각 쇼핑몰 이용약관을 확인해 주세요.

## 문서

| 문서 | 내용 |
|---|---|
| [가이드](docs/guide.md) | 개발과 실행, 엔드포인트 스키마, 여러 쇼핑몰 검색, 디스코드 알림 설정, 브랜드 필터 규칙, 업스트림 메모 |
| [`.env.example`](.env.example) | 환경변수 키와 기본값 |
| [`brands.example.json`](brands.example.json) | 브랜드 필터 설정 예시 |
| [`deploy/crontab.simnode`](deploy/crontab.simnode) | `watch` 주기 실행용 crontab 예시 |

## 같은 저자의 도구

- [kiwoom-client](https://github.com/younghwan91/kiwoom-client): 키움 REST API를 파이썬과 AI 에이전트로 쓰는 비공식 클라이언트
- [fin-checkup](https://github.com/younghwan91/fin-checkup): 상장사 재무제표를 신호등으로 읽어 주는 무료 도구

그 밖의 프로젝트는 [younghwan91 프로필](https://github.com/younghwan91)에서 볼 수 있습니다.

## 기여하기

버그 제보나 개선 제안은 [GitHub Issues](https://github.com/younghwan91/shop-search-api/issues)에 남겨 주세요. Pull Request를 보내기 전에 `npm run typecheck`와 `npm test`를 먼저 돌려 주세요.

## 라이선스

[MIT](LICENSE)
