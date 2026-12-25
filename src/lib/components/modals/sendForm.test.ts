import { CHAINS } from '../../chains.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	feeWarnings as feeWarningsOn,
	createPreparer,
	entryStep,
	isSyncing,
	keyFromEvent,
	keypadPress as keypadPressOn,
	sendFailureOutcome,
	shortAddress,
	validateSendForm as validateSendFormOn
} from './sendForm.js';

const GRS = CHAINS.grs;
const keypadPress = (value: string, key: string) => keypadPressOn(GRS, value, key);
const validateSendForm = (input: Omit<Parameters<typeof validateSendFormOn>[0], 'chain'>) =>
	validateSendFormOn({ chain: GRS, ...input });
const feeWarnings = (args: Omit<Parameters<typeof feeWarningsOn>[0], 'chain'>) => feeWarningsOn({ chain: GRS, ...args });

// m/84'/17'/0'/0/0 of the public BIP39 test mnemonic ("abandon ... about").
const ADDR = 'grs1qrm2uggqj846nljryvmuga56vtwfey0dtnc4z55';
const BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

const form = (over: Partial<Parameters<typeof validateSendForm>[0]> = {}) =>
	validateSendForm({ addressText: ADDR, amountText: '1.5', isMax: false, feeRateText: '', ...over });

describe('keypadPress', () => {
	it('appends digits', () => {
		expect(keypadPress('1', '2')).toBe('12');
		expect(keypadPress('', '7')).toBe('7');
	});

	it('does not stack leading zeros', () => {
		expect(keypadPress('0', '0')).toBe('0');
		expect(keypadPress('', '0')).toBe('0');
		expect(keypadPress('0', '5')).toBe('5');
		expect(keypadPress('0.', '0')).toBe('0.0');
		expect(keypadPress('10', '0')).toBe('100');
	});

	it('allows a single decimal point and makes a leading one "0."', () => {
		expect(keypadPress('1', '.')).toBe('1.');
		expect(keypadPress('1.', '.')).toBe('1.');
		expect(keypadPress('1.5', '.')).toBe('1.5');
		expect(keypadPress('', '.')).toBe('0.');
	});

	it('stops at 8 decimals', () => {
		expect(keypadPress('0.1234567', '8')).toBe('0.12345678');
		expect(keypadPress('0.12345678', '9')).toBe('0.12345678');
	});

	it('caps the whole part so the value stays below the supply digits', () => {
		expect(keypadPress('123456789', '0')).toBe('123456789');
	});

	it('deletes one character, and an empty value stays empty', () => {
		expect(keypadPress('12.5', 'back')).toBe('12.');
		expect(keypadPress('1', 'back')).toBe('');
		expect(keypadPress('', 'back')).toBe('');
	});

	it('ignores unknown keys', () => {
		expect(keypadPress('1', 'x')).toBe('1');
		expect(keypadPress('1', '12')).toBe('1');
		expect(keypadPress('1', '-')).toBe('1');
	});
});

describe('keyFromEvent', () => {
	it('maps physical keys to keypad keys', () => {
		expect(keyFromEvent({ key: '5' })).toBe('5');
		expect(keyFromEvent({ key: '.' })).toBe('.');
		expect(keyFromEvent({ key: ',' })).toBe('.');
		expect(keyFromEvent({ key: 'Backspace' })).toBe('back');
	});

	it('ignores everything else, including shortcuts', () => {
		expect(keyFromEvent({ key: 'a' })).toBeNull();
		expect(keyFromEvent({ key: 'Enter' })).toBeNull();
		expect(keyFromEvent({ key: '5', ctrlKey: true })).toBeNull();
		expect(keyFromEvent({ key: '5', metaKey: true })).toBeNull();
		expect(keyFromEvent({ key: 'Backspace', altKey: true })).toBeNull();
	});
});

