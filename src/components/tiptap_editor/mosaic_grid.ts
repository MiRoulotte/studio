import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export type AdjacentDirection = "left" | "right" | "bottom";
export type ResizeSide = "top" | "right" | "bottom" | "left";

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

const isRealMediaType = (type: string | undefined): boolean => type === "image" || type === "video";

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

    if (node.type.name === "mosaicSlot") {
        return { type: "mosaicSlot" };
    }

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
    if (entry.json.type === "mosaicSlot") {
        return { type: "mosaicSlot" };
    }

    const attrs: Record<string, unknown> = { ...(entry.json.attrs ?? {}) };

    attrs["cols"] = entry.cols > 1 ? Math.min(24, entry.cols) : null;
    attrs["rows"] = entry.rows > 1 ? Math.min(24, entry.rows) : null;

    return { ...entry.json, attrs };
};

const slotEntry = (): MosaicItemEntry => ({
    json: { type: "mosaicSlot" },
    cols: 1,
    rows: 1
});

const readMosaicChildren = (mosaicNode: ProseMirrorNode, template: number): MosaicItemEntry[] => {
    const children: MosaicItemEntry[] = [];

    for (let i = 0; i < mosaicNode.childCount; i += 1) {
        const child = mosaicNode.child(i);

        children.push({
            json: toMediaJson(child),
            cols: clampSpan(child.attrs["cols"], 1, template),
            rows: clampSpan(child.attrs["rows"], 1, 24)
        });
    }

    return children;
};

const serializeMatrix = (
    matrix: Array<Array<MosaicItemEntry | null>>,
    rows: number,
    template: number
): MosaicItemEntry[] => {
    const seen = new Set<MosaicItemEntry>();
    const out: MosaicItemEntry[] = [];

    for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < template; c += 1) {
            const cell = matrix[r]?.[c] ?? null;

            if (!cell) {
                out.push(slotEntry());
                continue;
            }

            if (cell.json.type === "mosaicSlot") {
                out.push(slotEntry());
                continue;
            }

            if (!seen.has(cell)) {
                seen.add(cell);
                out.push(cell);
            }
        }
    }

    return out;
};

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

export const sanitizeContentForExport = (nodes: JSONContent[]): JSONContent[] => {
    const result: JSONContent[] = [];

    for (const node of nodes) {
        if (node.type !== "mosaic") {
            result.push(node);
            continue;
        }

        const allItems = node.content ?? [];
        const realItems = allItems.filter((item) => isRealMediaType(item.type));

        if (realItems.length === 0) {
            continue;
        }

        if (realItems.length === 1) {
            const single = realItems[0];
            const attrs: Record<string, unknown> = { ...(single.attrs ?? {}) };

            attrs["cols"] = null;
            attrs["rows"] = null;
            result.push({ ...single, attrs });
            continue;
        }

        // Preserve mosaicSlot items inside active mosaics so blank spaces survive save/reload
        let template = clampSpan(node.attrs?.["template"], 2, 24);
        const entries: MosaicItemEntry[] = allItems
            .filter((item) => isRealMediaType(item.type) || item.type === "mosaicSlot")
            .map((item) => ({
                json: item.type === "mosaicSlot" ? { type: "mosaicSlot" } : item,
                cols: item.type === "mosaicSlot" ? 1 : clampSpan(item.attrs?.["cols"], 1, template),
                rows: item.type === "mosaicSlot" ? 1 : clampSpan(item.attrs?.["rows"], 1, 24)
            }));

        const hasSlots = entries.some((item) => item.json.type === "mosaicSlot");

        if (!hasSlots) {
            const allRowsOne = entries.every((item) => item.rows === 1);
            const colSum = entries.reduce((acc, item) => acc + item.cols, 0);

            if (allRowsOne && colSum < template) {
                template = Math.max(1, colSum);
            }

            const normalized = normalizeMosaicItems(template, entries);

            result.push({
                ...node,
                attrs: { ...(node.attrs ?? {}), template: normalized.template },
                content: normalized.items.map(applySpanAttrs)
            });
            continue;
        }

        result.push({
            ...node,
            attrs: { ...(node.attrs ?? {}), template },
            content: entries.map(applySpanAttrs)
        });
    }

    return result;
};

