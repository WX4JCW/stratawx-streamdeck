import {
    action,
    SingletonAction,
    type DialAction,
    type DialDownEvent,
    type DialRotateEvent,
    type DidReceiveSettingsEvent,
    type KeyAction,
    type KeyDownEvent,
    type TouchTapEvent,
    type WillAppearEvent,
    type WillDisappearEvent,
} from "@elgato/streamdeck";

import {
    airportCells,
    airportFor,
    airportSide,
    cloudLayers,
    DEFAULT_AIRPORT_SIDE,
    flightRulesBand,
    LAYOUT,
    nextPressureUnit,
    otherSide,
    pressureUnit,
    tempUnit,
    type AirportReadings,
    type AirportSettings,
    type AirportSide,
    type CellKind,
} from "./airport-strip.js";
import { DialStrip, type StripGroup } from "./dial-strip.js";
import { keyImage, renderStrip, stripImage, type Look } from "./render.js";
import { strataWx, type Current, type Snapshot, type Status } from "./stratawx.js";
import {
    advisories,
    advisoryCount,
    advisoryDetail,
    altimeter,
    conditions,
    freezingLevel,
    temperature,
    wind,
    windLayer,
    windLayerCount,
    type Reading,
} from "./weather.js";

/** Every action with a placed key or dial, so the feed can redraw them all and stop polling when none are left. */
const live = new Set<{ redraw(): void }>();

export function redrawAll(): void {
    for (const a of live) a.redraw();
}

/**
 * One weather key. Each subclass names its caption and how it reads the weather;
 * this base handles appearing, the shared feed, and skipping redraws that would not change.
 */
abstract class WeatherAction extends SingletonAction {
    private keys = new Map<string, { key: KeyAction; drawn: string }>();

    protected abstract caption(): string;
    protected abstract read(current: Current, status: Status): Reading;

    /** What to draw for the latest snapshot. */
    protected look(snap: Snapshot): Look {
        if (snap.state === "ok") return { caption: this.caption(), ...this.read(snap.current, snap.status) };
        return { caption: this.caption(), value: "--", sub: snap.state === "waiting" ? "WAITING" : "STRATAWX OFF" };
    }

    override onWillAppear(ev: WillAppearEvent): void {
        if (!ev.action.isKey()) return;
        this.keys.set(ev.action.id, { key: ev.action, drawn: "" });
        live.add(this);
        strataWx.start();
        this.redraw();
    }

    override onWillDisappear(ev: WillDisappearEvent): void {
        this.keys.delete(ev.action.id);
        if (this.keys.size === 0) live.delete(this);
        if (live.size === 0) strataWx.stop();
    }

    redraw(): void {
        const image = keyImage(this.look(strataWx.snapshot));
        for (const entry of this.keys.values()) {
            if (entry.drawn === image) continue;
            entry.drawn = image;
            void entry.key.setImage(image);
        }
    }
}

@action({ UUID: "com.acms.stratawx.altimeter" })
export class AltimeterAction extends WeatherAction {
    protected caption() { return "ALTIMETER"; }
    protected read(current: Current, status: Status) { return altimeter(current, status); }
}

@action({ UUID: "com.acms.stratawx.tempc" })
export class TempCAction extends WeatherAction {
    protected caption() { return "TEMP °C"; }
    protected read(current: Current, status: Status) { return temperature(current, status, "C"); }
}

@action({ UUID: "com.acms.stratawx.tempf" })
export class TempFAction extends WeatherAction {
    protected caption() { return "TEMP °F"; }
    protected read(current: Current, status: Status) { return temperature(current, status, "F"); }
}

@action({ UUID: "com.acms.stratawx.wind" })
export class WindAction extends WeatherAction {
    protected caption() { return "WIND"; }
    protected read(current: Current, status: Status) { return wind(current, status); }
}

@action({ UUID: "com.acms.stratawx.freezing" })
export class FreezingLevelAction extends WeatherAction {
    protected caption() { return "FREEZING LVL"; }
    protected read(current: Current, status: Status) { return freezingLevel(current, status); }
}

