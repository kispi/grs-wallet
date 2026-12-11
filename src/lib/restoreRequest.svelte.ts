/**
 * A place for any sheet (e.g. the password prompt) to ask the page to open the restore flow, since the sheet cannot
 * reach the page's screen state itself. The page watches `requested`, then calls `take()`.
 */
class RestoreRequest {
	requested = $state(false);

	request(): void {
		this.requested = true;
	}

	/** True once per request. */
	take(): boolean {
		const was = this.requested;
		this.requested = false;
		return was;
	}
}

export const restoreRequest = new RestoreRequest();
