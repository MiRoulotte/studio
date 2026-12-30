import { Component, HostListener, inject, input, output, signal } from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";
import { EmptyState } from "@components/empty_state/empty_state";
import { MediaPickerModal } from "@components/media_picker/media_picker";
import { Pagination } from "@components/pagination/pagination";
import { Media } from "@models/api";
import { MediaService } from "@services/media";
import { ToastService } from "@services/toast";
import { extractApiError } from "@utils/api";
import { isSafeMediaUrl } from "./extensions";

export type MultimediaSelection =
    | { kind: "image"; src: string; caption: string | null }
    | { kind: "video"; src: string; title: string | null; thumbnail: string | null };

type ModalTab = "gallery" | "external-video";
type GalleryFilter = "all" | "image" | "video";

const GALLERY_FILTERS: { label: string; value: GalleryFilter }[] = [
    { label: "Todos", value: "all" },
    { label: "Imágenes", value: "image" },
    { label: "Vídeos", value: "video" }
];

@Component({
    selector: "app-multimedia-modal",
    imports: [ReactiveFormsModule, EmptyState, Pagination, MediaPickerModal],
    template: `
        <div
            class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-(--space-view)"
            (click)="closed.emit()">
            <div
                role="dialog"
                aria-modal="true"
                [attr.aria-label]="title()"
                class="bg-background flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden"
                (click)="$event.stopPropagation()">
                <header
                    class="bg-muted flex h-16 shrink-0 items-center justify-between gap-4 px-(--space-view)">
                    <h2 class="text-headline">{{ title() }}</h2>
                    <div class="flex items-center gap-0">
                        @if (activeTab() === "gallery") {
                            <label
                                class="button button-fill-muted h-16 max-h-16 min-h-16 px-4 text-sm">
                                @if (uploading()) {
                                    <span class="spinner-alt"></span>
                                } @else {
                                    <i class="ibm-upload"></i>
                                }
                                <span>Subir</span>
                                <input
                                    type="file"
                                    class="hidden"
                                    accept="image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/webm,video/ogg"
                                    [disabled]="uploading()"
                                    (change)="onFileSelected($event)" />
                            </label>
                        }
                        <button
                            type="button"
                            (click)="closed.emit()"
                            aria-label="Cerrar selector multimedia"
                            class="button button-primary -mr-(--space-view) h-16 max-h-16 min-h-16">
                            <i class="ibm-close"></i>
                        </button>
                    </div>
                </header>

                <div
                    class="flex shrink-0 flex-wrap items-center justify-between gap-2 px-(--space-view) pt-4">
                    <div class="flex flex-wrap gap-0">
                        <button
                            type="button"
                            (click)="setTab('gallery')"
                            class="button h-11 max-h-11 min-h-11 px-4 text-sm"
                            [class.button-fill-primary]="activeTab() === 'gallery'"
                            [class.button-fill-muted]="activeTab() !== 'gallery'">
                            <i class="ibm-media-library"></i>
                            <span>Galería</span>
                        </button>
                        <button
                            type="button"
                            (click)="setTab('external-video')"
                            class="button h-11 max-h-11 min-h-11 px-4 text-sm"
                            [class.button-fill-primary]="activeTab() === 'external-video'"
                            [class.button-fill-muted]="activeTab() !== 'external-video'">
                            <i class="ibm-video"></i>
                            <span>Vídeo externo</span>
                        </button>
                    </div>

                    @if (activeTab() === "gallery") {
                        <div class="flex flex-wrap gap-0">
                            @for (filter of galleryFilters; track filter.value) {
                                <button
                                    type="button"
                                    (click)="setFilter(filter.value)"
                                    class="button h-11 max-h-11 min-h-11 px-4 text-sm"
                                    [class.button-fill-primary]="activeFilter() === filter.value"
                                    [class.button-fill-muted]="activeFilter() !== filter.value">
                                    <span>{{ filter.label }}</span>
                                </button>
                            }
                        </div>
                    }
                </div>

                @if (activeTab() === "gallery") {
                    <div class="grow overflow-auto p-(--space-view)">
                        @if (loading()) {
                            <div class="flex h-48 items-center justify-center">
                                <span class="spinner"></span>
                            </div>
                        } @else if (items().length === 0) {
                            <app-empty-state
                                icon="ibm-media-library"
                                title="No hay archivos multimedia"
                                description="Sube una imagen o vídeo nuevo para insertarlo aquí." />
                        } @else {
                            <div
                                class="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                                @for (item of items(); track item.id) {
                                    <button
                                        type="button"
                                        (click)="selectedItem.set(item)"
                                        (dblclick)="confirmGalleryItem(item)"
                                        class="group bg-muted relative flex aspect-square cursor-pointer flex-col overflow-hidden transition-opacity"
                                        [class.opacity-100]="
                                            !selectedItem() || selectedItem()?.id === item.id
                                        "
                                        [class.opacity-60]="
                                            selectedItem() && selectedItem()?.id !== item.id
                                        ">
                                        @if (item.type === "image") {
                                            <img
                                                [src]="item.url"
                                                [alt]="item.alt || 'Imagen'"
                                                loading="lazy"
                                                class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                                        } @else {
                                            <div
                                                class="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center">
                                                <i
                                                    class="icon ibm-video text-muted-foreground-variant text-3xl"></i>
                                                <span
                                                    class="text-label text-muted-foreground-variant">
                                                    Vídeo
                                                </span>
                                                <span
                                                    class="text-label text-foreground-variant line-clamp-2 w-full">
                                                    {{ item.alt || item.mimeType }}
                                                </span>
                                            </div>
                                        }

                                        @if (selectedItem()?.id === item.id) {
                                            <span
                                                class="bg-accent text-accent-foreground absolute top-2 right-2 inline-flex h-7 w-7 items-center justify-center">
                                                <i class="icon-alt ibm-checkmark text-current"></i>
                                            </span>
                                        }
                                    </button>
                                }
                            </div>

                            <app-pagination
                                [page]="page()"
                                [totalPages]="totalPages()"
                                [total]="total()"
                                (pageChange)="load($event)" />
                        }
                    </div>

                    <footer
                        class="bg-muted flex shrink-0 items-center justify-between gap-4 pl-(--space-view)">
                        <span class="text-label text-muted-foreground-variant truncate">
                            @if (selectedItem(); as current) {
                                {{ current.alt || current.mimeType }}
                            } @else {
                                Haz clic para seleccionar o doble clic para insertar
                            }
                        </span>
                        <div class="flex shrink-0 items-center gap-0">
                            <button
                                type="button"
                                (click)="closed.emit()"
                                class="button button-fill-muted">
                                <span>Cancelar</span>
                            </button>
                            <button
                                type="button"
                                [disabled]="!selectedItem()"
                                (click)="confirmGallerySelection()"
                                class="button button-fill-accent">
                                <span>Insertar</span>
                            </button>
                        </div>
                    </footer>
                } @else {
                    <form
                        [formGroup]="videoForm"
                        (ngSubmit)="confirmExternalVideo()"
                        class="flex grow flex-col overflow-auto"
                        novalidate>
                        <div class="flex grow flex-col gap-4 p-(--space-view)">
                            <label>
                                URL del vídeo (YouTube o archivo)
                                <input
                                    type="url"
                                    formControlName="src"
                                    placeholder="https://www.youtube.com/watch?v=..."
                                    class="input" />
                            </label>
                            <label>
                                Título (opcional)
                                <input type="text" formControlName="title" class="input" />
                            </label>
                            <div class="flex items-end gap-0">
                                <label class="grow">
                                    Miniatura (opcional)
                                    <input
                                        type="url"
                                        formControlName="thumbnail"
                                        placeholder="https://..."
                                        class="input" />
                                </label>
                                <button
                                    type="button"
                                    (click)="thumbPickerOpen.set(true)"
                                    title="Elegir miniatura de la galería"
                                    aria-label="Elegir miniatura de la galería"
                                    class="button button-fill-primary shrink-0">
                                    <i class="ibm-image"></i>
                                </button>
                            </div>
                        </div>

                        <footer class="bg-muted flex shrink-0 items-center justify-end gap-0">
                            <button
                                type="button"
                                (click)="closed.emit()"
                                class="button button-fill-muted">
                                <span>Cancelar</span>
                            </button>
                            <button
                                type="submit"
                                [disabled]="videoForm.invalid"
                                class="button button-fill-accent">
                                <span>Insertar</span>
                            </button>
                        </footer>
                    </form>
                }
            </div>
        </div>

        @if (thumbPickerOpen()) {
            <app-media-picker
                title="Seleccionar miniatura"
                allowedType="image"
                (selectedMedia)="onThumbPicked($event)"
                (closed)="thumbPickerOpen.set(false)" />
        }
    `
})
export class MultimediaModal {
    private readonly mediaService = inject(MediaService);
    private readonly toast = inject(ToastService);