/**
 * Winds aloft on a Stream Deck + dial. Turning steps through the wind layers StrataWx
 * returns, surface first; pushing the dial or tapping the strip goes back to the surface.
 * Each dial keeps its own layer.
 */
@action({ UUID: "com.acms.stratawx.windsaloft" })
export class WindsAloftAction extends SingletonAction {
    private dials = new Map<string, { dial: DialAction; layer: number; drawn: string }>();

    override onWillAppear(ev: WillAppearEvent): void {
        if (!ev.action.isDial()) return;
        this.dials.set(ev.action.id, { dial: ev.action, layer: 0, drawn: "" });
        live.add(this);
        strataWx.start();
        this.redraw();
    }

    override onWillDisappear(ev: WillDisappearEvent): void {
        this.dials.delete(ev.action.id);
        if (this.dials.size === 0) live.delete(this);
        if (live.size === 0) strataWx.stop();
    }

    override onDialRotate(ev: DialRotateEvent): void {
        const entry = this.dials.get(ev.action.id);
        const snap = strataWx.snapshot;
        if (!entry || snap.state !== "ok") return;
        const last = windLayerCount(snap.current) - 1;
        entry.layer = Math.max(0, Math.min(last, entry.layer + ev.payload.ticks));
        this.redraw();
    }

    override onDialDown(ev: DialDownEvent): void {
        this.toSurface(ev.action.id);
    }

    override onTouchTap(ev: TouchTapEvent): void {
        this.toSurface(ev.action.id);
    }

    private toSurface(id: string): void {
        const entry = this.dials.get(id);
        if (!entry) return;
        entry.layer = 0;
        this.redraw();
    }

    redraw(): void {
        const snap = strataWx.snapshot;
        for (const entry of this.dials.values()) {
            const look: Look =
                snap.state === "ok"
                    ? { caption: "WINDS ALOFT", ...windLayer(snap.current, entry.layer) }
                    : { caption: "WINDS ALOFT", value: "--", sub: snap.state === "waiting" ? "WAITING" : "STRATAWX OFF" };
            const image = stripImage(look);
            if (entry.drawn === image) continue;
            entry.drawn = image;
            void entry.dial.setFeedback({ canvas: image });
        }
    }
}

/** The Weather dial's pages, in the order of the keys on the deck: caption and how to read it. */
const PAGES: { caption: string; read: (snap: Extract<Snapshot, { state: "ok" }>) => Reading }[] = [
    { caption: "ALTIMETER", read: (s) => altimeter(s.current, s.status) },
    { caption: "TEMP °C", read: (s) => temperature(s.current, s.status, "C") },
    { caption: "TEMP °F", read: (s) => temperature(s.current, s.status, "F") },
    { caption: "WIND", read: (s) => wind(s.current, s.status) },
    { caption: "CONDITIONS", read: (s) => conditions(s.current, s.status) },
    { caption: "FREEZING LVL", read: (s) => freezingLevel(s.current, s.status) },
    {
        caption: "ADVISORIES",
        read: (s) => (s.advisories ? advisoryCount(advisories(s.advisories.items), s.advisories.rangeNm) : { value: "--", sub: "WAITING" }),
    },
];

/**
 * Everything the keys show, on one Stream Deck + dial. Turning steps through the pages,
 * pushing the dial or tapping the strip goes back to the first. Each dial keeps its own page.
 */
@action({ UUID: "com.acms.stratawx.weatherdial" })
export class WeatherDialAction extends SingletonAction {
    private dials = new Map<string, { dial: DialAction; page: number; drawn: string }>();

    override onWillAppear(ev: WillAppearEvent): void {
        if (!ev.action.isDial()) return;
        this.dials.set(ev.action.id, { dial: ev.action, page: 0, drawn: "" });
        live.add(this);
        strataWx.start();
        this.redraw();
    }

    override onWillDisappear(ev: WillDisappearEvent): void {
        this.dials.delete(ev.action.id);
        if (this.dials.size === 0) live.delete(this);
        if (live.size === 0) strataWx.stop();
    }

