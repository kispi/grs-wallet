# GRS 지갑 v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 누구나 그로스톨코인을 쉽게 주고받는 비수탁 웹 지갑(PWA)을 `grs.gravex.app`에 올린다.

**Architecture:** 서버 코드 없는 정적 SPA. 브라우저가 Electrum 서버에 WebSocket으로 직접 붙는다. 프로토콜 코드(`src/lib/grs/*`)는 네트워크·저장소를 모르는 순수 함수이고, `wallet`이 이를 `vault`·`backend`와 묶으며, 화면은 `wallet`·`modal`·`toast`·`i18n`만 부른다.

**Tech Stack:** SvelteKit 3 (Svelte 5 runes) · TypeScript · Tailwind CSS 4 · `adapter-static` · vitest · `@noble/curves` `@noble/hashes` `@scure/bip39` `@scure/bip32` `@scure/base` · `hashes-grs`(groestl) · `qr`(QR 생성·판독). 테스트 전용: `groestlcoinjs-lib` `bs58grscheck` `fake-indexeddb`.

**Spec:** `docs/superpowers/specs/2026-12-11-grs-wallet-design.md`

## Global Constraints

- 공개 레포다. 개인 정보(실명, 개인 메일, 보유량, 로컬 경로, 작성자 소유 주소·txid, 다른 비공개 프로젝트 이름)를 코드·문서·커밋·테스트 벡터에 넣지 않는다. 커밋 전 `git config user.email`이 `admin@gravex.app`인지 확인한다.
- 작업은 브랜치에서 하고 PR로 main에 넣는다. main 직접 커밋은 문서 몇 줄 수준만.
- 런타임 의존성은 Tech Stack에 적힌 것뿐이다. 더 필요하면 멈추고 묻는다. UI 라이브러리·분석 도구·외부 폰트·외부 스크립트 0개.
- 네트워크 상수: hrp `grs`, 코인 타입 `17`, P2PKH 버전 `36`, P2SH 버전 `5`.
- 파생 경로: `m/84'/17'/0'`(p2wpkh) · `m/86'/17'/0'`(p2tr) · `m/49'/17'/0'`(p2sh-p2wpkh) · `m/44'/17'/0'`(p2pkh, 조회·지출 전용). gap limit `20`.
- txid와 레거시·BIP143 서명 해시는 SHA256 **한 번**. base58 체크섬은 `groestl256(groestl512(payload))`의 앞 4바이트(`bs58grscheck`와 같다).
- 금고: scrypt `N=131072, r=8, p=1`, salt 16바이트, AES-256-GCM, nonce 12바이트. 평문 니모닉·시드·개인키·비밀번호는 저장하지 않는다. 비밀번호 최소 10자.
- 금액은 내부에서 항상 `bigint` 사토시(1 GRS = 100,000,000). `number`로 금액을 계산하지 않는다.
- 화면의 모든 글은 `i18n.t()`를 거친다. 오류는 코드(`'send.insufficient'` 등)로 던지고 화면에서 번역한다. `alert()`·`confirm()` 금지.
- 빌드는 재현 가능해야 한다: 빌드 결과에 시각·난수·절대 경로·환경 값이 들어가지 않는다. 배포는 태그된 커밋만 한다.
- 테스트 기대값은 구현과 다른 출처에서 온다: 메인넷 실제 트랜잭션(`tests/fixtures/`) 또는 `groestlcoinjs-lib`·`bs58grscheck`.
- 각 태스크의 끝: `npm run test && npm run check`가 통과해야 커밋한다.

## Review Focus

1. **금액 입력이 이상할 때** — `1,5`, `1e3`, 음수, 소수 9자리, 빈 값, 잔액+1 사토시. 기대: 보내기 버튼이 눌리지 않고 입력란 아래에 이유가 뜬다. (Task 6 `parseAmount`, Task 9 `prepareSend`)
2. **다른 네트워크 주소** — `bc1…`, `tgrs1…`, 비트코인 `1…`/`3…`(체크섬이 SHA256이라 groestl 체크섬에 실패), 앞뒤 공백, 대문자 bech32, `groestlcoin:` 접두어가 붙은 채 붙여넣기. 기대: 앞의 셋은 거부, 뒤의 셋은 받아들인다. (Task 2, Task 6)
3. **보내기 중복** — 전송 버튼 두 번 누르기, 응답 전에 연결 끊김, 탭 두 개에서 동시에 보내기. 기대: 같은 UTXO로 두 번째 트랜잭션을 만들지 않는다. (Task 9)
4. **니모닉 입력의 잡음** — 대문자, 여러 칸 공백, 줄바꿈, 앞뒤 공백, 단어 사이 전각 공백. 기대: 정규화해 받아들인다. 단어 수가 12·24가 아니거나 체크섬이 틀리면 어느 쪽인지 알려 준다. (Task 3)
5. **서버가 틀린 값을 줄 때** — txid와 내용이 다른 트랜잭션, 깨진 hex, JSON이 아닌 프레임, 응답 없는 요청. 기대: 그 응답을 버리고 오류 상태로 가며, 잔액·보내기 계산에 쓰지 않는다. (Task 8, Task 9)

---

## File Structure

```
AGENTS.md                         작업 규칙(PR과 배포, 공개 레포 주의, 검증 명령)
svelte.config.js vite.config.ts   adapter-static, fallback 200.html, CSP, vitest
deploy/deploy.sh deploy.env.example
scripts/make-release.mjs verify-deployment.mjs   배포 선언 생성, 배포물 대조
SECURITY.md .nvmrc
scripts/fetch-fixtures.mjs        메인넷에서 형식별 실제 트랜잭션을 받아 tests/fixtures에 쓴다
tests/fixtures/mainnet.json
src/lib/grs/   params.ts hash.ts address.ts keys.ts tx.ts sign.ts coinselect.ts amount.ts uri.ts
src/lib/vault.ts storage.ts
src/lib/backend/  types.ts electrum.ts
src/lib/wallet/   discover.ts send.ts wallet.svelte.ts
src/lib/i18n/     en.ts ko.ts translate.ts   src/lib/i18n.svelte.ts
src/lib/settings.svelte.ts modal.svelte.ts toast.svelte.ts
src/lib/components/  ModalProvider.svelte ToastProvider.svelte
                     modals/ (Alert, Confirm, Password, Receive, Send, Settings, TxDetail, Mnemonic)
                     onboarding/ (Welcome, Create, Restore)   ui/ (Button, Field, Qr, QrScanner)
src/routes/  +layout.ts(ssr=false) +layout.svelte +page.svelte pay/+page.svelte
```

각 `x.ts` 옆에 `x.test.ts`를 둔다.

---

### Task 1: 뼈대

**Files:** Create: `package.json`, `svelte.config.js`, `vite.config.ts`, `tsconfig.json`, `src/app.html`, `src/app.css`, `src/routes/+layout.ts`, `src/routes/+layout.svelte`, `src/routes/+page.svelte`, `AGENTS.md`, `README.md`, `.gitignore`, `src/lib/smoke.test.ts`

**Interfaces:** Produces: `npm run dev|build|test|check`, 경로 별칭 `#lib/*` → `src/lib/*`.

