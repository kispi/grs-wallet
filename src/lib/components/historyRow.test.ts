import { expect, test } from 'vitest';
import { formatAmount } from '../grs/amount.js';
import { rowView } from './historyRow.js';

const base = { height: 100, time: 1_700_000_000, delta: 150_000_000n };

test('confirmed with a block time', () => {
	expect(rowView(base).status).toEqual({ kind: 'confirmed', time: 1_700_000_000 });
});

test('confirmed without a block time is not pending', () => {
	expect(rowView({ ...base, time: null }).status).toEqual({ kind: 'confirmed', time: null });
});

test('unconfirmed is pending, whatever the time says', () => {
	expect(rowView({ ...base, height: 0, time: null }).status).toEqual({ kind: 'pending' });
	expect(rowView({ ...base, height: 0 }).status).toEqual({ kind: 'pending' });
});

test('positive delta is received and gets a plus sign', () => {
	expect(rowView(base)).toMatchObject({ direction: 'in', sign: '+' });
	expect(`${rowView(base).sign}${formatAmount(base.delta)}`).toBe('+1.5');
});

test('negative delta is sent and keeps its own minus sign', () => {
	const sent = { ...base, delta: -150_000_000n };
	const v = rowView(sent);
	expect(v).toMatchObject({ direction: 'out', sign: '' });
	expect(`${v.sign}${formatAmount(sent.delta)}`).toBe('-1.5');
});

test('zero delta shows no sign and no direction', () => {
	const v = rowView({ ...base, delta: 0n });
	expect(v).toMatchObject({ direction: 'none', sign: '' });
	expect(`${v.sign}${formatAmount(0n)}`).toBe('0');
});
