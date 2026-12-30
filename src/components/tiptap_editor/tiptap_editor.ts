import {
    afterNextRender,
    Component,
    computed,
    effect,
    ElementRef,
    HostListener,
    inject,
    input,
    OnDestroy,
    output,
    signal,
    viewChild
} from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";
import { MediaPickerModal } from "@components/media_picker/media_picker";
import { Media } from "@models/api";
import { ToastService } from "@services/toast";
import { Editor, type JSONContent } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import {
    CARBON_TEXT_COLORS,
    createEditorExtensions,
    isSafeLinkUrl,
    isSafeMediaUrl
} from "./extensions";

type ImagePickerMode =
    | "insert"
    | "replace"
    | "mosaic-new"
    | "mosaic-add"
    | "video-thumb-edit";
type VideoModalMode = "insert" | "mosaic-add" | "edit";

interface FloatingPosition {
    top: number;
    left: number;
}

interface SlashMenuState {
    query: string;
    from: number;
    to: number;
    top: number;
    left: number;
}

interface SlashCommand {
    id: string;
    label: string;
    description: string;
    icon: string;
    keywords: string[];
}

interface HoveredBlock {
    pos: number;
    index: number;
    total: number;
    nodeSize: number;
    top: number;
}

const SLASH_COMMANDS: SlashCommand[] = [
    {
        id: "heading",
        label: "Título",
        description: "Encabezado de sección (H3)",
        icon: "ibm-text-bold",
        keywords: ["titulo", "heading", "h3", "encabezado"]
    },
    {
        id: "paragraph",
        label: "Párrafo",
        description: "Texto normal",
        icon: "ibm-text-align-left",
        keywords: ["parrafo", "texto", "paragraph"]
    },
    {
        id: "bulletList",
        label: "Lista con viñetas",
        description: "Lista desordenada",
        icon: "ibm-list-bulleted",
        keywords: ["lista", "vinetas", "bullet", "ul"]
    },
    {
        id: "orderedList",
        label: "Lista numerada",
        description: "Lista ordenada",
        icon: "ibm-list-numbered",
        keywords: ["lista", "numerada", "ordered", "ol"]
    },
    {
        id: "blockquote",
        label: "Cita",
        description: "Bloque destacado",
        icon: "ibm-quotes",
        keywords: ["cita", "quote", "blockquote"]
    },
    {
        id: "horizontalRule",
        label: "Separador",
        description: "Línea horizontal divisoria",
        icon: "ibm-horizontal-view",
        keywords: ["separador", "linea", "divider", "hr"]
    },
    {
        id: "image",
        label: "Imagen",
        description: "Desde la galería (WebP)",
        icon: "ibm-image",
        keywords: ["imagen", "foto", "image", "galeria"]
    },
    {
        id: "video",
        label: "Vídeo",
        description: "YouTube o archivo de galería",
        icon: "ibm-video",
        keywords: ["video", "youtube", "pelicula"]
    },
    {
        id: "mosaic",
        label: "Mosaico",
        description: "Rejilla de imágenes y vídeos",
        icon: "ibm-grid",
        keywords: ["mosaico", "galeria", "rejilla", "grid", "fotos"]
    }
];

const isSingleEmptyParagraph = (nodes: JSONContent[]): boolean => {
    if (nodes.length !== 1) return false;

    const first = nodes[0];

    return first.type === "paragraph" && (!first.content || first.content.length === 0);
};

const toDocJson = (content: unknown[]): JSONContent => {
    if (!Array.isArray(content) || content.length === 0) {
        return { type: "doc", content: [{ type: "paragraph" }] };
    }

    return { type: "doc", content: content as JSONContent[] };
};

@Component({
    selector: "app-tiptap-editor",
    imports: [ReactiveFormsModule, MediaPickerModal],
    templateUrl: "tiptap_editor.html"
})
export class TiptapEditor implements OnDestroy {
    private readonly toast = inject(ToastService);

    readonly content = input<unknown[]>([]);
    readonly placeholder = input("Escribe '/' para insertar un bloque o empieza a escribir...");
    readonly contentChange = output<unknown[]>();

    private readonly editorSurface = viewChild.required<ElementRef<HTMLDivElement>>("editorSurface");
    private readonly editorHost = viewChild.required<ElementRef<HTMLDivElement>>("editorHost");
    private readonly editor = signal<Editor | null>(null);
    private readonly editorTick = signal(0);