export const addStandaloneEmptyEdge = (
    editor: Editor,
    pos: number,
    direction: AdjacentDirection
): void => {
    const { doc } = editor.state;
    const target = doc.nodeAt(pos);

    if (!target || !isRealMediaType(target.type.name)) return;

    const existingJson = toMediaJson(target, { cols: null, rows: null });
    const slotJson: JSONContent = { type: "mosaicSlot" };
    const template = direction === "bottom" ? 1 : 2;
    const content = direction === "left" ? [slotJson, existingJson] : [existingJson, slotJson];

    editor
        .chain()
        .focus()
        .insertContentAt(
            { from: pos, to: pos + target.nodeSize },
            { type: "mosaic", attrs: { template }, content }
        )
        .run();
};

export const addMosaicEmptyEdge = (
    editor: Editor,
    mosaicPos: number,
    direction: AdjacentDirection
): void => {
    const { doc } = editor.state;
    const mosaicNode = doc.nodeAt(mosaicPos);

    if (!mosaicNode || mosaicNode.type.name !== "mosaic") return;

    const template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const children = readMosaicChildren(mosaicNode, template);
    const placements = layoutMosaic(template, children);
    const totalRows = placements.reduce((m, p) => Math.max(m, p.row + p.rows), 1);

    let newTemplate = template;
    const nextChildren: MosaicItemEntry[] = [];

    if (direction === "left" || direction === "right") {
        if (template >= 24) return;
        newTemplate = template + 1;

        for (let r = 0; r < totalRows; r += 1) {
            const rowItems = placements
                .filter((p) => p.row === r)
                .sort((a, b) => a.index - b.index)
                .map((p) => children[p.index]);

            if (direction === "left") {
                nextChildren.push(slotEntry(), ...rowItems);
            } else {
                nextChildren.push(...rowItems, slotEntry());
            }
        }
    } else {
        if (totalRows >= 24) return;
        nextChildren.push(...children);

        const lastRow = totalRows - 1;
        const occupiedLastRow = new Set<number>();

        for (const p of placements) {
            if (p.row <= lastRow && p.row + p.rows > lastRow) {
                for (let c = p.col; c < p.col + p.cols; c += 1) {
                    occupiedLastRow.add(c);
                }
            }
        }

        for (let c = 0; c < template; c += 1) {
            if (!occupiedLastRow.has(c)) {
                nextChildren.push(slotEntry());
            }
        }

        for (let c = 0; c < template; c += 1) {
            nextChildren.push(slotEntry());
        }
    }

    const mosaicJson: JSONContent = {
        type: "mosaic",
        attrs: { template: newTemplate },
        content: nextChildren.map(applySpanAttrs)
    };

    editor
        .chain()
        .focus()
        .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, mosaicJson)
        .run();
};

export const canAddMosaicEdge = (
    mosaicNode: ProseMirrorNode,
    direction: AdjacentDirection
): boolean => {
    if (mosaicNode.type.name !== "mosaic") return false;

    const template = clampSpan(mosaicNode.attrs["template"], 2, 24);

    if (direction === "left" || direction === "right") {
        return template < 24;
    }

    const children = readMosaicChildren(mosaicNode, template);
    const placements = layoutMosaic(template, children);
    const totalRows = placements.reduce((m, p) => Math.max(m, p.row + p.rows), 1);

    return totalRows < 24;
};

