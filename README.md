# WX Deck for StrataWX

From ACMS Digital Systems, makers of [Datalink Pro](https://acmsdigital.com): a Windows app that puts a virtual ACARS terminal in your MSFS 2020 or 2024 cockpit, with an automated airline dispatch office on the other end.

A Stream Deck plugin that shows the weather StrataWx is flying you through
in Microsoft Flight Simulator, on seven keys and three dials in the Panel style (the same look as
Camera Deck for ChasePlane and MSFS SimClock: Arial, a little letter spacing on the band captions,
a 1 px dark line under the band, the status line one step dimmer than the value unless it is an
alert, and 4 px rings on the dials; owner, 2026-11-12). The font is the Deck Font, one for every
key and dial of all three plugins, picked from the fonts installed in Windows in Airport Weather's
settings (or in the other two) and kept in `%APPDATA%\ACMS\deck-style.json`, which all three
watch (`src/deck-font.ts`); Arial until one is picked. Stream Deck's SVG renderer (Qt) reads
font-family as one name, so the font is named alone.
Each plugin takes a font from its settings page only when it differs from the one it last stored
(`StoredFont`): the older SDK reports the plugin's own reads of its settings the same way as a pick,
and taking those as picks put an old font back and left a settings page showing it (fixed
2026-11-13).
The keys:

| Key | Shows |
|---|---|
| **Altimeter** | QNH, in inHg or hPa as StrataWx is set |
| **Temp °C** / **Temp °F** | outside air temperature at the aircraft, the number coloured in Apple Weather's steps (blue at 0 °C or below, light blue to 14, green 15–19, yellow 20–24, orange 25–29, red 30 and up); an ice ring and FREEZING at 0 °C or below |
| **Wind** | wind at the aircraft's height (`270/18`, or `CALM`); within 3,000 ft of the ground the number is coloured by Beaufort strength: yellow 11–21 kt, orange 22–33, red 34 and up |
| **Conditions** | an icon and word for the weather at the aircraft (CLEAR, FEW, SCATTERED, BROKEN, OVERCAST, RAIN, SNOW, T-STORM, FOG, MIST), with the ceiling (lowest broken or overcast layer above the ground) or, with no ceiling, the visibility; a red ring for a thunderstorm |
| **Freezing Level** | where the temperature crosses 0 °C, in feet above sea level (FL above 18,000 ft), from the temperature levels StrataWx sets; with more than one crossing the lowest and how many, otherwise SURFACE (all below 0 °C, ice ring) or NONE (all above) |
| **Winds Aloft** (dial) | the wind at each level StrataWx sets, from the surface up: turn to step through the levels, push or tap the strip for the surface wind again |
| **Weather** (dial) | everything the keys show, on one dial: turn through Altimeter, Temp °C, Temp °F, Wind, Conditions, Freezing Level and Advisories (the count), with the same colours and alert rings; push or tap the strip to go back to the altimeter |
| **Airport Weather** (dial strip) | the departure or arrival airport's reported weather across several dials, one reading per dial; see below |
| **Advisories** | how many PIREPs and SIGMETs the StrataWx app lists on its airport page (within 100 NM of the station it takes the weather from); a red ring for any SIGMET, otherwise amber for a moderate turbulence or icing PIREP, red for severe. Press to step through them, SIGMETs first, then PIREPs, nearest first |

## Airport Weather (dial strip)

Put **Airport Weather** on dials side by side and they share **one wide panel**: one charcoal
body and one sky-blue band across all of them, each dial showing one reading.

| Dial | Caption | Shows |
|---|---|---|
| 1 | DEPARTURE or ARRIVAL | the airport (`KDAL`) and its flight rules (`VFR`); `NEAR KDFW` when the report is the nearest station's |
| 2 | WIND | `170/12G22`, `VRB/04` or `CALM`, coloured by strength like the Wind key |
| 3 | VISIBILITY | statute miles, quarters below one (`<1/4`), or `CAVOK` |
| 4 | CLOUD | the ceiling (`BKN070`), else the lowest layer (`SCT045`), else `CLEAR`; how many layers there are |
| 5 | ALTIMETER | in inHg or hPa as StrataWx is set, or as turned on that dial |
| 6 | TEMP / DEW | `25/16` °C or °F, the temperature coloured like the Temp keys; ice ring and `FREEZING` at 0 °C or below |

Each dial keeps its own controls, from the cell above it, and Stream Deck's hints for that
dial say so:

| Dial | Turn | Press / tap |
|---|---|---|
| Airport | Switch the strip between departure and arrival | Fresh weather |
| Cloud | Step through every layer, lowest first; comes back by itself after 10 s | Back from the layers, else fresh weather |
| Altimeter | As StrataWx is set, inHg, or hPa; kept in that dial's settings | Fresh weather |
| Temp / Dew | °C or °F; kept in that dial's settings | Fresh weather |
| Wind, Visibility | — | Fresh weather |

The airport's flight rules colour the **whole header band**: red for IFR, magenta for LIFR,
so a field below VFR minimums shows across every dial at once. VFR and MVFR keep sky blue.

Fewer dials show the first readings, so four on a Stream Deck + stop at the cloud and six
on a + XL show them all. The airports come from the flight plan StrataWx follows (its
departure and arrival weather hold); with no departure in the plan, the departure strip
shows the station StrataWx takes the weather from now, which on the ground is the airport
you are at. Nothing is ever left blank: `STRATAWX OFF`, `WAITING`, `NO PLAN` (no arrival
airport), `LOADING` and `NO REPORT` (no station report for the field) are spelled out on
every dial.

**Airport** in the dial's panel picks DEPARTURE or ARRIVAL. Set it on the first dial; any
dial left on **Same as first dial** follows it, so the rest can be dropped in or pasted
without opening their panels. A dial set to the other airport starts a strip of its own:
three dials of departure and three of arrival make a pair. Copies on another page or
device are separate strips.

The slicing is `src/dial-strip.ts`, the same file as in MSFS SimClock, unchanged: dials
grouped by device and setting, sorted by row then column, one drawing per strip sliced
by window, and all slices sent together on one batched redraw. The strip is drawn in parts,
so each dial is sent only its own cell and a dial whose reading did not change is sent
nothing. Text and alert rings stay inside each dial's 200 px; only the body and band run
across the joins.

## Ready-made profile

The plugin carries a **WX Deck for StrataWX** profile for the Stream Deck + XL: the seven keys across the top
row, Winds Aloft on the first dial, Weather on the second and Airport Weather across the other four
(the departure airport, wind, visibility and cloud; altimeter and temperature need six dials), everything
else empty, for you to add to. Stream Deck offers it when the plugin is installed
and does not switch to it on its own. The file is
`com.acms.stratawx.sdPlugin/profiles/StrataWX-PlusXL.streamDeckProfile`, built by
`python tools/profile/make_profile.py` from the repository root.

## How it reads StrataWx

The StrataWx desktop app runs a local weather service on `127.0.0.1:19286`. The plugin asks it
every 5 seconds, while a key is on the deck, for `/api/v1/weather/current` and
`/api/v1/weather/status`, and once a minute for `/api/v1/airport/<station>` (the advisories). An Airport Weather strip
also asks `/api/v1/airport/<icao>` for its departure or arrival airport, at most once every
five minutes per airport (reports change hourly), in the background with a 15-second time
limit, so a slow answer never holds up the deck; until the first report arrives it asks
again every 30 seconds. Nothing else: it only reads, and never changes StrataWx settings.
With StrataWx closed the keys show `--` and `STRATAWX OFF`.

## Tests

```bash
npm test
```

Checks the dial strip (grouping by device and setting, row-then-column order, blank
settings joining the first dial, slice windows, one batched redraw) and the Airport
Weather readings, each dial's choices, alerts and empty states, the shared look and the deck font (29 checks). No Stream Deck or StrataWx needed.

## Build

```bash
npm install
npm run pack
```

`npm run pack` writes `dist/com.acms.stratawx.streamDeckPlugin`; open it to install.
Raise `Version` in `com.acms.stratawx.sdPlugin/manifest.json` before each install, since
Stream Deck skips a version already installed.