    private lastEmittedRef: unknown[] | null = null;
    private targetNodePos: number | null = null;
    private eventCleanups: Array<() => void> = [];

    readonly colors = CARBON_TEXT_COLORS;

    readonly colorMenuOpen = signal(false);
    readonly imagePickerMode = signal<ImagePickerMode | null>(null);
    readonly videoModalMode = signal<VideoModalMode | null>(null);
    readonly videoPickerTarget = signal<"src" | "thumbnail" | null>(null);
    readonly linkModalOpen = signal(false);

    readonly bubblePosition = signal<FloatingPosition | null>(null);
    readonly slashMenu = signal<SlashMenuState | null>(null);
    readonly slashSelectedIndex = signal(0);
    readonly hoveredBlock = signal<HoveredBlock | null>(null);

    readonly linkForm = new FormGroup({
        href: new FormControl("", { nonNullable: true, validators: [Validators.required] }),
        openInNewTab: new FormControl(true, { nonNullable: true })
    });

    readonly videoForm = new FormGroup({
        src: new FormControl("", { nonNullable: true, validators: [Validators.required] }),
        title: new FormControl("", { nonNullable: true }),
        thumbnail: new FormControl("", { nonNullable: true })
    });

    readonly filteredSlashCommands = computed(() => {
        const slash = this.slashMenu();

        if (!slash) return [];

        const q = slash.query.toLowerCase();

        if (!q) return SLASH_COMMANDS;

        return SLASH_COMMANDS.filter(
            (cmd) =>
                cmd.label.toLowerCase().includes(q) ||
                cmd.keywords.some((kw) => kw.includes(q))
        );
    });

    readonly activeColor = computed<string | null>(() => {
        this.editorTick();
        const instance = this.editor();

        if (!instance) return null;

        const color = instance.getAttributes("textStyle")["color"];

        return typeof color === "string" && color ? color : null;
    });

    readonly wordCount = computed<number>(() => {
        this.editorTick();
        const instance = this.editor();

        if (!instance) return 0;

        const text = instance.getText().trim();

        return text ? text.split(/\s+/).length : 0;
    });

    constructor() {
        afterNextRender(() => {
            const hostEl = this.editorHost().nativeElement;

            const instance = new Editor({
                element: hostEl,
                extensions: createEditorExtensions(this.placeholder()),
                content: toDocJson(this.content()),
                editorProps: {
                    handleKeyDown: (_view, event) => this.handleEditorKeyDown(event)
                },
                onTransaction: () => {
                    this.editorTick.update((tick) => tick + 1);
                    this.syncBubbleToolbar();
                    this.syncSlashMenu();
                },
                onSelectionUpdate: () => {
                    this.editorTick.update((tick) => tick + 1);
                    this.syncBubbleToolbar();
                    this.syncSlashMenu();
                },
                onBlur: () => {
                    if (!this.colorMenuOpen() && !this.linkModalOpen()) {
                        this.bubblePosition.set(null);
                    }
                    this.slashMenu.set(null);
                },
                onUpdate: ({ editor }) => {
                    this.editorTick.update((tick) => tick + 1);
                    const nodes = editor.getJSON().content ?? [];
                    const emitted: unknown[] = isSingleEmptyParagraph(nodes) ? [] : nodes;

                    this.lastEmittedRef = emitted;
                    this.contentChange.emit(emitted);
                    this.syncSlashMenu();
                }
            });

            this.editor.set(instance);
            this.bindNodeViewEvents(instance.view.dom);
        });

        effect(() => {
            const incoming = this.content();
            const instance = this.editor();

            if (!instance || incoming === this.lastEmittedRef) return;

            this.lastEmittedRef = incoming;
            instance.commands.setContent(toDocJson(incoming), { emitUpdate: false });
            this.editorTick.update((tick) => tick + 1);
        });
    }

    ngOnDestroy(): void {
        for (const cleanup of this.eventCleanups) {
            cleanup();
        }
        this.eventCleanups = [];
        this.editor()?.destroy();
        this.editor.set(null);
    }

    @HostListener("document:keydown.escape")
    onEscape(): void {
        if (this.videoPickerTarget()) {
            this.videoPickerTarget.set(null);
            return;
        }
        if (this.imagePickerMode()) {
            this.closeImagePicker();
            return;
        }
        if (this.linkModalOpen()) {
            this.linkModalOpen.set(false);
            return;
        }
        if (this.videoModalMode()) {
            this.closeVideoModal();
            return;
        }
        if (this.slashMenu()) {
            this.slashMenu.set(null);
            return;
        }
        if (this.colorMenuOpen()) {
            this.colorMenuOpen.set(false);
        }
    }

