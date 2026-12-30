import type { NodeViewRenderer } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { ASPECT_RATIOS, isSafeMediaUrl } from "./extensions";
import { clampSpan, deleteMediaNode, stepMediaSpan, type AdjacentDirection } from "./mosaic_grid";

const MOSAIC_PRESETS = [2, 3, 4, 6, 12] as const;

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

const createAspectSelect = (
    initialValue: string,
    onChange: (value: string | null) => void
): HTMLSelectElement => {
    const select = document.createElement("select");

    select.className = "editor-nv-select";
    select.title = "Proporción";
    select.setAttribute("aria-label", "Proporción");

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

const createSpanStepper = (
    prefix: string,
    title: string,
    onStep: (delta: -1 | 1) => void
): { wrap: HTMLDivElement; valueEl: HTMLSpanElement } => {
    const wrap = document.createElement("div");

    wrap.className = "editor-nv-stepper";
    wrap.title = title;

    const decBtn = document.createElement("button");

    decBtn.type = "button";
    decBtn.className = "editor-nv-step-btn";
    decBtn.textContent = "−";
    decBtn.setAttribute("aria-label", `Reducir ${title.toLowerCase()}`);
    decBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    decBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onStep(-1);
    });

    const valueEl = document.createElement("span");

    valueEl.className = "editor-nv-step-value";
    valueEl.textContent = `1${prefix}`;

    const incBtn = document.createElement("button");

    incBtn.type = "button";
    incBtn.className = "editor-nv-step-btn";
    incBtn.textContent = "+";
    incBtn.setAttribute("aria-label", `Aumentar ${title.toLowerCase()}`);
    incBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    incBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onStep(1);
    });

    wrap.appendChild(decBtn);
    wrap.appendChild(valueEl);
    wrap.appendChild(incBtn);

    return { wrap, valueEl };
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

const applyMediaLayoutClasses = (el: HTMLElement, node: ProseMirrorNode, baseClass: string) => {
    const classes: string[] = [baseClass];
    const ratio = node.attrs["aspectRatio"];
    const cols = node.attrs["cols"];
    const rows = node.attrs["rows"];

    if (typeof ratio === "string" && ratio) {
        classes.push(`aspect-ratio-${ratio}`);
    }
    if (typeof cols === "number" && cols >= 1 && cols <= 24) {
        classes.push(`col-${cols}`);
    }
    if (typeof rows === "number" && rows >= 1 && rows <= 24) {
        classes.push(`row-${rows}`);
    }

    el.className = classes.join(" ");
};