- [ ] **Step 1:** SvelteKit 3 + Svelte 5 + TS + Tailwind 4(`@tailwindcss/vite`) 프로젝트를 만든다. `adapter-static`에 `fallback: '200.html'`, `+layout.ts`에 `export const ssr = false; export const prerender = false`. 스크립트: `dev`, `build`, `preview`, `test`(`vitest run`), `check`(`svelte-check`). Tech Stack의 의존성을 전부 설치한다(테스트 전용은 devDependencies).
- [ ] **Step 2:** `svelte.config.js`의 `kit.csp`를 `mode: 'hash'`, `default-src 'self'`, `connect-src 'self' wss:`, `img-src 'self' data: blob:`, `style-src 'self' 'unsafe-inline'`, `object-src 'none'`, `base-uri 'none'`로 둔다.
- [ ] **Step 3:** `src/lib/smoke.test.ts`에 `expect(1n + 1n).toBe(2n)` 하나를 두고 `npm run test` PASS, `npm run check` 0 errors, `npm run build`가 `build/200.html`을 만드는지 확인한다.
- [ ] **Step 4:** `AGENTS.md`를 쓴다: (a) 이 계획의 Global Constraints를 규칙으로, (b) 「PR과 배포」 절 — main 직접 커밋 금지(사소한 문서 제외), 검증(`npm run test && npm run check && npm run build`) 통과 뒤 PR을 직접 머지하고 `npm run deploy`로 배포, GitHub Actions에 의존하지 않음, (c) 스펙·계획 문서 위치. `README.md`는 무엇인지, 실행법, "키는 브라우저 밖으로 나가지 않는다" 세 문단(영어).
- [ ] **Step 5:** Commit `chore: scaffold SvelteKit static app`.

### Task 2: 해시·주소

**Files:** Create: `src/lib/grs/params.ts`, `hash.ts`, `address.ts` + tests

**Interfaces — Produces:**
```ts
// params.ts
export const GRS = { hrp: 'grs', coinType: 17, p2pkh: 36, p2sh: 5 } as const
// hash.ts
export function sha256(d: Uint8Array): Uint8Array
export function hash160(d: Uint8Array): Uint8Array            // ripemd160(sha256(d))
export function groestlChecksum(payload: Uint8Array): Uint8Array // 4 bytes
export function taggedHash(tag: string, ...msgs: Uint8Array[]): Uint8Array
// address.ts
export type ScriptType = 'p2pkh' | 'p2sh' | 'p2wpkh' | 'p2wsh' | 'p2tr'
export class AddressError extends Error { code: 'address.invalid' | 'address.checksum' | 'address.network' | 'address.witnessVersion' }
export function decodeAddress(text: string): { type: ScriptType; script: Uint8Array }
export function encodeAddress(script: Uint8Array): string
export function p2pkhScript(pubkey: Uint8Array): Uint8Array
export function p2wpkhScript(pubkey: Uint8Array): Uint8Array
export function p2shP2wpkhScript(pubkey: Uint8Array): Uint8Array   // P2SH of the v0 program
export function p2trScript(outputKeyXOnly: Uint8Array): Uint8Array
```

- [ ] **Step 1: 실패하는 테스트** (`address.test.ts`). 기대값은 `groestlcoinjs-lib`의 `address.toOutputScript/fromOutputScript`(network `networks.groestlcoin`)와 `bs58grscheck`로 만든다.
  - 고정 pubkey 3개에 대해 `encodeAddress(p2pkhScript(pk))` 등 네 형식이 기준 라이브러리와 같고 접두어가 `F`/`3`/`grs1q`/`grs1p`이다.
  - `decodeAddress(encodeAddress(s)).script`가 `s`와 같다(다섯 형식).
  - `groestlChecksum(p)`이 `bs58grscheck.encode(p)`를 base58 디코딩한 끝 4바이트와 같다(무작위 payload 20개).
  - Review Focus 2: `bc1q…`(유효한 비트코인 bech32) → `address.network`; `tgrs1…` → `address.network`; 비트코인 `1BoatSLRHtKNngkdXEeobR76b53LETtpyT` → `address.checksum`; 마지막 글자를 바꾼 `grs1…` → `address.checksum`; witness v2 → `address.witnessVersion`; `GRS1Q…` 전체 대문자 → 통과; 앞뒤 공백 → 통과; 대소문자 섞인 bech32 → `address.invalid`.
  - v0은 bech32, v1은 bech32m이어야 한다(v1을 bech32로 인코딩한 문자열 → `address.checksum`).
- [ ] **Step 2:** `npm run test -- address` → FAIL(모듈 없음).
- [ ] **Step 3:** 구현. bech32/bech32m/base58은 `@scure/base`, groestl은 `hashes-grs/groestl512`·`groestl256`.
- [ ] **Step 4:** `npm run test -- address` → PASS.
- [ ] **Step 5:** Commit `feat(grs): hashes and address codec`.

### Task 3: 키 파생

**Files:** Create: `src/lib/grs/keys.ts` + test

**Interfaces — Consumes:** Task 2 스크립트 함수. **Produces:**
```ts
export type AccountKind = 'p2wpkh' | 'p2tr' | 'p2sh-p2wpkh' | 'p2pkh'
export const ACCOUNT_KINDS: AccountKind[]                 // 위 순서
export const RECEIVE_KINDS: AccountKind[]                 // p2pkh 제외
export class MnemonicError extends Error { code: 'mnemonic.wordCount' | 'mnemonic.unknownWord' | 'mnemonic.checksum' }
export function generateMnemonic(): string                // 12 words
export function normalizeMnemonic(input: string): string  // NFKD, 소문자, 모든 공백류 → 한 칸
export function parseMnemonic(input: string): string      // 정규화 + 검증, 실패 시 MnemonicError
export function mnemonicToSeed(mnemonic: string): Uint8Array   // 패스프레이즈 없음
export function accountXpub(seed: Uint8Array, kind: AccountKind): string  // m/purpose'/17'/0', 버전 0x0488B21E
export function deriveOutput(xpub: string, kind: AccountKind, chain: 0 | 1, index: number): { script: Uint8Array; address: string; pubkey: Uint8Array }
export function derivePrivateKey(seed: Uint8Array, kind: AccountKind, chain: 0 | 1, index: number): Uint8Array
export function taprootTweak(internalXOnly: Uint8Array): { outputKey: Uint8Array; tweak: Uint8Array }  // BIP341, merkle root 없음
```

- [ ] **Step 1: 실패하는 테스트.** 니모닉은 BIP39 공개 테스트 벡터 `abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about`.
  - 네 계정의 `chain 0, index 0·1`과 `chain 1, index 0` 주소가, 같은 시드에서 `@scure/bip32`가 아닌 경로로 만든 기대값과 같다: `groestlcoinjs-lib`의 `payments.p2pkh/p2wpkh/p2sh(p2wpkh)/p2tr`에 테스트 안에서 파생한 pubkey를 넣어 만든다(p2tr은 `initEccLib` + internalPubkey).
  - `derivePrivateKey`로 얻은 키의 공개키가 `deriveOutput().pubkey`와 같다(네 계정).
  - Review Focus 4: `"  Abandon ABANDON\n abandon　abandon …about "`(전각 공백 포함) → 정규화된 벡터 문자열. 11단어 → `mnemonic.wordCount`; 사전에 없는 단어 → `mnemonic.unknownWord`; 마지막 단어를 `abandon`으로 → `mnemonic.checksum`. 24단어 공개 벡터 통과.
  - `generateMnemonic()` 결과가 12단어이고 `parseMnemonic`을 통과한다.
- [ ] **Step 2:** FAIL 확인. **Step 3:** 구현(`@scure/bip39` 영어 단어 목록, `@scure/bip32`, `@noble/curves` secp256k1·schnorr). **Step 4:** PASS. **Step 5:** Commit `feat(grs): mnemonic and account derivation`.

### Task 4: 트랜잭션 코덱과 메인넷 픽스처

**Files:** Create: `scripts/fetch-fixtures.mjs`, `tests/fixtures/mainnet.json`, `src/lib/grs/tx.ts` + test

