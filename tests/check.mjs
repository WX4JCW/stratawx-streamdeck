/**
 * Checks the pure parts of WX Deck: the dial strip and the Airport Weather cells.
 * No Stream Deck or StrataWx needed.
 * Run: npm test   (builds the tested files into .testbuild first)
 */
import assert from "node:assert/strict";

import { airportCells, airportFor, airportSide } from "../.testbuild/airport-strip.js";
import { DialStrip, groupStrips, sliceSvg } from "../.testbuild/dial-strip.js";
import { renderStrip } from "../.testbuild/render.js";
import { tempColor, windColor } from "../.testbuild/weather.js";

let passed = 0;
const check = (name, fn) => {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
};

console.log("\ndial strip");
const place = (id, device, column, row, group = "") => ({ id, device, column, row, group });
check("dials group by device and run left to right, row before column", () => {
    const g = groupStrips([place("c", "A", 2, 0), place("a", "A", 0, 0), place("x", "B", 0, 0), place("r1", "A", 0, 1)]);
    assert.deepEqual(g.map((s) => [s.device, s.ids]), [["A", ["a", "c", "r1"]], ["B", ["x"]]]);
});
check("a dial with nothing set joins the first dial's airport; one set differently splits off", () => {
    const g = groupStrips([
        place("a", "A", 0, 0, "arrival"), place("b", "A", 1, 0), place("c", "A", 2, 0, "departure"), place("d", "A", 3, 0),
    ], "departure");
    assert.deepEqual(g.map((s) => [s.group, s.ids]), [["arrival", ["a", "b", "d"]], ["departure", ["c"]]]);
});
check("each slice is 200x100 and looks through its own window", () => {
    assert.match(sliceSvg("<g/>", 0), /width="200" height="100" viewBox="0 0 200 100">/);
    assert.match(sliceSvg("<g/>", 3), /viewBox="600 0 200 100"/);
});
await (async () => {
    const sent = [];
    const draws = [];
    const strip = new DialStrip({
        defaultGroup: "departure",
        draw: (count, group) => {
            draws.push([count, group]);
            return `<rect width="${count * 200}"/>`;
        },
    });
    const ev = (id, column, controller = "Encoder") => ({
        action: { id, device: { id: "D" }, setFeedback: async (f) => { sent.push([id, f]); } },
        payload: { controller, coordinates: { column, row: 0 } },
    });
    strip.add(ev("b", 1));
    strip.add(ev("a", 0));
    assert.equal(strip.add(ev("k", 2, "Keypad")), false, "keys never join");
    assert.equal(sent.length, 0);
    await strip.redraw();
    assert.deepEqual(draws, [[2, "departure"]]);
    const box = (uri) => /viewBox="([^"]+)"/.exec(Buffer.from(uri.split(",")[1], "base64").toString("utf8"))?.[1];
    assert.deepEqual(sent.map(([id, f]) => [id, box(f.canvas)]), [["a", "0 0 200 100"], ["b", "200 0 200 100"]]);
    passed++;
    console.log("  ok  one batched draw per strip, each dial in its own window, keys ignored");
})();

console.log("\nairport weather: which airport");
check("arrival and departure come from StrataWx's flight plan", () => {
    const status = { terminalHold: { departure: { icao: "kdal" }, arrival: { icao: "KSEA" } } };
    assert.equal(airportFor("departure", status, "KDFW"), "KDAL");
    assert.equal(airportFor("arrival", status, "KDFW"), "KSEA");
});
check("with no departure in the plan, the station StrataWx reads now stands in; arrival has none", () => {
    const status = { terminalHold: { departure: { icao: null }, arrival: { icao: null } } };
    assert.equal(airportFor("departure", status, "KDAL"), "KDAL");
    assert.equal(airportFor("arrival", status, "KDAL"), null);
});
check("only departure and arrival are sides; anything else follows the first dial", () => {
    assert.equal(airportSide("arrival"), "arrival");
    assert.equal(airportSide(""), "");
    assert.equal(airportSide(undefined), "");
});

