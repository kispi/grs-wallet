/** Splits an address into groups of four characters, so it can be read aloud or compared by eye. */
export function groupAddress(address: string): string[] {
	return address.match(/.{1,4}/g) ?? [];
}
