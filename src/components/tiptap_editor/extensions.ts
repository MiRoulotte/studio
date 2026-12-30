import { Extension, mergeAttributes, Node, type AnyExtension } from "@tiptap/core";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import { Placeholder } from "@tiptap/extensions";
import { NodeSelection, Plugin } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { clampSpan, deleteMediaNode, swapMosaicItems } from "./mosaic_grid";
import {
    createImageNodeView,
    createMosaicNodeView,
    createMosaicSlotNodeView,
    createVideoNodeView
} from "./node_views";

export interface TiptapMark {
    type: string;
    attrs?: Record<string, unknown>;
}

export interface TiptapNode {
    type: string;
    attrs?: Record<string, unknown>;
    content?: TiptapNode[];
    marks?: TiptapMark[];
    text?: string;
}

export interface CarbonColorOption {
    name: string;
    label: string;
    cssVar: string;
}

export const CARBON_TEXT_COLORS: CarbonColorOption[] = [
    { name: "red", label: "Rojo", cssVar: "light-dark(var(--color-red-60), var(--color-red-50))" },
    {
        name: "orange",
        label: "Naranja",
        cssVar: "light-dark(var(--color-orange-60), var(--color-orange-50))"
    },
    {
        name: "yellow",
        label: "Amarillo",
        cssVar: "light-dark(var(--color-yellow-60), var(--color-yellow-50))"
    },
    {
        name: "green",
        label: "Verde",
        cssVar: "light-dark(var(--color-green-60), var(--color-green-50))"
    },
    {
        name: "teal",
        label: "Verde azulado",
        cssVar: "light-dark(var(--color-teal-60), var(--color-teal-50))"
    },
    {
        name: "cyan",
        label: "Cian",
        cssVar: "light-dark(var(--color-cyan-60), var(--color-cyan-50))"
    },
    {
        name: "blue",
        label: "Azul",
        cssVar: "light-dark(var(--color-blue-60), var(--color-blue-50))"
    },
    {
        name: "purple",
        label: "Morado",
        cssVar: "light-dark(var(--color-purple-60), var(--color-purple-50))"
    },
    {
        name: "magenta",
        label: "Magenta",
        cssVar: "light-dark(var(--color-magenta-60), var(--color-magenta-50))"
    },
    {
        name: "gray",
        label: "Gris",
        cssVar: "light-dark(var(--color-gray-60), var(--color-gray-50))"
    }
];

const CARBON_COLOR_SET = new Set(CARBON_TEXT_COLORS.map((item) => item.name));

export const ASPECT_RATIOS = [
    "1/1",
    "2/3",
    "3/2",
    "3/4",
    "4/3",
    "9/16",
    "16/9",
    "9/21",
    "21/9"
] as const;

const SAFE_RELATIVE_PREFIXES = ["/", "./", "../", "#"];
const ALLOWED_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

export const isSafeLinkUrl = (raw: unknown): raw is string => {
    if (typeof raw !== "string") return false;

    const trimmed = raw.trim();

    if (!trimmed) return false;

    const normalized = trimmed.replace(/[\u0000-\u0020\u007F]+/g, "");

    if (SAFE_RELATIVE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
        return true;
    }

    if (!normalized.includes(":")) {
        return true;
    }

    try {
        const parsed = new URL(normalized);

        return ALLOWED_URL_PROTOCOLS.has(parsed.protocol.toLowerCase());
    } catch {
        return false;
    }
};

export const isSafeMediaUrl = (raw: unknown): raw is string => {
    if (typeof raw !== "string") return false;

    const trimmed = raw.trim();

    if (!trimmed) return false;

    const normalized = trimmed.replace(/[\u0000-\u0020\u007F]+/g, "");

    if (normalized.startsWith("/") || normalized.startsWith("./") || normalized.startsWith("../")) {
        return true;
    }

    try {
        const parsed = new URL(normalized);

        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
        return false;
    }
};

const parseSpan = (raw: string | null): number | null => {
    if (!raw) return null;

    const num = Number(raw);

    if (!Number.isInteger(num) || num < 1 || num > 24) return null;

    return num;
};

const mediaLayoutClasses = (attrs: Record<string, unknown>): string => {
    const classes: string[] = [];

    if (typeof attrs["aspectRatio"] === "string" && attrs["aspectRatio"]) {
        classes.push(`aspect-ratio-${attrs["aspectRatio"]}`);
    }

    if (typeof attrs["cols"] === "number" && attrs["cols"] >= 1 && attrs["cols"] <= 24) {
        classes.push(`col-${attrs["cols"]}`);
    }

    if (typeof attrs["rows"] === "number" && attrs["rows"] >= 1 && attrs["rows"] <= 24) {
        classes.push(`row-${attrs["rows"]}`);
    }

    return classes.join(" ");
};

