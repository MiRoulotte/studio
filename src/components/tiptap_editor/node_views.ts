import type { NodeViewRenderer } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { ASPECT_RATIOS, isSafeMediaUrl } from "./extensions";
import {
    addMosaicEmptyEdge,
    addStandaloneEmptyEdge,
    canAddMosaicEdge,
    canRemoveMosaicEdge,
    clampSpan,
    computeResizeBounds,
    removeMosaicEdge,
    resizeMosaicItem,
    type AdjacentDirection,
    type ResizeSide
} from "./mosaic_grid";

const STANDALONE_RATIOS = [
    { value: "21/9", num: 21 / 9 },
    { value: "16/9", num: 16 / 9 },
    { value: "3/2", num: 3 / 2 },
    { value: "4/3", num: 4 / 3 },
    { value: "1/1", num: 1 },
    { value: "3/4", num: 3 / 4 },
    { value: "2/3", num: 2 / 3 },
    { value: "9/16", num: 9 / 16 },
    { value: "9/21", num: 9 / 21 }
] as const;

const createIconButton = (
    iconClass: string,
    title: string,
    cls: string,
    onClick: () => void
): HTMLButtonElement => {
    const btn = document.createElement("button");

    btn.type = "button";
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.className = `editor-nv-btn ${cls}`;

    const icon = document.createElement("i");

    icon.className = iconClass;
    btn.appendChild(icon);
    btn.addEventListener("mousedown", (e) => {
        e.stopPropagation();
    });
    btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
    });

    return btn;
};

const createEdgeActionButton = (
    iconClass: string,
    title: string,
    onClick: () => void
): HTMLButtonElement => {
    const btn = document.createElement("button");

    btn.type = "button";
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.setAttribute("contenteditable", "false");
    btn.className = "editor-edge-btn";

    const icon = document.createElement("i");

    icon.className = iconClass;
    btn.appendChild(icon);

    btn.addEventListener("mousedown", (e) => {
        e.stopPropagation();
    });
    btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!btn.disabled) {
            onClick();
        }
    });

    return btn;
};

const createEdgeAddButton = (
    direction: AdjacentDirection,
    title: string,
    onClick: () => void
): HTMLButtonElement => {
    const btn = createEdgeActionButton("ibm-add", title, onClick);

    btn.className = `editor-edge-add editor-edge-${direction}`;

    return btn;
};

const createAspectSelect = (
    initialValue: string,
    onChange: (value: string | null) => void
): HTMLSelectElement => {
    const select = document.createElement("select");

    select.className = "editor-nv-select";
    select.title = "Proporción (móvil / sin mosaico)";
    select.setAttribute("aria-label", "Proporción (móvil / sin mosaico)");

    const autoOpt = document.createElement("option");

    autoOpt.value = "";
    autoOpt.textContent = "Auto";
    select.appendChild(autoOpt);

    for (const ratio of ASPECT_RATIOS) {
        const opt = document.createElement("option");

        opt.value = ratio;
        opt.textContent = ratio;
        select.appendChild(opt);
    }

    select.value = initialValue;
    select.addEventListener("mousedown", (e) => e.stopPropagation());
    select.addEventListener("click", (e) => e.stopPropagation());
    select.addEventListener("change", () => {
        onChange(select.value || null);
    });

    return select;
};

const applyMediaLayoutClasses = (
    el: HTMLElement,
    baseClass: string,
    attrs: { aspectRatio?: string | null; cols?: number | null; rows?: number | null }
) => {
    const classes: string[] = [baseClass];

    if (typeof attrs.aspectRatio === "string" && attrs.aspectRatio) {
        classes.push(`aspect-ratio-${attrs.aspectRatio}`);
    }
    if (typeof attrs.cols === "number" && attrs.cols >= 1 && attrs.cols <= 24) {
        classes.push(`col-${attrs.cols}`);
    }
    if (typeof attrs.rows === "number" && attrs.rows >= 1 && attrs.rows <= 24) {
        classes.push(`row-${attrs.rows}`);
    }

    el.className = classes.join(" ");
};

const DRAG_EVENTS = new Set(["dragstart", "dragenter", "dragover", "dragleave", "drop", "dragend"]);