**Interfaces — Produces:**
```ts
export interface TxIn { txid: string; vout: number; sequence: number; scriptSig: Uint8Array; witness: Uint8Array[] }
export interface TxOut { value: bigint; script: Uint8Array }
export interface Tx { version: number; ins: TxIn[]; outs: TxOut[]; locktime: number }
export function parseTx(raw: Uint8Array): Tx                    // 남는 바이트·잘린 입력은 throw
export function serializeTx(tx: Tx, withWitness?: boolean): Uint8Array  // 기본 true
export function txid(tx: Tx): string                            // sha256 한 번, 바이트 뒤집은 hex
export function vsize(tx: Tx): number                           // ceil(weight / 4)
```
`tests/fixtures/mainnet.json`: `{ tip: number, txs: { [kind in 'p2pkh'|'p2wpkh'|'p2sh-p2wpkh'|'p2tr']?: { txid, raw, inputIndex, prevouts: { value, script }[] } } }`(hex 문자열, value는 문자열 사토시).

- [ ] **Step 1:** `scripts/fetch-fixtures.mjs`를 쓴다. `wss://electrum1.groestlcoin.org:50004`에 붙어 tip에서 거꾸로 블록을 훑는다(`blockchain.transaction.id_from_pos(height, pos)` → `blockchain.transaction.get`). 코인베이스가 아닌 트랜잭션에서, 입력의 이전 출력 스크립트 형식이 네 종류 각각인 것을 하나씩 찾으면 그 트랜잭션과 **모든 입력의** 이전 출력(value, script)을 저장한다. 최대 30,000블록, 요청 사이 50ms. 못 찾은 형식은 키를 비워 두고 끝에 요약을 출력한다.
- [ ] **Step 2:** 실행해 `tests/fixtures/mainnet.json`을 만든다. **p2tr이 비어 있으면**: 탭루트 활성화가 체인에서 확인되지 않은 것이다. 계획을 멈추지 않고, Task 3의 `RECEIVE_KINDS`에서 `p2tr`을 빼는 상수 `TAPROOT_RECEIVE = false`를 `params.ts`에 두고 Task 18에서 다시 판단한다. 찾았으면 `true`.
- [ ] **Step 3: 실패하는 테스트.** 픽스처의 각 트랜잭션에 대해: `txid(parseTx(raw))`가 픽스처의 `txid`와 같다(SHA256 한 번임을 실제 체인으로 확인); `serializeTx(parseTx(raw))`가 `raw`와 같다; `vsize`가 `groestlcoinjs-lib`의 `Transaction.fromHex(raw).virtualSize()`와 같다. 끝 1바이트를 자른 raw·1바이트 덧붙인 raw → throw.
- [ ] **Step 4:** FAIL → 구현 → PASS.
- [ ] **Step 5:** Commit `feat(grs): transaction codec with mainnet fixtures`.

### Task 5: 서명

**Files:** Create: `src/lib/grs/sign.ts` + test

**Interfaces — Consumes:** `Tx`, `TxOut`, `AccountKind`, `taprootTweak`. **Produces:**
```ts
export type Prevout = TxOut
export function sighashLegacy(tx: Tx, index: number, scriptCode: Uint8Array): Uint8Array      // SIGHASH_ALL
export function sighashWitnessV0(tx: Tx, index: number, scriptCode: Uint8Array, value: bigint): Uint8Array
export function sighashTaproot(tx: Tx, index: number, prevouts: Prevout[]): Uint8Array        // SIGHASH_DEFAULT, key path
export function signInput(tx: Tx, index: number, kind: AccountKind, privateKey: Uint8Array, prevouts: Prevout[]): void
export function verifyInput(tx: Tx, index: number, prevouts: Prevout[]): boolean
```
`signInput`은 `tx.ins[index]`의 `scriptSig`·`witness`를 채운다. ECDSA는 low-S, DER + `0x01`. 탭루트는 트윅한 키로 64바이트 Schnorr(해시 타입 바이트 없음).

- [ ] **Step 1: 실패하는 테스트.**
  - 실제 체인 검증: 픽스처의 각 형식에 대해 `verifyInput(parseTx(raw), inputIndex, prevouts)`가 `true`. 서명 해시가 한 비트라도 틀리면 실패하므로 이것이 레거시·BIP143·BIP341 해시의 독립 검증이다. prevout value를 1 바꾸면 세그윗·탭루트는 `false`.
  - 왕복: Task 3 벡터 니모닉의 네 계정 키로, 입력 4개(형식별 하나)·출력 2개인 트랜잭션을 `signInput`으로 서명 → `verifyInput` 전부 `true` → `groestlcoinjs-lib`의 `Transaction.fromHex`가 파싱하고, 같은 입력에 대한 `hashForSignature`/`hashForWitnessV0`/`hashForWitnessV1` 값이 우리 `sighash*`와 같다.
  - 다른 키로 서명한 입력은 `verifyInput` `false`.
- [ ] **Step 2–4:** FAIL → 구현 → PASS. **Step 5:** Commit `feat(grs): signing for all four input types`.

### Task 6: 금액·결제 링크·코인 선택

**Files:** Create: `src/lib/grs/amount.ts`, `uri.ts`, `coinselect.ts` + tests

**Interfaces — Produces:**
```ts
// amount.ts
export function parseAmount(text: string): bigint | null     // GRS 소수 문자열 → 사토시. 잘못되면 null
export function formatAmount(sats: bigint): string           // '1.5', '0.00000001' — 뒤 0 제거, 천 단위 구분 없음
// uri.ts
export function buildPaymentUri(address: string, amount?: bigint): string          // groestlcoin:<addr>[?amount=1.5]
export function parsePaymentText(text: string): { address: string; amount?: bigint } // 주소 단독, groestlcoin: URI, https://…/pay#groestlcoin:… 모두. 주소 검증은 decodeAddress
export function buildShareLink(origin: string, address: string, amount?: bigint): string // `${origin}/pay#groestlcoin:…`
// coinselect.ts
export interface Utxo { txid: string; vout: number; value: bigint; script: Uint8Array; kind: AccountKind; chain: 0 | 1; index: number; height: number }
export const DUST = 546n
export class SendError extends Error { code: 'send.insufficient' | 'send.dust' | 'send.amount' }
export function selectCoins(args: { utxos: Utxo[]; destination: Uint8Array; amount: bigint | 'max'; feeRate: number; changeScript: Uint8Array }): { inputs: Utxo[]; outputs: TxOut[]; fee: bigint }
```
코인 선택: 큰 것부터 하나씩 더하다가 `amount + fee`를 넘으면 멈춘다. 수수료 = `ceil(vsize × feeRate)`, 입력 vsize는 p2wpkh 68 · p2tr 58 · p2sh-p2wpkh 91 · p2pkh 148, 출력은 `9 + script.length`, 오버헤드 11. 거스름돈이 `DUST` 미만이면 출력을 만들지 않고 수수료에 합친다. `'max'`는 전부 넣고 거스름돈 없음.

- [ ] **Step 1: 실패하는 테스트.**
  - Review Focus 1: `parseAmount` — `'1.5'`→`150000000n`, `'0.00000001'`→`1n`, `'.5'`→`50000000n`, `' 2 '`→`200000000n`; `'1,5'` `'1e3'` `'-1'` `''` `'0.000000001'` `'abc'` `'1.2.3'` `'0'` → `null`. `formatAmount(parseAmount(x))` 왕복.
  - Review Focus 2: `parsePaymentText('groestlcoin:<addr>?amount=1.5')` → 주소와 `150000000n`; `'GROESTLCOIN:<ADDR>'` 통과; 주소 단독 통과; `https://grs.gravex.app/pay#groestlcoin:<addr>` 통과; `bitcoin:bc1…` → `AddressError`; `amount=abc` → 주소만 돌려주고 amount 없음.
  - `selectCoins`: 정확한 수수료(손으로 계산한 기대값: p2wpkh 입력 1 + p2wpkh 출력 2, feeRate 1 → vsize `11+68+31+31=141` → fee `141n`); 거스름돈이 545가 되는 경우 출력 1개에 fee가 545 늘어남; 잔액 부족 → `send.insufficient`; `amount < DUST` → `send.dust`; `'max'` → 출력 1개, `amount = 합 - fee`; `'max'` 결과가 DUST 미만 → `send.insufficient`; 선택된 입력으로 실제 서명한 트랜잭션의 `vsize()`가 추정 vsize 이하(네 형식 섞어서).
