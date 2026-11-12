import type { JsonObject } from "@elgato/utils";

import type { Look } from "./render.js";
import type { AirportObservation, Status } from "./stratawx.js";
import { tempColor, visibilitySm, windColor } from "./weather.js";

/**
 * What the Airport Weather strip says: an airport's reported weather laid out across the
 * dials, one reading per dial. Pure, so every cell can be tested without StrataWx.
 */

/** Which airport a strip shows. Blank joins the first dial's strip on the deck. */
export type AirportSide = "departure" | "arrival";

export type AirportSettings = {
    /** "departure", "arrival", or blank to follow the first dial. */
    side?: string;
} & JsonObject;

/** The side a dial asked for, or "" when blank or unknown (it then follows the first dial). */
export function airportSide(value: unknown): AirportSide | "" {
    return value === "departure" || value === "arrival" ? value : "";
}

/** The side a strip draws: a first dial with nothing set shows the departure airport. */
export const DEFAULT_AIRPORT_SIDE: AirportSide = "departure";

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

/** Captions of the cells, left to right; the first names the airport. */
const CAPTIONS = ["", "WIND", "VISIBILITY", "CLOUD", "ALTIMETER", "TEMP / DEW"] as const;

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
};

/**
 * The cells, left to right: the airport and its flight rules, wind, visibility, cloud,
 * altimeter, temperature and dew point -- six, so a Stream Deck + XL is filled. A strip of
 * fewer dials shows the first ones. Missing data is said on every cell, never left blank.
 */
export function airportCells(r: AirportReadings): Look[] {
    const name = r.side === "arrival" ? "ARRIVAL" : "DEPARTURE";
    const captions = CAPTIONS.map((c, i) => (i === 0 ? name : c));
    const empty = (first: string, sub: string): Look[] =>
        captions.map((caption, i) => ({ caption, value: i === 0 ? first : "--", sub }));

    if (r.feed !== "ok") return empty("--", r.feed === "waiting" ? "WAITING" : "STRATAWX OFF");
    if (r.icao === null) return empty("NO PLAN", "NO PLAN");
    const o = r.observation;
    if (o === undefined) return empty(r.icao, "LOADING");
    if (!hasReport(o)) return empty(r.icao, "NO REPORT");

    return [
        { caption: name, value: r.icao, sub: o.state === "nearby" && o.station ? `NEAR ${o.station}` : (o.flightRules ?? "") },
        windCell(o),
        visibilityCell(o),
        cloudCell(o),
        altimeterCell(o, r.pressure),
        tempCell(o),
    ];
}

/** A report from the field itself or the nearest station; modelled or failed ones are not reports. */
function hasReport(o: AirportObservation): boolean {
    return o.state === "observed" || o.state === "nearby";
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

/** The ceiling (lowest broken, overcast or obscured layer), else the lowest layer, else CLEAR. */
function cloudCell(o: AirportObservation): Look {
    const layers = (o.clouds ?? []).filter((l) => typeof l.baseFt === "number" && /^(FEW|SCT|BKN|OVC|VV)$/.test(l.coverage));
    const ceiling = layers
        .filter((l) => l.coverage === "BKN" || l.coverage === "OVC" || l.coverage === "VV")
        .sort((a, b) => a.baseFt! - b.baseFt!)[0];
    const lowest = [...layers].sort((a, b) => a.baseFt! - b.baseFt!)[0];
    const layer = ceiling ?? lowest;
    if (!layer) {
        return o.clouds === undefined || o.skyMissing
            ? { caption: "CLOUD", value: "--", sub: "NOT REPORTED" }
            : { caption: "CLOUD", value: "CLEAR", sub: "NO CEILING" };
    }
    const value = `${layer.coverage}${String(Math.round(layer.baseFt! / 100)).padStart(3, "0")}`;
    return { caption: "CLOUD", value, sub: ceiling ? "CEILING" : "NO CEILING" };
}

/** In the unit StrataWx is set to, as the Altimeter key does. */
function altimeterCell(o: AirportObservation, pressure: string | undefined): Look {
    const inHg = (pressure ?? "inHg").toLowerCase() === "inhg";
    const value = inHg ? o.altimeterInHg : o.altimeterHpa;
    if (typeof value !== "number") return { caption: "ALTIMETER", value: "--", sub: "NOT REPORTED" };
    return { caption: "ALTIMETER", value: inHg ? value.toFixed(2) : String(Math.round(value)), sub: inHg ? "INHG" : "HPA" };
}

function tempCell(o: AirportObservation): Look {
    const t = o.temperatureC;
    if (typeof t !== "number") return { caption: "TEMP / DEW", value: "--", sub: "NOT REPORTED" };
    const d = o.dewpointC;
    const value = `${Math.round(t)}/${typeof d === "number" ? Math.round(d) : "--"}`;
    return { caption: "TEMP / DEW", value, sub: "°C", valueColor: tempColor(Math.round(t)) };
}