const shouldStopNodeViewEvent = (event: Event): boolean => {
    if (DRAG_EVENTS.has(event.type)) return false;

    return isInteractiveTarget(event.target);
};

const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;

    return Boolean(
        target.closest(
            "button, input, select, option, label, .editor-nv-bar, .editor-edge-add, .editor-edge-group, .editor-resize-handle, .editor-mosaic-slot-add"
        )
    );
};

const isInsideMosaic = (doc: ProseMirrorNode, pos: number | undefined): boolean => {
    if (pos === undefined) return false;

    try {
        return doc.resolve(pos).parent.type.name === "mosaic";
    } catch {
        return false;
    }
};

const updateNodeAttrs = (
    editor: Parameters<NodeViewRenderer>[0]["editor"],
    pos: number | undefined,
    patch: Record<string, unknown>
) => {
    if (pos === undefined) return;

    const current = editor.state.doc.nodeAt(pos);

    if (!current) return;

    const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, ...patch });

    editor.view.dispatch(tr);
};

const dispatchEditorEvent = (
    dom: HTMLElement,
    name: string,
    detail: Record<string, unknown>
): void => {
    dom.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
};

const findClosestRatio = (ratio: number): string => {
    let best: (typeof STANDALONE_RATIOS)[number] = STANDALONE_RATIOS[1];
    let bestDiff = Infinity;

    for (const candidate of STANDALONE_RATIOS) {
        const diff = Math.abs(Math.log(ratio / candidate.num));

        if (diff < bestDiff) {
            bestDiff = diff;
            best = candidate;
        }
    }

    return best.value;
};

interface ResizeHandlesOptions {
    dom: HTMLElement;
    stage: HTMLElement;
    baseClass: string;
    editor: Parameters<NodeViewRenderer>[0]["editor"];
    getPos: () => number | undefined;
    getCurrentNode: () => ProseMirrorNode;
}