const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;

    return Boolean(
        target.closest(
            "button, input, select, option, label, .editor-nv-bar, .editor-edge-add, .editor-mosaic-bar"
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

        const spanGroup = document.createElement("div");

        spanGroup.className = "editor-nv-spans";

        const colsStepper = createSpanStepper("C", "Columnas", (delta) => {
            stepMediaSpan(editor, getPos(), "cols", delta);
        });
        const rowsStepper = createSpanStepper("F", "Filas", (delta) => {
            stepMediaSpan(editor, getPos(), "rows", delta);
        });

        spanGroup.appendChild(colsStepper.wrap);
        spanGroup.appendChild(rowsStepper.wrap);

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

        const deleteBtn = createIconButton(
            "ibm-trash-can",
            "Eliminar imagen",
            "editor-nv-btn-destructive",
            () => deleteMediaNode(editor, getPos())
        );

        bar.appendChild(captionInput);
        bar.appendChild(ratioSelect);
        bar.appendChild(spanGroup);
        bar.appendChild(replaceBtn);
        bar.appendChild(deleteBtn);
        stage.appendChild(bar);

        const addLeft = createEdgeAddButton("left", "Añadir columna a la izquierda", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:media-add-adjacent", {
                    pos,
                    direction: "left"
                });
            }
        });
        const addRight = createEdgeAddButton("right", "Añadir columna a la derecha", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:media-add-adjacent", {
                    pos,
                    direction: "right"
                });
            }
        });
        const addBottom = createEdgeAddButton("bottom", "Añadir fila debajo", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:media-add-adjacent", {
                    pos,
                    direction: "bottom"
                });
            }
        });

        stage.appendChild(addLeft);
        stage.appendChild(addRight);
        stage.appendChild(addBottom);

        const captionBadge = document.createElement("figcaption");

        captionBadge.className = "editor-image-caption";

        dom.appendChild(stage);
        dom.appendChild(captionBadge);

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;
            applyMediaLayoutClasses(dom, target, "editor-image");

            const src = typeof target.attrs["src"] === "string" ? target.attrs["src"] : "";
            const caption =
                typeof target.attrs["caption"] === "string" ? target.attrs["caption"] : "";
            const ratio =
                typeof target.attrs["aspectRatio"] === "string" ? target.attrs["aspectRatio"] : "";
            const cols = clampSpan(target.attrs["cols"], 1, 24);
            const rows = clampSpan(target.attrs["rows"], 1, 24);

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

            ratioSelect.hidden = inMosaic;
            spanGroup.hidden = !inMosaic;
            colsStepper.valueEl.textContent = `${cols}C`;
            rowsStepper.valueEl.textContent = `${rows}F`;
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

        const thumbImg = document.createElement("img");

        thumbImg.draggable = false;
        thumbImg.className = "editor-video-thumb";
        dom.appendChild(thumbImg);

        const gradient = document.createElement("div");

        gradient.className = "editor-video-gradient";

        const titleEl = document.createElement("span");

        titleEl.className = "editor-video-title";
        gradient.appendChild(titleEl);
        dom.appendChild(gradient);

        const playBadge = document.createElement("div");

        playBadge.className = "editor-video-play";
        playBadge.setAttribute("aria-hidden", "true");

        const playIcon = document.createElement("i");

        playIcon.className = "ibm-play-filled-alt";
        playBadge.appendChild(playIcon);
        dom.appendChild(playBadge);

        const bar = document.createElement("div");

        bar.className = "editor-nv-bar";
        bar.setAttribute("contenteditable", "false");

        const ratioSelect = createAspectSelect("", (val) => {
            updateNodeAttrs(editor, getPos(), { aspectRatio: val });
        });

        const spanGroup = document.createElement("div");

        spanGroup.className = "editor-nv-spans";

        const colsStepper = createSpanStepper("C", "Columnas", (delta) => {
            stepMediaSpan(editor, getPos(), "cols", delta);
        });
        const rowsStepper = createSpanStepper("F", "Filas", (delta) => {
            stepMediaSpan(editor, getPos(), "rows", delta);
        });

        spanGroup.appendChild(colsStepper.wrap);
        spanGroup.appendChild(rowsStepper.wrap);

        const spacer = document.createElement("div");

        spacer.className = "editor-nv-spacer";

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

        const deleteBtn = createIconButton(
            "ibm-trash-can",
            "Eliminar vídeo",
            "editor-nv-btn-destructive",
            () => deleteMediaNode(editor, getPos())
        );

        bar.appendChild(ratioSelect);
        bar.appendChild(spanGroup);
        bar.appendChild(spacer);
        bar.appendChild(thumbBtn);
        bar.appendChild(editBtn);
        bar.appendChild(deleteBtn);
        dom.appendChild(bar);

        const addLeft = createEdgeAddButton("left", "Añadir columna a la izquierda", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:media-add-adjacent", {
                    pos,
                    direction: "left"
                });
            }
        });
        const addRight = createEdgeAddButton("right", "Añadir columna a la derecha", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:media-add-adjacent", {
                    pos,
                    direction: "right"
                });
            }
        });
        const addBottom = createEdgeAddButton("bottom", "Añadir fila debajo", () => {
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:media-add-adjacent", {
                    pos,
                    direction: "bottom"
                });
            }
        });

        dom.appendChild(addLeft);
        dom.appendChild(addRight);
        dom.appendChild(addBottom);

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;
            applyMediaLayoutClasses(dom, target, "editor-video");

            const src = typeof target.attrs["src"] === "string" ? target.attrs["src"] : "";
            const title = typeof target.attrs["title"] === "string" ? target.attrs["title"] : "";
            const thumbnail =
                typeof target.attrs["thumbnail"] === "string" ? target.attrs["thumbnail"] : "";
            const ratio =
                typeof target.attrs["aspectRatio"] === "string" ? target.attrs["aspectRatio"] : "";
            const cols = clampSpan(target.attrs["cols"], 1, 24);
            const rows = clampSpan(target.attrs["rows"], 1, 24);

            const safeThumb = isSafeMediaUrl(thumbnail) ? thumbnail : "";

            thumbImg.hidden = !safeThumb;
            thumbImg.src = safeThumb;
            thumbImg.alt = title || "Vídeo";

            titleEl.textContent = title || src || "Vídeo";

            if (document.activeElement !== ratioSelect) {
                ratioSelect.value = ratio;
            }

            const inMosaic = isInsideMosaic(editor.state.doc, getPos());

            ratioSelect.hidden = inMosaic;
            spanGroup.hidden = !inMosaic;
            colsStepper.valueEl.textContent = `${cols}C`;
            rowsStepper.valueEl.textContent = `${rows}F`;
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

        const actionsGroup = document.createElement("div");

        actionsGroup.className = "editor-mosaic-actions";

        const addMediaBtn = document.createElement("button");

        addMediaBtn.type = "button";
        addMediaBtn.title = "Añadir multimedia al mosaico";
        addMediaBtn.setAttribute("aria-label", "Añadir multimedia al mosaico");
        addMediaBtn.className = "editor-nv-btn editor-nv-btn-primary editor-nv-btn-label";

        const addIcon = document.createElement("i");

        addIcon.className = "ibm-media-library";
        const addText = document.createElement("span");

        addText.textContent = "Multimedia";
        addMediaBtn.appendChild(addIcon);
        addMediaBtn.appendChild(addText);
        addMediaBtn.addEventListener("mousedown", (e) => e.stopPropagation());
        addMediaBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const pos = getPos();

            if (pos !== undefined) {
                dispatchEditorEvent(editor.view.dom, "editor:mosaic-add-media", { pos });
            }
        });

        const deleteBtn = createIconButton(
            "ibm-trash-can",
            "Eliminar mosaico",
            "editor-nv-btn-destructive",
            () => {
                const pos = getPos();

                if (pos === undefined) return;

                const target = editor.state.doc.nodeAt(pos);

                if (!target) return;

                const tr = editor.state.tr.delete(pos, pos + target.nodeSize);

                editor.view.dispatch(tr);
                editor.commands.focus();
            }
        );

        actionsGroup.appendChild(addMediaBtn);
        actionsGroup.appendChild(deleteBtn);

        bar.appendChild(presetGroup);
        bar.appendChild(actionsGroup);

        const contentDOM = document.createElement("div");

        contentDOM.className = "editor-mosaic-grid";

        dom.appendChild(bar);
        dom.appendChild(contentDOM);

        const sync = (target: ProseMirrorNode) => {
            currentNode = target;

            const tpl =
                typeof target.attrs["template"] === "number" &&
                target.attrs["template"] >= 1 &&
                target.attrs["template"] <= 24
                    ? target.attrs["template"]
                    : 2;

            contentDOM.className = `editor-mosaic-grid template-${tpl}`;
            contentDOM.style.setProperty("--mosaic-cols", String(tpl));

            for (const [count, btn] of presetButtons.entries()) {
                btn.classList.toggle("is-active", count === tpl);
            }

            if (document.activeElement !== customCols) {
                customCols.value = String(tpl);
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
