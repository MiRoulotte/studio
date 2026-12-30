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
import {
    CARBON_TEXT_COLORS,
    createEditorExtensions,
    isSafeLinkUrl,
    isSafeMediaUrl
} from "./extensions";
import {
    insertMosaicEdge,
    insertMosaicSlot,
    insertStandaloneAdjacent,
    type AdjacentDirection
} from "./mosaic_grid";
import { MultimediaModal, type MultimediaSelection } from "./multimedia_modal";

type MultimediaRequest =
    | { kind: "insert" }
    | { kind: "standalone-adjacent"; pos: number; direction: AdjacentDirection }
    | { kind: "mosaic-edge"; pos: number; direction: AdjacentDirection }
    | { kind: "mosaic-slot"; pos: number; row: number; col: number }
    | { kind: "replace"; pos: number };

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

const selectionToNodeJson = (selection: MultimediaSelection): JSONContent => {
    if (selection.kind === "video") {
        return {
            type: "video",
            attrs: {
                src: selection.src,
                title: selection.title,
                thumbnail: selection.thumbnail
            }
        };
    }

    return {
        type: "image",
        attrs: {
            src: selection.src,
            caption: selection.caption
        }
    };
};

@Component({
    selector: "app-tiptap-editor",
    imports: [ReactiveFormsModule, MediaPickerModal, MultimediaModal],
    templateUrl: "tiptap_editor.html"
})
export class TiptapEditor implements OnDestroy {
    private readonly toast = inject(ToastService);

    readonly content = input<unknown[]>([]);
    readonly placeholder = input("Escribe tu historia...");
    readonly contentChange = output<unknown[]>();

    private readonly editorHost = viewChild.required<ElementRef<HTMLDivElement>>("editorHost");
    private readonly editor = signal<Editor | null>(null);
    private readonly editorTick = signal(0);

    private lastEmittedRef: unknown[] | null = null;
    private eventCleanups: Array<() => void> = [];

    readonly colors = CARBON_TEXT_COLORS;

    readonly colorMenuOpen = signal(false);
    readonly multimediaRequest = signal<MultimediaRequest | null>(null);
    readonly videoEditPos = signal<number | null>(null);
    readonly videoThumbPos = signal<number | null>(null);
    readonly videoThumbPickerOpen = signal(false);
    readonly videoEditThumbPickerOpen = signal(false);
    readonly linkModalOpen = signal(false);

    readonly linkForm = new FormGroup({
        href: new FormControl("", { nonNullable: true, validators: [Validators.required] }),
        openInNewTab: new FormControl(true, { nonNullable: true })
    });

    readonly videoForm = new FormGroup({
        src: new FormControl("", { nonNullable: true, validators: [Validators.required] }),
        title: new FormControl("", { nonNullable: true }),
        thumbnail: new FormControl("", { nonNullable: true })
    });