- [ ] **Step 2–4:** FAIL → 구현 → PASS. **Step 5:** Commit `feat(grs): amounts, payment URIs, coin selection`.

### Task 7: 금고와 저장소

**Files:** Create: `src/lib/storage.ts`, `src/lib/vault.ts` + tests

**Interfaces — Produces:**
```ts
// storage.ts — IndexedDB 'grs-wallet' / store 'kv'
export const storage: { get<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void>; delete(key: string): Promise<void>; clear(): Promise<void> }
export class StorageError extends Error { code: 'storage.unavailable' }
// vault.ts
export interface VaultRecord { version: 1; kdf: { name: 'scrypt'; N: 131072; r: 8; p: 1 }; salt: string; nonce: string; ciphertext: string } // base64
export class VaultError extends Error { code: 'vault.wrongPassword' | 'vault.weakPassword' | 'vault.unsupported' }
export function encryptMnemonic(mnemonic: string, password: string): Promise<VaultRecord>
export function decryptMnemonic(record: VaultRecord, password: string): Promise<string>
```

- [ ] **Step 1: 실패하는 테스트** (`fake-indexeddb/auto`). 암복호화 왕복; 틀린 비밀번호 → `vault.wrongPassword`; 9자 비밀번호 → `vault.weakPassword`; 같은 입력으로 두 번 암호화하면 salt·nonce·ciphertext가 전부 다르다; `JSON.stringify(record)`에 니모닉의 어떤 단어도 없다; ciphertext 1바이트 변조 → `vault.wrongPassword`; `version: 2` → `vault.unsupported`; 유니코드 비밀번호(한글)는 NFKC 정규화 뒤 같은 키. `storage` set/get/delete 왕복; `indexedDB`를 지운 환경에서 `storage.unavailable`.
- [ ] **Step 2–4:** FAIL → 구현(scrypt는 `@noble/hashes/scrypt`의 `scryptAsync`, AES-GCM은 `crypto.subtle`) → PASS. 테스트에서는 KDF 파라미터를 주입할 수 있게 하되 기본값은 스펙 값이고, 기본값이 그 값임을 확인하는 테스트 하나를 둔다.
- [ ] **Step 5:** Commit `feat: encrypted vault and storage`.

### Task 8: Electrum 백엔드

**Files:** Create: `src/lib/backend/types.ts`, `electrum.ts` + test

**Interfaces — Produces:**
```ts
export type ConnectionStatus = 'connecting' | 'connected' | 'offline'
export interface ChainBackend {
  connect(): Promise<void>
  close(): void
  getHistory(script: Uint8Array): Promise<{ txid: string; height: number }[]>   // height <= 0: 미확정
  listUnspent(script: Uint8Array): Promise<{ txid: string; vout: number; value: bigint; height: number }[]>
  getTransaction(txid: string): Promise<Uint8Array>     // 받은 바이트의 txid가 요청과 다르면 BackendError('backend.badData')
  getBlockTime(height: number): Promise<number>         // 헤더 오프셋 68의 uint32 LE
  broadcast(raw: Uint8Array): Promise<string>           // 거부 시 BackendError('backend.rejected', 서버 메시지)
  relayFeeRate(): Promise<number>                       // sat/vB, 올림, 최소 1
  onNewBlock(cb: (height: number) => void): void
  onStatus(cb: (s: ConnectionStatus) => void): void
}
export class BackendError extends Error { code: 'backend.offline' | 'backend.timeout' | 'backend.badData' | 'backend.rejected'; detail?: string }
export const DEFAULT_SERVER = 'wss://electrum1.groestlcoin.org:50004'
export function createElectrumBackend(url: string, WebSocketCtor?: typeof WebSocket): ChainBackend
```
scripthash = `sha256(script)`를 뒤집은 hex. 요청 타임아웃 15초. 끊기면 1s→2s→4s…최대 30s 백오프로 재접속하고 헤더 구독을 다시 건다. 접속 직후 `server.version('grs-wallet', '1.4')`. 60초마다 `server.ping`.

- [ ] **Step 1: 실패하는 테스트** (가짜 WebSocket 클래스를 주입, vitest fake timers).
  - 각 메서드가 보내는 JSON-RPC 메서드·파라미터와 응답 변환(value → `bigint`, relayfee `0.00001` GRS/kB → `1`).
  - 동시에 보낸 요청 세 개가 뒤섞인 순서의 응답과 id로 맞춰진다.
  - Review Focus 5: txid가 다른 raw → `backend.badData`; 홀수 길이 hex → `backend.badData`; JSON이 아닌 프레임은 무시하고 살아 있다; 응답 없는 요청은 15초 뒤 `backend.timeout`; 서버 `error` 응답의 broadcast → `backend.rejected`에 메시지.
  - 소켓이 닫히면 `onStatus('offline')` → 타이머 진행 → 재접속 → `'connected'`, 헤더 재구독. 끊긴 동안의 요청은 `backend.offline`.
- [ ] **Step 2–4:** FAIL → 구현 → PASS.
- [ ] **Step 5:** 실제 서버 확인(자동 테스트 아님): `node`로 `createElectrumBackend(DEFAULT_SERVER)`에 붙어 `relayFeeRate()`와 새 블록 높이를 출력한다. 값을 커밋 메시지 본문에 적는다. Commit `feat: electrum websocket backend`.

### Task 9: 지갑 코어

**Files:** Create: `src/lib/wallet/discover.ts`, `send.ts`, `wallet.svelte.ts`, `src/lib/settings.svelte.ts` + tests

