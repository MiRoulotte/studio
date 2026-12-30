import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export type AdjacentDirection = "left" | "right" | "bottom";

export interface EmptyMosaicSlot {
    row: number;
    col: number;
}

interface GridPlacement {
    index: number;
    row: number;
    col: number;
    cols: number;
    rows: number;
}

interface MosaicItemEntry {
    json: JSONContent;
    cols: number;
    rows: number;
}

const gcd = (a: number, b: number): number => {
    let x = Math.abs(Math.trunc(a));
    let y = Math.abs(Math.trunc(b));

    while (y !== 0) {
        const temp = y;

        y = x % y;
        x = temp;
    }

    return x || 1;
};

export const clampSpan = (val: unknown, fallback = 1, max = 24): number => {
    const num = typeof val === "number" ? val : Number(val);

    if (!Number.isInteger(num) || num < 1) return fallback;

    return Math.min(max, num);
};

const toMediaJson = (
    node: ProseMirrorNode,
    overrides?: { cols?: number | null; rows?: number | null; aspectRatio?: string | null }
): JSONContent => {
    const base = node.toJSON() as JSONContent;
    const attrs: Record<string, unknown> = { ...(base.attrs ?? {}) };

    if (overrides && "cols" in overrides) {
        attrs["cols"] =
            overrides.cols === 1 || overrides.cols === undefined ? null : overrides.cols;
    } else if (attrs["cols"] === 1) {
        attrs["cols"] = null;
    }

    if (overrides && "rows" in overrides) {
        attrs["rows"] =
            overrides.rows === 1 || overrides.rows === undefined ? null : overrides.rows;
    } else if (attrs["rows"] === 1) {
        attrs["rows"] = null;
    }

    if (overrides && "aspectRatio" in overrides) {
        attrs["aspectRatio"] = overrides.aspectRatio ?? null;
    }

    return { ...base, attrs };
};

const applySpanAttrs = (entry: MosaicItemEntry): JSONContent => {
    const attrs: Record<string, unknown> = { ...(entry.json.attrs ?? {}) };

    attrs["cols"] = entry.cols > 1 ? Math.min(24, entry.cols) : null;
    attrs["rows"] = entry.rows > 1 ? Math.min(24, entry.rows) : null;

    return { ...entry.json, attrs };
};

const cleanNewMedia = (media: JSONContent): JSONContent => ({
    ...media,
    attrs: {
        ...(media.attrs ?? {}),
        cols: null,
        rows: null,
        aspectRatio: null
    }
});

export const layoutMosaic = (
    template: number,
    items: Array<{ cols: number; rows: number }>
): GridPlacement[] => {
    const safeTemplate = clampSpan(template, 2, 24);
    const occupied = new Set<string>();
    const placements: GridPlacement[] = [];

    const isFree = (row: number, col: number, cols: number, rows: number): boolean => {
        if (col + cols > safeTemplate) return false;

        for (let r = row; r < row + rows; r += 1) {
            for (let c = col; c < col + cols; c += 1) {
                if (occupied.has(`${r}:${c}`)) return false;
            }
        }

        return true;
    };

    const mark = (row: number, col: number, cols: number, rows: number): void => {
        for (let r = row; r < row + rows; r += 1) {
            for (let c = col; c < col + cols; c += 1) {
                occupied.add(`${r}:${c}`);
            }
        }
    };

    let cursorRow = 0;
    let cursorCol = 0;

    for (let index = 0; index < items.length; index += 1) {
        const cols = clampSpan(items[index].cols, 1, safeTemplate);
        const rows = clampSpan(items[index].rows, 1, 24);

        let row = cursorRow;
        let col = cursorCol;

        while (!isFree(row, col, cols, rows)) {
            col += 1;
            if (col + cols > safeTemplate) {
                col = 0;
                row += 1;
            }
        }

        mark(row, col, cols, rows);
        placements.push({ index, row, col, cols, rows });

        cursorRow = row;
        cursorCol = col + cols;
        if (cursorCol >= safeTemplate) {
            cursorCol = 0;
            cursorRow += 1;
        }
    }

    return placements;
};

