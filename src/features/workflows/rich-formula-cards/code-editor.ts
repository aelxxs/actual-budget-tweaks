/*
 * Reads and replaces the text of Actual's formula editor through the events CodeMirror already
 * handles (select all, copy, paste). Its editor object lives in the page's scripts, out of reach.
 * The editor's DOM can't be read directly: query names show as badges in place of their text.
 */

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true };

function selectAll(content: HTMLElement): void {
	content.dispatchEvent(
		new KeyboardEvent("keydown", {
			key: "a",
			code: "KeyA",
			bubbles: true,
			cancelable: true,
			...MOD,
		}),
	);
}

/** The editor's text, or null when it didn't answer the copy. */
export function readCode(content: HTMLElement): string | null {
	// CodeMirror only copies a selection that's on screen, which needs focus.
	const focused = document.activeElement;
	content.focus({ preventScroll: true });
	selectAll(content);
	const data = new DataTransfer();
	const copy = new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true });
	content.dispatchEvent(copy);
	if (focused instanceof HTMLElement) {
		focused.focus({ preventScroll: true });
	} else {
		content.blur();
	}
	return copy.defaultPrevented ? data.getData("text/plain") : null;
}

/** Replaces the editor's text, which Actual then evaluates and saves as if typed. */
export function writeCode(content: HTMLElement, text: string): void {
	selectAll(content);
	const data = new DataTransfer();
	data.setData("text/plain", text);
	content.dispatchEvent(
		new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
	);
}
