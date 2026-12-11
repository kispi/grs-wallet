import { describe, expect, it, vi } from 'vitest';
import { saveServer } from './saveServer.js';

const deps = (probe: 'ok' | 'unreachable' | 'wrongNetwork', alive = () => true) => ({
	probe: vi.fn(async () => probe),
	apply: vi.fn(),
	alive
});

describe('saveServer', () => {
	it('applies the normalised address after a successful probe', async () => {
		const d = deps('ok');
		await expect(saveServer(' wss://a.test:1/ ', d)).resolves.toBe('saved');
		expect(d.probe).toHaveBeenCalledWith('wss://a.test:1');
		expect(d.apply).toHaveBeenCalledWith('wss://a.test:1');
	});

	it('does not probe an invalid address', async () => {
		const d = deps('ok');
		await expect(saveServer('ws://a.test', d)).resolves.toBe('invalid');
		expect(d.probe).not.toHaveBeenCalled();
	});

	it('does not apply when the server does not answer', async () => {
		const d = deps('unreachable');
		await expect(saveServer('wss://a.test', d)).resolves.toBe('unreachable');
		expect(d.apply).not.toHaveBeenCalled();
	});

	it('does not apply a server on another network', async () => {
		const d = deps('wrongNetwork');
		await expect(saveServer('wss://a.test', d)).resolves.toBe('wrongNetwork');
		expect(d.apply).not.toHaveBeenCalled();
	});

	it('does not apply when the caller went away during the probe', async () => {
		let alive = true;
		const d = deps('ok', () => alive);
		d.probe.mockImplementation(async () => {
			alive = false;
			return 'ok' as const;
		});
		await expect(saveServer('wss://a.test', d)).resolves.toBe('cancelled');
		expect(d.apply).not.toHaveBeenCalled();
	});
});