declare module "@tiptap/core" {
    interface Commands<ReturnType> {
        carbonColor: {
            setCarbonColor: (color: string) => ReturnType;
            unsetCarbonColor: () => ReturnType;
        };
    }
}

export const CarbonColor = Extension.create({
    name: "carbonColor",

    addGlobalAttributes() {
        return [
            {
                types: ["textStyle"],
                attributes: {
                    color: {
                        default: null,
                        parseHTML: (element) => {
                            for (const cls of Array.from(element.classList)) {
                                if (cls.startsWith("color-")) {
                                    const name = cls.slice("color-".length);

                                    if (CARBON_COLOR_SET.has(name)) {
                                        return name;
                                    }
                                }
                            }

                            return null;
                        },
                        renderHTML: (attributes) => {
                            const color = attributes["color"];

                            if (typeof color !== "string" || !CARBON_COLOR_SET.has(color)) {
                                return {};
                            }

                            return {
                                class: `color-${color}`
                            };
                        }
                    }
                }
            }
        ];
    },

    addCommands() {
        return {
            setCarbonColor:
                (color: string) =>
                ({ chain }) => {
                    if (!CARBON_COLOR_SET.has(color)) return false;

                    return chain().setMark("textStyle", { color }).run();
                },
            unsetCarbonColor:
                () =>
                ({ chain }) =>
                    chain().setMark("textStyle", { color: null }).removeEmptyTextStyle().run()
        };
    }
});

export const ImageBlock = Node.create({
    name: "image",
    group: "block",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            src: { default: null },
            caption: { default: null },
            aspectRatio: { default: null },
            cols: { default: null },
            rows: { default: null }
        };
    },

    parseHTML() {
        return [
            {
                tag: 'figure[data-type="image"]',
                getAttrs: (el) => {
                    const element = el as HTMLElement;
                    const img = element.querySelector("img");
                    const figcaption = element.querySelector("figcaption");

                    return {
                        src: img?.getAttribute("src") ?? element.getAttribute("data-src") ?? null,
                        caption: figcaption?.textContent ?? img?.getAttribute("alt") ?? null,
                        aspectRatio: element.getAttribute("data-aspect-ratio") ?? null,
                        cols: parseSpan(element.getAttribute("data-cols")),
                        rows: parseSpan(element.getAttribute("data-rows"))
                    };
                }
            },
            {
                tag: "img[src]",
                getAttrs: (el) => {
                    const img = el as HTMLImageElement;

                    return {
                        src: img.getAttribute("src"),
                        caption: img.getAttribute("alt") || null
                    };
                }
            }
        ];
    },

    renderHTML({ node, HTMLAttributes }) {
        const src = typeof node.attrs["src"] === "string" ? node.attrs["src"] : "";
        const caption = typeof node.attrs["caption"] === "string" ? node.attrs["caption"] : "";
        const layoutCls = mediaLayoutClasses(node.attrs);
        const figureAttrs = mergeAttributes(HTMLAttributes, {
            "data-type": "image",
            "data-src": src || null,
            "data-aspect-ratio": node.attrs["aspectRatio"] ?? null,
            "data-cols": node.attrs["cols"] ?? null,
            "data-rows": node.attrs["rows"] ?? null,
            class: ["editor-image", layoutCls].filter(Boolean).join(" ")
        });

        const children: unknown[] = [
            [
                "img",
                {
                    src: isSafeMediaUrl(src) ? src : "",
                    alt: caption,
                    draggable: "false"
                }
            ]
        ];

        if (caption) {
            children.push(["figcaption", {}, caption]);
        }

        return ["figure", figureAttrs, ...children] as any;
    },

    addKeyboardShortcuts() {
        const handleDelete = () => {
            const { selection } = this.editor.state;

            if (selection instanceof NodeSelection && selection.node.type.name === this.name) {
                deleteMediaNode(this.editor, selection.from);
                return true;
            }

            return false;
        };

        return {
            Backspace: handleDelete,
            Delete: handleDelete
        };
    },

    addNodeView() {
        return createImageNodeView();
    }
});

