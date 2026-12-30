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

const lcm = (a: number, b: number): number => Math.abs((a * b) / gcd(a, b));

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

const layoutMosaic = (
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

const isCleanHorizontalBand = (
    placements: GridPlacement[],
    template: number,
    row: number,
    targetRows: number
): boolean => {
    const spansIntoRow = placements.some((p) => p.row < row && p.row + p.rows > row);

    if (spansIntoRow) return false;

    const sameRow = placements.filter((p) => p.row === row);

    if (sameRow.some((p) => p.rows !== targetRows)) return false;

    const colSum = sameRow.reduce((acc, p) => acc + p.cols, 0);

    return colSum === template;
};

export const insertMediaAdjacent = (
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

    const $pos = doc.resolve(pos);
    const newMedia = cleanNewMedia(newMediaRaw);

    if ($pos.parent.type.name !== "mosaic") {
        const existingJson = toMediaJson(target, { cols: null, rows: null, aspectRatio: null });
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
        return;
    }

    const mosaicNode = $pos.parent;
    const mosaicPos = $pos.before($pos.depth);
    let template = clampSpan(mosaicNode.attrs["template"], 2, 24);
    const targetIndex = $pos.index($pos.depth);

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
    const tp = placements[targetIndex];

    if (!tp) return;

    if (direction === "left" || direction === "right") {
        if (children[targetIndex].cols >= 2) {
            const totalCols = children[targetIndex].cols;
            const leftCols = Math.ceil(totalCols / 2);
            const rightCols = totalCols - leftCols;
            const rows = children[targetIndex].rows;

            if (direction === "right") {
                children[targetIndex].cols = leftCols;
                children.splice(targetIndex + 1, 0, { json: newMedia, cols: rightCols, rows });
            } else {
                children[targetIndex].cols = rightCols;
                children.splice(targetIndex, 0, { json: newMedia, cols: leftCols, rows });
            }
        } else {
            const sameRow = placements.filter((p) => p.row === tp.row);
            const sameRowIndices = new Set(sameRow.map((p) => p.index));

            if (sameRow.length === children.length) {
                template = Math.min(24, template + 1);
                const insertIdx = direction === "left" ? targetIndex : targetIndex + 1;

                children.splice(insertIdx, 0, { json: newMedia, cols: 1, rows: tp.rows });
            } else {
                const newRowCount = sameRow.length + 1;
                const candidateTemplate = lcm(template, newRowCount);
                const cleanBand = isCleanHorizontalBand(placements, template, tp.row, tp.rows);

                if (cleanBand && candidateTemplate <= 24) {
                    const scale = candidateTemplate / template;
                    const targetCellCols = candidateTemplate / newRowCount;
                    const allSameRowSquares = sameRow.every((p) => p.cols === 1 && p.rows === 1);
                    const targetCellRows =
                        allSameRowSquares && template >= 2
                            ? targetCellCols
                            : Math.max(1, Math.min(24, Math.round(tp.rows * scale)));

                    for (let i = 0; i < children.length; i += 1) {
                        if (sameRowIndices.has(i)) {
                            children[i].cols = targetCellCols;
                            children[i].rows = targetCellRows;
                        } else {
                            children[i].cols = Math.min(24, children[i].cols * scale);
                            if (template >= 2) {
                                children[i].rows = Math.min(24, children[i].rows * scale);
                            }
                        }
                    }

                    const insertIdx = direction === "left" ? targetIndex : targetIndex + 1;

                    children.splice(insertIdx, 0, {
                        json: newMedia,
                        cols: targetCellCols,
                        rows: targetCellRows
                    });
                    template = candidateTemplate;
                } else {
                    template = Math.min(24, template + 1);
                    const otherRows = new Map<number, GridPlacement[]>();

                    for (const p of placements) {
                        if (p.row === tp.row) continue;
                        const list = otherRows.get(p.row) ?? [];

                        list.push(p);
                        otherRows.set(p.row, list);
                    }

                    const oldTemplate = template - 1;

                    for (const list of otherRows.values()) {
                        const rowSum = list.reduce((acc, p) => acc + p.cols, 0);

                        if (rowSum === oldTemplate) {
                            const rightmost = list.reduce((best, p) =>
                                p.col > best.col ? p : best
                            );

                            children[rightmost.index].cols = Math.min(
                                24,
                                children[rightmost.index].cols + 1
                            );
                        }
                    }

                    const insertIdx = direction === "left" ? targetIndex : targetIndex + 1;

                    children.splice(insertIdx, 0, { json: newMedia, cols: 1, rows: tp.rows });
                }
            }
        }
    } else {
        const nextRow = tp.row + tp.rows;
        const occupied = new Set<string>();
        let nextRowHasItem = false;

        for (const p of placements) {
            for (let r = p.row; r < p.row + p.rows; r += 1) {
                for (let c = p.col; c < p.col + p.cols; c += 1) {
                    occupied.add(`${r}:${c}`);
                    if (r === nextRow) {
                        nextRowHasItem = true;
                    }
                }
            }
        }

        let slotFree = true;

        for (let c = tp.col; c < tp.col + tp.cols; c += 1) {
            if (occupied.has(`${nextRow}:${c}`)) {
                slotFree = false;
                break;
            }
        }

        if (slotFree && nextRowHasItem) {
            let insertIdx = 0;

            for (const p of placements) {
                const beforeTarget = p.row < nextRow || (p.row === nextRow && p.col < tp.col);

                if (beforeTarget && p.index + 1 > insertIdx) {
                    insertIdx = p.index + 1;
                }
            }

            children.splice(insertIdx, 0, { json: newMedia, cols: tp.cols, rows: 1 });
        } else {
            const bandBottom = tp.row + tp.rows - 1;
            let insertAfter = 0;

            for (const p of placements) {
                if (p.row <= bandBottom && p.index + 1 > insertAfter) {
                    insertAfter = p.index + 1;
                }
            }

            children.splice(insertAfter, 0, { json: newMedia, cols: template, rows: tp.rows });
        }
    }

    const normalized = normalizeMosaicItems(template, children);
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

export const stepMediaSpan = (
    editor: Editor,
    pos: number | undefined,
    axis: "cols" | "rows",
    delta: -1 | 1
): void => {
    if (pos === undefined) return;

    const { doc } = editor.state;
    const node = doc.nodeAt(pos);

    if (!node) return;

    const $pos = doc.resolve(pos);

    if ($pos.parent.type.name !== "mosaic") return;

    const maxCols = clampSpan($pos.parent.attrs["template"], 2, 24);
    const max = axis === "cols" ? maxCols : 24;
    const current = clampSpan(node.attrs[axis], 1, max);
    const next = Math.min(max, Math.max(1, current + delta));

    if (next === current) return;

    const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        [axis]: next === 1 ? null : next
    });

    editor.view.dispatch(tr);
};
