const DB_NAME = 'grs-wallet';
const STORE = 'kv';

export type StorageErrorCode = 'storage.unavailable';

export class StorageError extends Error {
	code: StorageErrorCode;
	constructor(code: StorageErrorCode) {
		super(code);
		this.name = 'StorageError';
		this.code = code;
	}
}

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		if (typeof indexedDB === 'undefined' || !indexedDB) return reject(new StorageError('storage.unavailable'));
		let req: IDBOpenDBRequest;
		try {
			req = indexedDB.open(DB_NAME, 1);
		} catch {
			return reject(new StorageError('storage.unavailable'));
		}
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(new StorageError('storage.unavailable'));
		req.onblocked = () => reject(new StorageError('storage.unavailable'));
	});
}

async function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const tx = db.transaction(STORE, mode);
			const req = op(tx.objectStore(STORE));
			let result: T;
			req.onsuccess = () => (result = req.result);
			tx.oncomplete = () => resolve(result);
			tx.onerror = tx.onabort = () => reject(new StorageError('storage.unavailable'));
		});
	} catch (e) {
		if (e instanceof StorageError) throw e;
		throw new StorageError('storage.unavailable');
	} finally {
		db.close();
	}
}

export const storage = {
	get: <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key)),
	set: async (key: string, value: unknown): Promise<void> => {
		await run('readwrite', (s) => s.put(value, key));
	},
	delete: async (key: string): Promise<void> => {
		await run('readwrite', (s) => s.delete(key));
	},
	clear: async (): Promise<void> => {
		await run('readwrite', (s) => s.clear());
	}
};
