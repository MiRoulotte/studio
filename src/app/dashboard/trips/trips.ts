import { Component, inject, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { ContentPreviewRow } from "@components/content_preview_row/content_preview_row";
import { EmptyState } from "@components/empty_state/empty_state";
import { PageHeader } from "@components/page_header/page_header";
import { Pagination } from "@components/pagination/pagination";
import { ContentStatus, TripPreview } from "@models/api";
import { ConfirmService } from "@services/confirm";
import { ToastService } from "@services/toast";
import { TripsService } from "@services/trips";
import { extractApiError } from "@utils/api";

const FILTER_OPTIONS: { label: string; value: ContentStatus | "all" }[] = [
    { label: "Todos", value: "all" },
    { label: "Publicados", value: "published" },
    { label: "Borradores", value: "draft" },
    { label: "Archivados", value: "archived" }
];

@Component({
    selector: "section-trips",
    imports: [RouterLink, PageHeader, EmptyState, Pagination, ContentPreviewRow],
    templateUrl: "trips.html"
})
export class TripsSection {
    private readonly tripsService = inject(TripsService);
    private readonly confirm = inject(ConfirmService);
    private readonly toast = inject(ToastService);
    private readonly router = inject(Router);

    readonly filters = FILTER_OPTIONS;
    readonly items = signal<TripPreview[]>([]);
    readonly loading = signal(true);
    readonly page = signal(1);
    readonly total = signal(0);
    readonly totalPages = signal(1);
    readonly activeFilter = signal<ContentStatus | "all">("all");

    constructor() {
        void this.load(1);
    }

    setFilter(filter: ContentStatus | "all"): void {
        this.activeFilter.set(filter);
        void this.load(1);
    }

    editTrip(trip: TripPreview): void {
        void this.router.navigate(["/trips", trip.id]);
    }

    async load(targetPage: number): Promise<void> {
        this.loading.set(true);

        const filter = this.activeFilter();

        try {
            const res = await this.tripsService.list({
                status: filter === "all" ? undefined : filter,
                page: targetPage,
                limit: 12
            });

            this.items.set(res.items);
            this.page.set(res.page);
            this.total.set(res.total);
            this.totalPages.set(res.totalPages);
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudieron cargar los viajes."));
        } finally {
            this.loading.set(false);
        }
    }

    async deleteTrip(trip: TripPreview): Promise<void> {
        const confirmed = await this.confirm.confirm({
            title: "Eliminar viaje",
            message: `Se eliminará "${trip.name}" junto con todas sus etapas asociadas. Esta acción no se puede deshacer.`,
            confirmLabel: "Eliminar",
            destructive: true
        });

        if (!confirmed) return;

        try {
            await this.tripsService.remove(trip.id);
            this.toast.success("Viaje eliminado.");
            await this.load(this.page());
        } catch (error) {
            this.toast.error(extractApiError(error, "No se pudo eliminar el viaje."));
        }
    }
}
