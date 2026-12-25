# Security

## Reporting a vulnerability

Email **admin@gravex.app**. Please do not open a public issue for a vulnerability that could put funds at risk, and give us a reasonable time to fix it before you publish. Include the version (settings screen, or `/release.json`) and steps to reproduce. There is no bug bounty.

## What this wallet is, and what it cannot promise

Gravex Wallet is a non-custodial web wallet for GRS, BTC, LTC and DOGE. Your recovery words are created and used in your browser; the vault stored on your device is encrypted with a key derived from your password (scrypt, AES-256-GCM). Nothing is sent to us: there is no server component, the browser talks to Electrum servers over WebSocket (see "Default servers" below), and the app ships no analytics, no third-party scripts and no external fonts.

**A web app cannot prove that it has no backdoor.** The code you run is downloaded from a server every time you open the site (or whenever the installed copy updates). A server that is compromised, or that is told to, can send different code to one visitor and the real code to everybody else. A hash comparison only vouches for the files that one check received at that moment; it says nothing about what a different visitor, or you a minute later, received. Everything below makes tampering easier to notice and gives you ways to not depend on the server, but none of it is a guarantee.

### Threat model

| Threat | Covered? |
| --- | --- |
| A bug in this code | Tests, a small dependency set, public source. Review is welcome. |
| A compromised or malicious web host serving different code | Not prevented. Detectable only if someone checks the files they were served (see below). Use the single-file build to avoid depending on it. |
| Browser extensions, malware or a keylogger on your device | Not covered. Anything that can read the page can read your recovery words and password. |
| A malicious Electrum server (or the relay in front of it) | It can see your addresses and balance and can withhold or lie about history. It can push the default fee up only to the coin's ceiling (GRS 20, BTC 200, LTC 50, DOGE 5,000 per vbyte); the fee is shown before you confirm. It cannot spend your coins; transactions are signed locally. |
| A stolen or lost device | The vault is encrypted, so a strong password matters. Your recovery words restore the wallet elsewhere. |
| Phishing sites with a look-alike address | Check the address bar. A bookmark of the real site helps. |

### Default servers

Each coin has its own connection, opened the first time you select the coin. Whoever runs the server you are connected to can see which addresses and transactions your wallet asks about for that coin, and your IP address, and it could lie or withhold data. It cannot sign or spend: keys never leave your browser.

| Coin | Built-in servers, in the order they are tried | Operator |
| --- | --- | --- |
| GRS | `wss://electrum-grs.gravex.app` | relay run by the operator of this site |
| BTC | `wss://electrum1.cipig.net:30000`, `wss://electrum2.cipig.net:30000`, `wss://fulcrum.grey.pw:50004` | third parties (cipig.net, grey.pw) |
| LTC | `wss://electrum1.cipig.net:30063`, `wss://electrum2.cipig.net:30063` | third party (cipig.net) |
| DOGE | `wss://electrum1.cipig.net:30060`, `wss://electrum2.cipig.net:30060` | third party (cipig.net) |

- We do not run or vouch for the third-party servers and do not know what they log. An operator that serves several of your coins can tie them together by your IP address.
- When a server cannot be reached (or drops the connection right away), the next one in the list is tried, so over time more than one operator may see the same addresses.
- To avoid this, set your own `wss://` Electrum server for a coin in the settings. Only that server is then used for the coin, and the choice is kept on your device.

The GRS relay exists because the public Groestlcoin Electrum servers cannot be used from a browser as they are: one has a self-signed certificate (browsers refuse it for `wss://`), the other had fallen behind the chain. The relay ends TLS with a normal certificate and forwards your Electrum requests to Groestlcoin's public Electrum servers (`electrum2.groestlcoin.org`, falling back to `electrum1.groestlcoin.org`). It does not store request contents, but like the upstream server it can see what your wallet asks about.

The "view in explorer" links open a third-party website (blockbook.groestlcoin.org, mempool.space, litecoinspace.org, dogechain.info) only when you press them; the app itself fetches nothing from them.

Prices come from CoinGecko, and from CoinPaprika for a coin CoinGecko has no current price for. The request is the same for every wallet (all coins, KRW and USD), so these services see your IP address but not your addresses, balances or which coins you hold. Prices are only displayed; no amount that is signed depends on them. Turning prices off in the settings stops the requests.

For large amounts use a hardware wallet or an offline wallet. Treat this wallet like cash in your pocket.

## Ways to verify what you are running

The settings screen shows the version and the commit the running build was made from, with links to that commit and release on GitHub.

### 1. The verification script (checks what the site serves now)

