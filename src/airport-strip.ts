import type { JsonObject } from "@elgato/utils";

import type { Look } from "./render.js";
import type { AirportObservation, Status } from "./stratawx.js";
import { ICE, tempColor, visibilitySm, windColor } from "./weather.js";

/**
 * What the Airport Weather strip says, and which job each dial has: an airport's reported
 * weather laid out across the dials, one reading per dial. Pure, so every cell can be tested
 * without StrataWx.
 */

/** Which airport a strip shows. Blank joins the first dial's strip on the deck. */
export type AirportSide = "departure" | "arrival";

/** The altimeter dial's unit: as StrataWx is set, or held on one by turning that dial. */
export type PressureUnit = "auto" | "inhg" | "hpa";
/** The temperature dial's unit, turned on that dial. */
export type TempUnit = "C" | "F";

export type AirportSettings = {
    /** "departure", "arrival", or blank to follow the first dial. Turning the first dial switches it. */
    side?: string;
    /** The altimeter dial's choice: "auto", "inhg" or "hpa". */
    pressureUnit?: string;
    /** The temperature dial's choice: "C" or "F". */
    tempUnit?: string;
} & JsonObject;

/** The side a dial asked for, or "" when blank or unknown (it then follows the first dial). */
export function airportSide(value: unknown): AirportSide | "" {
    return value === "departure" || value === "arrival" ? value : "";
}

/** The side a strip draws: a first dial with nothing set shows the departure airport. */
export const DEFAULT_AIRPORT_SIDE: AirportSide = "departure";

/** The other airport, for a turn of the airport dial. */
export function otherSide(side: AirportSide): AirportSide {
    return side === "departure" ? "arrival" : "departure";
}

/**
 * The airport for a side, from the flight plan StrataWx follows (its terminal weather hold).
 * With no departure in the plan, the departure strip shows the station StrataWx takes the
 * weather from now, which on the ground is the airport the aircraft is sitting at.
 */
export function airportFor(side: AirportSide, status: Status | undefined, station: string | undefined): string | null {
    const icao = status?.terminalHold?.[side]?.icao;
    if (typeof icao === "string" && icao.trim() !== "") return icao.trim().toUpperCase();
    if (side === "departure" && station) return station.toUpperCase();
    return null;
}

/** The job of each cell, and so of the dial under it. */
export type CellKind = "airport" | "wind" | "visibility" | "cloud" | "altimeter" | "temp";

/**
 * The cells, left to right: six, so a Stream Deck + XL is filled. A strip of fewer dials
 * shows the first ones.
 */
export const LAYOUT: readonly CellKind[] = ["airport", "wind", "visibility", "cloud", "altimeter", "temp"];

const CAPTIONS: Record<CellKind, string> = {
    airport: "",
    wind: "WIND",
    visibility: "VISIBILITY",
    cloud: "CLOUD",
    altimeter: "ALTIMETER",
    temp: "TEMP / DEW",
};

/** Everything one strip reads. */
export type AirportReadings = {
    side: AirportSide;
    /** "ok" when StrataWx answers, "waiting" before its first weather, "off" when it is closed. */
    feed: "ok" | "waiting" | "off";
    icao: string | null;
    /** The airport's reported weather; undefined until StrataWx has sent it. */
    observation: AirportObservation | undefined;
    /** StrataWx's pressure unit, "inHg" or "hPa". */
    pressure: string | undefined;
    /** The altimeter dial's choice; "auto" follows StrataWx. */
    pressureUnit?: PressureUnit;
    /** The temperature dial's choice. */
    tempUnit?: TempUnit;
    /** The cloud layer being stepped through with the cloud dial, if it is being turned. */
    cloudLayer?: number;
};

/**
 * The cells, left to right: the airport and its flight rules, wind, visibility, cloud,
 * altimeter, temperature and dew point. Missing data is said on every cell, never left blank.
 */
export function airportCells(r: AirportReadings): Look[] {
    const name = r.side === "arrival" ? "ARRIVAL" : "DEPARTURE";
    const captions = LAYOUT.map((kind) => (kind === "airport" ? name : CAPTIONS[kind]));
    const empty = (first: string, sub: string): Look[] =>
        captions.map((caption, i) => ({ caption, value: i === 0 ? first : "--", sub }));

    if (r.feed !== "ok") return empty("--", r.feed === "waiting" ? "WAITING" : "STRATAWX OFF");
    if (r.icao === null) return empty("NO PLAN", "NO PLAN");
    const o = r.observation;
    if (o === undefined) return empty(r.icao, "LOADING");
    if (!hasReport(o)) return empty(r.icao, "NO REPORT");

    return LAYOUT.map((kind): Look => {
        switch (kind) {
            case "airport":
                return { caption: name, value: r.icao!, sub: o.state === "nearby" && o.station ? `NEAR ${o.station}` : (o.flightRules ?? "") };
            case "wind":
                return windCell(o);
            case "visibility":
                return visibilityCell(o);
            case "cloud":
                return cloudCell(o, r.cloudLayer);
            case "altimeter":
                return altimeterCell(o, r.pressureUnit === "inhg" || r.pressureUnit === "hpa" ? r.pressureUnit : (r.pressure ?? "inHg").toLowerCase() === "inhg" ? "inhg" : "hpa");
            case "temp":
                return tempCell(o, r.tempUnit ?? "C");
        }
    });
}

/** A report from the field itself or the nearest station; modelled or failed ones are not reports. */
function hasReport(o: AirportObservation): boolean {
    return o.state === "observed" || o.state === "nearby";
}

