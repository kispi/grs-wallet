# Gravex Wallet — 에이전트 규칙

그로스톨코인(GRS)·비트코인(BTC)·라이트코인(LTC)·도지코인(DOGE) 비수탁 웹 지갑(니모닉·비밀번호는 하나, 앱 이름은 Gravex Wallet. 레포 이름·IndexedDB·localStorage 키·캐시·잠금 이름은 `grs-wallet` 그대로 둔다: 바꾸면 기존 지갑이 안 열린다). 서버 코드 없는 정적 SvelteKit SPA이고, 브라우저가 Electrum 서버에 WebSocket으로 직접 붙는다.

## 문서 위치

- 스펙: `docs/superpowers/specs/2026-12-11-grs-wallet-design.md`
- 구현 계획: `docs/superpowers/plans/2026-12-11-grs-wallet-v1.md`

## 규칙 (Global Constraints)

- **공개 레포다.** 개인 정보(실명, 개인 메일, 보유량, 로컬 경로, 작성자 소유 주소·txid, 다른 비공개 프로젝트 이름)를 코드·문서·커밋·테스트 벡터에 넣지 않는다. 커밋 전 `git config user.email`이 `admin@gravex.app`인지 확인한다.
- **런타임 의존성은 Tech Stack에 적힌 것뿐이다**: `@noble/curves` `@noble/hashes` `@scure/bip39` `@scure/bip32` `@scure/base` `hashes-grs` `qr`. 더 필요하면 멈추고 묻는다. UI 라이브러리·분석 도구·외부 폰트·외부 스크립트는 0개. 테스트 전용: `groestlcoinjs-lib` `bs58grscheck` `fake-indexeddb`.
- **시세는 표시용이다**(`src/lib/prices.svelte.ts`): 보낼 금액·수수료·서명에 쓰지 않는다. CoinGecko → (없거나 하루 넘게 묵었으면) CoinPaprika. 요청은 모든 지갑이 같아야 한다(보유 코인·잔액이 드러나는 파라미터 금지). 새 외부 주소는 `vite.config.ts` CSP와 `SECURITY.md`에 같이 적는다.
- **체인 상수는 `src/lib/chains.ts`에만 둔다.** 주소·키·서명·tx·코인 선택·URI·금액·조회·전송 함수는 `Chain`을 필수 인자로 받는다(전역 "현재 체인" 없음).

  | | GRS | BTC | LTC | DOGE |
  |---|---|---|---|---|
  | hrp | `grs` | `bc` | `ltc` | 없음(segwit 없음) |
  | 코인 타입 | 17 | 0 | 2 | 3 |
  | P2PKH / P2SH | 36 / 5 | 0 / 5 | 48 / 50 (구 `3…`는 거절) | 30 / 22 |
  | base58 체크섬 | groestl 두 번 | sha256 두 번 | sha256 두 번 | sha256 두 번 |
  | txid·레거시·BIP143 해시 | SHA256 한 번 | 두 번 | 두 번 | 두 번(레거시만) |
  | 블록 해시 | groestl | sha256d(앞 80바이트) | sha256d | sha256d (헤더 뒤 AuxPoW 있음) |
  | dust | 546 | 546 | 5,460 | 1,000,000 |
  | 수수료(sat/vB) 최소·자동 하한·자동 상한·최대 | 1·1·20·1,000 | 1·1·200·1,000 | 1·1·50·1,000 | 100·1,000·5,000·100,000 |

  BIP341 sighash의 안쪽 해시(SHA256 한 번)와 tagged hash는 모든 체인이 같다. LTC raw tx에는 MWEB 플래그(`0x08`)가 올 수 있다: witness 뒤부터 locktime 4바이트 앞까지는 건너뛰고, 내보낼 때는 절대 쓰지 않는다. 다른 체인은 모르는 플래그를 거절한다.
