import type { NodeViewRenderer } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { isSafeMediaUrl } from "./extensions";
import {
    clampSpan,
    computeEmptyMosaicSlots,
    setMediaSpan,
    type AdjacentDirection
} from "./mosaic_grid";

const MOSAIC_PRESETS = [2, 3, 4, 6, 12] as const;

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

type ResizeAxis = "right" | "bottom" | "corner";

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

const createEdgeAddButton = (
    direction: AdjacentDirection,
    title: string,
    onClick: () => void
): HTMLButtonElement => {
    const btn = document.createElement("button");

    btn.type = "button";
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.setAttribute("contenteditable", "false");
    btn.className = `editor-edge-add editor-edge-${direction}`;

    const icon = document.createElement("i");

    icon.className = "ibm-add";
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

const createSpanInput = (
    labelText: string,
    title: string,
    initialValue: number | null,
    onChange: (value: number | null) => void
): HTMLInputElement => {
    const input = document.createElement("input");

    input.type = "number";
    input.min = "1";
    input.max = "24";
    input.placeholder = labelText;
    input.title = title;
    input.setAttribute("aria-label", title);
    input.className = "editor-nv-span";
    input.value = initialValue !== null ? String(initialValue) : "";
    input.addEventListener("mousedown", (e) => e.stopPropagation());
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("input", () => {
        const raw = input.value.trim();

        if (!raw) {
            onChange(null);
            return;
        }

        const parsed = Number(raw);

        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 24) {
            onChange(parsed);
        }
    });

    return input;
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

const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;

    return Boolean(
        target.closest(
            "button, input, select, option, label, .editor-nv-bar, .editor-edge-add, .editor-mosaic-bar, .editor-resize-handle, .editor-mosaic-empty-slot"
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
    rightHandle: HTMLDivElement;
    bottomHandle: HTMLDivElement;
    cornerHandle: HTMLDivElement;
} => {
    const rightHandle = document.createElement("div");

    rightHandle.className = "editor-resize-handle editor-resize-right";
    rightHandle.title = "Arrastra para cambiar columnas";
    rightHandle.setAttribute("contenteditable", "false");

    const bottomHandle = document.createElement("div");

    bottomHandle.className = "editor-resize-handle editor-resize-bottom";
    bottomHandle.title = "Arrastra para redimensionar";
    bottomHandle.setAttribute("contenteditable", "false");

    const cornerHandle = document.createElement("div");

    cornerHandle.className = "editor-resize-handle editor-resize-corner";
    cornerHandle.title = "Arrastra para redimensionar";
    cornerHandle.setAttribute("contenteditable", "false");

    const badge = document.createElement("div");

    badge.className = "editor-resize-badge";
    badge.hidden = true;
    badge.setAttribute("contenteditable", "false");

    const bindHandle = (handle: HTMLDivElement, axis: ResizeAxis) => {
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

                let previewCols = startCols;
                let previewRows = startRows;

                badge.textContent = `${previewCols} × ${previewRows}`;

                const onMove = (ev: PointerEvent) => {
                    const dx = ev.clientX - startX;
                    const dy = ev.clientY - startY;

                    if (axis === "right" || axis === "corner") {
                        previewCols = Math.min(
                            template,
                            Math.max(1, Math.round((startWidth + dx + gap) / step))
                        );
                    }
                    if (axis === "bottom" || axis === "corner") {
                        previewRows = Math.min(
                            24,
                            Math.max(1, Math.round((startHeight + dy + gap) / step))
                        );
                    }

                    applyMediaLayoutClasses(dom, baseClass, {
                        aspectRatio: null,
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

                    if (previewCols !== startCols || previewRows !== startRows) {
                        setMediaSpan(editor, getPos(), previewCols, previewRows);
                    } else {
                        applyMediaLayoutClasses(dom, baseClass, {
                            aspectRatio: null,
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
                    const targetHeight = Math.max(80, startHeight + dy);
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

    bindHandle(rightHandle, "right");
    bindHandle(bottomHandle, "bottom");
    bindHandle(cornerHandle, "corner");

    stage.appendChild(rightHandle);
    stage.appendChild(bottomHandle);
    stage.appendChild(cornerHandle);
    stage.appendChild(badge);

    return { rightHandle, bottomHandle, cornerHandle };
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
        bar.appendChild(replaceBtn);
        stage.appendChild(bar);

        const { rightHandle } = attachMediaResizeHandles({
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
                dispatchEditorEvent(editor.view.dom, "editor:standalone-add-adjacent", {
                    pos,
                    direction: "left"
                });
            }
        });
        const addRight = createEdgeAddButton("right", "Añadir columna a la derecha", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:standalone-add-adjacent", {
                    pos,
                    direction: "right"
                });
            }
        });
        const addBottom = createEdgeAddButton("bottom", "Añadir fila debajo", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:standalone-add-adjacent", {
                    pos,
                    direction: "bottom"
                });
            }
        });

        dom.appendChild(stage);
        dom.appendChild(captionBadge);
        dom.appendChild(addLeft);
        dom.appendChild(addRight);
        dom.appendChild(addBottom);

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;
            applyMediaLayoutClasses(dom, "editor-image", {
                aspectRatio:
                    typeof target.attrs["aspectRatio"] === "string"
                        ? target.attrs["aspectRatio"]
                        : null,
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

            const inMosaic = isInsideMosaic(editor.state.doc, getPos());

            addLeft.hidden = inMosaic;
            addRight.hidden = inMosaic;
            addBottom.hidden = inMosaic;
            rightHandle.hidden = !inMosaic;
        };

        sync(node);

        return {
            dom,
            update(updatedNode) {
                if (updatedNode.type !== currentNode.type) return false;
                sync(updatedNode);
                return true;
            },
            stopEvent(event) {
                return isInteractiveTarget(event.target);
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

        bar.appendChild(spacer);
        bar.appendChild(thumbBtn);
        bar.appendChild(editBtn);
        stage.appendChild(bar);

        const { rightHandle } = attachMediaResizeHandles({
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
                dispatchEditorEvent(editor.view.dom, "editor:standalone-add-adjacent", {
                    pos,
                    direction: "left"
                });
            }
        });
        const addRight = createEdgeAddButton("right", "Añadir columna a la derecha", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:standalone-add-adjacent", {
                    pos,
                    direction: "right"
                });
            }
        });
        const addBottom = createEdgeAddButton("bottom", "Añadir fila debajo", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:standalone-add-adjacent", {
                    pos,
                    direction: "bottom"
                });
            }
        });

        dom.appendChild(stage);
        dom.appendChild(addLeft);
        dom.appendChild(addRight);
        dom.appendChild(addBottom);

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;
            applyMediaLayoutClasses(dom, "editor-video", {
                aspectRatio:
                    typeof target.attrs["aspectRatio"] === "string"
                        ? target.attrs["aspectRatio"]
                        : null,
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

            const inMosaic = isInsideMosaic(editor.state.doc, getPos());

            addLeft.hidden = inMosaic;
            addRight.hidden = inMosaic;
            addBottom.hidden = inMosaic;
            rightHandle.hidden = !inMosaic;
        };

        sync(node);

        return {
            dom,
            update(updatedNode) {
                if (updatedNode.type !== currentNode.type) return false;
                sync(updatedNode);
                return true;
            },
            stopEvent(event) {
                return isInteractiveTarget(event.target);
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

        const bar = document.createElement("div");

        bar.className = "editor-mosaic-bar";
        bar.setAttribute("contenteditable", "false");

        const presetGroup = document.createElement("div");

        presetGroup.className = "editor-mosaic-presets";

        const label = document.createElement("span");

        label.className = "editor-mosaic-label";
        label.textContent = "Mosaico";
        presetGroup.appendChild(label);

        const presetButtons = new Map<number, HTMLButtonElement>();

        for (const count of MOSAIC_PRESETS) {
            const btn = document.createElement("button");

            btn.type = "button";
            btn.className = "editor-nv-btn editor-nv-preset";
            btn.textContent = String(count);
            btn.title = `${count} columnas`;
            btn.addEventListener("mousedown", (e) => e.stopPropagation());
            btn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                updateNodeAttrs(editor, getPos(), { template: count });
            });
            presetButtons.set(count, btn);
            presetGroup.appendChild(btn);
        }

        const customCols = createSpanInput("1-24", "Columnas personalizadas (1-24)", 2, (val) => {
            if (val !== null) {
                updateNodeAttrs(editor, getPos(), { template: val });
            }
        });

        presetGroup.appendChild(customCols);
        bar.appendChild(presetGroup);

        const stage = document.createElement("div");

        stage.className = "editor-mosaic-stage";

        const contentDOM = document.createElement("div");

        contentDOM.className = "editor-mosaic-grid";

        const slotsEl = document.createElement("div");

        slotsEl.className = "editor-mosaic-slots";
        slotsEl.setAttribute("contenteditable", "false");

        stage.appendChild(contentDOM);
        stage.appendChild(slotsEl);

        const addLeft = createEdgeAddButton("left", "Añadir columna a la izquierda", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:mosaic-edge-add", {
                    pos,
                    direction: "left"
                });
            }
        });
        const addRight = createEdgeAddButton("right", "Añadir columna a la derecha", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:mosaic-edge-add", {
                    pos,
                    direction: "right"
                });
            }
        });
        const addBottom = createEdgeAddButton("bottom", "Añadir fila debajo", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:mosaic-edge-add", {
                    pos,
                    direction: "bottom"
                });
            }
        });

        dom.appendChild(bar);
        dom.appendChild(stage);
        dom.appendChild(addLeft);
        dom.appendChild(addRight);
        dom.appendChild(addBottom);

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;

            const tpl = clampSpan(target.attrs["template"], 2, 24);

            contentDOM.className = `editor-mosaic-grid template-${tpl}`;
            contentDOM.style.setProperty("--mosaic-cols", String(tpl));

            slotsEl.className = `editor-mosaic-slots template-${tpl}`;
            slotsEl.style.setProperty("--mosaic-cols", String(tpl));

            for (const [count, btn] of presetButtons.entries()) {
                btn.classList.toggle("is-active", count === tpl);
            }

            if (document.activeElement !== customCols) {
                customCols.value = String(tpl);
            }

            slotsEl.textContent = "";
            const emptySlots = computeEmptyMosaicSlots(target);

            for (const slot of emptySlots) {
                const slotBtn = document.createElement("button");

                slotBtn.type = "button";
                slotBtn.className = "editor-mosaic-empty-slot";
                slotBtn.title = "Añadir multimedia aquí";
                slotBtn.setAttribute("aria-label", "Añadir multimedia aquí");
                slotBtn.style.gridRow = String(slot.row + 1);
                slotBtn.style.gridColumn = String(slot.col + 1);

                const icon = document.createElement("i");

                icon.className = "ibm-add";
                slotBtn.appendChild(icon);

                slotBtn.addEventListener("mousedown", (e) => e.stopPropagation());
                slotBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const pos = getPos();

                    if (pos !== undefined) {
                        dispatchEditorEvent(editor.view.dom, "editor:mosaic-slot-add", {
                            pos,
                            row: slot.row,
                            col: slot.col
                        });
                    }
                });

                slotsEl.appendChild(slotBtn);
            }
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
                return isInteractiveTarget(event.target);
            },
            ignoreMutation(mutation) {
                return !contentDOM.contains(mutation.target);
            }
        };
    };
};
