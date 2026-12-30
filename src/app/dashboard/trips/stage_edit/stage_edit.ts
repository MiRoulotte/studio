import { Component, computed, effect, HostListener, inject, input, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";
import { Router } from "@angular/router";
import { MediaPickerModal } from "@components/media_picker/media_picker";
import { PageHeader } from "@components/page_header/page_header";
import { TiptapEditor } from "@components/tiptap_editor/tiptap_editor";
import { ContentStatus, Media, MediaSummary, Stage } from "@models/api";
import { ConfirmService } from "@services/confirm";
import { StagesService } from "@services/stages";
import { ToastService } from "@services/toast";
import { extractApiError } from "@utils/api";
import {
    formatKeywords,
    fromDateInputValue,
    parseKeywords,
    toDateInputValue
} from "@utils/content";

const SLUG_PATTERN = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/;

@Component({
    selector: "section-stage-edit",
    imports: [ReactiveFormsModule, PageHeader, MediaPickerModal, TiptapEditor],
    templateUrl: "stage_edit.html"
})
export class StageEditSection {
    private readonly stagesService = inject(StagesService);
    private readonly confirm = inject(ConfirmService);
    private readonly toast = inject(ToastService);
    private readonly router = inject(Router);

    readonly tripId = input.required<string>();
    readonly stageId = input<string>();
    readonly isNew = computed(() => !this.stageId());

    readonly loading = signal(false);
    readonly saving = signal(false);
    readonly deleting = signal(false);
    readonly pickerOpen = signal(false);
    readonly metadataOpen = signal(false);

    readonly currentStage = signal<Stage | null>(null);
    readonly cover = signal<MediaSummary | null>(null);
    readonly content = signal<unknown[]>([]);

    readonly form = new FormGroup({
        name: new FormControl("", {
            nonNullable: true,
            validators: [Validators.required, Validators.maxLength(120)]
        }),
        title: new FormControl("", {
            nonNullable: true,
            validators: [Validators.required, Validators.maxLength(200)]
        }),
        slug: new FormControl("", {
            nonNullable: true,
            validators: [Validators.maxLength(120), Validators.pattern(SLUG_PATTERN)]
        }),
        date: new FormControl(toDateInputValue(null), {
            nonNullable: true,
            validators: [Validators.required]
        }),
        status: new FormControl<ContentStatus>("draft", {
            nonNullable: true,
            validators: [Validators.required]
        }),
        description: new FormControl("", {
            nonNullable: true,
            validators: [Validators.maxLength(1000)]
        }),
        keywords: new FormControl("", { nonNullable: true }),
        allowComments: new FormControl(false, { nonNullable: true })
    });

    private readonly formStatus = toSignal(this.form.statusChanges, {
        initialValue: this.form.status
    });
    private readonly statusValue = toSignal(this.form.controls.status.valueChanges, {
        initialValue: this.form.controls.status.value
    });

    readonly headerTitle = computed(() => {
        const stage = this.currentStage();

        if (!stage) return "Nueva etapa";

        const year = stage.date?.slice(0, 4);

        return year ? `${stage.name} ${year}` : stage.name;
    });

    readonly headerSubtitle = computed(() => {
        const stage = this.currentStage();

        if (!stage) return null;

        const updated = stage.updatedAt ?? stage.createdAt;
        const formatted = new Intl.DateTimeFormat("es", { dateStyle: "long" }).format(
            new Date(updated)
        );

        return `Última modificación: ${formatted}`;
    });

    readonly statusToggleTitle = computed(() => {
        const status = this.statusValue();

        if (status === "published") return "Publicado (clic para pasar a borrador)";
        if (status === "archived") return "Archivado (clic para publicar)";

        return "Borrador (clic para publicar)";
    });

    readonly metadataInvalid = computed(() => {
        this.formStatus();
        return (
            this.form.controls.slug.invalid ||
            this.form.controls.date.invalid ||
            this.form.controls.description.invalid
        );
    });

    constructor() {
        effect(() => {
            const tripId = this.tripId();
            const stageId = this.stageId();

            this.metadataOpen.set(false);

            if (!stageId) {
                this.currentStage.set(null);
                this.cover.set(null);
                this.content.set([]);
                this.form.reset({
                    name: "",
                    title: "",
                    slug: "",
                    date: toDateInputValue(null),
                    status: "draft",
                    description: "",
                    keywords: "",
                    allowComments: false
                });
                return;
            }

            void this.loadStage(tripId, stageId);
        });
    }

    @HostListener("document:keydown.escape")
    onEscape(): void {
        if (this.metadataOpen()) {
            this.metadataOpen.set(false);
        }
    }

    onCoverSelected(media: Media): void {
        this.cover.set({
            id: media.id,
            url: media.url,
            type: media.type,
            width: media.width,
            height: media.height,
            placeholder: media.placeholder,
            alt: media.alt
        });
        this.pickerOpen.set(false);
    }

    removeCover(): void {
        this.cover.set(null);
    }

    onContentChange(nodes: unknown[]): void {
        this.content.set(nodes);
    }

    togglePublishStatus(): void {
        const current = this.form.controls.status.value;
        const next: ContentStatus = current === "published" ? "draft" : "published";

        this.form.controls.status.setValue(next);
        this.toast.info(
            next === "published"
                ? "Estado cambiado a Publicado. Pulsa Guardar para aplicar."
                : "Estado cambiado a Borrador. Pulsa Guardar para aplicar."
        );
    }

    async loadStage(tripId: string, stageId: string): Promise<void> {
        this.loading.set(true);

        try {
            const stage = await this.stagesService.getById(tripId, stageId);

            this.applyStage(stage);
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo cargar la etapa."));
            await this.router.navigate(["/trips", tripId]);
        } finally {
            this.loading.set(false);
        }
    }

    async save(): Promise<void> {
        if (this.saving()) return;

        if (this.form.invalid) {
            this.form.markAllAsTouched();

            if (this.form.controls.name.invalid || this.form.controls.title.invalid) {
                this.toast.error("Introduce un nombre y un título para la etapa.");
            } else {
                this.metadataOpen.set(true);
                this.toast.error("Revisa los campos de información de la etapa.");
            }
            return;
        }

        this.saving.set(true);

        const raw = this.form.getRawValue();
        const trimmedSlug = raw.slug.trim();
        const trimmedDescription = raw.description.trim();

        const basePayload = {
            ...(trimmedSlug ? { slug: trimmedSlug } : {}),
            name: raw.name.trim(),
            title: raw.title.trim(),
            description: trimmedDescription || null,
            coverId: this.cover()?.id ?? null,
            content: this.content(),
            version: 2,
            keywords: parseKeywords(raw.keywords),
            status: raw.status,
            allowComments: raw.allowComments,
            date: fromDateInputValue(raw.date)
        };

        try {
            const tripId = this.tripId();
            const stageId = this.stageId();

            if (!stageId) {
                const created = await this.stagesService.create(tripId, basePayload);

                this.toast.success("Etapa creada.");
                await this.router.navigate(["/trips", tripId, "stages", created.id]);
            } else {
                const updated = await this.stagesService.update(tripId, stageId, basePayload);

                this.applyStage(updated);
                this.toast.success("Etapa guardada.");
            }
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo guardar la etapa."));
        } finally {
            this.saving.set(false);
        }
    }

    async deleteStage(): Promise<void> {
        const stage = this.currentStage();

        if (!stage || this.deleting()) return;

        const confirmed = await this.confirm.confirm({
            title: "Eliminar etapa",
            message: `Se eliminará "${stage.name}" de forma permanente.`,
            confirmLabel: "Eliminar",
            destructive: true
        });

        if (!confirmed) return;

        this.deleting.set(true);

        try {
            const tripId = this.tripId();

            await this.stagesService.remove(tripId, stage.id);
            this.metadataOpen.set(false);
            this.toast.success("Etapa eliminada.");
            await this.router.navigate(["/trips", tripId]);
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo eliminar la etapa."));
        } finally {
            this.deleting.set(false);
        }
    }

    private applyStage(stage: Stage): void {
        this.currentStage.set(stage);
        this.cover.set(stage.cover);
        this.content.set(stage.content);
        this.form.reset({
            name: stage.name,
            title: stage.title,
            slug: stage.slug,
            date: toDateInputValue(stage.date),
            status: stage.status ?? "draft",
            description: stage.description ?? "",
            keywords: formatKeywords(stage.keywords),
            allowComments: stage.allowComments
        });
    }
}