    @HostListener("window:scroll")
    @HostListener("window:resize")
    onViewportChange(): void {
        if (this.bubblePosition()) {
            this.syncBubbleToolbar();
        }
        if (this.slashMenu()) {
            this.syncSlashMenu();
        }
    }

    onSurfaceMouseMove(event: MouseEvent): void {
        const instance = this.editor();

        if (!instance || !instance.view) return;

        const pmDom = instance.view.dom;
        const target = event.target as HTMLElement | null;

        if (!target) return;

        if (target.closest(".editor-nv-bar, .editor-mosaic-bar")) {
            return;
        }

        let current: HTMLElement | null = target;

        while (current && current.parentElement !== pmDom) {
            current = current.parentElement;
        }

        if (!current) {
            this.hoveredBlock.set(null);
            return;
        }

        const children = Array.from(pmDom.children);
        const index = children.indexOf(current);

        if (index < 0 || index >= instance.state.doc.childCount) {
            this.hoveredBlock.set(null);
            return;
        }

        let pos = 0;

        for (let i = 0; i < index; i += 1) {
            pos += instance.state.doc.child(i).nodeSize;
        }

        const childNode = instance.state.doc.child(index);
        const surfaceRect = this.editorSurface().nativeElement.getBoundingClientRect();
        const blockRect = current.getBoundingClientRect();

        this.hoveredBlock.set({
            pos,
            index,
            total: instance.state.doc.childCount,
            nodeSize: childNode.nodeSize,
            top: Math.max(0, blockRect.top - surfaceRect.top)
        });
    }

    onSurfaceMouseLeave(): void {
        this.hoveredBlock.set(null);
    }

    insertBlockAfter(block: HoveredBlock): void {
        const instance = this.editor();

        if (!instance) return;

        const insertPos = block.pos + block.nodeSize;

        instance
            .chain()
            .focus()
            .insertContentAt(insertPos, { type: "paragraph" })
            .setTextSelection(insertPos + 1)
            .run();
        this.hoveredBlock.set(null);
    }

    moveBlock(block: HoveredBlock, direction: -1 | 1): void {
        const instance = this.editor();

        if (!instance) return;

        const targetIndex = block.index + direction;

        if (targetIndex < 0 || targetIndex >= instance.state.doc.childCount) return;

        const { doc, tr } = instance.state;
        const firstIdx = Math.min(block.index, targetIndex);
        const secondIdx = Math.max(block.index, targetIndex);

        let firstPos = 0;

        for (let i = 0; i < firstIdx; i += 1) {
            firstPos += doc.child(i).nodeSize;
        }

        const firstNode = doc.child(firstIdx);
        const secondNode = doc.child(secondIdx);

        tr.replaceWith(firstPos, firstPos + firstNode.nodeSize + secondNode.nodeSize, [
            secondNode,
            firstNode
        ]);
        instance.view.dispatch(tr);
        this.hoveredBlock.set(null);
    }

