import {
    Component,
    computed,
    effect,
    HostListener,
    inject,
    input,
    output,
    signal
} from "@angular/core";
import { EmptyState } from "@components/empty_state/empty_state";
import { Pagination } from "@components/pagination/pagination";
import { Media, MediaType } from "@models/api";
import { MediaService } from "@services/media";
import { ToastService } from "@services/toast";
import { extractApiError } from "@utils/api";
import { mediaTypeIcon, mediaTypeLabel } from "@utils/format";

const FILTER_OPTIONS: { label: string; value: MediaType | "all" }[] = [
    { label: "Todos", value: "all" },
    { label: "Imágenes", value: "image" },
    { label: "Vídeos", value: "video" },
    { label: "Audio", value: "audio" },
    { label: "Documentos", value: "document" }
];

@Component({
    selector: "app-media-picker",
    imports: [EmptyState, Pagination],
    template: `
        <div
            class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-(--space-view)"
            (click)="closed.emit()">
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Seleccionar archivo de la galería"
                class="bg-background border-border flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden border"
                (click)="$event.stopPropagation()">
                <header
                    class="border-border flex h-16 shrink-0 items-center justify-between gap-4 border-b px-(--space-view)">
                    <h2 class="text-headline">{{ title() }}</h2>
                    <div class="flex items-center gap-2">
                        <label class="button button-fill-muted h-10 max-h-10 min-h-10 px-4 text-sm">
                            @if (uploading()) {
                                <span class="spinner-alt"></span>
                            } @else {
                                <i class="ibm-upload"></i>
                            }
                            <span>Subir</span>
                            <input
                                type="file"
                                class="hidden"
                                [attr.accept]="acceptAttr()"
                                [disabled]="uploading()"
                                (change)="onFileSelected($event)" />
                        </label>
                        <button
                            type="button"
                            (click)="closed.emit()"
                            aria-label="Cerrar selector"
                            class="button button-primary h-10 max-h-10 min-h-10 min-w-10 px-2">
                            <i class="ibm-close"></i>
                        </button>
                    </div>
                </header>

                @if (availableFilters().length > 1) {
                    <div
                        class="border-border flex shrink-0 flex-wrap gap-1 border-b px-(--space-view) py-2">
                        @for (filter of availableFilters(); track filter.value) {
                            <button
                                type="button"
                                (click)="setFilter(filter.value)"
                                class="button h-10 max-h-10 min-h-10 px-4 text-sm"
                                [class.button-fill-primary]="activeFilter() === filter.value"
                                [class.button-fill-muted]="activeFilter() !== filter.value">
                                <span>{{ filter.label }}</span>
                            </button>
                        }
                    </div>
                }

                <div class="grow overflow-auto p-(--space-view)">
                    @if (loading()) {
                        <div class="flex h-48 items-center justify-center">
                            <span class="spinner"></span>
                        </div>
                    } @else if (items().length === 0) {
                        <app-empty-state
                            icon="ibm-media-library"
                            title="No hay archivos disponibles"
                            description="Sube un archivo nuevo para seleccionarlo aquí." />
                    } @else {
                        <div
                            class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                            @for (item of items(); track item.id) {
                                <button
                                    type="button"
                                    (click)="selectItem(item)"
                                    class="group bg-muted relative flex aspect-square cursor-pointer flex-col overflow-hidden border-2 transition-colors"
                                    [class.border-accent]="selectedId() === item.id"
                                    [class.border-transparent]="selectedId() !== item.id">
                                    @if (item.type === "image") {
                                        <img
                                            [src]="item.url"
                                            [alt]="item.alt || 'Imagen'"
                                            loading="lazy"
                                            class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                                    } @else {
                                        <div
                                            class="flex h-full w-full flex-col items-center justify-center gap-2 p-2">
                                            <i
                                                class="icon text-muted-foreground-variant text-3xl"
                                                [class]="typeIcon(item.type)"></i>
                                            <span class="text-label text-muted-foreground-variant">
                                                {{ typeLabel(item.type) }}
                                            </span>
                                        </div>
                                    }

                                    @if (selectedId() === item.id) {
                                        <span
                                            class="bg-accent text-accent-foreground absolute top-2 right-2 inline-flex h-6 w-6 items-center justify-center">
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
                    class="border-border flex shrink-0 items-center justify-between gap-4 border-t px-(--space-view) py-3">
                    <span class="text-label text-muted-foreground-variant truncate">
                        @if (selected(); as current) {
                            {{ current.alt || current.mimeType }}
                        } @else {
                            Selecciona un archivo
                        }
                    </span>
                    <div class="flex items-center gap-2">
                        <button
                            type="button"
                            (click)="closed.emit()"
                            class="button button-fill-muted">
                            <span>Cancelar</span>
                        </button>
                        <button
                            type="button"
                            [disabled]="!selected()"
                            (click)="confirmSelection()"
                            class="button button-fill-accent">
                            <span>Usar selección</span>
                        </button>
                    </div>
                </footer>
            </div>
        </div>
    `
})
export class MediaPickerModal {
    private readonly mediaService = inject(MediaService);
    private readonly toast = inject(ToastService);