- 파생 경로: `m/84'/c'/0'`(p2wpkh) · `m/86'/c'/0'`(p2tr) · `m/49'/c'/0'`(p2sh-p2wpkh) · `m/44'/c'/0'`(p2pkh). `c`는 코인 타입. DOGE는 p2pkh만(조회·받기·잔돈). 다른 체인은 p2pkh는 조회·지출 전용, 받기는 p2wpkh·p2sh-p2wpkh. gap limit `20`.
- 저장 키: GRS는 `xpubs`·`snapshot`·`pendingBroadcast` 그대로(기존 지갑이 손대지 않고 열린다), 다른 코인은 `<키>:<코인>`. 비GRS `xpubs:<코인>`은 만든 금고의 ciphertext에 묶어 두고, 다른 금고의 것은 쓰지 않는다.
- 금고: scrypt `N=131072, r=8, p=1`, salt 16바이트, AES-256-GCM, nonce 12바이트. 평문 니모닉·시드·개인키·비밀번호는 저장하지 않는다. 비밀번호 최소 10자.
- 금액은 내부에서 항상 `bigint` 최소 단위(네 코인 모두 1 = 100,000,000). `number`로 금액을 계산하지 않는다.
- 화면의 모든 글은 `i18n.t()`를 거친다. 오류는 코드(`'send.insufficient'` 등)로 던지고 화면에서 번역한다. `alert()`·`confirm()` 금지.
- 빌드는 재현 가능해야 한다: 빌드 결과에 시각·난수·절대 경로·환경 값이 들어가지 않는다(`vite.config.ts`의 `version.name`이 커밋 SHA인 이유). 배포는 태그된 커밋만 한다.
- **검증 가능한 빌드**: Node는 `.nvmrc`·`engines.node`의 정확한 버전(24.19.0)으로 고정이다. 빌드에 들어가는 입력은 커밋뿐이다(`vite.config.ts`: `git rev-parse HEAD`, 작업 트리가 더러우면 `-dirty`, git이 없으면 `GRS_BUILD_COMMIT`). 새 빌드 입력(시각·난수·경로·환경 값)을 넣었다면 깨끗한 클론 두 개(다른 경로)에서 `npm ci && npm run build` 해서 `build/`가 `diff -r`로 같은지 확인한다. `npm run make-release`(태그된 커밋, 깨끗한 트리)는 `build/release.json`과 `dist/`(단일 파일 HTML + `SHA256SUMS`)를 만들고, 단일 파일 빌드는 `BUNDLE=inline`(해시 라우터, 서비스 워커·매니페스트 없음, 웹 `/pay` 링크는 해당 없음(`#/pay#groestlcoin:…`는 됨), `+layout.ts`의 페이지 옵션은 `.svelte-kit/inline-routes` 미러에서 뺀다)이다. `npm run verify-deployment [origin]`는 원격의 커밋 ID·파일 목록만 믿고 그 커밋을 임시 worktree에서 빌드해 대조한다. 한계는 `SECURITY.md`에 정직하게 적혀 있으니 "증명"이라고 쓰지 않는다. 릴리스 버전은 `package.json`의 `version`이고 `v<version>` 태그와 맞춘다.
- **업데이트 적용 규칙 (PWA)**: 서비스 워커는 `install`에서 `skipWaiting()`을 부르지 않고, 페이지의 `SKIP_WAITING` 메시지를 받을 때만 활성화한다. 페이지 쪽 결정은 `src/lib/updateFlow.ts`(순수 클래스, 테스트 있음)에 있다. 앱을 연 직후(`AUTO_WINDOW_MS`, 5초) 새 버전이 이미 대기 중이거나 설치를 마치고, 그동안 아무것도 안 했으면(`src/lib/pristine.ts`: 뒤로가기 스택에 소비자가 등록되는 모든 것 — 시트·모달·Welcome 이후 온보딩 단계·전송 단계 — 과 `input` 이벤트가 `touch()`로 해제) 자동으로 활성화하고 한 번 다시 로드한다. 그 뒤에 도착하면 배너만 보이고 스스로 다시 로드하지 않는다(전송 중 모달이 잠겨 있으면 Reload 버튼도 막힌다). 자동 다시 로드는 페이지 로드당, 대기 중인 버전당(`sessionStorage`의 `grs-auto-update` 표식, 키는 워커가 답한 버전) 한 번뿐이고, 활성화가 안 되면 배너로 물러난다. 다른 탭이 활성화해서 생기는 `controllerchange`는 pristine 탭만 다시 로드하고 작업 중인 탭은 배너만 띄운다. 이 규칙을 바꾸면 `SECURITY.md`·`README.md` 문구도 같이 고친다.
- 테스트 기대값은 구현과 다른 출처에서 온다: 메인넷 실제 트랜잭션(`tests/fixtures/`), BIP의 공개 벡터, 또는 `groestlcoinjs-lib`·`bs58grscheck`·`bip32`.
- 각 태스크의 끝: `npm run test && npm run check`가 통과해야 커밋한다.