    deleteBlock(block: HoveredBlock): void {
        const instance = this.editor();

        if (!instance) return;

        if (instance.state.doc.childCount <= 1) {
            instance.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] });
            this.hoveredBlock.set(null);
            return;
        }

        const tr = instance.state.tr.delete(block.pos, block.pos + block.nodeSize);

        instance.view.dispatch(tr);
        instance.commands.focus();
        this.hoveredBlock.set(null);
    }

    executeSlashCommand(cmd: SlashCommand): void {
        const slash = this.slashMenu();
        const instance = this.editor();

        if (!slash || !instance) return;

        this.slashMenu.set(null);
        instance.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();

        switch (cmd.id) {
            case "heading":
                instance.chain().focus().setHeading({ level: 3 }).run();
                break;
            case "paragraph":
                instance.chain().focus().setParagraph().run();
                break;
            case "bulletList":
                instance.chain().focus().toggleBulletList().run();
                break;
            case "orderedList":
                instance.chain().focus().toggleOrderedList().run();
                break;
            case "blockquote":
                instance.chain().focus().toggleBlockquote().run();
                break;
            case "horizontalRule":
                instance.chain().focus().setHorizontalRule().run();
                break;
            case "image":
                this.openImagePicker("insert");
                break;
            case "video":
                this.openVideoModal("insert");
                break;
            case "mosaic":
                this.openImagePicker("mosaic-new");
                break;
        }
    }

    insertHeadingBlock(): void {
        const instance = this.editor();

        if (!instance) return;

        instance
            .chain()
            .focus()
            .insertContent({ type: "heading", attrs: { level: 3 } })
            .run();
    }

    isActive(name: string, attrs?: Record<string, unknown>): boolean {
        this.editorTick();
        return this.editor()?.isActive(name, attrs) ?? false;
    }

    isAligned(align: "left" | "center" | "right" | "justify"): boolean {
        this.editorTick();
        return this.editor()?.isActive({ textAlign: align }) ?? false;
    }

    canUndo(): boolean {
        this.editorTick();
        return this.editor()?.can().undo() ?? false;
    }

    canRedo(): boolean {
        this.editorTick();
        return this.editor()?.can().redo() ?? false;
    }

    undo(): void {
        this.editor()?.chain().focus().undo().run();
    }

    redo(): void {
        this.editor()?.chain().focus().redo().run();
    }

    toggleHeading(): void {
        this.editor()?.chain().focus().toggleHeading({ level: 3 }).run();
    }

    setParagraph(): void {
        this.editor()?.chain().focus().setParagraph().run();
    }

    toggleBulletList(): void {
        this.editor()?.chain().focus().toggleBulletList().run();
    }

    toggleOrderedList(): void {
        this.editor()?.chain().focus().toggleOrderedList().run();
    }

    toggleBlockquote(): void {
        this.editor()?.chain().focus().toggleBlockquote().run();
    }

    insertHorizontalRule(): void {
        this.editor()?.chain().focus().setHorizontalRule().run();
    }

    toggleBold(): void {
        this.editor()?.chain().focus().toggleBold().run();
    }

    toggleItalic(): void {
        this.editor()?.chain().focus().toggleItalic().run();
    }

    toggleUnderline(): void {
        this.editor()?.chain().focus().toggleUnderline().run();
    }

    toggleStrike(): void {
        this.editor()?.chain().focus().toggleStrike().run();
    }

    applyColor(color: string): void {
        this.editor()?.chain().focus().setCarbonColor(color).run();
        this.colorMenuOpen.set(false);
    }

    clearColor(): void {
        this.editor()?.chain().focus().unsetCarbonColor().run();
        this.colorMenuOpen.set(false);
    }

    clearFormatting(): void {
        this.editor()?.chain().focus().unsetAllMarks().clearNodes().run();
    }

    setAlign(align: "left" | "center" | "right" | "justify"): void {
        this.editor()?.chain().focus().setTextAlign(align).run();
    }

    openLinkModal(): void {
        const current = this.editor()?.getAttributes("link") ?? {};
        const href = typeof current["href"] === "string" ? current["href"] : "";
        const target = current["target"] === "_blank";

        this.linkForm.reset({ href, openInNewTab: href ? target : true });
        this.linkModalOpen.set(true);
    }

    applyLink(): void {
        const { href, openInNewTab } = this.linkForm.getRawValue();
        const trimmed = href.trim();

        if (!isSafeLinkUrl(trimmed)) {
            this.toast.error("La URL del enlace no es válida.");
            return;
        }

        this.editor()
            ?.chain()
            .focus()
            .extendMarkRange("link")
            .setLink({
                href: trimmed,
                target: openInNewTab ? "_blank" : "_self"
            })
            .run();
        this.linkModalOpen.set(false);
    }

    unlink(): void {
        this.editor()?.chain().focus().extendMarkRange("link").unsetLink().run();
    }

    openImagePicker(mode: ImagePickerMode, pos?: number): void {
        this.targetNodePos = pos ?? null;
        this.imagePickerMode.set(mode);
    }

    closeImagePicker(): void {
        this.imagePickerMode.set(null);
        this.targetNodePos = null;
    }

    openVideoModal(
        mode: VideoModalMode,
        initial?: { pos?: number; src?: string; title?: string; thumbnail?: string }
    ): void {
        this.targetNodePos = initial?.pos ?? null;
        this.videoForm.reset({
            src: initial?.src ?? "",
            title: initial?.title ?? "",
            thumbnail: initial?.thumbnail ?? ""
        });
        this.videoModalMode.set(mode);
    }

    closeVideoModal(): void {
        this.videoModalMode.set(null);
        this.targetNodePos = null;
    }

    onImagePicked(media: Media): void {
        const mode = this.imagePickerMode();
        const pos = this.targetNodePos;

        this.closeImagePicker();

        const instance = this.editor();

        if (!mode || !instance) return;

        if (mode === "insert") {
            instance
                .chain()
                .focus()
                .insertContent({
                    type: "image",
                    attrs: {
                        src: media.url,
                        caption: media.alt ?? null
                    }
                })
                .run();
            return;
        }

        if (mode === "replace" && pos !== null) {
            this.updateNodeAt(pos, (attrs) => ({
                ...attrs,
                src: media.url,
                caption: attrs["caption"] || media.alt || null
            }));
            return;
        }

        if (mode === "video-thumb-edit" && pos !== null) {
            this.updateNodeAt(pos, (attrs) => ({
                ...attrs,
                thumbnail: media.url
            }));
            return;
        }

        if (mode === "mosaic-new") {
            instance
                .chain()
                .focus()
                .insertContent({
                    type: "mosaic",
                    attrs: { template: 2 },
                    content: [
                        {
                            type: "image",
                            attrs: {
                                src: media.url,
                                caption: media.alt ?? null
                            }
                        }
                    ]
                })
                .run();
            return;
        }

        if (mode === "mosaic-add" && pos !== null) {
            this.appendNodeToMosaicAt(pos, {
                type: "image",
                attrs: {
                    src: media.url,
                    caption: media.alt ?? null
                }
            });
        }
    }

    onVideoMediaPicked(media: Media): void {
        const target = this.videoPickerTarget();

        this.videoPickerTarget.set(null);

        if (target === "src") {
            this.videoForm.controls.src.setValue(media.url);
            if (!this.videoForm.controls.title.value && media.alt) {
                this.videoForm.controls.title.setValue(media.alt);
            }
        } else if (target === "thumbnail") {
            this.videoForm.controls.thumbnail.setValue(media.url);
        }
    }

    applyVideo(): void {
        const mode = this.videoModalMode();
        const pos = this.targetNodePos;
        const instance = this.editor();

        if (!mode || !instance) return;

        const { src, title, thumbnail } = this.videoForm.getRawValue();
        const trimmedSrc = src.trim();
        const trimmedThumb = thumbnail.trim();

        if (!isSafeMediaUrl(trimmedSrc)) {
            this.toast.error("La URL del vídeo no es válida.");
            return;
        }

        if (trimmedThumb && !isSafeMediaUrl(trimmedThumb)) {
            this.toast.error("La URL de la miniatura no es válida.");
            return;
        }

        const attrs = {
            src: trimmedSrc,
            title: title.trim() || null,
            thumbnail: trimmedThumb || null
        };

        if (mode === "edit" && pos !== null) {
            this.updateNodeAt(pos, (current) => ({ ...current, ...attrs }));
        } else if (mode === "mosaic-add" && pos !== null) {
            this.appendNodeToMosaicAt(pos, { type: "video", attrs });
        } else {
            instance.chain().focus().insertContent({ type: "video", attrs }).run();
        }

        this.closeVideoModal();
    }

    private handleEditorKeyDown(event: KeyboardEvent): boolean {
        const slash = this.slashMenu();

        if (!slash) return false;

        const commands = this.filteredSlashCommands();

        if (event.key === "ArrowDown") {
            event.preventDefault();
            if (commands.length > 0) {
                this.slashSelectedIndex.update((i) => (i + 1) % commands.length);
            }
            return true;
        }

        if (event.key === "ArrowUp") {
            event.preventDefault();
            if (commands.length > 0) {
                this.slashSelectedIndex.update((i) => (i - 1 + commands.length) % commands.length);
            }
            return true;
        }

        if (event.key === "Enter") {
            event.preventDefault();
            const chosen = commands[this.slashSelectedIndex()];

            if (chosen) {
                this.executeSlashCommand(chosen);
            }
            return true;
        }

        if (event.key === "Escape") {
            event.preventDefault();
            this.slashMenu.set(null);
            return true;
        }

        return false;
    }

    private syncBubbleToolbar(): void {
        const instance = this.editor();

        if (!instance || !instance.view) {
            this.bubblePosition.set(null);
            return;
        }

        const { selection } = instance.state;

        if (selection.empty || selection instanceof NodeSelection) {
            this.bubblePosition.set(null);
            this.colorMenuOpen.set(false);
            return;
        }

        try {
            const start = instance.view.coordsAtPos(selection.from);
            const end = instance.view.coordsAtPos(selection.to);
            const centerX = (start.left + end.right) / 2;
            const minX = 220;
            const maxX = Math.max(minX, window.innerWidth - 220);
            const left = Math.min(maxX, Math.max(minX, centerX));
            const aboveTop = Math.min(start.top, end.top) - 48;
            const top = aboveTop < 12 ? Math.max(start.bottom, end.bottom) + 8 : aboveTop;

            this.bubblePosition.set({ top, left });
        } catch {
            this.bubblePosition.set(null);
        }
    }

    private syncSlashMenu(): void {
        const instance = this.editor();

        if (!instance || !instance.view) {
            this.slashMenu.set(null);
            return;
        }

        const { selection } = instance.state;

        if (!selection.empty || selection instanceof NodeSelection) {
            this.slashMenu.set(null);
            return;
        }

        const { $from } = selection;

        if (!$from.parent.isTextblock) {
            this.slashMenu.set(null);
            return;
        }

        const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
        const match = /(?:^|\s)\/([^\s]*)$/.exec(textBefore);

        if (!match) {
            this.slashMenu.set(null);
            return;
        }

        const query = match[1];
        const slashOffset = match[0].startsWith(" ") ? match.index + 1 : match.index;
        const from = $from.start() + slashOffset;
        const to = $from.pos;

        try {
            const coords = instance.view.coordsAtPos(to);
            const maxLeft = Math.max(16, window.innerWidth - 272);
            const left = Math.min(maxLeft, Math.max(16, coords.left));
            const fitsBelow = coords.bottom + 328 < window.innerHeight;
            const top = fitsBelow ? coords.bottom + 6 : Math.max(12, coords.top - 260);

            const previousQuery = this.slashMenu()?.query;

            if (previousQuery !== query) {
                this.slashSelectedIndex.set(0);
            }

            this.slashMenu.set({ query, from, to, top, left });
        } catch {
            this.slashMenu.set(null);
        }
    }

    private bindNodeViewEvents(dom: HTMLElement): void {
        const listen = (eventName: string, handler: (detail: Record<string, unknown>) => void) => {
            const listener = (event: Event) => {
                const detail = (event as CustomEvent<Record<string, unknown>>).detail;

                if (detail) {
                    handler(detail);
                }
            };

            dom.addEventListener(eventName, listener);
            this.eventCleanups.push(() => dom.removeEventListener(eventName, listener));
        };

        listen("editor:image-replace", (detail) => {
            if (typeof detail["pos"] === "number") {
                this.openImagePicker("replace", detail["pos"]);
            }
        });

        listen("editor:video-thumb", (detail) => {
            if (typeof detail["pos"] === "number") {
                this.openImagePicker("video-thumb-edit", detail["pos"]);
            }
        });

        listen("editor:video-edit", (detail) => {
            if (typeof detail["pos"] === "number") {
                this.openVideoModal("edit", {
                    pos: detail["pos"],
                    src: typeof detail["src"] === "string" ? detail["src"] : "",
                    title: typeof detail["title"] === "string" ? detail["title"] : "",
                    thumbnail: typeof detail["thumbnail"] === "string" ? detail["thumbnail"] : ""
                });
            }
        });

        listen("editor:mosaic-add-image", (detail) => {
            if (typeof detail["pos"] === "number") {
                this.openImagePicker("mosaic-add", detail["pos"]);
            }
        });

        listen("editor:mosaic-add-video", (detail) => {
            if (typeof detail["pos"] === "number") {
                this.openVideoModal("mosaic-add", { pos: detail["pos"] });
            }
        });
    }

    private updateNodeAt(
        pos: number,
        updater: (attrs: Record<string, unknown>) => Record<string, unknown>
    ): void {
        const instance = this.editor();

        if (!instance) return;

        const node = instance.state.doc.nodeAt(pos);

        if (!node) return;

        const tr = instance.state.tr.setNodeMarkup(pos, undefined, updater({ ...node.attrs }));

        instance.view.dispatch(tr);
    }

    private appendNodeToMosaicAt(mosaicPos: number, content: JSONContent): void {
        const instance = this.editor();

        if (!instance) return;

        const mosaicNode = instance.state.doc.nodeAt(mosaicPos);

        if (!mosaicNode || mosaicNode.type.name !== "mosaic") return;

        const insertPos = mosaicPos + mosaicNode.nodeSize - 1;

        instance.chain().focus().insertContentAt(insertPos, content).run();
    }
}
