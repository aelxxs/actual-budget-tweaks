export type ShortcutSize = "small" | "half" | "wide";

export interface Shortcut {
	id: string;
	label: string;
	icon: string;
	url: string;
	type: "external" | "tool" | "widget";
	size: ShortcutSize;
	/** Which row it sits on; unset until the bar is first rearranged. */
	row?: number;
	config?: Record<string, string>;
}

export type ToolId = "calculator" | "currency-converter" | "interest-calculator" | "note";
export type WidgetId = "stock-tracker" | "upcoming-schedules" | "rsu-tracker";

export interface BuiltinTool {
	id: ToolId;
	label: string;
	icon: string;
}

export interface BuiltinWidget {
	id: WidgetId;
	label: string;
	icon: string;
}