**Interfaces — Consumes:** Task 3·5·6·7·8. **Produces:**
```ts
// discover.ts
export interface HistoryItem { txid: string; height: number; time: number | null; delta: bigint }  // delta > 0 받음
export interface Snapshot { utxos: Utxo[]; history: HistoryItem[]; nextIndex: Record<AccountKind, { receive: number; change: number }>; confirmed: bigint; pending: bigint; syncedAt: number }
export function discover(backend: ChainBackend, xpubs: Record<AccountKind, string>): Promise<Snapshot>
// send.ts
export interface Draft { destination: string; amount: bigint; fee: bigint; total: bigint; inputs: Utxo[]; tx: Tx }   // 서명 전
export function buildDraft(args: { snapshot: Snapshot; xpubs: Record<AccountKind, string>; destination: string; amount: bigint | 'max'; feeRate: number }): Draft
export function signDraft(draft: Draft, seed: Uint8Array, prevTxs: Map<string, Tx>): Uint8Array
// settings.svelte.ts — localStorage(비밀 아님)
export const settings: { locale: 'ko' | 'en'; serverUrl: string }
// wallet.svelte.ts
export const wallet: {
  readonly phase: 'loading' | 'empty' | 'ready'       // empty: 금고 없음
  readonly connection: ConnectionStatus
  readonly snapshot: Snapshot | null
  readonly sending: boolean
  init(): Promise<void>
  create(mnemonic: string, password: string): Promise<void>      // 새 지갑·복구 공통. 기존 금고를 덮어쓴다
  receiveAddress(kind: AccountKind): string
  prepareSend(input: { destination: string; amount: bigint | 'max'; feeRate?: number }): Promise<Draft>
  send(draft: Draft, password: string): Promise<string>          // txid
  revealMnemonic(password: string): Promise<string>
  wipe(password: string): Promise<void>
  refresh(): Promise<void>
}
```
동작 규칙:
- `discover`: 계정 넷 × 체인 둘을, 연속 20개가 내역 없음일 때까지 훑는다. 내역의 트랜잭션은 전부 받아(`getTransaction`, 캐시) `delta` = 우리 스크립트로 가는 출력 합 − 우리 출력을 쓰는 입력 합. 지출 가능 UTXO = 확정된 것 + 미확정 중 우리 거스름돈 체인의 것. `pending` = 그 밖의 미확정 수신.
- 저장: `storage`에 `vault`(VaultRecord), `xpubs`, `snapshot`(오프라인 표시용). `bigint`·`Uint8Array`는 저장 시 문자열로 바꾼다.
- `prepareSend`: 수수료율 기본값은 `backend.relayFeeRate()`. 입력의 금액은 서버의 `listUnspent` 값이 아니라 받아서 txid를 검증한 이전 트랜잭션의 출력 값으로 다시 확인하고, 다르면 `backend.badData`.
- `send`: 비밀번호로 니모닉을 복호화 → 서명 → `verifyInput` 전부 `true` 확인 → `storage`에 `pendingBroadcast { txid, raw, outpoints }` 기록 → `broadcast` → 성공 시 기록 삭제·`refresh`. 시드와 키는 `finally`에서 0으로 덮는다.
- Review Focus 3: `sending` 중이거나 `pendingBroadcast`가 남아 있으면 `send`·`prepareSend`는 `SendError('send.inProgress')`. 연결이 끊겨 결과를 모르면 기록을 남겨 두고, 다음 `refresh`에서 `getTransaction(txid)`가 성공하면 전송된 것으로, 서버가 모른다고 하면 같은 raw를 다시 broadcast한다. 다른 탭과는 `navigator.locks.request('grs-wallet-send', { ifAvailable: true })`로 겹치지 않게 한다(잠금을 못 얻으면 `send.inProgress`).
- `SendError`의 code에 `'send.inProgress'`를 더한다(Task 6 파일 수정).

- [ ] **Step 1: 실패하는 테스트.** 메모리 안 가짜 `ChainBackend`(스크립트별 내역·UTXO·트랜잭션을 가진 작은 체인 모형)를 `discover.test.ts`에 만든다.
  - 빈 지갑: 조회 스크립트 수가 정확히 `4 × 2 × 20 = 160`, 잔액 0.
  - 받기 인덱스 0·1·25에 내역이 있으면 25까지 찾고 `nextIndex.receive`는 26.
  - 받은 것 하나, 보낸 것 하나(거스름돈 포함)의 `delta`·`confirmed`·`pending`이 손으로 계산한 값과 같다. 레거시 계정의 UTXO가 합계에 들어간다.
  - 남이 보낸 미확정 UTXO는 `utxos`에 없고 `pending`에 있다. 내 미확정 거스름돈은 `utxos`에 있다.
  - `buildDraft` → `signDraft` 결과가 `parseTx`되고 모든 입력이 `verifyInput` `true`, 거스름돈은 p2wpkh 체인 1의 `nextIndex.change` 주소.
  - `wallet.send`: 틀린 비밀번호 → `vault.wrongPassword`이고 broadcast 호출 0회; 연속 두 번 호출 → broadcast 1회, 두 번째는 `send.inProgress`; broadcast가 `backend.offline`으로 끝나면 `pendingBroadcast`가 남고, 다음 `refresh`에서 서버가 그 txid를 알면 기록이 지워진다; 서버가 UTXO 금액을 부풀려 주면 `prepareSend`가 `backend.badData`.
  - `create` 뒤 `storage`의 모든 값을 JSON으로 만든 문자열에 니모닉 단어·시드 hex가 없다.
- [ ] **Step 2–4:** FAIL → 구현 → PASS. **Step 5:** Commit `feat: wallet core (discovery, drafts, sending)`.

### Task 10: i18n

**Files:** Create: `src/lib/i18n/en.ts`, `ko.ts`, `translate.ts`, `parity.test.ts`, `hardcoded.test.ts`, `translate.test.ts`, `src/lib/i18n.svelte.ts`

**Interfaces — Produces:**
```ts
export type Locale = 'ko' | 'en'
export function translate(locale: Locale, key: string, params?: Record<string, string | number>): string  // 'send.title', {name} 치환, 없는 키는 키 그대로
export function hasKey(key: string): boolean
export const i18n: { readonly locale: Locale; setLocale(l: Locale): void; t(key: string, params?): string; error(code: unknown): string; amount(sats: bigint): string; dateTime(unixSeconds: number): string }
```
`en.ts`가 타입 원본(`export const en = {…} as const`), `ko.ts`는 `satisfies Dictionary`. 첫 로케일: `settings.locale` 저장값 → `navigator.language`가 `ko`로 시작하면 `ko` → `en`. `i18n.error(code)`는 `errors.<code>`가 없으면 `errors.unknown`. 사전에는 지금까지의 모든 오류 코드(`address.*`, `mnemonic.*`, `send.*`, `vault.*`, `backend.*`, `storage.*`)가 `errors.` 아래 있어야 한다.

- [ ] **Step 1: 실패하는 테스트.** parity: 두 사전의 키 집합이 같고 빈 문자열이 없다. translate: 치환, 없는 키. hardcoded: `src/**/*.svelte`의 마크업 텍스트 노드와 `placeholder`/`aria-label`/`title`/`alt` 속성에 한글 또는 3글자 이상 영어 단어 리터럴이 있으면 실패(허용 목록: `GRS`, 니모닉 단어를 그리는 컴포넌트). 오류 코드 전수: 소스에서 `code: '…'` 유니온에 나오는 모든 코드가 `errors.` 아래 있다.
- [ ] **Step 2–4:** FAIL → 구현 → PASS. **Step 5:** Commit `feat: ko/en i18n`.

### Task 11: 모달·토스트

**Files:** Create: `src/lib/modal.svelte.ts`, `toast.svelte.ts`, `components/ModalProvider.svelte`, `ToastProvider.svelte`, `components/modals/ModalAlert.svelte`, `ModalConfirm.svelte`, `ModalPassword.svelte`, `components/ui/Button.svelte`, `Field.svelte` + `modal.test.ts`, `toast.test.ts`; Modify: `src/routes/+layout.svelte`

**Interfaces — Produces:**
```ts
// modal.svelte.ts
export interface ModalOptions { preventCloseOnClickBackdrop?: boolean; preventCloseOnEscape?: boolean }
export const modal: {
  stack: { id: string; component: Component<any>; props: Record<string, unknown>; options: ModalOptions; resolve(v: unknown): void }[]
  show<T = unknown>(component: Component<any>, props?: Record<string, unknown>, options?: ModalOptions): Promise<T | undefined>  // 닫기만 하면 undefined
  alert(message: string | { title?: string; message: string }): Promise<void>
  confirm(options: { title?: string; message?: string; confirmText?: string; cancelText?: string; danger?: boolean }): Promise<boolean>
  password(options?: { title?: string; message?: string }): Promise<string | null>   // 배경 클릭으로 안 닫힘
  close(id: string): void
}
// toast.svelte.ts
export const toast: { items: { id: string; text: string; type: 'success' | 'info' | 'error' | 'warning' }[]; success(t: string): string; error(t: string): string; info(t: string): string; warning(t: string): string; dismiss(id: string): void }
```
모달 컴포넌트는 `close: (value?: unknown) => void` prop을 받는다. `ModalProvider`는 루트 `+layout.svelte`에 한 번만 놓는다. 화면 폭 `< 640px`이면 아래 시트(상단 손잡이를 80px 넘게 끌어내리면 닫힘, `preventCloseOnClickBackdrop`인 모달은 끌어내려도 안 닫힘), 그 이상이면 가운데 카드(최대 폭 28rem). 맨 위 모달만 Escape·배경 클릭·뒤로 가기를 받는다. 열 때 `history.pushState`, 뒤로 가기(`popstate`)로 닫힘. 열릴 때 이전 포커스를 기억하고 닫히면 되돌린다. 포커스는 모달 안에 가둔다. `role="dialog"` `aria-modal="true"`. 토스트 기본 3초, 상단, `role="status"`.