const normalizeMosaicItems = (
    template: number,
    items: MosaicItemEntry[]
): { template: number; items: MosaicItemEntry[] } => {
    if (items.length === 0) {
        return { template: clampSpan(template, 2, 24), items };
    }

    let g = clampSpan(template, 2, 24);

    for (const item of items) {
        g = gcd(g, clampSpan(item.cols, 1, 24));
    }

    if (g > 1) {
        const allRowsDivisible = items.every((item) => clampSpan(item.rows, 1, 24) % g === 0);
        const allRowsOne = items.every((item) => clampSpan(item.rows, 1, 24) === 1);

        if (allRowsDivisible) {
            return {
                template: Math.max(1, template / g),
                items: items.map((item) => ({
                    ...item,
                    cols: Math.max(1, item.cols / g),
                    rows: Math.max(1, item.rows / g)
                }))
            };
        }

        if (allRowsOne) {
            return {
                template: Math.max(1, template / g),
                items: items.map((item) => ({
                    ...item,
                    cols: Math.max(1, item.cols / g)
                }))
            };
        }
    }

    return { template: clampSpan(template, 1, 24), items };
};

export const computeEmptyMosaicSlots = (node: ProseMirrorNode): EmptyMosaicSlot[] => {
    const template = clampSpan(node.attrs["template"], 2, 24);
    const items: Array<{ cols: number; rows: number }> = [];

    for (let i = 0; i < node.childCount; i += 1) {
        const child = node.child(i);

        items.push({
            cols: clampSpan(child.attrs["cols"], 1, template),
            rows: clampSpan(child.attrs["rows"], 1, 24)
        });
    }

    if (items.length === 0) return [];

    const placements = layoutMosaic(template, items);
    const occupied = new Set<string>();
    let maxRow = 0;

    for (const p of placements) {
        for (let r = p.row; r < p.row + p.rows; r += 1) {
            if (r > maxRow) maxRow = r;
            for (let c = p.col; c < p.col + p.cols; c += 1) {
                occupied.add(`${r}:${c}`);
            }
        }
    }

    const empty: EmptyMosaicSlot[] = [];

    for (let row = 0; row <= maxRow; row += 1) {
        for (let col = 0; col < template; col += 1) {
            if (!occupied.has(`${row}:${col}`)) {
                empty.push({ row, col });
            }
        }
    }

    return empty;
};

export const insertStandaloneAdjacent = (
    editor: Editor,
    pos: number,
    direction: AdjacentDirection,
    newMediaRaw: JSONContent
): void => {
    const { doc } = editor.state;
    const target = doc.nodeAt(pos);

    if (!target || (target.type.name !== "image" && target.type.name !== "video")) {
        return;
    }

    const existingJson = toMediaJson(target, { cols: null, rows: null, aspectRatio: null });
    const newMedia = cleanNewMedia(newMediaRaw);
    const template = direction === "bottom" ? 1 : 2;
    const content = direction === "left" ? [newMedia, existingJson] : [existingJson, newMedia];

    editor
        .chain()
        .focus()
        .insertContentAt(
            { from: pos, to: pos + target.nodeSize },
            { type: "mosaic", attrs: { template }, content }
        )
        .run();
};

export const insertMosaicEdge = (
    editor: Editor,
    mosaicPos: number,
    direction: AdjacentDirection,
    newMediaRaw: JSONContent
): void => {
    const { doc } = editor.state;
    const mosaicNode = doc.nodeAt(mosaicPos);

    if (!mosaicNode || mosaicNode.type.name !== "mosaic") return;

    let template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const newMedia = cleanNewMedia(newMediaRaw);
    const children: MosaicItemEntry[] = [];

    for (let i = 0; i < mosaicNode.childCount; i += 1) {
        const child = mosaicNode.child(i);

        children.push({
            json: toMediaJson(child, { aspectRatio: null }),
            cols: clampSpan(child.attrs["cols"], 1, template),
            rows: clampSpan(child.attrs["rows"], 1, 24)
        });
    }

    const placements = layoutMosaic(template, children);

    if (direction === "left") {
        template = Math.min(24, template + 1);
        children.splice(0, 0, { json: newMedia, cols: 1, rows: 1 });
    } else if (direction === "right") {
        template = Math.min(24, template + 1);
        const row0End = placements
            .filter((p) => p.row === 0)
            .reduce((max, p) => Math.max(max, p.index + 1), 0);

        children.splice(row0End, 0, { json: newMedia, cols: 1, rows: 1 });
    } else {
        const emptySlots = computeEmptyMosaicSlots(mosaicNode);
        const maxRow = placements.reduce((m, p) => Math.max(m, p.row + p.rows - 1), 0);
        const lastRowHasEmpty = emptySlots.some((s) => s.row === maxRow);

        if (lastRowHasEmpty) {
            children.push({ json: newMedia, cols: template, rows: 1 });
        } else {
            children.push({ json: newMedia, cols: 1, rows: 1 });
        }
    }

    const mosaicJson: JSONContent = {
        type: "mosaic",
        attrs: { template },
        content: children.map(applySpanAttrs)
    };

    editor
        .chain()
        .focus()
        .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, mosaicJson)
        .run();
};