/**
 * The colour the whole header band takes for the airport's flight rules, or undefined to keep
 * sky blue: IFR red and LIFR magenta, the chart colours, so a field below minimums for VFR
 * is seen across every dial at once. VFR and MVFR keep the strip's own colour.
 */
export function flightRulesBand(r: AirportReadings): string | undefined {
    if (r.feed !== "ok" || !r.observation || !hasReport(r.observation)) return undefined;
    switch (r.observation.flightRules) {
        case "IFR":
            return "#FF4040";
        case "LIFR":
            return "#E040FB";
        default:
            return undefined;
    }
}

function windCell(o: AirportObservation): Look {
    const w = o.wind;
    if (!w) return { caption: "WIND", value: "--", sub: "NOT REPORTED" };
    const gust = typeof w.gustKt === "number" ? w.gustKt : null;
    if (w.speedKt < 3 && gust === null) return { caption: "WIND", value: "CALM", sub: "KT" };
    const dir = w.directionDeg === "VRB" ? "VRB" : String(w.directionDeg === 0 ? 360 : w.directionDeg).padStart(3, "0");
    const value = `${dir}/${String(w.speedKt).padStart(2, "0")}${gust !== null ? `G${gust}` : ""}`;
    return { caption: "WIND", value, sub: "KT", valueColor: windColor(Math.max(w.speedKt, gust ?? 0)) };
}

function visibilityCell(o: AirportObservation): Look {
    const v = o.visibility;
    if (v?.cavok) return { caption: "VISIBILITY", value: "CAVOK", sub: "10 KM OR MORE" };
    if (!v || typeof v.meters !== "number") return { caption: "VISIBILITY", value: "--", sub: "NOT REPORTED" };
    return { caption: "VISIBILITY", value: `${v.lessThan ? "<" : ""}${visibilitySm(v.meters)}`, sub: "SM" };
}

/** The reported cloud layers, lowest first, as METAR groups. */
export function cloudLayers(o: AirportObservation | undefined): { coverage: string; baseFt: number }[] {
    return (o?.clouds ?? [])
        .filter((l): l is { coverage: string; baseFt: number } => typeof l.baseFt === "number" && /^(FEW|SCT|BKN|OVC|VV)$/.test(l.coverage))
        .sort((a, b) => a.baseFt - b.baseFt);
}

const isCeiling = (coverage: string): boolean => coverage === "BKN" || coverage === "OVC" || coverage === "VV";
const layerText = (l: { coverage: string; baseFt: number }): string => `${l.coverage}${String(Math.round(l.baseFt / 100)).padStart(3, "0")}`;

/**
 * At rest: the ceiling (lowest broken, overcast or obscured layer), else the lowest layer,
 * else CLEAR. Turning the cloud dial steps through every layer, lowest first.
 */
function cloudCell(o: AirportObservation, browse: number | undefined): Look {
    const layers = cloudLayers(o);
    const browsed = browse === undefined ? undefined : layers[browse];
    if (browse !== undefined && browsed) {
        return { caption: `CLOUD ${browse + 1}/${layers.length}`, value: layerText(browsed), sub: isCeiling(browsed.coverage) ? "CEILING LAYER" : "LAYER" };
    }
    const layer = layers.find((l) => isCeiling(l.coverage)) ?? layers[0];
    if (!layer) {
        return o.clouds === undefined || o.skyMissing
            ? { caption: "CLOUD", value: "--", sub: "NOT REPORTED" }
            : { caption: "CLOUD", value: "CLEAR", sub: "NO CEILING" };
    }
    const more = layers.length > 1 ? ` · ${layers.length} LAYERS` : "";
    return { caption: "CLOUD", value: layerText(layer), sub: (isCeiling(layer.coverage) ? "CEILING" : "NO CEILING") + more };
}

function altimeterCell(o: AirportObservation, unit: "inhg" | "hpa"): Look {
    const value = unit === "inhg" ? o.altimeterInHg : o.altimeterHpa;
    if (typeof value !== "number") return { caption: "ALTIMETER", value: "--", sub: "NOT REPORTED" };
    return { caption: "ALTIMETER", value: unit === "inhg" ? value.toFixed(2) : String(Math.round(value)), sub: unit === "inhg" ? "INHG" : "HPA" };
}

/**
 * Temperature and dew point in the unit chosen on that dial, the temperature coloured like
 * the Temp keys. At 0 °C or below the cell gets the ice ring and FREEZING, as the Temp keys do.
 */
function tempCell(o: AirportObservation, unit: TempUnit): Look {
    const t = o.temperatureC;
    if (typeof t !== "number") return { caption: "TEMP / DEW", value: "--", sub: "NOT REPORTED" };
    const d = o.dewpointC;
    const shown = (c: number) => Math.round(unit === "F" ? (c * 9) / 5 + 32 : c);
    const value = `${shown(t)}/${typeof d === "number" ? shown(d) : "--"}`;
    const freezing = Math.round(t) <= 0;
    return {
        caption: "TEMP / DEW",
        value,
        sub: freezing ? "FREEZING" : unit === "F" ? "°F" : "°C",
        valueColor: tempColor(Math.round(t)),
        ...(freezing ? { accent: ICE } : {}),
    };
}

/** The altimeter unit after a turn: as StrataWx is set, inHg, hPa, round again. */
export function nextPressureUnit(unit: PressureUnit, ticks: number): PressureUnit {
    const order: PressureUnit[] = ["auto", "inhg", "hpa"];
    return order[(((order.indexOf(unit) + ticks) % 3) + 3) % 3] ?? "auto";
}

export function pressureUnit(value: unknown): PressureUnit {
    return value === "inhg" || value === "hpa" ? value : "auto";
}

export function tempUnit(value: unknown): TempUnit {
    return value === "F" ? "F" : "C";
}
