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
import { ContentPreview } from "./content_preview";
import {
    ASPECT_RATIOS,
    CARBON_TEXT_COLORS,
    createEditorExtensions,
    isSafeLinkUrl,
    isSafeMediaUrl,
    type TiptapNode
} from "./extensions";

type ImagePickerMode = "insert" | "replace" | "mosaic-new" | "mosaic-add" | "video-thumb-edit";
type VideoModalMode = "insert" | "mosaic-add";

interface SelectedImageInfo {
    pos: number;
    caption: string;
    aspectRatio: string;
    cols: number | null;
    rows: number | null;
}

interface SelectedVideoInfo {
    pos: number;
    src: string;
    title: string;
    thumbnail: string;
    aspectRatio: string;
    cols: number | null;
    rows: number | null;
}

interface SelectedMosaicInfo {
    pos: number;
    template: number;
    childCount: number;
    nodeSize: number;
}

interface SelectionInfo {
    image: SelectedImageInfo | null;
    video: SelectedVideoInfo | null;
    mosaic: SelectedMosaicInfo | null;
}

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
    imports: [ReactiveFormsModule, MediaPickerModal, ContentPreview],
    templateUrl: "tiptap_editor.html"
})
export class TiptapEditor implements OnDestroy {
    private readonly toast = inject(ToastService);

    readonly content = input<unknown[]>([]);
    readonly placeholder = input("Escribe tu historia o inserta bloques desde la barra...");
    readonly contentChange = output<unknown[]>();

    private readonly editorHost = viewChild.required<ElementRef<HTMLDivElement>>("editorHost");
    private readonly editor = signal<Editor | null>(null);
    private readonly editorTick = signal(0);
    private lastEmittedRef: unknown[] | null = null;

    readonly colors = CARBON_TEXT_COLORS;
    readonly aspectRatios = ASPECT_RATIOS;

    readonly mode = signal<"edit" | "preview">("edit");
    readonly colorMenuOpen = signal(false);
    readonly imagePickerMode = signal<ImagePickerMode | null>(null);
    readonly videoModalMode = signal<VideoModalMode | null>(null);
    readonly videoPickerTarget = signal<"src" | "thumbnail" | null>(null);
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

    readonly previewNodes = computed<TiptapNode[]>(() => {
        this.editorTick();
        const instance = this.editor();

        if (!instance) {
            return (this.content() as TiptapNode[]) ?? [];
        }

        const nodes = (instance.getJSON().content ?? []) as TiptapNode[];

        return isSingleEmptyParagraph(nodes as JSONContent[]) ? [] : nodes;
    });

    readonly activeColor = computed<string | null>(() => {
        this.editorTick();
        const instance = this.editor();

        if (!instance) return null;

        const color = instance.getAttributes("textStyle")["color"];

        return typeof color === "string" && color ? color : null;
    });

    readonly selectionInfo = computed<SelectionInfo | null>(() => {
        this.editorTick();
        const instance = this.editor();

        if (!instance) return null;

        const { selection } = instance.state;
        const { $from } = selection;

        let image: SelectedImageInfo | null = null;
        let video: SelectedVideoInfo | null = null;
        let mosaic: SelectedMosaicInfo | null = null;

        if (selection instanceof NodeSelection) {
            const { node, from } = selection;

            if (node.type.name === "image") {
                image = {
                    pos: from,
                    caption: typeof node.attrs["caption"] === "string" ? node.attrs["caption"] : "",
                    aspectRatio:
                        typeof node.attrs["aspectRatio"] === "string"
                            ? node.attrs["aspectRatio"]
                            : "",
                    cols: typeof node.attrs["cols"] === "number" ? node.attrs["cols"] : null,
                    rows: typeof node.attrs["rows"] === "number" ? node.attrs["rows"] : null
                };
            } else if (node.type.name === "video") {
                video = {
                    pos: from,
                    src: typeof node.attrs["src"] === "string" ? node.attrs["src"] : "",
                    title: typeof node.attrs["title"] === "string" ? node.attrs["title"] : "",
                    thumbnail:
                        typeof node.attrs["thumbnail"] === "string" ? node.attrs["thumbnail"] : "",
                    aspectRatio:
                        typeof node.attrs["aspectRatio"] === "string"
                            ? node.attrs["aspectRatio"]
                            : "",
                    cols: typeof node.attrs["cols"] === "number" ? node.attrs["cols"] : null,
                    rows: typeof node.attrs["rows"] === "number" ? node.attrs["rows"] : null
                };
            } else if (node.type.name === "mosaic") {
                mosaic = {
                    pos: from,
                    template:
                        typeof node.attrs["template"] === "number" ? node.attrs["template"] : 2,
                    childCount: node.childCount,
                    nodeSize: node.nodeSize
                };
            }
        }

        if (!mosaic) {
            for (let depth = $from.depth; depth >= 1; depth -= 1) {
                const ancestor = $from.node(depth);

                if (ancestor.type.name === "mosaic") {
                    mosaic = {
                        pos: $from.before(depth),
                        template:
                            typeof ancestor.attrs["template"] === "number"
                                ? ancestor.attrs["template"]
                                : 2,
                        childCount: ancestor.childCount,
                        nodeSize: ancestor.nodeSize
                    };
                    break;
                }
            }
        }

        if (!image && !video && !mosaic) return null;

        return { image, video, mosaic };
    });