Every deployment publishes `/release.json` on the site and attaches the same file to the matching [GitHub Release](https://github.com/kispi/grs-wallet/releases). It names a commit and lists the SHA-256 of every file of the build.

```sh
git clone https://github.com/kispi/grs-wallet
cd grs-wallet
nvm use            # the exact Node version in .nvmrc
npm run verify-deployment                 # checks https://wallet.gravex.app
npm run verify-deployment -- https://example.org   # or another deployment
```

The script trusts the site for exactly two things: the commit id and the list of files. It refuses a commit that is not in your clone (after a `git fetch`) and says plainly if the commit is not on `main` or not a tagged release (`--allow-unreleased` overrides). It then builds that commit in a temporary worktree with `npm ci --ignore-scripts && npm run build` (no dependency install scripts run; the build does not need them and the output is byte-identical to a normal install), compares the build with the declaration, and fetches from the site every file the build produces, comparing the bytes. It also probes `/`, a random nonexistent path (both must answer with the same bytes as `200.html`; the host must map both 403 and 404 to `/200.html`) and `/index.html` (must be 403/404 or the shell). It exits with a non-zero status and lists the differing files if anything is off. Downloads are size-capped, time-limited and never follow a redirect to another origin.

Rollback: a compromised host could serve an older tagged build together with that build's genuine `release.json`. After fetching tags, the script never trusts the `tag` field of `release.json` (the host controls it). It asks your clone which release tags point at the declared commit: the declared tag must be one of them, a commit on `main` without a release tag is refused (`--allow-unreleased`), and the newest of the commit's tags must be the newest `v*` tag in your clone, otherwise it is a rollback and the script refuses (`--allow-older` if you really mean to check an old release). It cannot know about a release that your clone has not fetched yet, and only warns if the clone has no release tags at all.

What is not checked: the script cannot enumerate files the site serves that the build does not contain (for example an extra script a host adds under a path the app never loads). Only the files the build produces and the probes above are checked.

Limits: it proves that, when you ran it, your connection was served the declared files and that they are what the public commit builds to. It does not prove what other visitors get. It is only as trustworthy as the code of the clone you run it from. A byte-exact rebuild needs the same Node version as `.nvmrc` (the script warns if it differs).

### 2. The single-file build (does not depend on the server after download)

Each Release has `grs-wallet-<tag>.html`, the whole app in one file with every script and style inline, and `SHA256SUMS`.

```sh
sha256sum -c SHA256SUMS      # macOS: shasum -a 256 -c SHA256SUMS
```

The hash in `SHA256SUMS` is only as good as the place you got it from, so also rebuild the file yourself (method 3, which ends with `npm run make-release`) and compare. Then open the file from disk. From then on the server cannot change the code you run. This is the strongest option short of building it yourself.

Caveats, stated plainly:

- It is opened from a `file://` address. Chromium-based browsers treat it as a secure context, so WebCrypto works, and IndexedDB and WebSocket worked in our test with Chrome. Other browsers may behave differently: Safari and Firefox may restrict storage or WebCrypto for `file://` pages (we did not test them), and a browser may keep wallet data per file path, so moving or renaming the file can look like a new, empty wallet. Back up your recovery words and test with a small amount first. If storage is blocked, the wallet cannot save itself on that browser.
- It routes by `#`, has no service worker (no offline install, no update banner) and no manifest. Web payment links (`https://…/pay#groestlcoin:…`, or `bitcoin:`, `litecoin:`, `dogecoin:`) do not apply to a file; the form `index.html#/pay#groestlcoin:…` is accepted and only pre-fills the send sheet.
- Updating means downloading and checking the new file yourself.
- Hosting it on a web server is possible but then you are back to trusting that server.

### 3. Build it yourself

```sh
git clone https://github.com/kispi/grs-wallet
cd grs-wallet
git checkout v<version>
nvm use
npm ci
npm run build      # static site in build/
npm run make-release   # optional, needs the v* tag checked out: build/release.json and dist/ (single file + SHA256SUMS)
```

The build is reproducible: it contains no timestamps, random values or absolute paths, and its version string is the commit SHA. The same commit with the same Node version gives byte-identical files. Compare `build/` against `release.json` (`npm run verify-deployment` does this for you), or upload `build/` to a host you control. A build made from uncommitted changes carries a `-dirty` suffix and never matches a release.

## Other measures

- Runtime dependencies are few and pinned by the lockfile; there are no external scripts, fonts or analytics.
- A Content-Security-Policy limits what the page can load and connect to.
- Installed copies (service worker) run from the cached files. A new version is applied when the app is opened: if the browser has one ready within the first seconds of a launch, before you have opened a sheet, typed or left the Welcome screen, the app switches to it and reloads once, without asking. So the code you run is whatever the site served at that launch. A version that arrives while you are using the app waits behind a banner that names the new commit, and nothing reloads until you press Reload; a send in progress is never interrupted. The service worker file itself is fetched by the browser from the server, so none of this prevents a swap. If you want to pin a version, do not use the hosted site: build or open the single-file release, and use `npm run verify-deployment` to compare what the site serves with a commit you built yourself.