describe('validateSendForm', () => {
	it('accepts a valid form and leaves the fee rate to the server by default', () => {
		const r = form();
		expect(r.errors).toEqual({});
		expect(r.destination).toBe(ADDR);
		expect(r.amount).toBe(150000000n);
		expect(r.feeRate).toBeUndefined();
	});

	it('takes the address out of a payment URI and normalises case', () => {
		expect(form({ addressText: `groestlcoin:${ADDR.toUpperCase()}?amount=2` }).destination).toBe(ADDR);
	});

	it('maps address problems to their error codes', () => {
		expect(form({ addressText: '' }).errors.address).toBe('address.invalid');
		expect(form({ addressText: 'hello' }).errors.address).toBe('address.invalid');
		expect(form({ addressText: ADDR.slice(0, -1) + (ADDR.endsWith('5') ? '6' : '5') }).errors.address).toBe(
			'address.checksum'
		);
		expect(form({ addressText: BTC }).errors.address).toBe('address.network');
		expect(form({ addressText: BTC }).destination).toBeUndefined();
	});

	it('rejects bad amounts', () => {
		for (const amountText of ['', '0', '0.', '.', 'abc', '1e3', '-1', '1.123456789', '105000001']) {
			const r = form({ amountText });
			expect(r.errors.amount, amountText).toBe('send.amount');
			expect(r.amount).toBeUndefined();
		}
	});

	it('accepts the largest and smallest amounts', () => {
		expect(form({ amountText: '0.00000001' }).amount).toBe(1n);
		expect(form({ amountText: '105000000' }).amount).toBe(10_500_000_000_000_000n);
	});

	it('max ignores the amount text', () => {
		const r = form({ isMax: true, amountText: '' });
		expect(r.amount).toBe('max');
		expect(r.errors.amount).toBeUndefined();
	});

	it('parses the fee rate as a whole number of 1 to 1000 sat/vB', () => {
		expect(form({ feeRateText: '1' }).feeRate).toBe(1);
		expect(form({ feeRateText: ' 25 ' }).feeRate).toBe(25);
		expect(form({ feeRateText: '1000' }).feeRate).toBe(1000);
		expect(form({ feeRateText: '1000' }).errors.feeRate).toBeUndefined();
	});

	it('rejects bad fee rates', () => {
		for (const feeRateText of ['0', '1.5', '-1', '1001', 'abc', '1e2', '0x10', '+5']) {
			const r = form({ feeRateText });
			expect(r.errors.feeRate, feeRateText).toBe('send.feeRate');
			expect(r.feeRate).toBeUndefined();
		}
	});

	it('reports every problem at once', () => {
		const r = validateSendForm({ addressText: 'x', amountText: '0', isMax: false, feeRateText: '0' });
		expect(Object.keys(r.errors).sort()).toEqual(['address', 'amount', 'feeRate']);
	});
});

describe('feeWarnings', () => {
	it('is quiet for an ordinary fee', () => {
		expect(feeWarnings({ amount: 1_000_000n, fee: 141n, feeRate: undefined })).toEqual([]);
		expect(feeWarnings({ amount: 1_000_000n, fee: 100_000n, feeRate: 20 })).toEqual([]); // exactly 10%, exactly the cap
	});
	it('warns when the fee is more than 10% of the amount', () => {
		expect(feeWarnings({ amount: 1_000_000n, fee: 100_001n, feeRate: undefined })).toEqual(['send.warn.feeShare']);
	});
	it('warns when the fee rate the person typed is above the default cap', () => {
		expect(feeWarnings({ amount: 1_000_000_000n, fee: 3_000n, feeRate: 21 })).toEqual(['send.warn.feeRate']);
	});
	it('can warn about both', () => {
		expect(feeWarnings({ amount: 1_000n, fee: 900n, feeRate: 500 })).toEqual(['send.warn.feeShare', 'send.warn.feeRate']);
	});
});

describe('shortAddress', () => {
	it('keeps the first and last 8 characters', () => {
		expect(shortAddress(ADDR)).toBe(`${ADDR.slice(0, 8)}…${ADDR.slice(-8)}`);
	});
	it('leaves a short string alone', () => {
		expect(shortAddress('abcd')).toBe('abcd');
	});
});

describe('entryStep', () => {
	it('goes to the amount step, which carries on by itself when an amount came with the address', () => {
		expect(entryStep({ address: ADDR })).toEqual({ step: 'amount', amountText: '', autoAdvance: false });
		expect(entryStep({ address: ADDR, amount: 10000000n })).toEqual({
			step: 'amount',
			amountText: '0.1',
			autoAdvance: true
		});
	});
});

describe('sendFailureOutcome', () => {
	it('re-asks the password and keeps the draft on a wrong password', () => {
		expect(sendFailureOutcome('vault.wrongPassword')).toBe('retry-password');
	});
	it('goes back to the amount step when the wallet changed', () => {
		expect(sendFailureOutcome('send.stale')).toBe('amount');
	});
	it('closes without offering a retry when the payment may have gone out', () => {
		expect(sendFailureOutcome('backend.timeout')).toBe('close');
	});
	it('stays on the confirm step for everything else', () => {
		for (const c of ['backend.rejected', 'backend.offline', 'send.inProgress', 'send.signFailed', 'backend.badData', 'weird'])
			expect(sendFailureOutcome(c), c).toBe('stay');
	});
});