    override onDialRotate(ev: DialRotateEvent): void {
        const entry = this.dials.get(ev.action.id);
        if (!entry) return;
        entry.page = (((entry.page + ev.payload.ticks) % PAGES.length) + PAGES.length) % PAGES.length;
        this.redraw();
    }

    override onDialDown(ev: DialDownEvent): void {
        this.toFirst(ev.action.id);
    }

    override onTouchTap(ev: TouchTapEvent): void {
        this.toFirst(ev.action.id);
    }

    private toFirst(id: string): void {
        const entry = this.dials.get(id);
        if (!entry) return;
        entry.page = 0;
        this.redraw();
    }

    redraw(): void {
        const snap = strataWx.snapshot;
        for (const entry of this.dials.values()) {
            const page = PAGES[entry.page]!;
            const caption = `${page.caption} · ${entry.page + 1}/${PAGES.length}`;
            const look: Look =
                snap.state === "ok"
                    ? { caption, ...page.read(snap) }
                    : { caption, value: "--", sub: snap.state === "waiting" ? "WAITING" : "STRATAWX OFF" };
            const image = stripImage(look);
            if (entry.drawn === image) continue;
            entry.drawn = image;
            void entry.dial.setFeedback({ canvas: image });
        }
    }
}

@action({ UUID: "com.acms.stratawx.conditions" })
export class ConditionsAction extends WeatherAction {
    protected caption() { return "CONDITIONS"; }
    protected read(current: Current, status: Status) { return conditions(current, status); }
}

/**
 * The advisories the StrataWx app shows on its airport page (PIREPs and SIGMETs near the
 * station it takes the weather from). At rest the key shows the count; each press steps to
 * the next one, SIGMETs first, then PIREPs, nearest first; a press after the last goes back
 * to the count. The UUID stays "pireps" so keys placed before the rename keep working.
 */
@action({ UUID: "com.acms.stratawx.pireps" })
export class AdvisoriesAction extends WeatherAction {
    /** -1 is the count; 0.. is an advisory in the list. */
    private index = -1;

    protected caption() { return "ADVISORIES"; }
    protected read(): Reading { return { value: "--", sub: "WAITING" }; }

    protected override look(snap: Snapshot): Look {
        if (snap.state !== "ok") return super.look(snap);
        if (!snap.advisories) return { caption: this.caption(), value: "--", sub: "WAITING" };
        const items = advisories(snap.advisories.items);
        const item = this.index >= 0 ? items[this.index] : undefined;
        if (!item) {
            this.index = -1;
            return { caption: this.caption(), ...advisoryCount(items, snap.advisories.rangeNm) };
        }
        const ofKind = items.filter((i) => i.kind === item.kind);
        return { caption: `${item.kind} ${ofKind.indexOf(item) + 1}/${ofKind.length}`, ...advisoryDetail(item) };
    }

    override onKeyDown(_ev: KeyDownEvent): void {
        const snap = strataWx.snapshot;
        const count = snap.state === "ok" && snap.advisories ? advisories(snap.advisories.items).length : 0;
        this.index = this.index + 1 < count ? this.index + 1 : -1;
        this.redraw();
    }
}

/** A layer stepped to with the cloud dial stays on screen this long after the last turn. */
const LAYER_TIMEOUT_MS = 10_000;

type Hint = { rotate?: string; push?: string; touch?: string; longTouch?: string };

/** What Stream Deck shows for each dial's controls: the job of the cell above it. */
const HINTS: Record<CellKind | "none", Hint> = {
    airport: { rotate: "Departure / Arrival", push: "Refresh the weather", touch: "Refresh the weather" },
    wind: { push: "Refresh the weather", touch: "Refresh the weather" },
    visibility: { push: "Refresh the weather", touch: "Refresh the weather" },
    cloud: { rotate: "Step through the cloud layers", push: "Back / refresh", touch: "Back / refresh" },
    altimeter: { rotate: "As StrataWx / inHg / hPa", push: "Refresh the weather", touch: "Refresh the weather" },
    temp: { rotate: "°C / °F", push: "Refresh the weather", touch: "Refresh the weather" },
    none: { push: "Refresh the weather", touch: "Refresh the weather" },
};

