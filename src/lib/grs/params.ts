/** Groestlcoin mainnet constants. */
export const GRS = { hrp: 'grs', coinType: 17, p2pkh: 36, p2sh: 5 } as const;

/**
 * Whether new receive addresses may be p2tr. False because no key-path taproot spend was found in the last
 * 30,000 mainnet blocks (see scripts/fetch-fixtures.mjs), so taproot activation is unconfirmed. Revisit in Task 18.
 */
export const TAPROOT_RECEIVE = false;