console.log("\nairport weather: cells");
const obs = {
    state: "observed",
    station: "KDAL",
    wind: { directionDeg: 170, speedKt: 12, gustKt: 22 },
    visibility: { meters: 16093, cavok: false, lessThan: false },
    clouds: [{ coverage: "FEW", baseFt: 3700 }, { coverage: "BKN", baseFt: 7000 }, { coverage: "BKN", baseFt: 25000 }],
    flightRules: "VFR",
    temperatureC: 25,
    dewpointC: 16,
    altimeterInHg: 30.04,
    altimeterHpa: 1017,
};
const read = (o = obs, more = {}) => airportCells({ side: "departure", feed: "ok", icao: "KDAL", observation: o, pressure: "inHg", ...more });
check("six cells: airport, wind, visibility, cloud, altimeter, temperature", () => {
    const cells = read();
    assert.deepEqual(cells.map((c) => c.caption), ["DEPARTURE", "WIND", "VISIBILITY", "CLOUD", "ALTIMETER", "TEMP / DEW"]);
    assert.deepEqual(cells.map((c) => c.value), ["KDAL", "170/12G22", "10", "BKN070", "30.04", "25/16"]);
    assert.deepEqual(cells.map((c) => c.sub), ["VFR", "KT", "SM", "CEILING", "INHG", "°C"]);
});
check("the arrival strip names itself", () =>
    assert.equal(read(obs, { side: "arrival", icao: "KSEA" })[0]?.caption, "ARRIVAL"));
check("gusts colour the wind by the stronger of the two, as the Wind key does", () => {
    assert.equal(read()[1]?.valueColor, windColor(22));
    assert.equal(read()[5]?.valueColor, tempColor(25));
});
check("wind reads CALM, VRB and 360 the way a METAR does", () => {
    const w = (wind) => read({ ...obs, wind })[1]?.value;
    assert.equal(w({ directionDeg: 0, speedKt: 2, gustKt: null }), "CALM");
    assert.equal(w({ directionDeg: "VRB", speedKt: 4, gustKt: null }), "VRB/04");
    assert.equal(w({ directionDeg: 0, speedKt: 8, gustKt: null }), "360/08");
    assert.equal(w(null), "--");
});
check("visibility: CAVOK, quarters below a mile, less-than kept", () => {
    const v = (visibility) => read({ ...obs, visibility })[2]?.value;
    assert.equal(v({ cavok: true }), "CAVOK");
    assert.equal(v({ meters: 402, lessThan: true }), "<1/4");
    assert.equal(v({ meters: 4828 }), "3");
});
check("cloud shows the ceiling first, else the lowest layer, else CLEAR", () => {
    const c = (clouds) => read({ ...obs, clouds })[3];
    assert.deepEqual([c([{ coverage: "SCT", baseFt: 4500 }])?.value, c([{ coverage: "SCT", baseFt: 4500 }])?.sub], ["SCT045", "NO CEILING"]);
    assert.equal(c([{ coverage: "OVC", baseFt: 800 }, { coverage: "FEW", baseFt: 300 }])?.value, "OVC008");
    assert.equal(c([{ coverage: "SKC", baseFt: null }])?.value, "CLEAR");
    assert.equal(read({ ...obs, clouds: undefined })[3]?.value, "--");
});
check("altimeter follows StrataWx's unit", () => {
    assert.deepEqual([read(obs, { pressure: "hPa" })[4]?.value, read(obs, { pressure: "hPa" })[4]?.sub], ["1017", "HPA"]);
});
check("a nearby station's report says whose it is", () =>
    assert.equal(read({ ...obs, state: "nearby", station: "KDFW" })[0]?.sub, "NEAR KDFW"));
check("empty states are spelled out on every cell, never blank", () => {
    const subs = (r) => airportCells({ side: "departure", observation: undefined, pressure: "inHg", icao: "KDAL", feed: "ok", ...r }).map((c) => [c.value, c.sub]);
    assert.deepEqual(subs({ feed: "off" })[0], ["--", "STRATAWX OFF"]);
    assert.deepEqual(subs({ feed: "waiting" })[3], ["--", "WAITING"]);
    assert.deepEqual(subs({ icao: null })[0], ["NO PLAN", "NO PLAN"]);
    assert.deepEqual(subs({})[0], ["KDAL", "LOADING"]);
    assert.deepEqual(subs({ observation: { state: "modelled" } })[1], ["--", "NO REPORT"]);
    for (const s of subs({ feed: "off" })) assert.ok(s[1] !== "");
});

console.log("\nairport weather: drawing");
check("one panel the full width, each cell's text in the middle of its own dial", () => {
    const svg = renderStrip(read(), 6);
    assert.ok(svg.includes('<rect x="2" y="2" width="1196" height="96" rx="14" fill="#141416"/>'));
    const xs = [...svg.matchAll(/<text x="(\d+)"/g)].map((m) => Number(m[1]));
    assert.equal(xs.length, 18);
    for (const x of xs) assert.equal(x % 200, 100);
    assert.match(svg, />170\/12G22</);
});
check("fewer dials show the first cells", () => {
    const svg = renderStrip(read(), 2);
    assert.ok(svg.includes(">KDAL<") && svg.includes(">WIND<") && !svg.includes(">VISIBILITY<"));
});

console.log(`\n${passed} checks passed\n`);