const attachMediaResizeHandles = ({
    dom,
    stage,
    baseClass,
    editor,
    getPos,
    getCurrentNode
}: ResizeHandlesOptions): {
    syncVisibility: () => void;
} => {
    const topHandle = document.createElement("div");

    topHandle.className = "editor-resize-handle editor-resize-top";
    topHandle.title = "Arrastra para redimensionar";
    topHandle.setAttribute("contenteditable", "false");

    const rightHandle = document.createElement("div");

    rightHandle.className = "editor-resize-handle editor-resize-right";
    rightHandle.title = "Arrastra para cambiar columnas";
    rightHandle.setAttribute("contenteditable", "false");

    const bottomHandle = document.createElement("div");

    bottomHandle.className = "editor-resize-handle editor-resize-bottom";
    bottomHandle.title = "Arrastra para redimensionar";
    bottomHandle.setAttribute("contenteditable", "false");

    const leftHandle = document.createElement("div");

    leftHandle.className = "editor-resize-handle editor-resize-left";
    leftHandle.title = "Arrastra para cambiar columnas";
    leftHandle.setAttribute("contenteditable", "false");

    const badge = document.createElement("div");

    badge.className = "editor-resize-badge";
    badge.hidden = true;
    badge.setAttribute("contenteditable", "false");

    const bindHandle = (handle: HTMLDivElement, side: ResizeSide) => {
        handle.addEventListener("mousedown", (e) => {
            e.preventDefault();
            e.stopPropagation();
        });

        handle.addEventListener("dblclick", (e) => {
            const pos = getPos();

            if (pos === undefined || isInsideMosaic(editor.state.doc, pos)) return;

            e.preventDefault();
            e.stopPropagation();
            updateNodeAttrs(editor, pos, { aspectRatio: null });
        });

        handle.addEventListener("pointerdown", (e) => {
            const pos = getPos();

            if (pos === undefined) return;

            e.preventDefault();
            e.stopPropagation();
            handle.setPointerCapture(e.pointerId);

            const inMosaic = isInsideMosaic(editor.state.doc, pos);
            const node = getCurrentNode();
            const startX = e.clientX;
            const startY = e.clientY;

            dom.classList.add("is-resizing");
            badge.hidden = false;

            if (inMosaic) {
                const $pos = editor.state.doc.resolve(pos);
                const mosaicNode = $pos.parent;
                const template = clampSpan(mosaicNode.attrs["template"], 2, 24);
                const bounds = computeResizeBounds(editor.state.doc, pos, side);

                if (!bounds) {
                    dom.classList.remove("is-resizing");
                    badge.hidden = true;
                    return;
                }

                const gridEl = dom.parentElement;
                const gridRect = gridEl?.getBoundingClientRect();
                const gap = gridEl ? parseFloat(getComputedStyle(gridEl).columnGap) || 0 : 0;
                const gridWidth = gridRect?.width || 1;
                const cellSize = Math.max(1, (gridWidth - gap * (template - 1)) / template);
                const step = cellSize + gap;

                const startCols = clampSpan(node.attrs["cols"], 1, template);
                const startRows = clampSpan(node.attrs["rows"], 1, 24);
                const startWidth = startCols * cellSize + (startCols - 1) * gap;
                const startHeight = startRows * cellSize + (startRows - 1) * gap;

                const ratioAttr =
                    typeof node.attrs["aspectRatio"] === "string"
                        ? node.attrs["aspectRatio"]
                        : null;

                let previewCols = startCols;
                let previewRows = startRows;

                badge.textContent = `${previewCols} × ${previewRows}`;

                const onMove = (ev: PointerEvent) => {
                    const dx = ev.clientX - startX;
                    const dy = ev.clientY - startY;

                    if (side === "right") {
                        previewCols = Math.min(
                            bounds.maxCols,
                            Math.max(1, Math.round((startWidth + dx + gap) / step))
                        );
                    } else if (side === "left") {
                        previewCols = Math.min(
                            bounds.maxCols,
                            Math.max(1, Math.round((startWidth - dx + gap) / step))
                        );
                    } else if (side === "bottom") {
                        previewRows = Math.min(
                            bounds.maxRows,
                            Math.max(1, Math.round((startHeight + dy + gap) / step))
                        );
                    } else if (side === "top") {
                        previewRows = Math.min(
                            bounds.maxRows,
                            Math.max(1, Math.round((startHeight - dy + gap) / step))
                        );
                    }

                    applyMediaLayoutClasses(dom, baseClass, {
                        aspectRatio: ratioAttr,
                        cols: previewCols,
                        rows: previewRows
                    });
                    dom.classList.add("is-resizing");
                    badge.textContent = `${previewCols} × ${previewRows}`;
                };

                const finish = () => {
                    handle.removeEventListener("pointermove", onMove);
                    handle.removeEventListener("pointerup", finish);
                    handle.removeEventListener("pointercancel", finish);
                    dom.classList.remove("is-resizing");
                    badge.hidden = true;

                    const changed =
                        side === "left" || side === "right"
                            ? previewCols !== startCols
                            : previewRows !== startRows;

                    if (changed) {
                        const targetSpan =
                            side === "left" || side === "right" ? previewCols : previewRows;

                        resizeMosaicItem(editor, getPos(), side, targetSpan);
                    } else {
                        applyMediaLayoutClasses(dom, baseClass, {
                            aspectRatio: ratioAttr,
                            cols: startCols,
                            rows: startRows
                        });
                    }
                };

                handle.addEventListener("pointermove", onMove);
                handle.addEventListener("pointerup", finish);
                handle.addEventListener("pointercancel", finish);
            } else {
                const stageRect = stage.getBoundingClientRect();
                const startWidth = Math.max(1, stageRect.width);
                const startHeight = Math.max(80, stageRect.height);
                const initialRatio =
                    typeof node.attrs["aspectRatio"] === "string"
                        ? node.attrs["aspectRatio"]
                        : null;
                let chosenRatio: string | null = initialRatio;

                badge.textContent = initialRatio ?? "Auto";

                const onMove = (ev: PointerEvent) => {
                    const dy = ev.clientY - startY;
                    const delta = side === "top" ? -dy : dy;
                    const targetHeight = Math.max(80, startHeight + delta);
                    const nextRatio = findClosestRatio(startWidth / targetHeight);

                    chosenRatio = nextRatio;
                    applyMediaLayoutClasses(dom, baseClass, {
                        aspectRatio: nextRatio,
                        cols: null,
                        rows: null
                    });
                    dom.classList.add("is-resizing");
                    badge.textContent = nextRatio;
                };

                const finish = () => {
                    handle.removeEventListener("pointermove", onMove);
                    handle.removeEventListener("pointerup", finish);
                    handle.removeEventListener("pointercancel", finish);
                    dom.classList.remove("is-resizing");
                    badge.hidden = true;

                    if (chosenRatio !== initialRatio) {
                        updateNodeAttrs(editor, getPos(), { aspectRatio: chosenRatio });
                    }
                };

                handle.addEventListener("pointermove", onMove);
                handle.addEventListener("pointerup", finish);
                handle.addEventListener("pointercancel", finish);
            }
        });
    };

    bindHandle(topHandle, "top");
    bindHandle(rightHandle, "right");
    bindHandle(bottomHandle, "bottom");
    bindHandle(leftHandle, "left");

    stage.appendChild(topHandle);
    stage.appendChild(rightHandle);
    stage.appendChild(bottomHandle);
    stage.appendChild(leftHandle);
    stage.appendChild(badge);

    const syncVisibility = () => {
        const pos = getPos();

        if (pos === undefined || pos >= editor.state.doc.content.size) return;

        let node: ProseMirrorNode | null = null;

        try {
            node = editor.state.doc.nodeAt(pos);
        } catch {
            return;
        }
        if (!node || node.type !== getCurrentNode().type) return;

        const inMosaic = isInsideMosaic(editor.state.doc, pos);

        if (!inMosaic) {
            leftHandle.hidden = true;
            rightHandle.hidden = true;
            topHandle.hidden = false;
            bottomHandle.hidden = false;
            return;
        }

        const $pos = editor.state.doc.resolve(pos);
        const template = clampSpan($pos.parent.attrs["template"], 2, 24);
        const cols = clampSpan(node.attrs["cols"], 1, template);
        const rows = clampSpan(node.attrs["rows"], 1, 24);

        const topBounds = computeResizeBounds(editor.state.doc, pos, "top");
        const rightBounds = computeResizeBounds(editor.state.doc, pos, "right");
        const bottomBounds = computeResizeBounds(editor.state.doc, pos, "bottom");
        const leftBounds = computeResizeBounds(editor.state.doc, pos, "left");

        topHandle.hidden = !(topBounds && (topBounds.maxRows > rows || rows > 1));
        bottomHandle.hidden = !(bottomBounds && (bottomBounds.maxRows > rows || rows > 1));
        leftHandle.hidden = !(leftBounds && (leftBounds.maxCols > cols || cols > 1));
        rightHandle.hidden = !(rightBounds && (rightBounds.maxCols > cols || cols > 1));
    };

    return { syncVisibility };
};