/**
 * Airport Weather: a dial-only action. Copies placed side by side share one wide panel
 * through the dial strip -- the airport and its flight rules, wind, visibility, cloud,
 * altimeter, temperature -- one reading per dial. All the grouping, ordering and slicing is
 * in dial-strip.ts; this file says what to draw and what each dial does.
 *
 * Each dial keeps its own controls, from the cell above it: turning the airport dial switches
 * between departure and arrival; turning the cloud dial steps through the layers; turning the
 * altimeter or temperature dial changes its unit; pressing any dial asks for fresh weather.
 */
@action({ UUID: "com.acms.stratawx.airportstrip" })
export class AirportStripAction extends SingletonAction<AirportSettings> {
    /** Each placed dial's settings: the first dial's side, the altimeter and temperature dials' units. */
    private settings = new Map<string, AirportSettings>();
    /** Each placed dial, to set its control hints and save its choices. */
    private dials = new Map<string, DialAction<AirportSettings>>();
    /** The hint each dial was last given, so it is only sent when the dial's job changes. */
    private hinted = new Map<string, CellKind | "none">();
    /** The cloud layer being stepped through, per strip (its first dial's id). */
    private layer = new Map<string, { index: number; at: number }>();

    private strip = new DialStrip({
        defaultGroup: DEFAULT_AIRPORT_SIDE,
        draw: (count, group, ids) => {
            this.hint(ids);
            const r = this.readings(airportSide(group) || DEFAULT_AIRPORT_SIDE, ids);
            // IFR and LIFR take the whole band, so the field's flight rules show across every dial.
            return renderStrip(airportCells(r), count, flightRulesBand(r));
        },
    });

    override onWillAppear(ev: WillAppearEvent<AirportSettings>): void {
        if (!ev.action.isDial()) return;
        this.dials.set(ev.action.id, ev.action);
        this.hinted.delete(ev.action.id);
        this.settings.set(ev.action.id, ev.payload.settings ?? {});
        if (!this.strip.add(ev, airportSide(ev.payload.settings?.side))) return;
        live.add(this);
        strataWx.start();
    }

    override onWillDisappear(ev: WillDisappearEvent<AirportSettings>): void {
        this.dials.delete(ev.action.id);
        this.hinted.delete(ev.action.id);
        this.settings.delete(ev.action.id);
        this.strip.remove(ev.action.id);
        if (this.strip.size === 0) live.delete(this);
        if (live.size === 0) strataWx.stop();
    }

    override onDidReceiveSettings(ev: DidReceiveSettingsEvent<AirportSettings>): void {
        this.settings.set(ev.action.id, ev.payload.settings ?? {});
        this.strip.setGroup(ev.action.id, airportSide(ev.payload.settings?.side));
    }

    override async onDialRotate(ev: DialRotateEvent<AirportSettings>): Promise<void> {
        const at = this.cellOf(ev.action.id);
        if (!at) return;
        const mine = this.settings.get(ev.action.id) ?? {};
        switch (at.kind) {
            case "airport": {
                // The first dial's side is the strip's: switching it switches every dial that follows it.
                const side = otherSide(airportSide(mine.side) || DEFAULT_AIRPORT_SIDE);
                await this.save(ev.action, { ...mine, side });
                this.layer.delete(at.group.ids[0] ?? "");
                this.strip.setGroup(ev.action.id, side);
                return;
            }
            case "cloud": {
                const r = this.readings(at.side, at.group.ids);
                const layers = cloudLayers(r.observation);
                if (layers.length === 0) return;
                const key = at.group.ids[0] ?? "";
                const from = this.layer.get(key)?.index ?? Math.max(0, layers.findIndex((l) => l.coverage === "BKN" || l.coverage === "OVC" || l.coverage === "VV"));
                const index = Math.min(layers.length - 1, Math.max(0, from + ev.payload.ticks));
                this.layer.set(key, { index, at: Date.now() });
                await this.strip.redraw();
                // Comes back by itself, as browsing does on the other dials.
                setTimeout(() => void this.strip.redraw(), LAYER_TIMEOUT_MS + 100);
                return;
            }
            case "altimeter":
                await this.save(ev.action, { ...mine, pressureUnit: nextPressureUnit(pressureUnit(mine.pressureUnit), ev.payload.ticks) });
                await this.strip.redraw();
                return;
            case "temp":
                await this.save(ev.action, { ...mine, tempUnit: tempUnit(mine.tempUnit) === "C" ? "F" : "C" });
                await this.strip.redraw();
                return;
        }
    }