## 프로젝트 메모

- SvelteKit 3: 설정은 `svelte.config.js`가 아니라 `vite.config.ts`의 `sveltekit({...})` 인자에 둔다. `tsconfig.json`은 `$app/tsconfig`를 확장한다.
- 경로 별칭 `#lib/*`는 `package.json`의 `imports`(Node 서브패스 임포트)다. **확장자를 붙여 임포트한다**: `#lib/grs/foo.js`(`.ts` 소스도 `.js`로 쓴다), 룬 모듈은 `#lib/x.svelte.js`.
- `svelte-kit sync`는 `npm install` 때 `prepare`로 돈다(`.svelte-kit/` 생성).
- 테스트 기본 환경은 node. `.svelte.ts` 모듈의 `$state`도 vitest에서 동작한다(`src/lib/runes.smoke.test.ts`).

## PR과 배포

- **main에 직접 커밋하지 않는다.** 브랜치에서 작업해 PR로 올린다. 사소한 변경(오타·문구·주석·문서 몇 줄 같은 것)만 main에 바로 커밋해도 되고, 사소한지는 에이전트가 판단한다.
- **일을 맡으면 머지와 배포까지가 기본이다.** 배포 전 검증 `npm run test && npm run check && npm run build`을 통과시킨 뒤 PR을 직접 머지하고 `npm run deploy`로 배포한다. 머지·배포 전에 사용자에게 묻지 않는다. 사용자가 "일단 물어봐라"처럼 멈추라고 했을 때만 묻는다.
  - **왜:** 사용자는 일을 시키면 운영에 반영된 상태를 기대한다. 확인 질문은 매번 왕복을 하나 더할 뿐이다.