export const canRemoveMosaicEdge = (
    mosaicNode: ProseMirrorNode,
    direction: AdjacentDirection
): boolean => {
    if (mosaicNode.type.name !== "mosaic") return false;

    const template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const children = readMosaicChildren(mosaicNode, template);
    const placements = layoutMosaic(template, children);
    const totalRows = placements.reduce((m, p) => Math.max(m, p.row + p.rows), 1);

    if (direction === "left" || direction === "right") {
        if (template <= 1) return false;
        const targetCol = direction === "left" ? 0 : template - 1;

        return !placements.some(
            (p) =>
                isRealMediaType(children[p.index].json.type) &&
                p.col <= targetCol &&
                p.col + p.cols > targetCol
        );
    }

    if (totalRows <= 1) return false;
    const targetRow = totalRows - 1;

    return !placements.some(
        (p) =>
            isRealMediaType(children[p.index].json.type) &&
            p.row <= targetRow &&
            p.row + p.rows > targetRow
    );
};

export const removeMosaicEdge = (
    editor: Editor,
    mosaicPos: number,
    direction: AdjacentDirection
): void => {
    const { doc } = editor.state;
    const mosaicNode = doc.nodeAt(mosaicPos);

    if (!mosaicNode || !canRemoveMosaicEdge(mosaicNode, direction)) return;

    const template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const children = readMosaicChildren(mosaicNode, template);
    const placements = layoutMosaic(template, children);
    const totalRows = placements.reduce((m, p) => Math.max(m, p.row + p.rows), 1);

    const matrix: Array<Array<MosaicItemEntry | null>> = Array.from({ length: totalRows }, () =>
        Array.from({ length: template }, () => null)
    );

    for (const p of placements) {
        const entry = children[p.index];

        for (let r = p.row; r < p.row + p.rows; r += 1) {
            for (let c = p.col; c < p.col + p.cols; c += 1) {
                matrix[r][c] = entry;
            }
        }
    }

    let nextTemplate = template;
    let nextRows = totalRows;

    if (direction === "left") {
        for (const row of matrix) {
            row.shift();
        }
        nextTemplate = template - 1;
    } else if (direction === "right") {
        for (const row of matrix) {
            row.pop();
        }
        nextTemplate = template - 1;
    } else {
        matrix.pop();
        nextRows = totalRows - 1;
    }

    const nextChildren = serializeMatrix(matrix, nextRows, nextTemplate);

    if (nextChildren.length === 1 && isRealMediaType(nextChildren[0].json.type)) {
        const single = nextChildren[0];
        const standalone: JSONContent = {
            ...single.json,
            attrs: {
                ...(single.json.attrs ?? {}),
                cols: null,
                rows: null
            }
        };

        editor
            .chain()
            .focus()
            .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, standalone)
            .run();
        return;
    }

    const mosaicJson: JSONContent = {
        type: "mosaic",
        attrs: { template: nextTemplate },
        content: nextChildren.map(applySpanAttrs)
    };

    editor
        .chain()
        .focus()
        .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, mosaicJson)
        .run();
};

export interface ResizeBounds {
    minCols: number;
    maxCols: number;
    minRows: number;
    maxRows: number;
}