    constructor() {
        afterNextRender(() => {
            const instance = new Editor({
                element: this.editorHost().nativeElement,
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
            this.imagePickerMode.set(null);
            return;
        }
        if (this.linkModalOpen()) {
            this.linkModalOpen.set(false);
            return;
        }
        if (this.videoModalMode()) {
            this.videoModalMode.set(null);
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

    openImagePicker(mode: ImagePickerMode): void {
        this.imagePickerMode.set(mode);
    }

    openVideoModal(mode: VideoModalMode): void {
        this.videoForm.reset({ src: "", title: "", thumbnail: "" });
        this.videoModalMode.set(mode);
    }

    onImagePicked(media: Media): void {
        const mode = this.imagePickerMode();

        this.imagePickerMode.set(null);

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

        if (mode === "replace") {
            const img = this.selectionInfo()?.image;

            if (!img) return;

            this.updateNodeAt(img.pos, (attrs) => ({
                ...attrs,
                src: media.url,
                caption: attrs["caption"] || media.alt || null
            }));
            return;
        }

        if (mode === "video-thumb-edit") {
            const vid = this.selectionInfo()?.video;

            if (!vid) return;

            this.updateNodeAt(vid.pos, (attrs) => ({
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

        if (mode === "mosaic-add") {
            const mosaic = this.selectionInfo()?.mosaic;

            if (!mosaic) return;

            this.appendNodeToMosaic(mosaic, {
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

        const node: JSONContent = {
            type: "video",
            attrs: {
                src: trimmedSrc,
                title: title.trim() || null,
                thumbnail: trimmedThumb || null
            }
        };

        if (mode === "insert") {
            instance.chain().focus().insertContent(node).run();
        } else {
            const mosaic = this.selectionInfo()?.mosaic;

            if (mosaic) {
                this.appendNodeToMosaic(mosaic, node);
            }
        }

        this.videoModalMode.set(null);
    }

    updateSelectedImageAttr(key: "caption" | "aspectRatio" | "cols" | "rows", value: string): void {
        const img = this.selectionInfo()?.image;

        if (!img) return;

        this.updateMediaAttr(img.pos, key, value);
    }

    updateSelectedVideoAttr(
        key: "src" | "title" | "thumbnail" | "aspectRatio" | "cols" | "rows",
        value: string
    ): void {
        const vid = this.selectionInfo()?.video;

        if (!vid) return;

        this.updateMediaAttr(vid.pos, key, value);
    }

    updateMosaicTemplate(raw: string): void {
        const mosaic = this.selectionInfo()?.mosaic;

        if (!mosaic) return;

        const num = Number(raw);

        if (!Number.isInteger(num) || num < 1 || num > 24) return;

        this.updateNodeAt(mosaic.pos, (attrs) => ({
            ...attrs,
            template: num
        }));
    }

    deleteSelectedNode(): void {
        const instance = this.editor();
        const sel = this.selectionInfo();

        if (!instance || !sel) return;

        const targetPos = sel.image?.pos ?? sel.video?.pos;

        if (targetPos === undefined) return;

        const targetNode = instance.state.doc.nodeAt(targetPos);

        if (!targetNode) return;

        if (sel.mosaic && sel.mosaic.childCount <= 1) {
            this.deleteActiveMosaic();
            return;
        }

        const tr = instance.state.tr.delete(targetPos, targetPos + targetNode.nodeSize);

        instance.view.dispatch(tr);
        instance.commands.focus();
    }

    deleteActiveMosaic(): void {
        const instance = this.editor();
        const mosaic = this.selectionInfo()?.mosaic;

        if (!instance || !mosaic) return;

        const tr = instance.state.tr.delete(mosaic.pos, mosaic.pos + mosaic.nodeSize);

        instance.view.dispatch(tr);
        instance.commands.focus();
    }

    private updateMediaAttr(pos: number, key: string, value: string): void {
        if (key === "cols" || key === "rows") {
            const trimmed = value.trim();
            const num = trimmed ? Number(trimmed) : null;

            if (num !== null && (!Number.isInteger(num) || num < 1 || num > 24)) return;

            this.updateNodeAt(pos, (attrs) => ({ ...attrs, [key]: num }));
            return;
        }

        const nextVal = key === "caption" || key === "title" ? value || null : value.trim() || null;

        this.updateNodeAt(pos, (attrs) => ({ ...attrs, [key]: nextVal }));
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

    private appendNodeToMosaic(mosaic: SelectedMosaicInfo, content: JSONContent): void {
        const instance = this.editor();

        if (!instance) return;

        const insertPos = mosaic.pos + mosaic.nodeSize - 1;

        instance.chain().focus().insertContentAt(insertPos, content).run();
    }
}