- **운영 데이터를 지우는 작업**은 영향받는 데이터가 수백 MB 미만이면 먼저 백업하고 묻지 않고 진행한다. 그 이상이면 먼저 묻는다.
- **배포 절차:** 브랜치에서 작업 → PR → 검증(`npm run test && npm run check && npm run build`) → main 머지 → main 체크아웃에서 `npm run deploy`. `deploy/deploy.sh`는 작업 트리가 깨끗하고 `HEAD`가 `origin/main`이며 푸시된 `v*` 태그가 정확히 붙어 있을 때만 돌고, 검증·빌드·`make-release`·업로드(`release.json`은 `no-cache`, 서비스 워커 직전)·무효화·헬스체크·GitHub Release 업로드·`verify-deployment`까지 한다. 배포 전에 `git tag v<version> && git push origin v<version>`. 설정(`SITE_BUCKET` 필수, `SITE_DISTRIBUTION_ID` 선택)은 환경 변수나 커밋하지 않는 `.env.deploy`에 둔다(`deploy/deploy.env.example` 참고). 버킷 이름·배포 ID 같은 인프라 식별자는 레포에 넣지 않는다.
- **CloudFront 설정 요건:** 배포 배포판(distribution)은 오류 응답 **403과 404 둘 다**를 `/200.html`로, 응답 코드 200으로 매핑해야 한다(비공개 S3 버킷은 없는 키에 403을 준다). `verify-deployment`는 존재하지 않는 경로가 셸(`200.html`과 같은 바이트)로 답하는지 엄격하게 확인하고, 아니면 받은 상태 코드와 함께 이 요건을 알려 주며 실패한다. 릴리스 태그는 `v<package.json version>`이어야 하고, 검증기는 원격 `release.json`의 `tag`를 믿지 않고 로컬 클론이 그 커밋에 붙인 태그로 판단한다(롤백·위조 태그 차단).
- **인프라가 지켜야 할 것** (코드가 전제하는 것들. 인프라 식별자는 적지 않는다):
  - 사이트는 도메인 루트에서 서빙한다(`base: ""`, 절대 경로 `/_app/…`, `/manifest.webmanifest`, `/service-worker.js`는 스코프 `/`). 오류 응답 **403과 404 → `/200.html`, 응답 코드 200**(위 항목). 오류 응답 캐시 최소 TTL은 10초 이하로 낮춘다. 경로를 바꿔 쓰는 리다이렉트·엣지 함수는 두지 않는다.
  - `Cache-Control`은 `deploy.sh`가 객체 메타데이터로 쓴다: `_app/immutable/**`는 `public,max-age=31536000,immutable`, 그 밖의 모든 파일(`200.html`, `_app/version.json`, `release.json`, `service-worker.js`, `manifest.webmanifest`, 아이콘)은 `no-cache`. CDN 캐시 정책은 오리진 헤더를 따라야 한다(최소 TTL 0). `release.json`은 `application/json`, `service-worker.js`는 `text/javascript`, `.webmanifest`는 `application/manifest+json`이어야 한다. HTTPS만, 압축 켬(검증기는 gzip·br을 풀어 해시를 본다).
  - 응답 헤더 정책(앱 안이나 meta CSP로는 줄 수 없는 것): `Content-Security-Policy: frame-ancestors 'none'`과 `X-Frame-Options: DENY`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`. **`Permissions-Policy`는 카메라를 `self`에 허용해야 한다**(`camera=(self)`, 붙여넣기 버튼 때문에 `clipboard-read=(self)`·`clipboard-write=(self)`도). `camera=()`나 `clipboard-read=()`를 보내면 QR 스캐너와 붙여넣기가 멈춘다.
  - **헤더 CSP에 `script-src`·`default-src`를 넣지 않는다.** 빌드마다 인라인 스크립트 해시를 담은 meta CSP가 있고, 헤더 CSP는 그것과 교집합이 되어 해시를 깨뜨린다. `Service-Worker-Allowed`나 CORS 헤더도 두지 않는다.
  - 버킷에서 `_app/immutable/`를 지우지 않는다(`--delete`·수명 주기 만료 금지). 열려 있는 탭과 이전 서비스 워커 캐시가 옛 청크를 계속 읽는다. 사이트는 `wss:` 연결을 쓴다(사용자가 서버를 바꿀 수 있으므로 CSP는 모든 `wss:`를 허용한다).
- **인프라는 `deploy/infra.yml`이 기술하고 CloudFormation 스택(`grs-wallet`, 다른 정적 사이트 스택과 같은 형태: `Bucket`·`BucketPolicy`·`AccessControl`·`Headers`·`Distribution`)이 관리한다.** S3 버킷·버킷 정책·OAC·응답 헤더 정책·캐시 정책·배포판이 스택 안에 있고(import로 들여왔고 전부 `Retain`), 인프라를 바꿀 때는 템플릿을 고치고 변경 세트를 만들어 내용을 확인한 뒤 스택을 갱신한다(콘솔·CLI로 라이브 리소스를 직접 고치지 않는다. 드리프트 감지로 템플릿과 어긋났는지 본다). 파라미터 값(도메인·인증서 ARN·버킷 이름)은 레포에 두지 않는다. 스택 밖에 있는 것: Route 53 별칭 레코드(A·AAAA, `AWS::Route53::RecordSet`은 import를 지원하지 않는다. 대상은 배포판 도메인)와 us-east-1의 ACM 인증서(파라미터로 받는다).
- **GitHub Actions에 의존하지 않는다.** 배포는 로컬에서 `npm run deploy`로 한다. origin/main과 같은 커밋(태그된 커밋)만 올리고, 배포 뒤 헬스체크까지 확인한다.
- **문서만 바꾼 변경도 끝까지 푸시한다.**
- PR 본문과 커밋 본문은 영어, 커밋은 conventional 스타일로 쓴다.