export const computeResizeBounds = (
    doc: ProseMirrorNode,
    pos: number,
    side: ResizeSide
): ResizeBounds | null => {
    const node = doc.nodeAt(pos);

    if (!node) return null;

    const $pos = doc.resolve(pos);

    if ($pos.parent.type.name !== "mosaic") return null;

    const mosaicNode = $pos.parent;
    const template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const targetIndex = $pos.index($pos.depth);
    const children = readMosaicChildren(mosaicNode, template);
    const placements = layoutMosaic(template, children);
    const tp = placements[targetIndex];

    if (!tp) return null;

    const isBlockedByReal = (row: number, col: number): boolean => {
        for (const p of placements) {
            if (p.index === targetIndex) continue;
            if (!isRealMediaType(children[p.index].json.type)) continue;
            if (row >= p.row && row < p.row + p.rows && col >= p.col && col < p.col + p.cols) {
                return true;
            }
        }

        return false;
    };

    let maxCols = tp.cols;
    let maxRows = tp.rows;

    if (side === "right") {
        let endCol = tp.col + tp.cols - 1;

        while (endCol + 1 < template) {
            let blocked = false;

            for (let r = tp.row; r < tp.row + tp.rows; r += 1) {
                if (isBlockedByReal(r, endCol + 1)) {
                    blocked = true;
                    break;
                }
            }
            if (blocked) break;
            endCol += 1;
        }
        maxCols = endCol - tp.col + 1;
    } else if (side === "left") {
        let startCol = tp.col;

        while (startCol - 1 >= 0) {
            let blocked = false;

            for (let r = tp.row; r < tp.row + tp.rows; r += 1) {
                if (isBlockedByReal(r, startCol - 1)) {
                    blocked = true;
                    break;
                }
            }
            if (blocked) break;
            startCol -= 1;
        }
        maxCols = tp.col + tp.cols - startCol;
    } else if (side === "bottom") {
        let endRow = tp.row + tp.rows - 1;

        while (endRow + 1 < 24) {
            let blocked = false;

            for (let c = tp.col; c < tp.col + tp.cols; c += 1) {
                if (isBlockedByReal(endRow + 1, c)) {
                    blocked = true;
                    break;
                }
            }
            if (blocked) break;
            endRow += 1;
        }
        maxRows = endRow - tp.row + 1;
    } else if (side === "top") {
        let startRow = tp.row;

        while (startRow - 1 >= 0) {
            let blocked = false;

            for (let c = tp.col; c < tp.col + tp.cols; c += 1) {
                if (isBlockedByReal(startRow - 1, c)) {
                    blocked = true;
                    break;
                }
            }
            if (blocked) break;
            startRow -= 1;
        }
        maxRows = tp.row + tp.rows - startRow;
    }

    return {
        minCols: 1,
        maxCols: Math.max(1, maxCols),
        minRows: 1,
        maxRows: Math.max(1, maxRows)
    };
};