- [ ] **Step 1: 실패하는 테스트.** `modal.show`가 스택에 쌓이고 `resolve(v)`가 Promise를 풀며 스택에서 빠진다; 두 겹일 때 `close`는 지정한 것만 닫는다; `confirm`은 `true`가 아닌 모든 값에 `false`; `password`는 문자열이 아니면 `null`. 토스트는 fake timer 3초 뒤 사라진다.
- [ ] **Step 2–4:** FAIL → 구현 → PASS. `npm run dev`에서 임시 버튼으로 시트/카드 전환, Escape, 뒤로 가기, 포커스 복귀를 눈으로 확인한 뒤 임시 버튼을 지운다.
- [ ] **Step 5:** Commit `feat(ui): imperative modal and toast system`.

### Task 12: 온보딩

**Files:** Create: `components/onboarding/Welcome.svelte`, `Create.svelte`, `Restore.svelte`, `components/ui/MnemonicGrid.svelte`; Modify: `src/routes/+page.svelte`, 사전

**Interfaces — Consumes:** `wallet.phase`, `wallet.create`, `generateMnemonic`, `parseMnemonic`, `i18n`, `toast`.

`+page.svelte`: `wallet.phase`가 `loading`이면 빈 화면, `empty`면 온보딩, `ready`면 홈(Task 13).
- Welcome: 한 줄 소개와 버튼 둘("새 지갑", "복구"), 언어 전환.
- Create: ① 12단어 표(번호 붙은 4×3) + "종이에 적어 두라. 비밀번호를 잊거나 기기를 잃으면 이 12단어로만 되찾을 수 있다" 경고 + 체크박스 "적어 두었다" → ② 무작위 3개 위치의 단어를 입력해 확인(틀리면 그 칸만 표시) → ③ 비밀번호 두 번(10자 미만·불일치는 칸 아래 표시) → `wallet.create`. 니모닉은 컴포넌트 지역 상태에만 두고, 화면을 떠나면 버린다. 복사 버튼은 두지 않는다.
- Restore: 큰 입력란 하나(붙여넣기 가능, `autocomplete="off" autocapitalize="none" spellcheck="false"`), 입력 중 실시간으로 `parseMnemonic` 오류를 번역해 표시 → 비밀번호 두 번 → `wallet.create`. 이미 지갑이 있는 상태에서 설정을 통해 들어온 경우 "기존 지갑을 덮어쓴다" `modal.confirm({ danger: true })`.
- scrypt가 도는 동안 버튼은 비활성 + 진행 표시.

- [ ] **Step 1:** `Create`의 순수 부분을 `onboarding/quiz.ts`로 뺀다: `pickQuizPositions(rng): number[]`(서로 다른 3개, 오름차순), `checkQuiz(mnemonic, positions, answers): boolean[]`. 실패하는 테스트 → 구현 → PASS.
- [ ] **Step 2:** 세 컴포넌트를 만들고 사전 키를 더한다. `npm run test`(hardcoded·parity 포함) PASS.
- [ ] **Step 3:** `npm run dev`에서 새 지갑 만들기와 벡터 니모닉 복구를 끝까지 해 본다. 새로고침 뒤 `ready`로 돌아오는지, DevTools의 IndexedDB에 니모닉 단어가 없는지 확인한다.
- [ ] **Step 4:** Commit `feat(ui): onboarding (create and restore)`.

### Task 13: 홈과 받기

**Files:** Create: `components/Home.svelte`, `components/ui/Qr.svelte`, `components/modals/ModalReceive.svelte`, `ModalTxDetail.svelte`; Modify: `+page.svelte`, 사전

**Interfaces — Consumes:** `wallet.snapshot`, `wallet.connection`, `wallet.receiveAddress`, `buildPaymentUri`, `buildShareLink`, `RECEIVE_KINDS`, `modal`, `toast`, `i18n`.

- Home(세로 전체 높이 flex 열): 상단에 연결 상태 한 줄(`connected`면 숨김, `connecting`·`offline`이면 표시)과 설정 버튼. 가운데 큰 잔액(`i18n.amount` + `GRS`), `pending > 0`이면 아래 작게 "받는 중 +x". 그 아래 스크롤되는 내역: 방향 아이콘, `±금액`, 시각 또는 "확인 대기". 비었으면 "아직 거래가 없다 — 받기를 눌러 시작". 항목을 누르면 `ModalTxDetail`(txid 복사, 확인 수, 금액). 화면 맨 아래 고정(`safe-area-inset-bottom` 반영): 받기·보내기 두 버튼(같은 크기, 한 줄, 높이 56px 이상). 새 블록·탭 복귀(`visibilitychange`) 시 `wallet.refresh()`.
- ModalReceive: 열리면 바로 QR(`qr` 패키지로 SVG, 내용은 `buildPaymentUri`) + 주소(4글자씩 끊어 표시). QR이나 주소를 누르면 주소 복사 + `toast`. "공유"(`navigator.share`가 있으면 공유, 없으면 링크 복사 — `buildShareLink(location.origin, …)`). "옵션"을 펼치면 "금액 요청" 입력과 형식 선택기 세 칸(`RECEIVE_KINDS` 순서, 라벨은 사전: 기본 / 탭루트 / 호환). 기본은 p2wpkh, 옵션은 접힌 상태.

- [ ] **Step 1:** `Qr.svelte`를 만들고 테스트: 렌더한 SVG를 `qr`의 디코더로 읽으면 넣은 문자열이 나온다.
- [ ] **Step 2:** 나머지 컴포넌트와 사전 키. `npm run test` PASS.
- [ ] **Step 3:** `npm run dev`에서 벡터 니모닉 지갑으로 확인: 잔액 0, 받기 시트의 주소가 Task 3 테스트의 `chain 0 index 0` 주소와 같고 형식을 바꾸면 접두어가 바뀐다. 390px 폭에서 스크린샷을 찍어 PR에 붙인다.
- [ ] **Step 4:** Commit `feat(ui): home and receive`.

### Task 14: 보내기

**Files:** Create: `components/modals/ModalSend.svelte`, `components/ui/QrScanner.svelte`, `components/ui/Keypad.svelte`, `src/routes/pay/+page.svelte`; Modify: `Home.svelte`, 사전

**Interfaces — Consumes:** `wallet.prepareSend`, `wallet.send`, `parsePaymentText`, `parseAmount`, `modal.password`, `toast`, `i18n.error`.