    readonly title = input("Seleccionar archivo");
    readonly allowedType = input<MediaType | null>(null);
    readonly initialSelectedId = input<string | null>(null);

    readonly selectedMedia = output<Media>();
    readonly closed = output<void>();

    readonly items = signal<Media[]>([]);
    readonly loading = signal(true);
    readonly uploading = signal(false);
    readonly page = signal(1);
    readonly total = signal(0);
    readonly totalPages = signal(1);
    readonly activeFilter = signal<MediaType | "all">("all");
    readonly selected = signal<Media | null>(null);

    readonly selectedId = computed(() => this.selected()?.id ?? this.initialSelectedId());

    readonly availableFilters = computed(() => {
        const fixed = this.allowedType();

        if (fixed) {
            return FILTER_OPTIONS.filter((opt) => opt.value === fixed);
        }

        return FILTER_OPTIONS;
    });

    readonly acceptAttr = computed(() => {
        const fixed =
            this.allowedType() ?? (this.activeFilter() === "all" ? null : this.activeFilter());

        switch (fixed) {
            case "image":
                return "image/jpeg,image/png,image/gif,image/webp,image/avif";
            case "video":
                return "video/mp4,video/webm,video/ogg";
            case "audio":
                return "audio/mpeg,audio/wav,audio/ogg";
            case "document":
                return "application/pdf,text/plain";
            default:
                return "image/*,video/*,audio/*,application/pdf,text/plain";
        }
    });

    constructor() {
        effect(() => {
            const fixed = this.allowedType();

            this.activeFilter.set(fixed ?? "all");
            void this.load(1);
        });
    }

    @HostListener("document:keydown.escape")
    onEscape(): void {
        this.closed.emit();
    }

    typeIcon(type: MediaType): string {
        return mediaTypeIcon(type);
    }

    typeLabel(type: MediaType): string {
        return mediaTypeLabel(type);
    }

    setFilter(filter: MediaType | "all"): void {
        this.activeFilter.set(filter);
        void this.load(1);
    }

    selectItem(item: Media): void {
        this.selected.set(item);
    }

    confirmSelection(): void {
        const current = this.selected();

        if (current) {
            this.selectedMedia.emit(current);
        }
    }

    async load(targetPage: number): Promise<void> {
        this.loading.set(true);

        const filter = this.allowedType() ?? this.activeFilter();

        try {
            const res = await this.mediaService.list({
                type: filter === "all" ? undefined : filter,
                page: targetPage,
                limit: 20
            });

            this.items.set(res.items);
            this.page.set(res.page);
            this.total.set(res.total);
            this.totalPages.set(res.totalPages);

            const preselected = this.initialSelectedId();

            if (!this.selected() && preselected) {
                const match = res.items.find((item) => item.id === preselected);

                if (match) {
                    this.selected.set(match);
                }
            }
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
            this.selected.set(uploaded);
            await this.load(1);
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo subir el archivo."));
        } finally {
            this.uploading.set(false);
        }
    }
}
