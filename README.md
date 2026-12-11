# GRS Wallet

A non-custodial web wallet for Groestlcoin (GRS). It is a static single-page app: there is no server component, and the browser talks to Electrum servers directly over WebSocket.

## Run

```sh
npm install
npm run dev        # development server
npm run test       # unit tests
npm run check      # type and Svelte checks
npm run build      # static build into build/ (SPA fallback: 200.html)
```

Requires Node 24 and npm.

## Your keys never leave the browser

Keys are generated, encrypted and used only in your browser. The recovery phrase, seed, private keys and password are never sent anywhere, and nothing sensitive is stored in plain text: the vault on disk is encrypted with a key derived from your password (scrypt, AES-256-GCM). The app ships no analytics, no third-party scripts and no external fonts, and a strict Content-Security-Policy restricts what the page can load or connect to.

Because the wallet is non-custodial, nobody can recover your funds or reset your password. Back up your recovery phrase and keep it offline.