    readonly multimediaModalTitle = computed(() => {
        const req = this.multimediaRequest();

        if (!req) return "Insertar multimedia";

        switch (req.kind) {
            case "standalone-adjacent":
            case "mosaic-edge":
                if (req.direction === "left") return "Añadir columna a la izquierda";
                if (req.direction === "right") return "Añadir columna a la derecha";
                return "Añadir fila debajo";
            case "mosaic-slot":
                return "Añadir al mosaico";
            case "replace":
                return "Cambiar archivo multimedia";
            default:
                return "Insertar multimedia";
        }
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
                onTransaction: () => {
                    this.editorTick.update((tick) => tick + 1);
                },
                onSelectionUpdate: () => {
                    this.editorTick.update((tick) => tick + 1);
                },
                onUpdate: ({ editor }) => {
                    this.editorTick.update((tick) => tick + 1);
                    const nodes = editor.getJSON().content ?? [];
                    const emitted: unknown[] = isSingleEmptyParagraph(nodes) ? [] : nodes;

                    this.lastEmittedRef = emitted;
                    this.contentChange.emit(emitted);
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
        if (this.videoEditThumbPickerOpen()) {
            this.videoEditThumbPickerOpen.set(false);
            return;
        }
        if (this.videoThumbPickerOpen()) {
            this.closeVideoThumbPicker();
            return;
        }
        if (this.multimediaRequest()) {
            this.multimediaRequest.set(null);
            return;
        }
        if (this.linkModalOpen()) {
            this.linkModalOpen.set(false);
            return;
        }
        if (this.videoEditPos() !== null) {
            this.videoEditPos.set(null);
            return;
        }
        if (this.colorMenuOpen()) {
            this.colorMenuOpen.set(false);
        }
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

    openMultimediaModal(request: MultimediaRequest): void {
        this.colorMenuOpen.set(false);
        this.multimediaRequest.set(request);
    }

    onMultimediaSelected(selection: MultimediaSelection): void {
        const request = this.multimediaRequest();

        this.multimediaRequest.set(null);

        const instance = this.editor();

        if (!request || !instance) return;

        const nodeJson = selectionToNodeJson(selection);

        if (request.kind === "insert") {
            instance.chain().focus().insertContent(nodeJson).run();
            return;
        }

        if (request.kind === "standalone-adjacent") {
            insertStandaloneAdjacent(instance, request.pos, request.direction, nodeJson);
            return;
        }

        if (request.kind === "mosaic-edge") {
            insertMosaicEdge(instance, request.pos, request.direction, nodeJson);
            return;
        }

        if (request.kind === "mosaic-slot") {
            insertMosaicSlot(instance, request.pos, request.row, request.col, nodeJson);
            return;
        }

        if (request.kind === "replace") {
            const target = instance.state.doc.nodeAt(request.pos);

            if (!target) return;

            const preservedLayout = {
                aspectRatio: target.attrs["aspectRatio"] ?? null,
                cols: target.attrs["cols"] ?? null,
                rows: target.attrs["rows"] ?? null
            };
            const mergedAttrs: Record<string, unknown> = {
                ...(nodeJson.attrs ?? {}),
                ...preservedLayout
            };

            if (
                target.type.name === "image" &&
                nodeJson.type === "image" &&
                target.attrs["caption"]
            ) {
                mergedAttrs["caption"] = target.attrs["caption"];
            }

            instance
                .chain()
                .focus()
                .insertContentAt(
                    { from: request.pos, to: request.pos + target.nodeSize },
                    { ...nodeJson, attrs: mergedAttrs }
                )
                .run();
        }
    }

    openVideoEditModal(pos: number, src: string, title: string, thumbnail: string): void {
        this.videoForm.reset({ src, title, thumbnail });
        this.videoEditPos.set(pos);
    }

    onVideoEditThumbPicked(media: Media): void {
        this.videoEditThumbPickerOpen.set(false);
        this.videoForm.controls.thumbnail.setValue(media.url);
    }

    applyVideoEdit(): void {
        const pos = this.videoEditPos();
        const instance = this.editor();

        if (pos === null || !instance) return;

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

        this.updateNodeAt(pos, (current) => ({
            ...current,
            src: trimmedSrc,
            title: title.trim() || null,
            thumbnail: trimmedThumb || null
        }));
        this.videoEditPos.set(null);
    }

    closeVideoThumbPicker(): void {
        this.videoThumbPickerOpen.set(false);
        this.videoThumbPos.set(null);
    }

    onVideoThumbPicked(media: Media): void {
        const pos = this.videoThumbPos();

        this.closeVideoThumbPicker();

        if (pos === null) return;

        this.updateNodeAt(pos, (attrs) => ({
            ...attrs,
            thumbnail: media.url
        }));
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

        listen("editor:standalone-add-adjacent", (detail) => {
            const pos = detail["pos"];
            const dir = detail["direction"];

            if (
                typeof pos === "number" &&
                (dir === "left" || dir === "right" || dir === "bottom")
            ) {
                this.openMultimediaModal({ kind: "standalone-adjacent", pos, direction: dir });
            }
        });

        listen("editor:mosaic-edge-add", (detail) => {
            const pos = detail["pos"];
            const dir = detail["direction"];

            if (
                typeof pos === "number" &&
                (dir === "left" || dir === "right" || dir === "bottom")
            ) {
                this.openMultimediaModal({ kind: "mosaic-edge", pos, direction: dir });
            }
        });

        listen("editor:mosaic-slot-add", (detail) => {
            const pos = detail["pos"];
            const row = detail["row"];
            const col = detail["col"];

            if (typeof pos === "number" && typeof row === "number" && typeof col === "number") {
                this.openMultimediaModal({ kind: "mosaic-slot", pos, row, col });
            }
        });

        listen("editor:media-replace", (detail) => {
            if (typeof detail["pos"] === "number") {
                this.openMultimediaModal({ kind: "replace", pos: detail["pos"] });
            }
        });

        listen("editor:video-thumb", (detail) => {
            if (typeof detail["pos"] === "number") {
                this.videoThumbPos.set(detail["pos"]);
                this.videoThumbPickerOpen.set(true);
            }
        });

        listen("editor:video-edit", (detail) => {
            if (typeof detail["pos"] === "number") {
                this.openVideoEditModal(
                    detail["pos"],
                    typeof detail["src"] === "string" ? detail["src"] : "",
                    typeof detail["title"] === "string" ? detail["title"] : "",
                    typeof detail["thumbnail"] === "string" ? detail["thumbnail"] : ""
                );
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
}
