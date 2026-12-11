/**
 * Whether the person has done anything since this page load. An update may be applied on its own only while
 * this is true. Anything that opens a sheet, steps past Welcome or sends goes through the back stack, and
 * typing is caught on the document; each of them calls `touch()`.
 */
let pristine = true;

export const isPristine = (): boolean => pristine;

export function touch(): void {
	pristine = false;
}
