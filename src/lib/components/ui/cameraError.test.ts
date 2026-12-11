import { expect, test } from 'vitest';
import { cameraErrorCode } from './cameraError.js';

test('permission and policy failures are "denied"', () => {
	expect(cameraErrorCode({ name: 'NotAllowedError' })).toBe('camera.denied');
	expect(cameraErrorCode({ name: 'SecurityError' })).toBe('camera.denied');
});

test('everything else, including a missing device or API, is "unavailable"', () => {
	expect(cameraErrorCode({ name: 'NotFoundError' })).toBe('camera.unavailable');
	expect(cameraErrorCode({ name: 'NotReadableError' })).toBe('camera.unavailable');
	expect(cameraErrorCode(new TypeError('x'))).toBe('camera.unavailable');
	expect(cameraErrorCode(undefined)).toBe('camera.unavailable');
});