export const resizeMosaicItem = (
    editor: Editor,
    pos: number | undefined,
    side: ResizeSide,
    nextSpan: number
): void => {
    if (pos === undefined) return;

    const { doc } = editor.state;
    const node = doc.nodeAt(pos);

    if (!node) return;

    const $pos = doc.resolve(pos);

    if ($pos.parent.type.name !== "mosaic") return;

    const mosaicNode = $pos.parent;
    const mosaicPos = $pos.before($pos.depth);
    const targetIndex = $pos.index($pos.depth);
    const template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const children = readMosaicChildren(mosaicNode, template);
    const placements = layoutMosaic(template, children);
    const tp = placements[targetIndex];

    if (!tp) return;

    const bounds = computeResizeBounds(doc, pos, side);

    if (!bounds) return;

    const totalRows = placements.reduce((m, p) => Math.max(m, p.row + p.rows), 1);

    let newStartRow = tp.row;
    let newEndRow = tp.row + tp.rows - 1;
    let newStartCol = tp.col;
    let newEndCol = tp.col + tp.cols - 1;

    if (side === "right") {
        const clamped = Math.min(bounds.maxCols, Math.max(1, Math.round(nextSpan)));

        if (clamped === tp.cols) return;
        newEndCol = tp.col + clamped - 1;
    } else if (side === "left") {
        const clamped = Math.min(bounds.maxCols, Math.max(1, Math.round(nextSpan)));

        if (clamped === tp.cols) return;
        newStartCol = newEndCol - clamped + 1;
    } else if (side === "bottom") {
        const clamped = Math.min(bounds.maxRows, Math.max(1, Math.round(nextSpan)));

        if (clamped === tp.rows) return;
        newEndRow = tp.row + clamped - 1;
    } else if (side === "top") {
        const clamped = Math.min(bounds.maxRows, Math.max(1, Math.round(nextSpan)));

        if (clamped === tp.rows) return;
        newStartRow = newEndRow - clamped + 1;
    }

    const updatedTarget: MosaicItemEntry = {
        json: children[targetIndex].json,
        cols: newEndCol - newStartCol + 1,
        rows: newEndRow - newStartRow + 1
    };

    let matrixRows = Math.max(totalRows, newEndRow + 1);
    const matrix: Array<Array<MosaicItemEntry | null>> = Array.from({ length: matrixRows }, () =>
        Array.from({ length: template }, () => null)
    );

    for (let r = newStartRow; r <= newEndRow; r += 1) {
        for (let c = newStartCol; c <= newEndCol; c += 1) {
            matrix[r][c] = updatedTarget;
        }
    }

    for (const p of placements) {
        if (p.index === targetIndex) continue;
        const entry = children[p.index];

        if (!isRealMediaType(entry.json.type)) continue;

        for (let r = p.row; r < p.row + p.rows; r += 1) {
            for (let c = p.col; c < p.col + p.cols; c += 1) {
                if (matrix[r]?.[c] === null) {
                    matrix[r][c] = entry;
                }
            }
        }
    }

    for (const p of placements) {
        if (p.index === targetIndex) continue;
        const entry = children[p.index];

        if (entry.json.type !== "mosaicSlot") continue;

        if (matrix[p.row]?.[p.col] === null) {
            matrix[p.row][p.col] = entry;
        }
    }

    if (side === "bottom" && newEndRow < tp.row + tp.rows - 1) {
        while (matrixRows > 1) {
            const lastRow = matrix[matrixRows - 1];
            const allEmpty = lastRow.every(
                (cell) => cell === null || cell.json.type === "mosaicSlot"
            );

            if (!allEmpty || matrixRows - 1 <= newEndRow) break;
            matrix.pop();
            matrixRows -= 1;
        }
    }

    const nextChildren = serializeMatrix(matrix, matrixRows, template);
    const mosaicJson: JSONContent = {
        type: "mosaic",
        attrs: { template },
        content: nextChildren.map(applySpanAttrs)
    };

    editor
        .chain()
        .focus()
        .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, mosaicJson)
        .run();
};

