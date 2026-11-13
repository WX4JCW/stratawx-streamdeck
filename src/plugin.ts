import streamDeck from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";

import {
    AdvisoriesAction,
    AirportStripAction,
    AltimeterAction,
    ConditionsAction,
    FreezingLevelAction,
    redrawAll,
    TempCAction,
    TempFAction,
    WeatherDialAction,
    WindAction,
    WindsAloftAction,
} from "./actions.js";
import { deckFont, fontStack, StoredFont } from "./deck-font.js";
import { listInstalledFonts } from "./fonts.js";
import { setFont } from "./render.js";
import { strataWx } from "./stratawx.js";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new AltimeterAction());
streamDeck.actions.registerAction(new TempCAction());
streamDeck.actions.registerAction(new TempFAction());
streamDeck.actions.registerAction(new WindAction());
streamDeck.actions.registerAction(new AdvisoriesAction());
streamDeck.actions.registerAction(new ConditionsAction());
streamDeck.actions.registerAction(new FreezingLevelAction());
streamDeck.actions.registerAction(new WindsAloftAction());
streamDeck.actions.registerAction(new WeatherDialAction());
streamDeck.actions.registerAction(new AirportStripAction());

// One feed for every key and dial: each StrataWx answer redraws whatever changed.
strataWx.onChange = redrawAll;

/** Plugin-wide settings: the deck font picked in Airport Weather's settings, and the fonts it can be. */
type Globals = { deckFont?: string; installedFonts?: string[] } & JsonObject;

/** The deck font, shared with Camera Deck and MSFS SimClock: every key and dial redraws in it. */
let connected = false;
deckFont.on("change", (family: string) => {
    setFont(fontStack(family));
    redrawAll();
    if (connected) void publishFont(family);
});
/** What this plugin's global settings hold for the deck font, so only a real pick is taken (see StoredFont). */
const storedFont = new StoredFont();
streamDeck.settings.onDidReceiveGlobalSettings<Globals>((ev) => {
    const picked = storedFont.picked(ev.settings.deckFont);
    if (picked !== undefined) {
        streamDeck.logger.info(`Deck font picked in settings: ${picked}`);
        deckFont.set(picked);
    }
});
deckFont.start();
setFont(fontStack(deckFont.family));

/** Keeps the settings page's Deck Font in step when another plugin picks one. */
async function publishFont(family: string): Promise<void> {
    try {
        const stored = await streamDeck.settings.getGlobalSettings<Globals>();
        storedFont.remember(family);
        if (stored.deckFont !== family) await streamDeck.settings.setGlobalSettings<Globals>({ ...stored, deckFont: family });
    } catch (err) {
        streamDeck.logger.warn(`Could not publish the deck font: ${String(err)}`);
    }
}

await streamDeck.connect();
connected = true;

// The settings page cannot read Windows' font list, so it is published in the global settings.
try {
    const stored = await streamDeck.settings.getGlobalSettings<Globals>();
    storedFont.remember(stored.deckFont);
    const fonts = await listInstalledFonts();
    storedFont.remember(deckFont.family);
    await streamDeck.settings.setGlobalSettings<Globals>({ ...stored, installedFonts: fonts, deckFont: deckFont.family });
    streamDeck.logger.info(`Deck font ${deckFont.family}; published ${fonts.length} installed fonts.`);
} catch (err) {
    streamDeck.logger.warn(`Could not publish the font list: ${String(err)}`);
}