    override onDialDown(ev: DialDownEvent<AirportSettings>): Promise<void> {
        return this.press(ev.action.id);
    }

    override onTouchTap(ev: TouchTapEvent<AirportSettings>): Promise<void> {
        return this.press(ev.action.id);
    }

    /** A press leaves the cloud layers if they are being stepped through, else asks for fresh weather. */
    private async press(id: string): Promise<void> {
        const at = this.cellOf(id);
        if (!at) return;
        const key = at.group.ids[0] ?? "";
        if (at.kind === "cloud" && this.layer.has(key)) {
            this.layer.delete(key);
        } else {
            const icao = this.readings(at.side, at.group.ids).icao;
            if (icao) strataWx.refreshAirport(icao);
        }
        await this.strip.redraw();
    }

    /** Every StrataWx answer redraws the strips in one pass; dials whose part is unchanged are not sent. */
    redraw(): void {
        void this.strip.redraw();
    }

    private async save(dial: DialAction<AirportSettings>, next: AirportSettings): Promise<void> {
        this.settings.set(dial.id, next);
        await dial.setSettings(next).catch(() => undefined);
    }

    /** The strip a dial is in, its side, and the job of its cell; undefined for a dial past the last cell. */
    private cellOf(id: string): { group: StripGroup; side: AirportSide; kind: CellKind } | undefined {
        const pos = this.strip.positionOf(id);
        if (!pos) return undefined;
        const kind = LAYOUT[pos.index];
        return kind ? { group: pos.group, side: airportSide(pos.group.group) || DEFAULT_AIRPORT_SIDE, kind } : undefined;
    }

    /** Tells Stream Deck what each dial's controls do, whenever a dial's job changes. */
    private hint(ids: readonly string[]): void {
        ids.forEach((id, i) => {
            const kind = LAYOUT[i] ?? "none";
            if (this.hinted.get(id) === kind) return;
            this.hinted.set(id, kind);
            void this.dials.get(id)?.setTriggerDescription(HINTS[kind]).catch(() => this.hinted.delete(id));
        });
    }

    private readings(side: AirportSide, ids: readonly string[]): AirportReadings {
        const snap = strataWx.snapshot;
        const unitOf = (kind: CellKind) => this.settings.get(ids[LAYOUT.indexOf(kind)] ?? "");
        const key = ids[0] ?? "";
        const layer = this.layer.get(key);
        if (layer && Date.now() - layer.at > LAYER_TIMEOUT_MS) this.layer.delete(key);
        const choices = {
            pressureUnit: pressureUnit(unitOf("altimeter")?.pressureUnit),
            tempUnit: tempUnit(unitOf("temp")?.tempUnit),
            ...(this.layer.has(key) ? { cloudLayer: this.layer.get(key)!.index } : {}),
        };
        if (snap.state !== "ok") return { side, feed: snap.state, icao: null, observation: undefined, pressure: undefined, ...choices };
        const icao = airportFor(side, snap.status, snap.current.metar?.station);
        return {
            side,
            feed: "ok",
            icao,
            observation: icao ? strataWx.airportWeather(icao) : undefined,
            pressure: snap.status.units?.pressure,
            ...choices,
        };
    }
}