    readonly title = input("Insertar multimedia");
    readonly selected = output<MultimediaSelection>();
    readonly closed = output<void>();

    readonly galleryFilters = GALLERY_FILTERS;

    readonly activeTab = signal<ModalTab>("gallery");
    readonly activeFilter = signal<GalleryFilter>("all");
    readonly items = signal<Media[]>([]);
    readonly loading = signal(true);
    readonly uploading = signal(false);
    readonly page = signal(1);
    readonly total = signal(0);
    readonly totalPages = signal(1);
    readonly selectedItem = signal<Media | null>(null);
    readonly thumbPickerOpen = signal(false);

    readonly videoForm = new FormGroup({
        src: new FormControl("", { nonNullable: true, validators: [Validators.required] }),
        title: new FormControl("", { nonNullable: true }),
        thumbnail: new FormControl("", { nonNullable: true })
    });

    constructor() {
        void this.load(1);
    }

    @HostListener("document:keydown.escape")
    onEscape(): void {
        if (this.thumbPickerOpen()) {
            this.thumbPickerOpen.set(false);
            return;
        }
        this.closed.emit();
    }

    setTab(tab: ModalTab): void {
        this.activeTab.set(tab);
    }

    setFilter(filter: GalleryFilter): void {
        this.activeFilter.set(filter);
        this.selectedItem.set(null);
        void this.load(1);
    }