export const createImageNodeView = (): NodeViewRenderer => {
    return ({ node, editor, getPos }) => {
        let currentNode = node;

        const dom = document.createElement("figure");

        dom.setAttribute("data-type", "image");

        const stage = document.createElement("div");

        stage.className = "editor-media-stage";

        const img = document.createElement("img");

        img.draggable = false;
        stage.appendChild(img);

        const bar = document.createElement("div");

        bar.className = "editor-nv-bar";
        bar.setAttribute("contenteditable", "false");

        const captionInput = document.createElement("input");

        captionInput.type = "text";
        captionInput.placeholder = "Pie de foto / alt";
        captionInput.setAttribute("aria-label", "Pie de foto");
        captionInput.className = "editor-nv-input";
        captionInput.addEventListener("mousedown", (e) => e.stopPropagation());
        captionInput.addEventListener("click", (e) => e.stopPropagation());
        captionInput.addEventListener("input", () => {
            updateNodeAttrs(editor, getPos(), { caption: captionInput.value || null });
        });

        const ratioSelect = createAspectSelect("", (val) => {
            updateNodeAttrs(editor, getPos(), { aspectRatio: val });
        });

        const replaceBtn = createIconButton(
            "ibm-media-library",
            "Cambiar multimedia",
            "editor-nv-btn-primary",
            () => {
                const pos = getPos();

                if (pos !== undefined) {
                    dispatchEditorEvent(editor.view.dom, "editor:media-replace", { pos });
                }
            }
        );

        bar.appendChild(captionInput);
        bar.appendChild(ratioSelect);
        bar.appendChild(replaceBtn);
        stage.appendChild(bar);

        const { syncVisibility } = attachMediaResizeHandles({
            dom,
            stage,
            baseClass: "editor-image",
            editor,
            getPos,
            getCurrentNode: () => currentNode
        });

        const captionBadge = document.createElement("figcaption");

        captionBadge.className = "editor-image-caption";

        const addLeft = createEdgeAddButton("left", "Añadir columna a la izquierda", () => {
            const pos = getPos();

            if (pos !== undefined) {
                addStandaloneEmptyEdge(editor, pos, "left");
            }
        });
        const addRight = createEdgeAddButton("right", "Añadir columna a la derecha", () => {
            const pos = getPos();

            if (pos !== undefined) {
                addStandaloneEmptyEdge(editor, pos, "right");
            }
        });
        const addBottom = createEdgeAddButton("bottom", "Añadir fila debajo", () => {
            const pos = getPos();

            if (pos !== undefined) {
                addStandaloneEmptyEdge(editor, pos, "bottom");
            }
        });

        stage.appendChild(addLeft);
        stage.appendChild(addRight);
        stage.appendChild(addBottom);

        dom.appendChild(stage);
        dom.appendChild(captionBadge);

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;
            const ratio =
                typeof target.attrs["aspectRatio"] === "string" ? target.attrs["aspectRatio"] : "";

            applyMediaLayoutClasses(dom, "editor-image", {
                aspectRatio: ratio || null,
                cols: typeof target.attrs["cols"] === "number" ? target.attrs["cols"] : null,
                rows: typeof target.attrs["rows"] === "number" ? target.attrs["rows"] : null
            });

            const src = typeof target.attrs["src"] === "string" ? target.attrs["src"] : "";
            const caption =
                typeof target.attrs["caption"] === "string" ? target.attrs["caption"] : "";

            img.src = isSafeMediaUrl(src) ? src : "";
            img.alt = caption;

            captionBadge.textContent = caption;
            captionBadge.hidden = !caption;

            if (document.activeElement !== captionInput) {
                captionInput.value = caption;
            }
            if (document.activeElement !== ratioSelect) {
                ratioSelect.value = ratio;
            }

            const inMosaic = isInsideMosaic(editor.state.doc, getPos());

            addLeft.hidden = inMosaic;
            addRight.hidden = inMosaic;
            addBottom.hidden = inMosaic;
            syncVisibility();
        };

        sync(node);
        editor.on("transaction", syncVisibility);

        return {
            dom,
            update(updatedNode) {
                if (updatedNode.type !== currentNode.type) return false;
                sync(updatedNode);
                return true;
            },
            destroy() {
                editor.off("transaction", syncVisibility);
            },
            stopEvent(event) {
                return shouldStopNodeViewEvent(event);
            },
            ignoreMutation() {
                return true;
            }
        };
    };
};

