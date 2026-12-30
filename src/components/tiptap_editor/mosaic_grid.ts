import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export type AdjacentDirection = "left" | "right" | "bottom";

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

        const realItems = (node.content ?? []).filter((item) => isRealMediaType(item.type));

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

        let template = clampSpan(node.attrs?.["template"], 2, 24);
        const entries: MosaicItemEntry[] = realItems.map((item) => ({
            json: item,
            cols: clampSpan(item.attrs?.["cols"], 1, template),
            rows: clampSpan(item.attrs?.["rows"], 1, 24)
        }));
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
    const children: MosaicItemEntry[] = [];

    for (let i = 0; i < mosaicNode.childCount; i += 1) {
        const child = mosaicNode.child(i);

        children.push({
            json: toMediaJson(child),
            cols: clampSpan(child.attrs["cols"], 1, template),
            rows: clampSpan(child.attrs["rows"], 1, 24)
        });
    }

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

export const resizeMosaicItem = (
    editor: Editor,
    pos: number | undefined,
    nextCols: number,
    nextRows: number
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

    const children: MosaicItemEntry[] = [];

    for (let i = 0; i < mosaicNode.childCount; i += 1) {
        const child = mosaicNode.child(i);

        children.push({
            json: toMediaJson(child),
            cols: clampSpan(child.attrs["cols"], 1, template),
            rows: clampSpan(child.attrs["rows"], 1, 24)
        });
    }

    const placements = layoutMosaic(template, children);
    const tp = placements[targetIndex];

    if (!tp) return;

    const clampedCols = Math.min(template, Math.max(1, Math.round(nextCols)));
    const clampedRows = Math.min(24, Math.max(1, Math.round(nextRows)));

    if (clampedCols === tp.cols && clampedRows === tp.rows) return;

    const consumed = new Set<number>();
    const newRowEnd = tp.row + clampedRows - 1;
    const newColEnd = Math.min(template - 1, tp.col + clampedCols - 1);

    for (const p of placements) {
        if (p.index === targetIndex) continue;
        if (children[p.index].json.type !== "mosaicSlot") continue;

        if (p.row >= tp.row && p.row <= newRowEnd && p.col >= tp.col && p.col <= newColEnd) {
            consumed.add(p.index);
        }
    }

    const nextChildren: MosaicItemEntry[] = [];

    for (let i = 0; i < children.length; i += 1) {
        if (consumed.has(i)) continue;

        if (i === targetIndex) {
            nextChildren.push({
                json: children[i].json,
                cols: clampedCols,
                rows: clampedRows
            });

            if (clampedCols < tp.cols && clampedRows === 1 && tp.rows === 1) {
                const freed = tp.cols - clampedCols;

                for (let k = 0; k < freed; k += 1) {
                    nextChildren.push(slotEntry());
                }
            }
        } else {
            nextChildren.push(children[i]);
        }
    }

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

    const children: MosaicItemEntry[] = [];

    for (let i = 0; i < mosaicNode.childCount; i += 1) {
        const child = mosaicNode.child(i);

        children.push({
            json: toMediaJson(child),
            cols: clampSpan(child.attrs["cols"], 1, template),
            rows: clampSpan(child.attrs["rows"], 1, 24)
        });
    }

    const placements = layoutMosaic(template, children);
    const tp = placements[targetIndex];

    if (!tp) return;

    const totalRows = placements.reduce((m, p) => Math.max(m, p.row + p.rows), 1);
    const removeIndices = new Set<number>();

    if (target.type.name === "mosaicSlot") {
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
    } else {
        removeIndices.add(targetIndex);
    }

    const remaining = children.filter((_, idx) => !removeIndices.has(idx));
    const realItems = remaining.filter((item) => isRealMediaType(item.json.type));

    if (realItems.length === 0) {
        const tr = editor.state.tr.delete(mosaicPos, mosaicPos + mosaicNode.nodeSize);

        editor.view.dispatch(tr);
        editor.commands.focus();
        return;
    }

    if (
        remaining.length === 1 ||
        (target.type.name !== "mosaicSlot" && realItems.length === 1 && mosaicNode.childCount === 2)
    ) {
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
