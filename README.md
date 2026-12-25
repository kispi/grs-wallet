# Gravex Wallet

A non-custodial web wallet for Groestlcoin (GRS), Bitcoin (BTC), Litecoin (LTC) and Dogecoin (DOGE): one recovery phrase and one password, four coins. It is a static single-page app: there is no server component, and the browser talks to Electrum servers over WebSocket. Whoever runs a server can see which addresses your wallet asks it about. The default GRS server is a relay run by the operator of the hosted site; the default BTC, LTC and DOGE servers are public servers run by third parties. You can set your own `wss://` server per coin in the settings. Details: [SECURITY.md](SECURITY.md).

## Coins

| Coin | Receive addresses | Also found and spendable | Derivation (account 0) |
| --- | --- | --- | --- |
| GRS | `grs1q…`, `3…` | `grs1p…`, `F…` | `m/84'·86'·49'·44'/17'/0'` |
| BTC | `bc1q…`, `3…` | `bc1p…`, `1…` | `m/84'·86'·49'·44'/0'/0'` |
| LTC | `ltc1q…`, `M…` | `ltc1p…`, `L…` | `m/84'·86'·49'·44'/2'/0'` |
| DOGE | `D…` | none | `m/44'/3'/0'` |

- Payments to taproot addresses are possible on BTC and LTC.
- Litecoin's old `3…` addresses are refused (they cannot be told apart from Bitcoin addresses), and so are MWEB (`ltcmweb1…`) addresses. Coins received through MWEB are not shown.
- A wallet created by an earlier version holds GRS only until you turn the other coins on (it asks for your password once).

## Run

```sh
npm install
npm run dev        # development server
npm run test       # unit tests
npm run check      # type and Svelte checks
npm run build      # static build into build/ (SPA fallback: 200.html)
```

Requires the exact Node version in `.nvmrc` (currently 24.19.0, npm 11) so that builds are reproducible.

## Your keys never leave the browser

Keys are generated, encrypted and used only in your browser. The recovery phrase, seed, private keys and password are never sent anywhere, and nothing sensitive is stored in plain text: the vault on disk is encrypted with a key derived from your password (scrypt, AES-256-GCM). The app ships no analytics, no third-party scripts and no external fonts, and a strict Content-Security-Policy restricts what the page can load or connect to.

Because the wallet is non-custodial, nobody can recover your funds or reset your password. Back up your recovery phrase and keep it offline.

## If the app is stuck on an old version

The app installs a service worker so it opens offline. A new version is applied when you open the app: if one is ready in the first seconds, before you have done anything, the app switches to it and reloads once by itself. If it arrives while you are using the app, a banner offers a Reload button and nothing reloads until you press it. If the app still shows an old version, or looks broken after an update, clear it in your browser: open the site settings for this address, clear the site data (storage and cache) and remove the service worker (in desktop browsers: developer tools, Application, Service Workers, Unregister), then reload. Your wallet is stored in the same site data, so make sure your recovery phrase is backed up before clearing it; clearing only the cache and the service worker keeps the wallet.

## Verify what is deployed

A web wallet downloads its code every time you use it, so you should be able to check that the code on the site is the code in this repository. The build is reproducible (no timestamps, random values or absolute paths; the version string is the commit SHA), and every deployment publishes `/release.json` (commit, tag, SHA-256 of every file), also attached to the matching GitHub Release.

```sh
nvm use
npm ci
npm run verify-deployment            # rebuilds the deployed commit and compares it with what the site serves
```

Other ways, and the honest limits of all of them, are in [SECURITY.md](SECURITY.md): the single-file build (`grs-wallet-<tag>.html` with `SHA256SUMS` on each Release, which you open from disk so the server can no longer change it) and building it yourself. The check fetches, from the site, every file the build produces and compares the bytes; it cannot list files the site serves that the build does not contain, so those are not checked. It never trusts the tag in `release.json`: the tags your clone puts on the declared commit decide, and it fails if the site serves a release older than the newest `v*` tag in your clone (rollback). A check only proves what the server returned to that check, not what another visitor received. The settings screen shows the running commit with links to it. Vulnerabilities: admin@gravex.app.

The single-file build routes by `#`, has no service worker, and web payment links (`/pay`) do not apply to it (`index.html#/pay#groestlcoin:…` works). Releases are made by `npm run deploy` from a pushed `v*` tag; `npm run make-release` writes `build/release.json`, `dist/grs-wallet-<tag>.html` and `dist/SHA256SUMS`.

Self-hosting: `deploy/infra.yml` is a CloudFormation template for the hosting stack (private S3 bucket, CloudFront with the required security headers and error mapping). The Route 53 alias records are not part of it.

## Logos

The Gravex Wallet mark and the BTC, LTC and DOGE marks are this project's own drawings.

The Groestlcoin logo belongs to the Groestlcoin project (artwork from [github.com/Groestlcoin/groestlcoin](https://github.com/Groestlcoin/groestlcoin), an MIT-licensed project). This wallet is an independent project and is not affiliated with or endorsed by it.

## 한국어 요약

- 키는 브라우저 안에서만 만들고 쓰며, 서버는 코드를 내려줄 뿐이에요. 다만 웹 앱은 코드가 방문할 때마다 서버에서 오기 때문에 백도어가 없다고 증명할 수는 없어요. 확인한 사람이 그 순간 받은 파일만 보증돼요.
- 빌드는 재현 가능해요(같은 커밋, 같은 Node 버전이면 바이트까지 같아요). 배포할 때마다 `/release.json`(커밋과 파일별 SHA-256)을 공개하고 GitHub Release에도 붙여요.
- `npm run verify-deployment`는 배포된 커밋을 직접 빌드해서 사이트가 내려주는 모든 파일과 대조해요.
- 서버를 믿고 싶지 않다면 Release의 단일 HTML 파일(`grs-wallet-<태그>.html`)과 `SHA256SUMS`를 받아 해시를 확인한 뒤 디스크에서 열어요. 직접 빌드해도 돼요. 단일 파일은 `file://`로 열기 때문에 브라우저에 따라 저장소 제약이 있고 결제 링크(`/pay`)는 지원하지 않아요. 자세한 한계는 [SECURITY.md](SECURITY.md)를 보세요.
- GRS·BTC·LTC·DOGE를 복구 문구 하나로 써요. BTC·LTC·DOGE의 기본 서버는 제3자가 운영해서, 그 서버는 조회한 주소를 볼 수 있어요. 설정에서 코인마다 서버를 바꿀 수 있어요.
- 큰 금액은 하드웨어·오프라인 지갑에 두세요. 취약점 제보는 admin@gravex.app 로 보내 주세요.