export const createVideoNodeView = (): NodeViewRenderer => {
    return ({ node, editor, getPos }) => {
        let currentNode = node;

        const dom = document.createElement("div");

        dom.setAttribute("data-type", "video");

        const stage = document.createElement("div");

        stage.className = "editor-media-stage";

        const thumbImg = document.createElement("img");

        thumbImg.draggable = false;
        thumbImg.className = "editor-video-thumb";
        stage.appendChild(thumbImg);

        const gradient = document.createElement("div");

        gradient.className = "editor-video-gradient";

        const titleEl = document.createElement("span");

        titleEl.className = "editor-video-title";
        gradient.appendChild(titleEl);
        stage.appendChild(gradient);

        const playBadge = document.createElement("div");

        playBadge.className = "editor-video-play";
        playBadge.setAttribute("aria-hidden", "true");

        const playIcon = document.createElement("i");

        playIcon.className = "ibm-play-filled-alt";
        playBadge.appendChild(playIcon);
        stage.appendChild(playBadge);

        const bar = document.createElement("div");

        bar.className = "editor-nv-bar";
        bar.setAttribute("contenteditable", "false");

        const ratioSelect = createAspectSelect("", (val) => {
            updateNodeAttrs(editor, getPos(), { aspectRatio: val });
        });

        const spacer = document.createElement("div");

        spacer.className = "editor-nv-spacer";

        const thumbBtn = createIconButton(
            "ibm-image",
            "Cambiar miniatura",
            "editor-nv-btn-primary",
            () => {
                const pos = getPos();

                if (pos !== undefined) {
                    dispatchEditorEvent(editor.view.dom, "editor:video-thumb", { pos });
                }
            }
        );

        const editBtn = createIconButton("ibm-edit", "Editar vídeo", "editor-nv-btn-accent", () => {
            const pos = getPos();

            if (pos === undefined) return;

            dispatchEditorEvent(editor.view.dom, "editor:video-edit", {
                pos,
                src: typeof currentNode.attrs["src"] === "string" ? currentNode.attrs["src"] : "",
                title:
                    typeof currentNode.attrs["title"] === "string"
                        ? currentNode.attrs["title"]
                        : "",
                thumbnail:
                    typeof currentNode.attrs["thumbnail"] === "string"
                        ? currentNode.attrs["thumbnail"]
                        : ""
            });
        });

        bar.appendChild(ratioSelect);
        bar.appendChild(spacer);
        bar.appendChild(thumbBtn);
        bar.appendChild(editBtn);
        stage.appendChild(bar);

        const { syncVisibility } = attachMediaResizeHandles({
            dom,
            stage,
            baseClass: "editor-video",
            editor,
            getPos,
            getCurrentNode: () => currentNode
        });

        const addLeft = createEdgeAddButton("left", "Añadir columna a la izquierda", () => {
            const pos = getPos();

            if (pos !== undefined) {
                addStandaloneEmptyEdge(editor, pos, "left");
            }
        });
        const addRight = createEdgeAddButton("right", "Añadir columna a la derecha", () => {
            const pos = getPos();

            if (pos !== undefined) {
                addStandaloneEmptyEdge(editor, pos, "right");
            }
        });
        const addBottom = createEdgeAddButton("bottom", "Añadir fila debajo", () => {
            const pos = getPos();

            if (pos !== undefined) {
                addStandaloneEmptyEdge(editor, pos, "bottom");
            }
        });

        stage.appendChild(addLeft);
        stage.appendChild(addRight);
        stage.appendChild(addBottom);

        dom.appendChild(stage);

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;
            const ratio =
                typeof target.attrs["aspectRatio"] === "string" ? target.attrs["aspectRatio"] : "";

            applyMediaLayoutClasses(dom, "editor-video", {
                aspectRatio: ratio || null,
                cols: typeof target.attrs["cols"] === "number" ? target.attrs["cols"] : null,
                rows: typeof target.attrs["rows"] === "number" ? target.attrs["rows"] : null
            });

            const src = typeof target.attrs["src"] === "string" ? target.attrs["src"] : "";
            const title = typeof target.attrs["title"] === "string" ? target.attrs["title"] : "";
            const thumbnail =
                typeof target.attrs["thumbnail"] === "string" ? target.attrs["thumbnail"] : "";

            const safeThumb = isSafeMediaUrl(thumbnail) ? thumbnail : "";

            thumbImg.hidden = !safeThumb;
            thumbImg.src = safeThumb;
            thumbImg.alt = title || "Vídeo";

            titleEl.textContent = title || src || "Vídeo";

            if (document.activeElement !== ratioSelect) {
                ratioSelect.value = ratio;
            }

            const inMosaic = isInsideMosaic(editor.state.doc, getPos());

            addLeft.hidden = inMosaic;
            addRight.hidden = inMosaic;
            addBottom.hidden = inMosaic;
            syncVisibility();
        };

        sync(node);
        editor.on("transaction", syncVisibility);

        return {
            dom,
            update(updatedNode) {
                if (updatedNode.type !== currentNode.type) return false;
                sync(updatedNode);
                return true;
            },
            destroy() {
                editor.off("transaction", syncVisibility);
            },
            stopEvent(event) {
                return shouldStopNodeViewEvent(event);
            },
            ignoreMutation() {
                return true;
            }
        };
    };
};