export const VideoBlock = Node.create({
    name: "video",
    group: "block",
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
        return {
            src: { default: null },
            title: { default: null },
            thumbnail: { default: null },
            aspectRatio: { default: null },
            cols: { default: null },
            rows: { default: null }
        };
    },

    parseHTML() {
        return [
            {
                tag: 'div[data-type="video"]',
                getAttrs: (el) => {
                    const element = el as HTMLElement;

                    return {
                        src: element.getAttribute("data-src") ?? null,
                        title: element.getAttribute("data-title") ?? null,
                        thumbnail: element.getAttribute("data-thumbnail") ?? null,
                        aspectRatio: element.getAttribute("data-aspect-ratio") ?? null,
                        cols: parseSpan(element.getAttribute("data-cols")),
                        rows: parseSpan(element.getAttribute("data-rows"))
                    };
                }
            }
        ];
    },

    renderHTML({ node, HTMLAttributes }) {
        const src = typeof node.attrs["src"] === "string" ? node.attrs["src"] : "";
        const title = typeof node.attrs["title"] === "string" ? node.attrs["title"] : "";
        const thumbnail =
            typeof node.attrs["thumbnail"] === "string" ? node.attrs["thumbnail"] : "";
        const layoutCls = mediaLayoutClasses(node.attrs);
        const wrapperAttrs = mergeAttributes(HTMLAttributes, {
            "data-type": "video",
            "data-src": src || null,
            "data-title": title || null,
            "data-thumbnail": thumbnail || null,
            "data-aspect-ratio": node.attrs["aspectRatio"] ?? null,
            "data-cols": node.attrs["cols"] ?? null,
            "data-rows": node.attrs["rows"] ?? null,
            class: ["editor-video", layoutCls].filter(Boolean).join(" ")
        });

        const children: unknown[] = [];

        if (isSafeMediaUrl(thumbnail)) {
            children.push([
                "img",
                {
                    src: thumbnail,
                    alt: title || "Vídeo",
                    draggable: "false",
                    class: "editor-video-thumb"
                }
            ]);
        }

        children.push([
            "div",
            { class: "editor-video-overlay" },
            ["i", { class: "icon ibm-video" }],
            ["span", { class: "editor-video-title" }, title || src || "Vídeo"]
        ]);

        return ["div", wrapperAttrs, ...children] as any;
    },

    addKeyboardShortcuts() {
        const handleDelete = () => {
            const { selection } = this.editor.state;

            if (selection instanceof NodeSelection && selection.node.type.name === this.name) {
                deleteMediaNode(this.editor, selection.from);
                return true;
            }

            return false;
        };

        return {
            Backspace: handleDelete,
            Delete: handleDelete
        };
    },

    addNodeView() {
        return createVideoNodeView();
    }
});

export const MosaicSlot = Node.create({
    name: "mosaicSlot",
    atom: true,
    selectable: true,
    draggable: false,

    parseHTML() {
        return [{ tag: 'div[data-type="mosaic-slot"]' }];
    },

    renderHTML({ HTMLAttributes }) {
        return [
            "div",
            mergeAttributes(HTMLAttributes, {
                "data-type": "mosaic-slot",
                class: "editor-mosaic-slot"
            })
        ];
    },

    addKeyboardShortcuts() {
        const handleDelete = () => {
            const { selection } = this.editor.state;

            if (selection instanceof NodeSelection && selection.node.type.name === this.name) {
                deleteMediaNode(this.editor, selection.from);
                return true;
            }

            return false;
        };

        return {
            Backspace: handleDelete,
            Delete: handleDelete
        };
    },

    addNodeView() {
        return createMosaicSlotNodeView();
    }
});

