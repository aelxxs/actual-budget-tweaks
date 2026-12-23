// Runs before ABT on the live demo. A first visit opens Actual's sample budget with the showcase
// settings; everything stays in the visitor's browser.
(() => {
	const DEMO = __DEMO_SETTINGS__;

	// The budget's copy of ABT's settings wins over local storage, so they go into the budget.
	async function seed() {
		for (let i = 0; i < 100; i++) {
			// Actual opens the budget page once the sample data is in.
			const id = location.pathname.startsWith("/budget")
				? await window.$send?.("load-prefs").then(
						(prefs) => prefs?.id,
						() => null,
					)
				: null;
			if (id) {
				for (const [key, value] of Object.entries(DEMO.settings)) {
					localStorage.setItem(`local:${key}`, JSON.stringify(value));
					await window.$send("preferences/save", {
						id: `abt:${key}`,
						value: JSON.stringify(value),
					});
				}
				for (const [key, value] of Object.entries(DEMO.pageStorage)) {
					localStorage.setItem(key, value);
				}
				location.reload();
				return;
			}
			await new Promise((r) => setTimeout(r, 200));
		}
	}

	// Actual's welcome screen only shows with no budget yet; its own demo button makes one.
	const openDemo = new MutationObserver(() => {
		const button = [...document.querySelectorAll("button")].find(
			(b) => b.textContent?.trim() === "Try the demo",
		);
		if (button) {
			openDemo.disconnect();
			button.click();
			void seed();
		}
	});
	openDemo.observe(document.documentElement, { childList: true, subtree: true });
	setTimeout(() => openDemo.disconnect(), 30_000);

	const label = document.createElement("a");
	label.href = "https://abt.alexis.lol";
	label.target = "_blank";
	label.rel = "noopener";
	label.textContent = "ABT demo · Get the extension";
	label.style.cssText = [
		"position: fixed",
		// Centred in the empty middle of Actual's top bar.
		"top: 26px",
		"left: 50%",
		"transform: translate(-50%, -50%)",
		"z-index: 2147483000",
		"padding: 4px 12px",
		"border-radius: 999px",
		"background: var(--color-buttonPrimaryBackground, #8719e0)",
		"color: var(--color-buttonPrimaryText, #fff)",
		"font: 500 12px/1.5 system-ui, sans-serif",
		"text-decoration: none",
		"box-shadow: 0 1px 3px rgb(0 0 0 / 0.2)",
	].join(";");
	document.body.append(label);
})();