export const createMosaicSlotNodeView = (): NodeViewRenderer => {
    return ({ editor, getPos }) => {
        const dom = document.createElement("div");

        dom.setAttribute("data-type", "mosaic-slot");
        dom.className = "editor-mosaic-slot";

        const addBtn = document.createElement("button");

        addBtn.type = "button";
        addBtn.className = "editor-mosaic-slot-add";
        addBtn.title = "Añadir multimedia";
        addBtn.setAttribute("aria-label", "Añadir multimedia");
        addBtn.setAttribute("contenteditable", "false");

        const addIcon = document.createElement("i");

        addIcon.className = "ibm-add";
        addBtn.appendChild(addIcon);
        addBtn.addEventListener("mousedown", (e) => e.stopPropagation());
        addBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:slot-fill", { pos });
            }
        });

        dom.appendChild(addBtn);

        return {
            dom,
            stopEvent(event) {
                return shouldStopNodeViewEvent(event);
            },
            ignoreMutation() {
                return true;
            }
        };
    };
};

export const createMosaicNodeView = (): NodeViewRenderer => {
    return ({ node, editor, getPos }) => {
        let currentNode = node;

        const dom = document.createElement("div");

        dom.setAttribute("data-type", "mosaic");
        dom.className = "editor-mosaic-wrap";

        const contentDOM = document.createElement("div");

        contentDOM.className = "editor-mosaic-grid";

        const createGroup = (
            direction: AdjacentDirection,
            addTitle: string,
            removeTitle: string
        ): {
            group: HTMLDivElement;
            addBtn: HTMLButtonElement;
            removeBtn: HTMLButtonElement;
        } => {
            const group = document.createElement("div");

            group.className = `editor-edge-group editor-edge-group-${direction}`;
            group.setAttribute("contenteditable", "false");

            const addBtn = createEdgeActionButton("ibm-add", addTitle, () => {
                const pos = getPos();

                if (pos !== undefined) {
                    addMosaicEmptyEdge(editor, pos, direction);
                }
            });
            addBtn.classList.add("editor-edge-btn-add");

            const removeBtn = createEdgeActionButton("ibm-subtract", removeTitle, () => {
                const pos = getPos();

                if (pos !== undefined) {
                    removeMosaicEdge(editor, pos, direction);
                }
            });
            removeBtn.classList.add("editor-edge-btn-remove");

            group.appendChild(addBtn);
            group.appendChild(removeBtn);

            return { group, addBtn, removeBtn };
        };

        const left = createGroup(
            "left",
            "Añadir columna a la izquierda",
            "Quitar columna izquierda"
        );
        const right = createGroup("right", "Añadir columna a la derecha", "Quitar columna derecha");
        const bottom = createGroup("bottom", "Añadir fila debajo", "Quitar última fila");

        dom.appendChild(contentDOM);
        dom.appendChild(left.group);
        dom.appendChild(right.group);
        dom.appendChild(bottom.group);

        const syncGroup = (
            ctrl: {
                group: HTMLDivElement;
                addBtn: HTMLButtonElement;
                removeBtn: HTMLButtonElement;
            },
            canAdd: boolean,
            canRemove: boolean
        ) => {
            ctrl.addBtn.hidden = !canAdd;
            ctrl.removeBtn.hidden = !canRemove;
            ctrl.group.hidden = !canAdd && !canRemove;
            ctrl.group.classList.toggle("is-single", canAdd !== canRemove);
        };

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;

            const tpl = clampSpan(target.attrs["template"], 2, 24);

            contentDOM.className = `editor-mosaic-grid template-${tpl}`;
            contentDOM.style.setProperty("--mosaic-cols", String(tpl));

            syncGroup(left, canAddMosaicEdge(target, "left"), canRemoveMosaicEdge(target, "left"));
            syncGroup(
                right,
                canAddMosaicEdge(target, "right"),
                canRemoveMosaicEdge(target, "right")
            );
            syncGroup(
                bottom,
                canAddMosaicEdge(target, "bottom"),
                canRemoveMosaicEdge(target, "bottom")
            );
        };

        sync(node);

        return {
            dom,
            contentDOM,
            update(updatedNode) {
                if (updatedNode.type !== currentNode.type) return false;
                sync(updatedNode);
                return true;
            },
            stopEvent(event) {
                return shouldStopNodeViewEvent(event);
            },
            ignoreMutation(mutation) {
                return !contentDOM.contains(mutation.target);
            }
        };
    };
};
