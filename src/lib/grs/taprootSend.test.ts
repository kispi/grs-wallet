import { CHAINS } from '../chains.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountXpub as accountXpubOn, deriveOutput as deriveOutputOn, type AccountKind, mnemonicToSeed } from './keys.js';

const GRS = CHAINS.grs;
const accountXpub = (seed: Uint8Array, kind: AccountKind) => accountXpubOn(GRS, seed, kind);
const deriveOutput = (xpub: string | undefined, kind: AccountKind, branch: 0 | 1, index: number) =>
	deriveOutputOn(GRS, xpub!, kind, branch, index);

const seed = mnemonicToSeed('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
const TR = deriveOutput(accountXpub(seed, 'p2tr'), 'p2tr', 0, 0).address;
const WPKH = deriveOutput(accountXpub(seed, 'p2wpkh'), 'p2wpkh', 0, 0).address;

/** Loads the modules under test with TAPROOT_SEND forced to `value`. */
async function load(value: boolean) {
	vi.resetModules();
	vi.doMock('./params.js', async (orig) => ({ ...(await orig<typeof import('./params.js')>()), TAPROOT_SEND: value }));
	// chains.js too: the chain object takes TAPROOT_SEND from the (mocked) params when it is loaded.
	const [uriModule, sendModule, { CHAINS: chains }] = await Promise.all([
		import('./uri.js'),
		import('../wallet/send.js'),
		import('../chains.js')
	]);
	const uri = {
		parsePaymentText: (text: string) => uriModule.parsePaymentText(chains.grs, text),
		buildShareLink: (origin: string, address: string, amount?: bigint) =>
			uriModule.buildShareLink(chains.grs, origin, address, amount)
	};
	const send = {
		buildDraft: (args: Omit<Parameters<typeof sendModule.buildDraft>[0], 'chain'>) =>
			sendModule.buildDraft({ chain: chains.grs, ...args })
	};
	return { uri, send };
}

afterEach(() => {
	vi.doUnmock('./params.js');
	vi.resetModules();
});

describe('TAPROOT_SEND', () => {
	it('is off in the shipped constants', async () => {
		vi.doUnmock('./params.js');
		vi.resetModules();
		expect((await import('./params.js')).TAPROOT_SEND).toBe(false);
	});

	it('false: address entry rejects p2tr with a dedicated code, other types pass', async () => {
		const { uri } = await load(false);
		expect(() => uri.parsePaymentText(TR)).toThrow(expect.objectContaining({ code: 'address.taprootSend' }));
		expect(uri.parsePaymentText(WPKH)).toEqual({ address: WPKH });
	});

	it('false: buildDraft refuses a p2tr destination even if the entry check were bypassed', async () => {
		const { send } = await load(false);
		const args = {
			snapshot: { utxos: [], history: [], nextIndex: {}, confirmed: 0n, pending: 0n, syncedAt: 0 } as never,
			xpubs: { p2wpkh: accountXpub(seed, 'p2wpkh') } as never,
			destination: TR,
			amount: 1000n,
			feeRate: 1
		};
		expect(() => send.buildDraft(args)).toThrow(expect.objectContaining({ code: 'address.taprootSend' }));
	});

	it('true: p2tr is accepted and round-trips through every entry form', async () => {
		const { uri } = await load(true);
		expect(uri.parsePaymentText(TR)).toEqual({ address: TR });
		expect(uri.parsePaymentText(`groestlcoin:${TR}?amount=1`)).toEqual({ address: TR, amount: 100000000n });
		expect(uri.parsePaymentText(uri.buildShareLink('https://x.example', TR, 5n))).toEqual({ address: TR, amount: 5n });
	});
});