export const insertMosaicSlot = (
    editor: Editor,
    mosaicPos: number,
    targetRow: number,
    targetCol: number,
    newMediaRaw: JSONContent
): void => {
    const { doc } = editor.state;
    const mosaicNode = doc.nodeAt(mosaicPos);

    if (!mosaicNode || mosaicNode.type.name !== "mosaic") return;

    const template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const newMedia = cleanNewMedia(newMediaRaw);
    const children: MosaicItemEntry[] = [];

    for (let i = 0; i < mosaicNode.childCount; i += 1) {
        const child = mosaicNode.child(i);

        children.push({
            json: toMediaJson(child, { aspectRatio: null }),
            cols: clampSpan(child.attrs["cols"], 1, template),
            rows: clampSpan(child.attrs["rows"], 1, 24)
        });
    }

    const placements = layoutMosaic(template, children);
    let insertIdx = 0;

    for (const p of placements) {
        const beforeTarget = p.row < targetRow || (p.row === targetRow && p.col < targetCol);

        if (beforeTarget && p.index + 1 > insertIdx) {
            insertIdx = p.index + 1;
        }
    }

    children.splice(insertIdx, 0, { json: newMedia, cols: 1, rows: 1 });

    const mosaicJson: JSONContent = {
        type: "mosaic",
        attrs: { template },
        content: children.map(applySpanAttrs)
    };

    editor
        .chain()
        .focus()
        .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, mosaicJson)
        .run();
};

export const setMediaSpan = (
    editor: Editor,
    pos: number | undefined,
    cols: number,
    rows: number
): void => {
    if (pos === undefined) return;

    const { doc } = editor.state;
    const node = doc.nodeAt(pos);

    if (!node) return;

    const $pos = doc.resolve(pos);

    if ($pos.parent.type.name !== "mosaic") return;

    const maxCols = clampSpan($pos.parent.attrs["template"], 2, 24);
    const clampedCols = Math.min(maxCols, Math.max(1, Math.round(cols)));
    const clampedRows = Math.min(24, Math.max(1, Math.round(rows)));

    const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        cols: clampedCols === 1 ? null : clampedCols,
        rows: clampedRows === 1 ? null : clampedRows
    });

    editor.view.dispatch(tr);
};

export const deleteMediaNode = (editor: Editor, pos: number | undefined): void => {
    if (pos === undefined) return;

    const { doc } = editor.state;
    const target = doc.nodeAt(pos);

    if (!target) return;

    const $pos = doc.resolve(pos);

    if ($pos.parent.type.name !== "mosaic") {
        const tr = editor.state.tr.delete(pos, pos + target.nodeSize);

        editor.view.dispatch(tr);
        editor.commands.focus();
        return;
    }

    const mosaicNode = $pos.parent;
    const mosaicPos = $pos.before($pos.depth);
    const targetIndex = $pos.index($pos.depth);

    if (mosaicNode.childCount <= 1) {
        const tr = editor.state.tr.delete(mosaicPos, mosaicPos + mosaicNode.nodeSize);

        editor.view.dispatch(tr);
        editor.commands.focus();
        return;
    }

    if (mosaicNode.childCount === 2) {
        const siblingIndex = targetIndex === 0 ? 1 : 0;
        const sibling = mosaicNode.child(siblingIndex);
        const standalone = toMediaJson(sibling, { cols: null, rows: null });

        editor
            .chain()
            .focus()
            .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, standalone)
            .run();
        return;
    }

    let template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const remaining: MosaicItemEntry[] = [];

    for (let i = 0; i < mosaicNode.childCount; i += 1) {
        if (i === targetIndex) continue;
        const child = mosaicNode.child(i);

        remaining.push({
            json: toMediaJson(child),
            cols: clampSpan(child.attrs["cols"], 1, template),
            rows: clampSpan(child.attrs["rows"], 1, 24)
        });
    }

    const allRowsOne = remaining.every((item) => item.rows === 1);
    const colSum = remaining.reduce((acc, item) => acc + item.cols, 0);

    if (allRowsOne && colSum < template) {
        template = Math.max(1, colSum);
    }

    const normalized = normalizeMosaicItems(template, remaining);
    const mosaicJson: JSONContent = {
        type: "mosaic",
        attrs: { template: normalized.template },
        content: normalized.items.map(applySpanAttrs)
    };

    editor
        .chain()
        .focus()
        .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, mosaicJson)
        .run();
};