export const swapMosaicItems = (
    editor: Editor,
    mosaicPos: number,
    fromIndex: number,
    toIndex: number
): boolean => {
    if (fromIndex === toIndex) return false;

    const { doc } = editor.state;
    const mosaicNode = doc.nodeAt(mosaicPos);

    if (!mosaicNode || mosaicNode.type.name !== "mosaic") return false;

    const template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const children = readMosaicChildren(mosaicNode, template);
    const fromEntry = children[fromIndex];
    const toEntry = children[toIndex];

    if (!fromEntry || !toEntry) return false;
    if (!isRealMediaType(fromEntry.json.type)) return false;

    if (isRealMediaType(toEntry.json.type)) {
        const tempJson = fromEntry.json;

        children[fromIndex] = { ...fromEntry, json: toEntry.json };
        children[toIndex] = { ...toEntry, json: tempJson };
    } else if (fromEntry.cols === 1 && fromEntry.rows === 1) {
        children[fromIndex] = slotEntry();
        children[toIndex] = fromEntry;
    } else {
        const placements = layoutMosaic(template, children);
        const totalRows = placements.reduce((m, p) => Math.max(m, p.row + p.rows), 1);
        const toPlacement = placements[toIndex];

        if (!toPlacement) return false;

        const matrix: Array<Array<MosaicItemEntry | null>> = Array.from({ length: totalRows }, () =>
            Array.from({ length: template }, () => null)
        );

        for (const p of placements) {
            if (p.index === fromIndex || p.index === toIndex) continue;
            const entry = children[p.index];

            if (!isRealMediaType(entry.json.type)) continue;

            for (let r = p.row; r < p.row + p.rows; r += 1) {
                for (let c = p.col; c < p.col + p.cols; c += 1) {
                    if (matrix[r]?.[c] === null) {
                        matrix[r][c] = entry;
                    }
                }
            }
        }

        const moved: MosaicItemEntry = { json: fromEntry.json, cols: 1, rows: 1 };

        matrix[toPlacement.row][toPlacement.col] = moved;

        const nextChildren = serializeMatrix(matrix, totalRows, template);
        const mosaicJson: JSONContent = {
            type: "mosaic",
            attrs: { template },
            content: nextChildren.map(applySpanAttrs)
        };

        editor
            .chain()
            .focus()
            .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, mosaicJson)
            .run();
        return true;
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
    return true;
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
    let template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const children = readMosaicChildren(mosaicNode, template);
    const placements = layoutMosaic(template, children);
    const tp = placements[targetIndex];

    if (!tp) return;

    const totalRows = placements.reduce((m, p) => Math.max(m, p.row + p.rows), 1);

    // Deleting a real image/video inside a mosaic replaces its footprint with blank mosaicSlot(s)
    // so blank spaces can be placed anywhere in the grid without shifting neighboring photos.
    if (target.type.name !== "mosaicSlot") {
        const remainingRealCount = children.filter(
            (item, idx) => idx !== targetIndex && isRealMediaType(item.json.type)
        ).length;

        if (remainingRealCount === 0) {
            const tr = editor.state.tr.delete(mosaicPos, mosaicPos + mosaicNode.nodeSize);

            editor.view.dispatch(tr);
            editor.commands.focus();
            return;
        }

        const matrix: Array<Array<MosaicItemEntry | null>> = Array.from({ length: totalRows }, () =>
            Array.from({ length: template }, () => null)
        );

        for (const p of placements) {
            if (p.index === targetIndex) continue;
            const entry = children[p.index];

            for (let r = p.row; r < p.row + p.rows; r += 1) {
                for (let c = p.col; c < p.col + p.cols; c += 1) {
                    matrix[r][c] = entry;
                }
            }
        }

        const nextChildren = serializeMatrix(matrix, totalRows, template);
        const mosaicJson: JSONContent = {
            type: "mosaic",
            attrs: { template },
            content: nextChildren.map(applySpanAttrs)
        };

        editor
            .chain()
            .focus()
            .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, mosaicJson)
            .run();
        return;
    }

    const removeIndices = new Set<number>();

    const slotCellsInCol = placements.filter(
        (p) =>
            p.col === tp.col &&
            p.cols === 1 &&
            p.rows === 1 &&
            children[p.index].json.type === "mosaicSlot"
    );
    const colAllSlots = template > 1 && slotCellsInCol.length === totalRows;

    if (colAllSlots) {
        for (const p of slotCellsInCol) {
            removeIndices.add(p.index);
        }
        template -= 1;
    } else {
        const slotCellsInRow = placements.filter(
            (p) =>
                p.row === tp.row &&
                p.cols === 1 &&
                p.rows === 1 &&
                children[p.index].json.type === "mosaicSlot"
        );
        const rowAllSlots = totalRows > 1 && slotCellsInRow.length === template;

        if (rowAllSlots) {
            for (const p of slotCellsInRow) {
                removeIndices.add(p.index);
            }
        } else {
            removeIndices.add(targetIndex);
        }
    }

    const remaining = children.filter((_, idx) => !removeIndices.has(idx));
    const realItems = remaining.filter((item) => isRealMediaType(item.json.type));

    if (realItems.length === 0) {
        const tr = editor.state.tr.delete(mosaicPos, mosaicPos + mosaicNode.nodeSize);

        editor.view.dispatch(tr);
        editor.commands.focus();
        return;
    }

    if (remaining.length === 1) {
        const single = realItems[0];
        const standalone: JSONContent = {
            ...single.json,
            attrs: {
                ...(single.json.attrs ?? {}),
                cols: null,
                rows: null
            }
        };

        editor
            .chain()
            .focus()
            .insertContentAt({ from: mosaicPos, to: mosaicPos + mosaicNode.nodeSize }, standalone)
            .run();
        return;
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
