import { DatePipe } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { Component, HostListener, inject, signal } from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";
import { EmptyState } from "@components/empty_state/empty_state";
import { PageHeader } from "@components/page_header/page_header";
import { Pagination } from "@components/pagination/pagination";
import { Media, MediaType, UploadMediaOptions } from "@models/api";
import { ConfirmService } from "@services/confirm";
import { DEFAULT_IMAGE_FORMAT, DEFAULT_IMAGE_QUALITY, MediaService } from "@services/media";
import { ToastService } from "@services/toast";
import { extractApiError } from "@utils/api";
import { formatFileSize, mediaTypeIcon, mediaTypeLabel } from "@utils/format";

const FILTER_OPTIONS: { label: string; value: MediaType | "all" }[] = [
    { label: "Todos", value: "all" },
    { label: "Imágenes", value: "image" },
    { label: "Vídeos", value: "video" },
    { label: "Audio", value: "audio" },
    { label: "Documentos", value: "document" }
];

@Component({
    selector: "section-gallery",
    imports: [DatePipe, ReactiveFormsModule, PageHeader, EmptyState, Pagination],
    templateUrl: "gallery.html"
})
export class GallerySection {
    private readonly mediaService = inject(MediaService);
    private readonly confirm = inject(ConfirmService);
    private readonly toast = inject(ToastService);

    readonly filters = FILTER_OPTIONS;
    readonly items = signal<Media[]>([]);
    readonly loading = signal(true);
    readonly saving = signal(false);
    readonly deleting = signal(false);
    readonly dragging = signal(false);
    readonly showUploadOptions = signal(false);
    readonly uploadingCount = signal(0);
    readonly page = signal(1);
    readonly total = signal(0);
    readonly totalPages = signal(1);
    readonly activeFilter = signal<MediaType | "all">("all");
    readonly selected = signal<Media | null>(null);

    readonly uploadForm = new FormGroup({
        maxWidth: new FormControl("", { nonNullable: true }),
        maxHeight: new FormControl("", { nonNullable: true }),
        quality: new FormControl(String(DEFAULT_IMAGE_QUALITY), { nonNullable: true }),
        format: new FormControl(DEFAULT_IMAGE_FORMAT, { nonNullable: true }),
        rotate: new FormControl("", { nonNullable: true })
    });

    readonly metaForm = new FormGroup({
        alt: new FormControl("", { nonNullable: true, validators: [Validators.maxLength(300)] }),
        placeholder: new FormControl("", {
            nonNullable: true,
            validators: [Validators.maxLength(128)]
        })
    });

    constructor() {
        void this.load(1);
    }

    @HostListener("document:keydown.escape")
    onEscape(): void {
        if (this.selected()) {
            this.selected.set(null);
        }
    }

    formatSize(bytes: number): string {
        return formatFileSize(bytes);
    }

    typeIcon(type: MediaType): string {
        return mediaTypeIcon(type);
    }

    typeLabel(type: MediaType): string {
        return mediaTypeLabel(type);
    }

    setFilter(filter: MediaType | "all"): void {
        this.activeFilter.set(filter);
        this.selected.set(null);
        void this.load(1);
    }

    selectItem(item: Media): void {
        this.selected.set(item);
        this.metaForm.reset({
            alt: item.alt ?? "",
            placeholder: item.placeholder ?? ""
        });
    }

    async load(targetPage: number): Promise<void> {
        this.loading.set(true);

        const filter = this.activeFilter();

        try {
            const res = await this.mediaService.list({
                type: filter === "all" ? undefined : filter,
                page: targetPage,
                limit: 24
            });

            this.items.set(res.items);
            this.page.set(res.page);
            this.total.set(res.total);
            this.totalPages.set(res.totalPages);

            const current = this.selected();

            if (current) {
                const updated = res.items.find((item) => item.id === current.id);

                if (updated) {
                    this.selectItem(updated);
                }
            }
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo cargar la galería."));
        } finally {
            this.loading.set(false);
        }
    }

    onFilesSelected(event: Event): void {
        const input = event.target as HTMLInputElement;
        const files = Array.from(input.files ?? []);

        input.value = "";

        if (files.length > 0) {
            void this.uploadFiles(files);
        }
    }

    onDragOver(event: DragEvent): void {
        event.preventDefault();
        this.dragging.set(true);
    }