- ModalSend(배경 클릭으로 안 닫힘), 한 시트 안의 세 단계. 한 단계에 할 일 하나:
  - 받는 사람: 열리면 바로 `QrScanner`가 켜진다. 그 아래 "붙여넣기"(`navigator.clipboard.readText`) 버튼과 "주소 직접 입력"(누르면 입력란이 펼쳐진다). 카메라가 없거나 거부되면 스캐너 자리에 안내 한 줄과 입력란을 바로 보인다. 스캔·붙여넣기·입력 값은 모두 `parsePaymentText`로 풀고, 유효하면 자동으로 다음 단계로 간다(금액이 들어 있으면 확인 단계로 바로). 틀리면 그 자리에 오류.
  - 금액: 큰 숫자 표시 + `Keypad`(0–9, 소수점, 지우기; 물리 키보드 입력도 받는다) + "전액" 버튼, 아래 한 줄 "수수료 약 x GRS". "고급"을 펼치면 sat/vB 입력(정수 1 이상). 값이 바뀔 때마다 300ms 디바운스로 `prepareSend`를 불러 오류를 숫자 아래 표시하고, 오류가 없을 때만 "다음"이 켜진다. 위쪽에 받는 주소 요약(앞뒤 8글자)과 "바꾸기".
  - 확인: 받는 주소(전체), 금액, 수수료, 합계. "보내기" → `modal.password()` → `wallet.send` → 성공하면 시트를 닫고 `toast.success`, 실패하면 확인 단계에 남아 `i18n.error(code)`(`backend.rejected`는 서버 메시지를 함께).
  - `wallet.connection !== 'connected'`면 "다음" 비활성 + 이유 한 줄.
- QrScanner: `getUserMedia({ video: { facingMode: 'environment' } })` + `qr` 디코더로 프레임 판독(판독 성공 시 한 번만 `onscan(text)`), 언마운트·단계 이동 시 트랙을 멈춘다. 권한 거부·카메라 없음은 `errors.camera.*`로 `onerror(code)`.
- `components/ui/Keypad.svelte`: `value: string`(bindable) — 소수점은 하나, 소수 자릿수는 8까지, 앞자리 0 중복 금지. 이 규칙은 `modals/sendForm.ts`의 `keypadPress(value: string, key: string): string`에 두고 테스트한다(`'0'+'0'→'0'`, `'1.'+'.'→'1.'`, 소수 8자리에서 숫자 무시, `'back'`은 한 글자 삭제).
- `/pay`: `location.hash`의 `groestlcoin:` URI를 읽어, 지갑이 `ready`면 홈으로 가서 그 값으로 ModalSend를 열고, `empty`면 온보딩 뒤에 연다(값은 `sessionStorage`). 해시가 잘못되면 홈으로 가고 `toast.error`.

- [ ] **Step 1:** 입력 단계의 판단을 `modals/sendForm.ts`로 뺀다: `validateSendForm({ addressText, amountText, isMax, feeRateText }): { destination?: string; amount?: bigint | 'max'; feeRate?: number; errors: { address?: string; amount?: string; feeRate?: string } }`. 실패하는 테스트(Review Focus 1·2의 입력을 전부, feeRate `'0'` `'1.5'` `'-1'` → 오류) → 구현 → PASS.
- [ ] **Step 2:** 컴포넌트·라우트·사전. `npm run test` PASS.
- [ ] **Step 3:** `npm run dev`에서 잔액 없는 지갑으로: 잘못된 주소·금액의 오류 표시, 잔액 부족 표시, `/pay#groestlcoin:<주소>?amount=0.1`이 시트를 채우는지 확인. (실제 전송은 Task 18.)
- [ ] **Step 4:** Commit `feat(ui): send flow, QR scan, pay links`.

### Task 15: 설정

**Files:** Create: `components/modals/ModalSettings.svelte`, `ModalMnemonic.svelte`; Modify: `Home.svelte`, 사전

- 언어(한국어 / English) — 즉시 바뀐다.
- 서버 주소: 입력 + "저장". `wss://`로 시작하지 않으면 거부. 저장 전에 그 주소로 접속해 `server.version`이 오는지 5초 안에 확인하고, 실패하면 저장하지 않는다. "기본값으로" 버튼.
- 니모닉 보기: `modal.password()` → `wallet.revealMnemonic` → `ModalMnemonic`(배경·Escape로 안 닫힘, "닫기" 버튼만, 닫으면 지역 상태를 버린다).
- 다른 니모닉으로 복구: 온보딩 Restore로(덮어쓰기 확인 포함).
- 지갑 삭제: `modal.confirm({ danger: true })` → `modal.password()` → `wallet.wipe` → 온보딩.
- 맨 아래: 버전(`package.json`), 소스 링크.

- [ ] **Step 1:** 서버 주소 검증 `validateServerUrl(text): string | null`의 실패하는 테스트(`ws://` 거부, `wss://host:port` 통과, 공백 제거, `https://` 거부) → 구현 → PASS.
- [ ] **Step 2:** 컴포넌트·사전, `npm run test` PASS, `npm run dev`에서 각 항목 확인.
- [ ] **Step 3:** Commit `feat(ui): settings`.

### Task 16: PWA·배포

**Files:** Create: `static/manifest.webmanifest`, `static/icon-192.png`, `icon-512.png`, `icon.svg`, `src/service-worker.ts`, `deploy/deploy.sh`, `deploy/deploy.env.example`; Modify: `src/app.html`, `package.json`, `AGENTS.md`, `.gitignore`

- 매니페스트: `name` "GRS Wallet", `display: standalone`, `start_url: /`, 테마색은 `app.css`의 배경색.
- 서비스 워커: 빌드 산출물(`$service-worker`의 `build`, `files`)만 프리캐시. 네트워크 요청을 가로채는 것은 같은 출처 GET뿐. 새 버전이 설치되면 `toast.info`로 "새 버전 — 새로고침" 안내(자동 새로고침 안 함: 보내기 도중일 수 있다).
- `deploy/deploy.sh`: `set -euo pipefail`; `git status --porcelain`이 비어 있고 `HEAD`가 `origin/main`과 같은지 확인(아니면 중단); `npm ci && npm run test && npm run check && npm run build`; `SITE_BUCKET`(필수)·`SITE_DISTRIBUTION_ID`(선택)를 환경 또는 `.env.deploy`에서 읽어 `build/`를 S3에 동기화(`_app/immutable/`은 `public,max-age=31536000,immutable`, 나머지는 `no-cache`, HTML을 마지막에); 배포 ID가 있으면 CloudFront 무효화; 끝에 `curl -fsS https://grs.gravex.app/ | grep -q '<title>'`. `npm run deploy`로 부른다. `.env.deploy`는 `.gitignore`.
- 인프라(코드 밖, 한 번): S3 버킷, CloudFront 배포(없는 경로는 `/200.html`을 200으로 돌려주는 오류 응답 설정, 응답 헤더 정책에 `Strict-Transport-Security`·`X-Content-Type-Options`·`Referrer-Policy: no-referrer`·`X-Frame-Options: DENY`), `grs.gravex.app` 인증서와 DNS. 기존 `gravex.app` 배포의 설정을 `aws cloudfront get-distribution-config`로 읽어 같은 방식으로 만든다. **리소스를 만들기 전에 만들 목록을 사용자에게 보여 주고 확인받는다.** 버킷 이름·배포 ID는 레포에 커밋하지 않는다.

- [ ] **Step 1:** 매니페스트·아이콘·서비스 워커. `npm run build && npm run preview`에서 Lighthouse의 "installable" 통과, 오프라인으로 바꾸고 새로고침해도 앱 셸이 뜨고 "오프라인" 상태 줄이 보이는지 확인.
- [ ] **Step 2:** `build/200.html`의 CSP 메타 태그가 Task 1의 지시문을 담고 있고, 미리보기에서 콘솔에 CSP 위반이 없는지 확인.
- [ ] **Step 3:** `deploy.sh`를 쓰고 `bash -n`과 `shellcheck`(있으면)를 통과시킨다. `SITE_BUCKET` 없이 실행하면 설명과 함께 실패하는지 확인.
- [ ] **Step 4:** Commit `feat: PWA shell and deploy script`. PR을 올린다(여기까지가 하나의 PR이어도 되고 태스크별이어도 된다).
- [ ] **Step 5:** 인프라 목록을 사용자에게 확인받아 만든 뒤, main에 머지하고 `npm run deploy`. `https://grs.gravex.app/`이 열리는지, 응답 헤더가 위와 같은지 `curl -sI`로 확인.