export const MosaicBlock = Node.create({
    name: "mosaic",
    group: "block",
    content: "(image | video | mosaicSlot)+",
    defining: true,
    isolating: true,
    selectable: true,

    addAttributes() {
        return {
            template: {
                default: 2,
                parseHTML: (el) =>
                    parseSpan((el as HTMLElement).getAttribute("data-template")) ?? 2,
                renderHTML: (attrs) => {
                    const tpl =
                        typeof attrs["template"] === "number" &&
                        attrs["template"] >= 1 &&
                        attrs["template"] <= 24
                            ? attrs["template"]
                            : 2;

                    return {
                        "data-template": String(tpl)
                    };
                }
            }
        };
    },

    parseHTML() {
        return [{ tag: 'div[data-type="mosaic"]' }];
    },

    renderHTML({ node, HTMLAttributes }) {
        const template =
            typeof node.attrs["template"] === "number" &&
            node.attrs["template"] >= 1 &&
            node.attrs["template"] <= 24
                ? node.attrs["template"]
                : 2;

        return [
            "div",
            mergeAttributes(HTMLAttributes, {
                "data-type": "mosaic",
                class: `editor-mosaic template-${template}`,
                style: `--mosaic-cols: ${template}`
            }),
            0
        ];
    },

    addProseMirrorPlugins() {
        let dragState: { mosaicPos: number; fromIndex: number } | null = null;
        let highlightedEl: HTMLElement | null = null;

        const clearHighlight = () => {
            if (highlightedEl) {
                highlightedEl.classList.remove("is-drop-target");
                highlightedEl = null;
            }
        };

        const resolveMosaicChild = (
            view: {
                posAtDOM: (node: globalThis.Node, offset: number) => number;
                state: { doc: import("@tiptap/pm/model").Node };
            },
            target: EventTarget | null
        ): { mosaicPos: number; index: number; el: HTMLElement } | null => {
            if (!(target instanceof HTMLElement)) return null;

            const cell = target.closest(
                ".editor-mosaic-grid > .editor-image, .editor-mosaic-grid > .editor-video, .editor-mosaic-grid > .editor-mosaic-slot"
            ) as HTMLElement | null;

            if (!cell) return null;

            try {
                const pos = view.posAtDOM(cell, 0);
                const $pos = view.state.doc.resolve(pos);

                if ($pos.parent.type.name === "mosaic") {
                    return {
                        mosaicPos: $pos.before($pos.depth),
                        index: $pos.index($pos.depth),
                        el: cell
                    };
                }

                // posAtDOM can return the position directly before the atom node
                const nodeAfter = $pos.nodeAfter;

                if (
                    nodeAfter &&
                    (nodeAfter.type.name === "image" ||
                        nodeAfter.type.name === "video" ||
                        nodeAfter.type.name === "mosaicSlot") &&
                    $pos.parent.type.name === "mosaic"
                ) {
                    return {
                        mosaicPos: $pos.before($pos.depth),
                        index: $pos.index($pos.depth),
                        el: cell
                    };
                }

                if ($pos.depth >= 1 && $pos.node($pos.depth).type.name !== "mosaic") {
                    const parentGrid = cell.parentElement;

                    if (!parentGrid) return null;
                    const gridChildren = Array.from(parentGrid.children);
                    const domIndex = gridChildren.indexOf(cell);

                    if (domIndex < 0) return null;

                    const gridPos = view.posAtDOM(parentGrid, 0);
                    const $gridPos = view.state.doc.resolve(gridPos);

                    if ($gridPos.parent.type.name === "mosaic") {
                        return {
                            mosaicPos: $gridPos.before($gridPos.depth),
                            index: domIndex,
                            el: cell
                        };
                    }
                }
            } catch {
                return null;
            }

            return null;
        };

        return [
            new Plugin({
                props: {
                    handleDOMEvents: {
                        dragstart: (view, event) => {
                            const info = resolveMosaicChild(view, event.target);

                            if (!info) {
                                dragState = null;
                                return false;
                            }

                            const mosaicNode = view.state.doc.nodeAt(info.mosaicPos);
                            const child = mosaicNode?.child(info.index);

                            if (
                                !child ||
                                (child.type.name !== "image" && child.type.name !== "video")
                            ) {
                                dragState = null;
                                return false;
                            }

                            dragState = { mosaicPos: info.mosaicPos, fromIndex: info.index };
                            info.el.classList.add("is-dragging");

                            if (event.dataTransfer) {
                                event.dataTransfer.effectAllowed = "move";
                                event.dataTransfer.setData(
                                    "application/x-miroulotte-mosaic",
                                    JSON.stringify(dragState)
                                );
                            }

                            return false;
                        },
                        dragover: (view, event) => {
                            if (!dragState) return false;

                            const info = resolveMosaicChild(view, event.target);

                            if (!info || info.mosaicPos !== dragState.mosaicPos) {
                                clearHighlight();
                                return false;
                            }

                            event.preventDefault();
                            if (event.dataTransfer) {
                                event.dataTransfer.dropEffect = "move";
                            }

                            if (info.index !== dragState.fromIndex) {
                                if (highlightedEl !== info.el) {
                                    clearHighlight();
                                    highlightedEl = info.el;
                                    highlightedEl.classList.add("is-drop-target");
                                }
                            } else {
                                clearHighlight();
                            }

                            return true;
                        },
                        dragleave: (_view, event) => {
                            if (
                                highlightedEl &&
                                event.relatedTarget instanceof globalThis.Node &&
                                !highlightedEl.contains(event.relatedTarget)
                            ) {
                                clearHighlight();
                            }
                            return false;
                        },
                        drop: (view, event) => {
                            const active = dragState;

                            clearHighlight();
                            dragState = null;
                            view.dom
                                .querySelectorAll(".is-dragging")
                                .forEach((el) => el.classList.remove("is-dragging"));

                            if (!active) return false;

                            const info = resolveMosaicChild(view, event.target);

                            if (!info || info.mosaicPos !== active.mosaicPos) {
                                return false;
                            }

                            event.preventDefault();
                            event.stopPropagation();

                            if (info.index !== active.fromIndex) {
                                swapMosaicItems(
                                    this.editor,
                                    active.mosaicPos,
                                    active.fromIndex,
                                    info.index
                                );
                            }

                            return true;
                        },
                        dragend: (view) => {
                            clearHighlight();
                            dragState = null;
                            view.dom
                                .querySelectorAll(".is-dragging")
                                .forEach((el) => el.classList.remove("is-dragging"));
                            return false;
                        }
                    }
                },
                appendTransaction: (_transactions, _oldState, newState) => {
                    const ops: Array<() => void> = [];
                    const tr = newState.tr;

                    newState.doc.forEach((node, offset) => {
                        if (node.type.name === "mosaic") {
                            let realCount = 0;

                            for (let i = 0; i < node.childCount; i += 1) {
                                const childType = node.child(i).type.name;

                                if (childType === "image" || childType === "video") {
                                    realCount += 1;
                                }
                            }

                            if (realCount === 0) {
                                ops.push(() => {
                                    tr.delete(offset, offset + node.nodeSize);
                                });
                                return;
                            }

                            if (node.childCount === 1) {
                                const child = node.firstChild!;
                                const cleaned = child.type.create(
                                    { ...child.attrs, cols: null, rows: null },
                                    child.content,
                                    child.marks
                                );

                                ops.push(() => {
                                    tr.replaceWith(offset, offset + node.nodeSize, cleaned);
                                });
                                return;
                            }

                            const template = clampSpan(node.attrs["template"], 2, 24);
                            let childOffset = offset + 1;

                            for (let i = 0; i < node.childCount; i += 1) {
                                const child = node.child(i);
                                const pos = childOffset;

                                if (child.type.name === "image" || child.type.name === "video") {
                                    const rawCols = child.attrs["cols"];
                                    const colsTooWide =
                                        typeof rawCols === "number" && rawCols > template;

                                    if (colsTooWide) {
                                        const nextAttrs = {
                                            ...child.attrs,
                                            cols: template === 1 ? null : template
                                        };

                                        ops.push(() => {
                                            tr.setNodeMarkup(pos, undefined, nextAttrs);
                                        });
                                    }
                                }

                                childOffset += child.nodeSize;
                            }
                            return;
                        }

                        if (
                            (node.type.name === "image" || node.type.name === "video") &&
                            (node.attrs["cols"] !== null || node.attrs["rows"] !== null)
                        ) {
                            ops.push(() => {
                                tr.setNodeMarkup(offset, undefined, {
                                    ...node.attrs,
                                    cols: null,
                                    rows: null
                                });
                            });
                        }
                    });

                    if (ops.length === 0) return null;

                    for (let i = ops.length - 1; i >= 0; i -= 1) {
                        ops[i]();
                    }

                    return tr;
                }
            })
        ];
    },

    addNodeView() {
        return createMosaicNodeView();
    }
});

export const createEditorExtensions = (placeholderText?: string): AnyExtension[] => [
    StarterKit.configure({
        code: false,
        codeBlock: false,
        dropcursor: {
            color: "var(--color-accent)",
            width: 3
        },
        heading: { levels: [3] },
        link: {
            openOnClick: false,
            autolink: true,
            HTMLAttributes: {
                class: "link",
                rel: "noopener noreferrer"
            }
        }
    }),
    TextAlign.configure({
        types: ["heading", "paragraph", "bulletList", "orderedList"]
    }),
    TextStyle,
    CarbonColor,
    Placeholder.configure({
        placeholder: placeholderText ?? "Escribe tu historia..."
    }),
    ImageBlock,
    VideoBlock,
    MosaicSlot,
    MosaicBlock
];
