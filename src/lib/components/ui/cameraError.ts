/** Maps a getUserMedia failure to an error code the dictionary knows (`errors.camera.*`). */
export function cameraErrorCode(e: unknown): 'camera.denied' | 'camera.unavailable' {
	const name = typeof e === 'object' && e !== null ? (e as { name?: unknown }).name : undefined;
	return name === 'NotAllowedError' || name === 'SecurityError' ? 'camera.denied' : 'camera.unavailable';
}