### Task 17: 검증 가능한 빌드

**Files:** Create: `.nvmrc`, `scripts/make-release.mjs`, `scripts/verify-deployment.mjs`, `scripts/release-manifest.mjs`(+ test), `SECURITY.md`; Modify: `svelte.config.js`, `package.json`, `deploy/deploy.sh`, `src/service-worker.ts`, `components/modals/ModalSettings.svelte`, `README.md`, `AGENTS.md`, 사전

**Interfaces — Produces:**
```ts
// scripts/release-manifest.mjs
export function buildManifest(dir: string, meta: { commit: string; tag: string }): { commit: string; tag: string; files: Record<string, string> } // 경로(정렬) → sha256 hex, release.json 자신은 제외
export function diffManifests(expected, actual): { missing: string[]; extra: string[]; changed: string[] }
```
- `svelte.config.js`: `kit.version.name`을 `git rev-parse HEAD` 값으로(작업 트리가 더럽으면 `-dirty`를 붙인다). 앱은 `$app/environment`의 `version`으로 커밋을 안다.
- `.nvmrc`와 `package.json`의 `engines.node`를 지금 쓰는 Node의 정확한 버전으로 고정한다.
- `scripts/make-release.mjs`: `build/release.json`을 쓴다. 이어서 단일 파일 빌드(`BUNDLE=inline` 환경변수일 때 `kit.output.bundleStrategy: 'inline'`, 서비스 워커 등록 없음, 출력 `build-inline/`)를 만들어 `dist/grs-wallet-<tag>.html`과 `dist/SHA256SUMS`를 쓴다. SvelteKit 문서에서 `bundleStrategy: 'inline'`의 현재 동작과 제약(해시 라우팅 필요 여부 등)을 먼저 확인한다. 단일 파일에서 `/pay` 경로가 안 되면 단일 파일 빌드에서는 그 기능을 빼고 README에 적는다.
- `deploy/deploy.sh`: `HEAD`에 `v*` 태그가 정확히 붙어 있지 않으면 중단. 빌드 뒤 `make-release` → S3 동기화(`release.json`은 `no-cache`) → `gh release create <tag> build/release.json dist/*`(이미 있으면 `gh release upload --clobber`) → 끝에 `npm run verify-deployment`.
- `scripts/verify-deployment.mjs [origin=https://grs.gravex.app]`: `<origin>/release.json`을 받는다 → 그 `commit`을 임시 디렉터리에 `git worktree add --detach` → `npm ci && npm run build` → 로컬 `buildManifest`와 원격 `release.json`을 `diffManifests` → 원격 선언의 **모든 파일을 실제로 내려받아** 해시를 선언과 대조 → `/`와 `/200.html`이 같은 바이트인지 확인. 차이가 있으면 파일 목록을 출력하고 종료 코드 1. 임시 worktree는 지운다.
- 서비스 워커·설정: 새 버전 안내 토스트에 커밋 앞 7자를 넣는다. 설정 맨 아래 "버전" 줄을 `v<semver> · <commit 7자>`로 하고, 누르면 그 커밋의 GitHub 페이지와 Release로 가는 링크 두 개와 "직접 확인하는 법"(README 해당 절) 링크를 보여 준다.
- `SECURITY.md`(영어, README에서 링크; README에는 한국어 요약 절도 둔다): 스펙 "검증 가능성" 절의 한계와 위협 모델, 검증 방법 세 가지(스크립트, 단일 파일 + 해시, 직접 빌드), 취약점 제보는 `admin@gravex.app`.

- [ ] **Step 1: 실패하는 테스트** (`release-manifest.test.mjs`): 임시 디렉터리의 파일 세 개에 대해 해시가 `node:crypto`로 따로 계산한 값과 같고 키가 정렬돼 있다; `release.json`은 제외된다; `diffManifests`가 빠진 것·남는 것·바뀐 것을 각각 잡는다.
- [ ] **Step 2:** FAIL → 구현 → PASS.
- [ ] **Step 3: 재현성 확인.** 깨끗한 클론 두 개(서로 다른 경로)에서 같은 커밋을 `npm ci && npm run build` 하고 `buildManifest` 결과가 완전히 같은지 비교한다. 다르면 다른 파일을 `diff`해 원인(시각, 경로, 순서)을 없앨 때까지 고친다. 단일 파일 빌드도 같은 방식으로 확인한다.
- [ ] **Step 4: 변조 탐지 확인.** `npm run preview`로 띄운 로컬 빌드에 대해 `verify-deployment http://localhost:4173`이 통과한다. `build/`의 JS 한 바이트를 바꾸면 그 파일을 지목하며 실패하고, `release.json`의 해시를 그에 맞춰 고쳐도(로컬 재빌드와 달라서) 실패한다.
- [ ] **Step 5:** `SECURITY.md`·README·설정 화면·사전. `npm run test && npm run check` PASS.
- [ ] **Step 6:** Commit `feat: reproducible build, release manifest, deployment verifier`. 머지 뒤 `v0.1.0` 태그를 붙여 `npm run deploy`. 배포된 사이트에 대해 `npm run verify-deployment`가 통과하고, Release에 `release.json`·단일 HTML·`SHA256SUMS`가 붙어 있는지 확인한다.

### Task 18: 메인넷 검증과 공개

사용자가 기존 지갑에서 소액을 보내 주어야 하는 단계다. 결과(성공/실패와 관찰)만 PR 설명에 적고, 주소·txid는 적지 않는다.

- [ ] **Step 1:** Task 17 뒤 다시 배포된 사이트에서 `npm run verify-deployment`가 통과하는지 확인하고, 새 지갑을 만든다. 세 형식(`TAPROOT_RECEIVE`가 `false`면 두 형식) 주소 각각으로 소액을 받는다. 미확정 → 확정 표시, 잔액 합계, 내역의 금액·시각을 블록 탐색기와 대조한다.
- [ ] **Step 2:** 형식별 UTXO가 각각 입력으로 쓰이도록 세 번 보낸다(전액 보내기를 형식별 잔액에 맞춰 쓰거나, 큰 것부터 선택되는 점을 이용). 각 트랜잭션이 블록에 들어가는지 확인한다. 하나는 레거시 `F…` 주소로 보낸다.
- [ ] **Step 3:** `TAPROOT_RECEIVE`가 `false`였다면: 소액을 p2tr 주소로 **자기 자신에게** 보내고 다시 지출해 본다(주소는 테스트 빌드나 콘솔에서 `deriveOutput`으로 얻는다). 지출이 블록에 들어가면 `true`로 바꾸는 PR을 올린다. 거부되면 `false`로 두고 스펙의 탭루트 항목에 결과를 적는다.
- [ ] **Step 4:** 레거시 복구: 테스트용 새 니모닉의 `m/44'/17'/0'/0/0` 주소로 소액을 보낸 뒤, 다른 브라우저 프로필에서 그 니모닉을 복구해 잔액이 보이고 지출되는지 확인한다.
- [ ] **Step 5:** 다른 기기(휴대폰)에서 받기 QR을 스캔해 보내기 시트에 주소·금액이 채워지는지, 공유 링크가 `/pay`로 열려 같은 결과가 되는지 확인한다. 휴대폰 홈 화면에 설치해 연다.
- [ ] **Step 6:** 전송 직후 네트워크를 끊었다 붙여, 같은 트랜잭션이 한 번만 나갔는지 확인한다.
- [ ] **Step 7:** 실패한 항목이 있으면 `superpowers:systematic-debugging`으로 고치고 해당 단계를 다시 한다. 전부 통과하면 README에 사이트 주소를 적고, 사용자에게 결과를 보고한다. 이 보고 전에는 시험용 소액 외의 코인을 넣지 말라고 안내한다.
