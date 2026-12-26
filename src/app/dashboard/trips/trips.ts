import { Component } from "@angular/core";
import { EmptyState } from "@components/empty_state/empty_state";
import { PageHeader } from "@components/page_header/page_header";

@Component({
    selector: "section-trips",
    imports: [PageHeader, EmptyState],
    template: `
        <app-page-header title="Viajes" />
        <div class="adaptive-padding pb-(--space-view)">
            <app-empty-state
                icon="ibm-notebook"
                title="Gestión de viajes y etapas"
                description="Este módulo se migrará en su propio PR conectado a /trips y /trips/:tripId/stages." />
        </div>
    `
})
export class TripsSection {}
