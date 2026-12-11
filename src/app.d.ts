declare global {
	namespace App {
		interface PageState {
			/** Number of modals open on top of this history entry (see ModalProvider). */
			modalDepth?: number;
		}
	}
}

export {};