    onDrop(event: DragEvent): void {
        event.preventDefault();
        this.dragging.set(false);

        const files = Array.from(event.dataTransfer?.files ?? []);

        if (files.length > 0) {
            void this.uploadFiles(files);
        }
    }

    async copyUrl(url: string): Promise<void> {
        try {
            await navigator.clipboard.writeText(url);
            this.toast.success("URL copiada al portapapeles.");
        } catch {
            this.toast.error("No se pudo copiar la URL.");
        }
    }

    async saveMetadata(): Promise<void> {
        const current = this.selected();

        if (!current || this.metaForm.invalid || this.saving()) return;

        this.saving.set(true);

        const { alt, placeholder } = this.metaForm.getRawValue();

        try {
            const updated = await this.mediaService.update(current.id, {
                alt: alt.trim() || null,
                placeholder: placeholder.trim() || null
            });

            this.items.update((list) =>
                list.map((item) => (item.id === updated.id ? updated : item))
            );
            this.selectItem(updated);
            this.toast.success("Metadatos guardados.");
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudieron guardar los metadatos."));
        } finally {
            this.saving.set(false);
        }
    }

    async deleteSelected(item: Media): Promise<void> {
        const confirmed = await this.confirm.confirm({
            title: "Eliminar archivo",
            message:
                "Esta acción eliminará el archivo de R2 y de la base de datos de forma permanente.",
            confirmLabel: "Eliminar",
            destructive: true
        });

        if (!confirmed) return;

        this.deleting.set(true);

        try {
            await this.mediaService.remove(item.id, false);
            this.toast.success("Archivo eliminado.");
            this.selected.set(null);
            await this.load(this.page());
        } catch (error) {
            if (error instanceof HttpErrorResponse && error.status === 409) {
                const forceConfirmed = await this.confirm.confirm({
                    title: "Archivo en uso",
                    message:
                        "Este archivo está referenciado por un viaje o una etapa. ¿Quieres eliminarlo igualmente?",
                    confirmLabel: "Eliminar igualmente",
                    destructive: true
                });

                if (forceConfirmed) {
                    try {
                        await this.mediaService.remove(item.id, true);
                        this.toast.success("Archivo eliminado.");
                        this.selected.set(null);
                        await this.load(this.page());
                    } catch (forceError) {
                        this.toast.error(
                            extractApiError(forceError, "No se pudo eliminar el archivo.")
                        );
                    }
                }
            } else {
                this.toast.error(extractApiError(error, "No se pudo eliminar el archivo."));
            }
        } finally {
            this.deleting.set(false);
        }
    }

    private buildUploadOptions(): UploadMediaOptions {
        const raw = this.uploadForm.getRawValue();
        const options: UploadMediaOptions = {};

        const maxWidth = Number(raw.maxWidth);
        const maxHeight = Number(raw.maxHeight);
        const quality = Number(raw.quality);

        if (raw.maxWidth && Number.isFinite(maxWidth) && maxWidth > 0) {
            options.maxWidth = Math.round(maxWidth);
        }
        if (raw.maxHeight && Number.isFinite(maxHeight) && maxHeight > 0) {
            options.maxHeight = Math.round(maxHeight);
        }
        if (raw.quality && Number.isFinite(quality) && quality >= 1 && quality <= 100) {
            options.quality = Math.round(quality);
        }
        if (raw.format) {
            options.format = raw.format as UploadMediaOptions["format"];
        }
        if (raw.rotate === "90" || raw.rotate === "180" || raw.rotate === "270") {
            options.rotate = Number(raw.rotate) as 90 | 180 | 270;
        }

        return options;
    }

    private async uploadFiles(files: File[]): Promise<void> {
        const options = this.buildUploadOptions();

        this.uploadingCount.set(files.length);

        let succeeded = 0;

        for (const file of files) {
            try {
                const fileOptions = file.type.startsWith("image/") ? options : {};
                const created = await this.mediaService.upload(file, fileOptions);

                succeeded += 1;
                this.selectItem(created);
            } catch (error) {
                this.toast.error(extractApiError(error, `Error al subir "${file.name}".`));
            } finally {
                this.uploadingCount.update((count) => Math.max(0, count - 1));
            }
        }

        if (succeeded > 0) {
            this.toast.success(
                succeeded === 1 ? "Archivo subido correctamente." : `${succeeded} archivos subidos.`
            );
            await this.load(1);
        }
    }
}
