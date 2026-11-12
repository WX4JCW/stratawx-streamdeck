/**
 * Dial strip: copies of one dial action that sit side by side on a Stream Deck + or + XL
 * share one wide picture, each dial showing its own 200x100 slice of it.
 *
 * Self-contained on purpose -- no plugin logic and no Stream Deck import -- so the same file
 * can be copied into any of the deck plugins unchanged. The plugin supplies two things: a
 * group key per dial (a setting such as departure / arrival, or nothing), and a draw
 * function that returns the SVG markup for the whole strip.
 *
 * How it works:
 * - Each dial registers on willAppear with its id, device and coordinates, and leaves on
 *   willDisappear. Keys, and actions inside a multi-action, are ignored.
 * - Dials are grouped by device plus group key. A dial with no key set joins the group of
 *   the first dial on its device, so the option can be set once on the first dial and the
 *   rest dropped or pasted next to it. Switching Stream Deck pages sends willDisappear for
 *   the old page and willAppear for the new one, so copies on another page never mix.
 * - Each group is sorted by row, then column. It is `count` x 200 wide and 100 high.
 * - The draw function runs once per group, told the group's dials left to right (so an option
 *   kept on the first dial, such as a colour, can apply to the whole strip), and every dial
 *   gets that same markup inside
 *   `<svg width="200" height="100" viewBox="i*200 0 200 100">`, sent with setFeedback to
 *   the layout's pixmap item.
 * - Any change -- data, a dial added, moved or removed, a group key edited -- schedules one
 *   redraw of every group on the next microtask, so a strip never shows half an update.
 *   A slice identical to the one last sent to that dial is not sent again.
 * - A draw function may instead return the strip in parts (StripPicture): the full-width
 *   background once, and each cell's own markup. Each dial is then sent only the background
 *   and its own cell, so a dial whose cell did not change is not sent anything -- a countdown
 *   ticking in one cell no longer resends every dial each second.
 *
 * Drawing guideline: keep each piece of text or icon inside one 200 px cell. Backgrounds
 * and bands may run the full width, but anything that straddles a join is cut in two by
 * the dial boundary and lands on two separately drawn images.
 */

/** Width and height of one dial's slice of the touch strip, in SVG units. */
export const SLICE_WIDTH = 200;
export const SLICE_HEIGHT = 100;

/**
 * A strip drawn in parts. `background` spans the whole width (body, band) and goes to every
 * dial; `cells[i]` is cell i's own markup, in whole-strip coordinates (x from i*200 to
 * i*200+200), and goes only to dial i.
 */
export type StripPicture = { background: string; cells: readonly string[] };

/**
 * Draws a whole strip: `count` dials wide (`count * SLICE_WIDTH`), `SLICE_HEIGHT` high.
 * Returns SVG inner markup only -- no `<svg>` wrapper; each dial's slice adds its own --
 * either as one string every dial gets whole (needed when something moves across the
 * joins, such as a slide), or as a StripPicture so each dial gets only its own cell.
 * `ids` are the strip's dials left to right, so an option kept on the first dial (`ids[0]`),
 * such as a colour, can be read for the whole strip.
 */
export type DrawStrip = (count: number, group: string, ids: readonly string[]) => string | StripPicture;

/** The part of a dial action the strip needs: Stream Deck's DialAction fits it as is. */
export type StripDial = {
    readonly id: string;
    setFeedback(feedback: Record<string, string>): Promise<void>;
};

/**
 * The parts of a Stream Deck willAppear event the strip reads. `WillAppearEvent` from
 * @elgato/streamdeck fits it as is, so `strip.add(ev, ...)` needs no conversion.
 */
export type StripAppearEvent = {
    readonly action: {
        readonly id: string;
        readonly device: { readonly id: string };
        setFeedback?(feedback: Record<string, string>): Promise<void>;
    };
    readonly payload: {
        readonly controller: string;
        readonly coordinates?: { readonly column: number; readonly row: number };
    };
};

export type DialStripOptions = {
    draw: DrawStrip;
    /** `key` of the pixmap (canvas) item in the dial's layout JSON. Default `canvas`. */
    layoutKey?: string;
    /** Group key used when the first dial on a device has none set. Default "". */
    defaultGroup?: string;
    /** Told about a draw or send that failed; the strip carries on with the rest. */
    onError?: (id: string, err: unknown) => void;
};

/** Where one dial sits, and the group key it asked for ("" when none). */
export type StripPlace = {
    id: string;
    device: string;
    column: number;
    row: number;
    group: string;
};

/** One strip: the dials of one device and group, left to right. */
export type StripGroup = {
    device: string;
    group: string;
    ids: string[];
};

/**
 * Group dials into strips. Pure, so the whole rule can be tested on plain objects.
 *
 * Devices come out in id order, and a device's groups in the order of their first dial.
 * Ties on the same row and column (which Stream Deck never sends) fall back to the id so
 * the result never depends on registration order.
 */
