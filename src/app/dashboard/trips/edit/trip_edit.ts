import { Component, computed, effect, inject, input, signal } from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";
import { Router, RouterLink } from "@angular/router";
import { ContentPreviewRow } from "@components/content_preview_row/content_preview_row";
import { EmptyState } from "@components/empty_state/empty_state";
import { MediaPickerModal } from "@components/media_picker/media_picker";
import { PageHeader } from "@components/page_header/page_header";
import { TiptapEditor } from "@components/tiptap_editor/tiptap_editor";
import { ContentStatus, Media, MediaSummary, StagePreview, Trip } from "@models/api";
import { ConfirmService } from "@services/confirm";
import { StagesService } from "@services/stages";
import { ToastService } from "@services/toast";
import { TripsService } from "@services/trips";
import { extractApiError } from "@utils/api";
import {
    formatKeywords,
    fromDateInputValue,
    parseKeywords,
    toDateInputValue
} from "@utils/content";

const SLUG_PATTERN = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/;
const HTTPS_URL_PATTERN = /^(?:https:\/\/.+)?$/;

@Component({
    selector: "section-trip-edit",
    imports: [
        RouterLink,
        ReactiveFormsModule,
        PageHeader,
        EmptyState,
        MediaPickerModal,
        ContentPreviewRow,
        TiptapEditor
    ],
    templateUrl: "trip_edit.html"
})
export class TripEditSection {
    private readonly tripsService = inject(TripsService);
    private readonly stagesService = inject(StagesService);
    private readonly confirm = inject(ConfirmService);
    private readonly toast = inject(ToastService);
    private readonly router = inject(Router);

    readonly tripId = input<string>();
    readonly isNew = computed(() => !this.tripId());

    readonly activeTab = signal<"details" | "stages">("details");
    readonly loading = signal(false);
    readonly saving = signal(false);
    readonly deleting = signal(false);
    readonly pickerOpen = signal(false);

    readonly currentTrip = signal<Trip | null>(null);
    readonly stages = signal<StagePreview[]>([]);
    readonly cover = signal<MediaSummary | null>(null);
    readonly content = signal<unknown[]>([]);

    readonly headerTitle = computed(() => {
        if (this.isNew()) return "Nuevo viaje";

        return this.currentTrip()?.name || "Editar viaje";
    });

    readonly headerSubtitle = computed(() => {
        const trip = this.currentTrip();

        if (!trip) return null;

        return trip.slug;
    });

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
        videoUrl: new FormControl("", {
            nonNullable: true,
            validators: [Validators.pattern(HTTPS_URL_PATTERN)]
        }),
        description: new FormControl("", {
            nonNullable: true,
            validators: [Validators.maxLength(1000)]
        }),
        keywords: new FormControl("", { nonNullable: true }),
        allowComments: new FormControl(false, { nonNullable: true })
    });

    constructor() {
        effect(() => {
            const id = this.tripId();

            this.activeTab.set("details");

            if (!id) {
                this.currentTrip.set(null);
                this.stages.set([]);
                this.cover.set(null);
                this.content.set([]);
                this.form.reset({
                    name: "",
                    title: "",
                    slug: "",
                    date: toDateInputValue(null),
                    status: "draft",
                    videoUrl: "",
                    description: "",
                    keywords: "",
                    allowComments: false
                });
                return;
            }

            void this.loadTrip(id);
        });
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

    editStage(stage: StagePreview): void {
        const id = this.tripId();

        if (!id) return;

        void this.router.navigate(["/trips", id, "stages", stage.id]);
    }

    async loadTrip(id: string): Promise<void> {
        this.loading.set(true);

        try {
            const trip = await this.tripsService.getById(id);

            this.applyTrip(trip);
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo cargar el viaje."));
            await this.router.navigate(["/trips"]);
        } finally {
            this.loading.set(false);
        }
    }

    async save(): Promise<void> {
        if (this.form.invalid || this.saving()) {
            this.form.markAllAsTouched();
            return;
        }

        this.saving.set(true);

        const raw = this.form.getRawValue();
        const trimmedSlug = raw.slug.trim();
        const trimmedVideo = raw.videoUrl.trim();
        const trimmedDescription = raw.description.trim();

        const basePayload = {
            ...(trimmedSlug ? { slug: trimmedSlug } : {}),
            name: raw.name.trim(),
            title: raw.title.trim(),
            description: trimmedDescription || null,
            coverId: this.cover()?.id ?? null,
            videoUrl: trimmedVideo || null,
            content: this.content(),
            version: 2,
            keywords: parseKeywords(raw.keywords),
            status: raw.status,
            allowComments: raw.allowComments,
            date: fromDateInputValue(raw.date)
        };

        try {
            const id = this.tripId();

            if (!id) {
                const created = await this.tripsService.create(basePayload);

                this.toast.success("Viaje creado.");
                await this.router.navigate(["/trips", created.id]);
            } else {
                const updated = await this.tripsService.update(id, basePayload);

                this.applyTrip(updated);
                this.toast.success("Viaje guardado.");
            }
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo guardar el viaje."));
        } finally {
            this.saving.set(false);
        }
    }

    async deleteTrip(): Promise<void> {
        const trip = this.currentTrip();

        if (!trip || this.deleting()) return;

        const confirmed = await this.confirm.confirm({
            title: "Eliminar viaje",
            message: `Se eliminará "${trip.name}" junto con todas sus etapas asociadas. Esta acción no se puede deshacer.`,
            confirmLabel: "Eliminar",
            destructive: true
        });

        if (!confirmed) return;

        this.deleting.set(true);

        try {
            await this.tripsService.remove(trip.id);
            this.toast.success("Viaje eliminado.");
            await this.router.navigate(["/trips"]);
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo eliminar el viaje."));
        } finally {
            this.deleting.set(false);
        }
    }

    async deleteStage(stage: StagePreview): Promise<void> {
        const tripId = this.tripId();

        if (!tripId) return;

        const confirmed = await this.confirm.confirm({
            title: "Eliminar etapa",
            message: `Se eliminará "${stage.name}" de forma permanente.`,
            confirmLabel: "Eliminar",
            destructive: true
        });

        if (!confirmed) return;

        try {
            await this.stagesService.remove(tripId, stage.id);
            this.stages.update((list) => list.filter((item) => item.id !== stage.id));
            this.toast.success("Etapa eliminada.");
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo eliminar la etapa."));
        }
    }

    private applyTrip(trip: Trip): void {
        this.currentTrip.set(trip);
        this.stages.set(trip.stages);
        this.cover.set(trip.cover);
        this.content.set(trip.content);
        this.form.reset({
            name: trip.name,
            title: trip.title,
            slug: trip.slug,
            date: toDateInputValue(trip.date),
            status: trip.status ?? "draft",
            videoUrl: trip.videoUrl ?? "",
            description: trip.description ?? "",
            keywords: formatKeywords(trip.keywords),
            allowComments: trip.allowComments
        });
    }
}