    async load(targetPage: number): Promise<void> {
        this.loading.set(true);

        const filter = this.activeFilter();

        try {
            const res = await this.mediaService.list({
                type: filter === "all" ? undefined : filter,
                page: targetPage,
                limit: 20
            });

            const filtered =
                filter === "all"
                    ? res.items.filter((item) => item.type === "image" || item.type === "video")
                    : res.items;

            this.items.set(filtered);
            this.page.set(res.page);
            this.total.set(res.total);
            this.totalPages.set(res.totalPages);
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudieron cargar los archivos."));
        } finally {
            this.loading.set(false);
        }
    }

    async onFileSelected(event: Event): Promise<void> {
        const inputEl = event.target as HTMLInputElement;
        const file = inputEl.files?.[0];

        inputEl.value = "";

        if (!file) return;

        this.uploading.set(true);

        try {
            const uploaded = await this.mediaService.upload(file);

            this.toast.success("Archivo subido correctamente.");
            this.selectedItem.set(uploaded);
            await this.load(1);
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo subir el archivo."));
        } finally {
            this.uploading.set(false);
        }
    }

    confirmGallerySelection(): void {
        const current = this.selectedItem();

        if (current) {
            this.confirmGalleryItem(current);
        }
    }

    confirmGalleryItem(item: Media): void {
        if (item.type === "video") {
            this.selected.emit({
                kind: "video",
                src: item.url,
                title: item.alt ?? null,
                thumbnail: null
            });
            return;
        }

        this.selected.emit({
            kind: "image",
            src: item.url,
            caption: item.alt ?? null
        });
    }

    onThumbPicked(media: Media): void {
        this.thumbPickerOpen.set(false);
        this.videoForm.controls.thumbnail.setValue(media.url);
    }

    confirmExternalVideo(): void {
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

        this.selected.emit({
            kind: "video",
            src: trimmedSrc,
            title: title.trim() || null,
            thumbnail: trimmedThumb || null
        });
    }
}
