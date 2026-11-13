/**
 * The deck font (owner, 2026-11-12: "the ability to pick a systemwide font"): one font family for
 * every key and dial that Camera Deck for ChasePlane, MSFS SimClock and WX Deck draw.
 *
 * It lives in one small file, %APPDATA%\ACMS\deck-style.json, that all three plugins read at start
 * and watch, so a font picked in any of them changes all three. Arial until one is picked.
 *
 * Stream Deck draws our SVGs with Qt, whose SVG reader takes font-family as ONE name and never splits
 * a list (QtSvg 6.11 parseFont, checked 2026-11-12): "Arial, Helvetica, sans-serif" matched no font,
 * so every key fell back to Stream Deck's default font and no pick showed. So one family is named,
 * alone; a PC without it gets Stream Deck's default font.
 *
 * The same file in all three plugins, with no imports beyond Node's own.
 */
import { EventEmitter } from "node:events";
import { type FSWatcher, mkdirSync, readFileSync, renameSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_FONT = "Arial";

/** A family name safe to put in an SVG attribute ("Inter", "Open Sans"), or the default for anything else. */
export function cleanFamily(raw: unknown): string {
    if (typeof raw !== "string") return DEFAULT_FONT;
    const name = raw.trim();
    return name.length > 0 && name.length <= 64 && !/["'<>&;\\]/.test(name) ? name : DEFAULT_FONT;
}

/** The SVG font-family for `family`: that one name alone, as Stream Deck's SVG renderer reads it. */
export function fontStack(family: string): string {
    return cleanFamily(family);
}

/** The family the file names; the default when it is missing or unreadable. */
export function parseStyle(text: string | undefined): string {
    if (!text) return DEFAULT_FONT;
    try {
        return cleanFamily((JSON.parse(text) as { font?: unknown }).font);
    } catch {
        return DEFAULT_FONT;
    }
}

const DIR = join(process.env.APPDATA ?? process.cwd(), "ACMS");
const FILE = "deck-style.json";

/** Events: "change" (family) when the deck font changes, here or in another plugin. */
class DeckFont extends EventEmitter {
    family = DEFAULT_FONT;
    #watcher: FSWatcher | undefined;
    #timer: ReturnType<typeof setTimeout> | undefined;

    /** Reads the file and watches it, so a font picked in another plugin arrives here too. */
    start(): void {
        if (this.#watcher) return;
        this.#read();
        try {
            mkdirSync(DIR, { recursive: true });
            this.#watcher = watch(DIR, (_event, name) => {
                if (name && name !== FILE) return;
                clearTimeout(this.#timer);
                this.#timer = setTimeout(() => this.#read(), 100);
            });
        } catch {
            // Without a watch the font still loads at start; a change shows after a restart.
        }
    }

    /** Picks `family` for all three plugins; blank or unusable means the default. */
    set(family: unknown): void {
        const name = cleanFamily(family);
        try {
            mkdirSync(DIR, { recursive: true });
            const temp = join(DIR, `${FILE}.${process.pid}.tmp`);
            writeFileSync(temp, `${JSON.stringify({ font: name }, null, 2)}\n`);
            renameSync(temp, join(DIR, FILE));
        } catch {
            // Not written: it still applies to this plugin.
        }
        this.#apply(name);
    }

    #read(): void {
        let text: string | undefined;
        try {
            text = readFileSync(join(DIR, FILE), "utf8");
        } catch {
            text = undefined;
        }
        this.#apply(parseStyle(text));
    }

    #apply(name: string): void {
        if (name === this.family) return;
        this.family = name;
        this.emit("change", name);
    }
}

export const deckFont = new DeckFont();

/**
 * Tells a font picked on this plugin's settings page from this plugin's own reads of its global
 * settings. The older SDK raises "global settings received" for both (@elgato/streamdeck 2.x,
 * plugin/settings.js:47-59), and a read returns the font stored before another plugin's pick reached
 * this one. Taken as a pick, that wrote the old font back, the three plugins could flip between
 * fonts, and a settings page showed the old one (owner, 2026-11-13: "when i change pages and come
 * back the old font is in the picker"). So this remembers what the plugin itself read or wrote, and
 * only a different font counts as a pick.
 */
export class StoredFont {
    #stored: string | undefined;
    #known = false;

    /** What this plugin's global settings hold, as the plugin itself just read or wrote them. */
    remember(family: unknown): void {
        this.#stored = typeof family === "string" ? family : undefined;
        this.#known = true;
    }

    /** The font picked on the settings page, or undefined when `family` only repeats what is stored (or nothing is known yet). */
    picked(family: unknown): string | undefined {
        if (!this.#known || typeof family !== "string" || family === this.#stored) return undefined;
        this.#stored = family;
        return family;
    }
}
