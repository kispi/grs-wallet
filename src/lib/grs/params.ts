/** Groestlcoin mainnet constants. */
export const GRS = { hrp: 'grs', coinType: 17, p2pkh: 36, p2sh: 5 } as const;

/** Whether new receive addresses may be p2tr. A later task flips this once taproot spending ships. */
export const TAPROOT_RECEIVE = true;
