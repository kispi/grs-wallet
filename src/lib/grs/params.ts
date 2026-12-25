/** Groestlcoin mainnet constants. `lib/chains.ts` builds the GRS chain from these. */
export const GRS = { hrp: 'grs', coinType: 17, p2pkh: 36, p2sh: 5 } as const;

/**
 * Block hash of mainnet block 0, in the usual (reversed) display order. Checked on 2026-12-11 against the default
 * server twice: its `server.features` genesis_hash, and the hash computed here from the header it returned for height 0.
 */
export const GENESIS_HASH = '00000ac5927c594d49cc0bdb81759d0da8297eb614683d3acb62f0703b639023';

/**
 * Whether new receive addresses may be p2tr. False because no key-path taproot spend was found in the last
 * 30,000 mainnet blocks (see scripts/fetch-fixtures.mjs), so taproot activation is unconfirmed. Revisit in Task 18.
 */
export const TAPROOT_RECEIVE = false;

/**
 * Whether the wallet may send to p2tr (`grs1p...`) addresses. False for the same reason as TAPROOT_RECEIVE: if taproot
 * is not active on mainnet, an output paying a witness v1 program is spendable by anyone, so funds sent there could be
 * taken. Flip both only after taproot activation is confirmed on Groestlcoin mainnet.
 */
export const TAPROOT_SEND = false;
