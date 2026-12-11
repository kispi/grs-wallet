export interface RowInput {
	/** 0 while unconfirmed. */
	height: number;
	/** Block time (unix seconds); null when unconfirmed or unknown. */
	time: number | null;
	/** Positive = received, negative = sent. */
	delta: bigint;
}

export interface RowView {
	direction: 'in' | 'out' | 'none';
	/** Prefix for the formatted amount; negative amounts already carry their own minus sign. */
	sign: '+' | '';
	/** Unconfirmed rows say so; confirmed rows show their block time when it is known, otherwise nothing. */
	status: { kind: 'pending' } | { kind: 'confirmed'; time: number | null };
}

/** The display decisions for one history row, kept apart from the markup so they can be tested. */
export function rowView(item: RowInput): RowView {
	return {
		direction: item.delta > 0n ? 'in' : item.delta < 0n ? 'out' : 'none',
		sign: item.delta > 0n ? '+' : '',
		status: item.height > 0 ? { kind: 'confirmed', time: item.time } : { kind: 'pending' }
	};
}