describe('amount while typing', () => {
	it('accepts a trailing dot, so "1." shows no error', () => {
		const r = form({ amountText: '1.' });
		expect(r.errors.amount).toBeUndefined();
		expect(r.amount).toBe(100000000n);
	});
	it('accepts what the keypad can produce on the way to a number', () => {
		for (const t of ['1', '1.', '1.0', '0.5', '0.50000000'])
			expect(form({ amountText: t }).errors.amount, t).toBeUndefined();
	});
});

describe('createPreparer', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	function setup() {
		const pending: { input: string; resolve: (v: string) => void; reject: (e: unknown) => void }[] = [];
		const events: string[] = [];
		const p = createPreparer<string, string>({
			delayMs: 300,
			prepare: (input) =>
				new Promise((resolve, reject) => {
					pending.push({ input, resolve, reject });
				}),
			onBusy: (b) => events.push(`busy:${b}`),
			onResult: (r) => events.push(`result:${r}`),
			onError: (e) => events.push(`error:${String(e)}`)
		});
		return { p, pending, events };
	}

	it('waits for the delay and restarts it on every request', async () => {
		const { p, pending } = setup();
		p.request('a');
		await vi.advanceTimersByTimeAsync(299);
		p.request('b');
		await vi.advanceTimersByTimeAsync(299);
		expect(pending).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(pending.map((x) => x.input)).toEqual(['b']);
	});

	it('delivers a result and clears busy', async () => {
		const { p, pending, events } = setup();
		p.request('a');
		await vi.advanceTimersByTimeAsync(300);
		pending[0].resolve('A');
		await vi.advanceTimersByTimeAsync(0);
		expect(events).toEqual(['busy:true', 'result:A', 'busy:false']);
	});

	it('discards a late answer to an earlier request', async () => {
		const { p, pending, events } = setup();
		p.request('a');
		await vi.advanceTimersByTimeAsync(300);
		p.request('b'); // 'a' is still in flight
		await vi.advanceTimersByTimeAsync(300);
		pending[1].resolve('B');
		await vi.advanceTimersByTimeAsync(0);
		pending[0].resolve('A'); // arrives late
		await vi.advanceTimersByTimeAsync(0);
		expect(events.filter((e) => e.startsWith('result'))).toEqual(['result:B']);
	});

	it('discards a late error from an earlier request', async () => {
		const { p, pending, events } = setup();
		p.request('a');
		await vi.advanceTimersByTimeAsync(300);
		p.request('b');
		pending[0].reject(new Error('old'));
		await vi.advanceTimersByTimeAsync(0);
		expect(events.some((e) => e.startsWith('error'))).toBe(false);
	});

	it('delivers an error of the latest request', async () => {
		const { p, pending, events } = setup();
		p.request('a');
		await vi.advanceTimersByTimeAsync(300);
		pending[0].reject('boom');
		await vi.advanceTimersByTimeAsync(0);
		expect(events).toEqual(['busy:true', 'error:boom', 'busy:false']);
	});

	it('cancel before the delay prevents the call; cancel in flight delivers nothing', async () => {
		const { p, pending, events } = setup();
		p.request('a');
		p.cancel();
		await vi.advanceTimersByTimeAsync(1000);
		expect(pending).toHaveLength(0);
		p.request('b');
		await vi.advanceTimersByTimeAsync(300);
		p.cancel();
		pending[0].resolve('B');
		await vi.advanceTimersByTimeAsync(0);
		expect(events.some((e) => e.startsWith('result'))).toBe(false);
		expect(events.at(-1)).toBe('busy:false');
	});
});

describe('isSyncing', () => {
	it('is a neutral wait until the first sync, unless the connection is down', () => {
		expect(isSyncing({ synced: false, connection: 'connecting' })).toBe(true);
		expect(isSyncing({ synced: false, connection: 'connected' })).toBe(true);
		expect(isSyncing({ synced: false, connection: 'offline' })).toBe(false);
		expect(isSyncing({ synced: true, connection: 'connected' })).toBe(false);
	});

	it('is not syncing once the sync failed: that is an error with a retry, not a wait', () => {
		expect(isSyncing({ synced: false, connection: 'connected', syncError: new Error('x') })).toBe(false);
		expect(isSyncing({ synced: false, connection: 'connecting', syncError: null })).toBe(true);
	});
});