export function groupStrips(places: readonly StripPlace[], defaultGroup = ""): StripGroup[] {
    const byDevice = new Map<string, StripPlace[]>();
    for (const p of places) {
        const list = byDevice.get(p.device);
        if (list) list.push(p);
        else byDevice.set(p.device, [p]);
    }

    const out: StripGroup[] = [];
    for (const device of [...byDevice.keys()].sort()) {
        const dials = [...(byDevice.get(device) ?? [])].sort(
            (a, b) => a.row - b.row || a.column - b.column || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        );
        // A dial with no key joins the first dial's group; a first dial with none uses the default.
        const firstKey = dials[0]?.group.trim() || defaultGroup;
        const groups = new Map<string, string[]>();
        for (const d of dials) {
            const key = d.group.trim() || firstKey;
            const ids = groups.get(key);
            if (ids) ids.push(d.id);
            else groups.set(key, [d.id]);
        }
        for (const [group, ids] of groups) out.push({ device, group, ids });
    }
    return out;
}

/** One dial's slice: the whole strip's markup, seen through a window `index` dials across. */
export function sliceSvg(inner: string, index: number): string {
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${SLICE_WIDTH}" height="${SLICE_HEIGHT}" ` +
        `viewBox="${index * SLICE_WIDTH} 0 ${SLICE_WIDTH} ${SLICE_HEIGHT}">${inner}</svg>`
    );
}

/** As a data URI, the form setFeedback takes for a pixmap item. */
export function sliceUri(inner: string, index: number): string {
    return `data:image/svg+xml;base64,${Buffer.from(sliceSvg(inner, index), "utf8").toString("base64")}`;
}

type Member = StripPlace & { dial: StripDial; sent: string };

export class DialStrip {
    readonly #members = new Map<string, Member>();
    readonly #draw: DrawStrip;
    readonly #layoutKey: string;
    readonly #defaultGroup: string;
    readonly #onError: (id: string, err: unknown) => void;
    #pending: Promise<void> | undefined;

    constructor(options: DialStripOptions) {
        this.#draw = options.draw;
        this.#layoutKey = options.layoutKey ?? "canvas";
        this.#defaultGroup = options.defaultGroup ?? "";
        this.#onError = options.onError ?? (() => {});
    }

    /** How many dials are in strips right now. */
    get size(): number {
        return this.#members.size;
    }

    has(id: string): boolean {
        return this.#members.has(id);
    }

    /**
     * Join a dial from its willAppear event. Keys and multi-action entries are ignored (they
     * have no strip to be part of); returns whether the dial joined. Calling it again for the
     * same id replaces its place, which is what a move looks like.
     */
    add(ev: StripAppearEvent, group?: string): boolean {
        const { action, payload } = ev;
        const at = payload.coordinates;
        if (payload.controller !== "Encoder" || at === undefined || typeof action.setFeedback !== "function") {
            return false;
        }
        const dial: StripDial = { id: action.id, setFeedback: (f) => action.setFeedback!(f) };
        this.#members.set(action.id, {
            id: action.id,
            device: action.device.id,
            column: at.column,
            row: at.row,
            group: group ?? "",
            dial,
            sent: "",
        });
        void this.redraw();
        return true;
    }

    /** Leave, from willDisappear. The dials left behind are re-sliced. */
    remove(id: string): void {
        if (this.#members.delete(id)) void this.redraw();
    }

    /** The dial's group key changed, from didReceiveSettings. */
    setGroup(id: string, group?: string): void {
        const m = this.#members.get(id);
        if (m === undefined) return;
        m.group = group ?? "";
        void this.redraw();
    }

    /** The strips as they stand, left to right; for logging and tests. */
    groups(): StripGroup[] {
        return groupStrips([...this.#members.values()], this.#defaultGroup);
    }

    /**
     * Where a dial sits: its strip and its cell, 0 for the leftmost. For giving each dial its
     * own job by position (turning one cell, pressing another). Undefined when not in a strip.
     */
    positionOf(id: string): { group: StripGroup; index: number } | undefined {
        for (const group of this.groups()) {
            const index = group.ids.indexOf(id);
            if (index >= 0) return { group, index };
        }
        return undefined;
    }

    /**
     * Ask for a redraw of every strip. Calls in the same tick share one pass, run on the
     * next microtask; the promise settles when that pass has been sent.
     */
    redraw(): Promise<void> {
        this.#pending ??= Promise.resolve().then(() => {
            this.#pending = undefined;
            return this.#flush();
        });
        return this.#pending;
    }

    async #flush(): Promise<void> {
        const sends: Promise<void>[] = [];
        for (const g of this.groups()) {
            let picture: string | StripPicture;
            try {
                picture = this.#draw(g.ids.length, g.group, g.ids);
            } catch (err) {
                for (const id of g.ids) this.#onError(id, err);
                continue;
            }
            // Every slice of a group is sent in the same pass, back to back.
            g.ids.forEach((id, index) => {
                const m = this.#members.get(id);
                if (m === undefined) return;
                const inner = typeof picture === "string" ? picture : picture.background + (picture.cells[index] ?? "");
                const uri = sliceUri(inner, index);
                if (uri === m.sent) return;
                m.sent = uri;
                sends.push(
                    m.dial.setFeedback({ [this.#layoutKey]: uri }).catch((err: unknown) => {
                        if (m.sent === uri) m.sent = "";
                        this.#onError(id, err);
                    }),
                );
            });
        }
        await Promise.all(sends);
    }
}
