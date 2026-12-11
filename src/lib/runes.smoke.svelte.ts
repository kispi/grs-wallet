export class Counter {
	value = $state(0);

	increment() {
		this.value += 1;
	}
}
